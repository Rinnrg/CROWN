/**
 * Alur "Scan untuk Input" (per dokumen/folder). Semua isian dikumpulkan dulu sebagai DRAFT;
 * saat NO. FOLDER discan (langkah terakhir) barulah satu baris ditulis ke Excel sekaligus.
 *
 * Urutan langkah mengikuti REFF:
 *   Box Lama -> Kategori -> Box Baru (kolom C REFF: "A / B" = A lalu B, "B" = B, "C"/"D" = tidak ada)
 *   -> Individual: CIF -> Nama -> Tanggal  |  Bulk: Asal Dept/Unit -> Periode
 *   -> (Ori/Copy hanya bila diminta) -> Folder
 */
import type { ScanConfig } from "./config";
import { INDIVIDUAL, norm, parseDate, writeLog, type Backend, type CategoryInfo, type CellWrite, type Level } from "./engine";
import type { Expect } from "./vision/extract";

export type StepKey = "boxLama" | "category" | "boxA" | "boxB" | "cif" | "name" | "date" | "origin" | "period" | "oricopy" | "folder" | "done";

export interface Draft {
  boxLama?: string;
  category?: number;
  boxA?: string;
  boxB?: string;
  cif?: string;
  name?: string; // nama aktif (hasil pencarian atau ketikan)
  lookupName?: string; // nama asli dari lookup CIF, untuk membedakan nilai yang dikoreksi
  nameFound?: boolean | null; // true/false = hasil pencarian CIF, null = pencarian tidak tersedia
  nameManual?: boolean;
  date?: { serial: number; text: string };
  dateNone?: boolean; // tanggal tidak ada -> "-"
  origin?: string;
  period?: string;
  oriCopy?: "Original" | "Copy";
  copy?: boolean;
}

export interface CommitResult {
  row: number;
  folder: string;
  label: string;
  box: string;
  warnings: string[];
  summary: [string, string][];
}

export interface WizardView {
  step: StepKey;
  targetRow: number | null;
  stepNo: number;
  total: number | null;
  title: string;
  hint: string;
  input: "scan" | "category" | "date" | "text" | "name" | "choice" | "done";
  mask: "none" | "cif" | "digits" | "date";
  /** jenis isian yang dibaca dari foto/barcode pada langkah ini */
  expect: Expect;
  canSkip: boolean;
  canNone: boolean;
  noneLabel: string;
  canBack: boolean;
  reuse: string | null;
  recent: string[];
  suggestion: string | null;
  nameRequired: boolean;
  ori: { auto: boolean; copy: boolean } | null;
  summary: [string, string][];
  needConfirm: string | null;
  category: CategoryInfo | null;
  last: CommitResult | null;
}

interface Sticky {
  boxLama?: string;
  boxA?: string;
  boxB?: string;
  category?: number;
}

const TITLES: Record<StepKey, [string, string]> = {
  boxLama: ["No. Box Lama", "Scan barcode box lama"],
  category: ["Kategori Dokumen", "Pilih kategori (sesuai sheet REFF)"],
  boxA: ["No. Box Baru A", "Scan barcode box baru A"],
  boxB: ["No. Box Baru B", "Scan barcode box baru B"],
  cif: ["No. CIF / Customer / Rekening", "Format: 3 digit - 6 digit, mis. 018-110973"],
  name: ["Nama Customer", "Nama muncul otomatis dari daftar CIF dan dapat dikoreksi; bila tidak ada, ketik manual"],
  date: ["Tanggal Dokumen", "Format ddmmyyyy, mis. 15032024"],
  origin: ["Asal Departemen / Unit", "Origin Department/Unit (Detail 3)"],
  period: ["Periode Dokumen", "Document bundle period (Detail 4), mis. 2019 atau Jan-Mar 2019"],
  oricopy: ["Original / Copy", "Pilih jenis dokumen"],
  folder: ["No. Folder", "Langkah terakhir: scan barcode folder, data langsung masuk ke Excel"],
  done: ["Tersimpan", ""],
};

export class Wizard {
  step: StepKey = "boxLama";
  targetRow: number | null = null;
  draft: Draft = {};
  sticky: Sticky = {};
  operator = "";
  doneCount = 0;
  needAutosave = false;
  last: CommitResult | null = null;
  confirm: { msg: string; step: StepKey } | null = null;
  private undoStack: { cells: [string, string][]; row: number; folder: string }[] = [];
  private pat: Record<"folder" | "boxLama" | "boxA" | "boxB", RegExp>;
  private cifPat: RegExp;

  constructor(
    private xl: Backend,
    private cfg: ScanConfig,
    private cats: () => Record<number, CategoryInfo>,
    private say: (level: Level, msg: string) => void,
    private changed: () => void,
    private recentBoxes: (l: "A" | "B") => Promise<string[]>,
  ) {
    const mk = (p: string) => new RegExp(`^(?:${p})$`, "i");
    this.pat = { folder: mk(cfg.patterns.folder), boxLama: mk(cfg.patterns.boxLama), boxA: mk(cfg.patterns.boxA), boxB: mk(cfg.patterns.boxB) };
    this.cifPat = mk(cfg.patterns.cif);
  }

  // ---------- struktur langkah ----------
  cat(): CategoryInfo | null {
    return this.draft.category ? (this.cats()[this.draft.category] ?? null) : null;
  }

  steps(): StepKey[] {
    const s: StepKey[] = ["boxLama", "category"];
    const c = this.cat();
    if (!c) return [...s, "folder"];
    if (c.label === "A / B") s.push("boxA", "boxB");
    else if (c.label === "B") s.push("boxB");
    if (c.kind === "individual") s.push("cif", "name", "date");
    else s.push("origin", "period");
    if (this.cfg.askOriCopyCategories.includes(c.n)) s.push("oricopy");
    s.push("folder");
    return s;
  }

  private next() {
    const st = this.steps();
    this.step = st[st.indexOf(this.step) + 1] ?? "folder";
  }

  start(targetRow?: number) {
    this.draft = {};
    this.step = "boxLama";
    this.targetRow = targetRow ?? null;
    this.confirm = null;
  }

  cancel() {
    this.start();
    this.say("info", "Input dibatalkan, mulai dari awal.");
  }

  back() {
    this.confirm = null;
    if (this.step === "done") return this.start();
    const st = this.steps();
    const i = st.indexOf(this.step);
    if (i > 0) this.step = st[i - 1];
  }

  // ---------- aksi ----------
  reuseValue(): string | null {
    const k = this.step;
    if (k === "boxLama") return this.sticky.boxLama ?? null;
    if (k === "boxA") return this.sticky.boxA ?? null;
    if (k === "boxB") return this.sticky.boxB ?? null;
    if (k === "category") return this.sticky.category ? String(this.sticky.category) : null;
    return null;
  }

  async reuse() {
    const v = this.reuseValue();
    if (v) await this.input(v, true);
  }

  async skip() {
    const k = this.step;
    if (!["boxA", "boxB", "origin", "period"].includes(k) && !(k === "name" && this.draft.nameFound === null)) {
      return this.say("err", "Langkah ini wajib diisi.");
    }
    this.say("warn", `${TITLES[k][0]} dilewati.`);
    this.next();
  }

  /** Tombol "Tidak ada": CIF -> NA, Nama -> NA, Tanggal -> "-". */
  async none() {
    const k = this.step;
    if (k === "cif") {
      this.draft.cif = "NA";
      this.draft.nameFound = false;
      this.draft.name = undefined;
      this.say("ok", "No. CIF/Customer/Rekening = NA (tidak ada)");
    } else if (k === "name") {
      if (this.draft.nameFound) return this.say("err", "Nama sudah ada di daftar CIF (otomatis).");
      this.draft.name = "NA";
      this.draft.nameManual = true;
      this.say("ok", "Nama customer = NA (tidak ada)");
    } else if (k === "date") {
      this.draft.date = undefined;
      this.draft.dateNone = true;
      this.say("ok", "Tanggal = - (tidak ada)");
    } else {
      return this.say("err", "Langkah ini tidak punya pilihan 'Tidak ada'.");
    }
    writeLog("TIDAK ADA", k, null);
    this.next();
  }

  setCopy(copy: boolean) {
    this.draft.copy = copy;
  }

  async input(raw: string, force = false) {
    const v = raw.trim();
    this.confirm = null;
    const step = this.step;
    writeLog(v, step, null);
    switch (step) {
      case "boxLama":
      case "boxA":
      case "boxB": {
        if (!v) return this.say("err", `${TITLES[step][0]} kosong.`);
        if (!this.pat[step].test(v)) this.say("warn", `Format ${TITLES[step][0]} tidak sesuai pola biasa ('${v}'), tetap dipakai.`);
        this.draft[step] = v;
        this.say("ok", `${TITLES[step][0]} = ${v}`);
        return this.next();
      }
      case "category": {
        const n = parseInt(v.replace(/^[kK]/, ""), 10);
        const c = this.cats()[n];
        if (!c) return this.say("err", `Kategori '${v}' tidak ada di REFF.`);
        this.draft.category = n;
        this.say("ok", `Kategori = ${n} (${c.kind === "individual" ? "Individual / CIF" : "Bulk"}, Label ${c.label})`);
        return this.next();
      }
      case "cif": {
        let cif = v;
        if (/^\d{9}$/.test(cif)) cif = `${cif.slice(0, 3)}-${cif.slice(3)}`;
        if (!this.cifPat.test(cif)) return this.say("err", `Format salah: '${v}'. Harus 3 digit - 6 digit (mis. 018-110973).`);
        this.draft.cif = cif;
        this.draft.name = undefined;
        this.draft.lookupName = undefined;
        this.draft.nameManual = false;
        let lk = null;
        try {
          lk = await this.xl.lookupCif(cif);
        } catch {
          lk = null;
        }
        if (lk === null) {
          this.draft.nameFound = null;
          this.draft.name = undefined;
          this.say("ok", `CIF = ${cif} (nama tidak bisa dicari otomatis, isi manual)`);
        } else if (lk.name) {
          this.draft.nameFound = true;
          this.draft.name = lk.name;
          this.draft.lookupName = lk.name;
          this.say("ok", `CIF = ${cif} · ${lk.name}${lk.inCif ? " (daftar CIF)" : " (daftar CIF B)"}`);
        } else {
          this.draft.nameFound = false;
          this.draft.name = undefined;
          this.say("warn", `CIF ${cif} TIDAK ada di daftar CIF → Label B, nama wajib diisi manual.`);
        }
        return this.next();
      }
      case "name": {
        if (!v) return this.say("err", "Nama wajib diisi (atau tekan Tidak ada).");
        const nm = this.cfg.uppercaseNames ? v.toUpperCase() : v;
        if (this.draft.nameFound && nm === this.draft.lookupName) {
          this.draft.name = nm;
          this.draft.nameManual = false;
          this.say("ok", `Nama = ${this.draft.name} (dari daftar CIF)`);
        } else {
          this.draft.name = nm;
          this.draft.nameManual = true;
          this.say("ok", `Nama = ${nm} (manual)`);
        }
        return this.next();
      }
      case "date": {
        const d = parseDate(v);
        if (!d) return this.say("err", `Tanggal tidak valid: '${v}'. Pakai ddmmyyyy (mis. 15032024).`);
        this.draft.date = d;
        this.draft.dateNone = false;
        this.say("ok", `Tanggal = ${d.text}`);
        return this.next();
      }
      case "origin":
      case "period": {
        if (!v) return this.say("err", `${TITLES[step][0]} kosong (tekan Lewati bila memang kosong).`);
        this.draft[step] = v;
        this.say("ok", `${TITLES[step][0]} = ${v}`);
        return this.next();
      }
      case "oricopy": {
        this.draft.oriCopy = /^c/i.test(v) ? "Copy" : "Original";
        this.say("ok", `Dokumen = ${this.draft.oriCopy}`);
        return this.next();
      }
      case "folder":
        return this.commit(v, force);
      default:
        return;
    }
  }

  // ---------- tulis ke Excel ----------
  /** Tulis satu baris sekaligus; rumus hanya diubah pada placeholder atau bila nama dikoreksi. */
  private async commit(folder: string, force: boolean) {
    const d = this.draft;
    const c = this.cat();
    if (!c || !d.boxLama) return this.say("err", "Data belum lengkap (Box Lama / Kategori).");
    if (!folder) return this.say("err", "No. Folder kosong.");
    if (!this.pat.folder.test(folder) && !force) {
      this.confirm = { msg: `Format No. Folder '${folder}' tidak sesuai pola 10 digit. Tetap pakai?`, step: "folder" };
      return this.say("warn", this.confirm.msg);
    }
    const xl = this.xl;
    const start = this.cfg.startRow;
    const last = await xl.lastRow();
    const vals = (await xl.colValues("C", start, last)).map(norm);
    const dup = vals.indexOf(folder);
    if (dup >= 0 && !force) {
      this.confirm = { msg: `Folder ${folder} sudah ada di baris ${start + dup}. Tetap tambahkan baris baru?`, step: "folder" };
      return this.say("warn", this.confirm.msg);
    }
    let row: number;
    if (this.targetRow !== null) {
      const idx = this.targetRow - start;
      if (idx < 0 || idx >= vals.length || vals[idx]) return this.say("err", `Baris ${this.targetRow} tidak lagi kosong. Pilih baris kosong lain.`);
      row = this.targetRow;
    } else {
      let lastFilled = -1;
      vals.forEach((value, index) => { if (value) lastFilled = index; });
      const idx = lastFilled + 1;
      if (idx >= vals.length) return this.say("err", `Semua baris sampai ${last} sudah terisi. Seret rumus ke bawah dulu, lalu scan ulang.`);
      row = start + idx;
    }

    const originals = await xl.rowFormulas(row);
    const currentFormulas = { ...originals };
    const cells: [string, string][] = [];
    const writes: CellWrite[] = [];
    const warnings: string[] = [];
    const put = (addr: string, value: string | number, text?: boolean | "force") => {
      cells.push([addr, currentFormulas[addr[0]] ?? ""]);
      writes.push({ addr, mode: "value", value, text });
      currentFormulas[addr[0]] = String(value);
    };
    const patch = (addr: string, from: string, to: string, critical = false) => {
      const old = currentFormulas[addr[0]] ?? "";
      const needle = `"${from}"`;
      const i = old.indexOf(needle);
      if (!old.startsWith("=") || i < 0) {
        const msg = `Rumus ${addr} tidak memuat "${from}" (sudah diubah / bukan template standar), tidak diubah.`;
        if (critical) throw new Error(msg);
        warnings.push(msg);
        return false;
      }
      cells.push([addr, old]);
      const updated = old.slice(0, i) + `"${to.replace(/"/g, '""')}"` + old.slice(i + needle.length);
      writes.push({ addr, mode: "formula", value: updated });
      currentFormulas[addr[0]] = updated;
      return true;
    };

    try {
      if (this.operator) put(`A${row}`, this.operator, true);
      put(`C${row}`, folder, true);
      put(`D${row}`, d.boxLama, true);
      put(`F${row}`, c.n);

      if (c.kind === "individual") {
        patch(`H${row}`, "INDIVIDUAL", d.cif ?? "NA", true);
        if (d.nameFound === true && d.nameManual && d.name) put(`I${row}`, d.name, true);
        else if (d.nameFound !== true && d.name) patch(`I${row}`, "ISI MANUAL", d.name);
        if (d.date) put(`J${row}`, d.date.serial);
        else if (d.dateNone) put(`J${row}`, "-", "force");
        if (d.oriCopy === "Copy" || d.copy) patch(`L${row}`, "Original", "Copy");
      } else {
        if (d.origin) patch(`I${row}`, "KOLOM D KOSONG", d.origin);
        if (d.period) put(`J${row}`, d.period, "force");
      }
      if (c.label === "A / B" || c.label === "B") {
        if (d.boxA && c.label === "A / B") patch(`E${row}`, "Cek Nomor Box A", d.boxA);
        if (d.boxB) patch(`E${row}`, "Cek Nomor Box B", d.boxB);
      }
      await xl.writeBatch(writes);
      await xl.recalc(row);

      const r = await xl.getRow(row);
      const label = norm(r.M);
      const box = norm(r.E);
      const lab = label.toLowerCase();
      if (lab === "label a" && !d.boxA) warnings.push("Label A: No. Box Baru A belum diisi (kolom E masih 'Cek Nomor Box A').");
      if (lab === "label b" && !d.boxB && c.label !== "C" && c.label !== "D") warnings.push("Label B: No. Box Baru B belum diisi (kolom E masih 'Cek Nomor Box B').");
      const nama = norm(r.I);
      if (c.kind === "individual" && ["ISI MANUAL", ""].includes(nama.toUpperCase())) warnings.push("Nama belum terisi di Excel (kolom I masih 'ISI MANUAL').");

      this.undoStack.push({ cells, row, folder });
      if (this.undoStack.length > 50) this.undoStack.shift();
      await xl.goto(row);

      this.sticky = {
        boxLama: d.boxLama,
        category: c.n,
        boxA: d.boxA ?? this.sticky.boxA,
        boxB: d.boxB ?? this.sticky.boxB,
      };
      this.last = { row, folder, label, box, warnings, summary: this.summary(row, folder, label, box, nama) };
      this.step = "done";
      this.targetRow = null;
      this.doneCount += 1;
      const n = this.cfg.autosaveEvery;
      if (n && this.doneCount % n === 0) this.needAutosave = true;
      this.say("ok", `Baris ${row} TERSIMPAN · folder ${folder} · ${label}${nama ? ` · ${nama}` : ""}`);
      warnings.forEach((m) => this.say("warn", m));
      this.changed();
    } catch (e) {
      // rollback: kembalikan sel & rumus ke kondisi semula
      for (const [addr, old] of [...cells].reverse()) {
        try {
          await xl.setFormula(addr, old);
        } catch {
          /* abaikan */
        }
      }
      throw e;
    }
  }

  async undoLast() {
    const a = this.undoStack.pop();
    if (!a) return this.say("warn", "Tidak ada input yang bisa dibatalkan.");
    for (const [addr, old] of [...a.cells].reverse()) await this.xl.setFormula(addr, old);
    await this.xl.recalc(a.row);
    this.doneCount = Math.max(0, this.doneCount - 1);
    this.last = null;
    this.say("info", `Dibatalkan: baris ${a.row} (folder ${a.folder}) dikosongkan.`);
    this.changed();
  }

  // ---------- tampilan ----------
  private summary(row?: number, folder?: string, label?: string, box?: string, name?: string): [string, string][] {
    const d = this.draft;
    const out: [string, string][] = [];
    const c = this.cat();
    if (row) out.push(["Baris Excel", String(row)]);
    if (d.boxLama) out.push(["Box Lama", d.boxLama]);
    if (c) out.push(["Kategori", `${c.n} · Label ${c.label}`]);
    if (d.boxA) out.push(["Box Baru A", d.boxA]);
    if (d.boxB) out.push(["Box Baru B", d.boxB]);
    if (d.cif) out.push(["CIF", d.cif]);
    if (name || d.name) out.push(["Nama", name || d.name || ""]);
    if (d.origin) out.push(["Asal Dept/Unit", d.origin]);
    if (d.date) out.push(["Tanggal", d.date.text]);
    else if (d.dateNone) out.push(["Tanggal", "- (tidak ada)"]);
    if (d.period) out.push(["Periode", d.period]);
    if (c?.kind === "individual") out.push(["Dokumen", d.oriCopy ?? (d.copy ? "Copy" : "Original (otomatis)")]);
    if (folder) out.push(["No. Folder", folder]);
    if (label) out.push(["Label", label + (box ? ` → box ${box}` : "")]);
    return out;
  }

  async view(): Promise<WizardView> {
    const step = this.step;
    const st = this.steps();
    const known = !!this.cat();
    const [title, hint] = TITLES[step];
    const c = this.cat();
    let input: WizardView["input"] = "scan";
    let mask: WizardView["mask"] = "none";
    if (step === "category") input = "category";
    else if (step === "date") (input = "date"), (mask = "date");
    else if (step === "cif") mask = "cif";
    else if (step === "name") input = "name";
    else if (step === "origin" || step === "period") input = "text";
    else if (step === "oricopy") input = "choice";
    else if (step === "done") input = "done";
    const canSkip = ["boxA", "boxB", "origin", "period"].includes(step) || (step === "name" && this.draft.nameFound === null);
    const recent = step === "boxA" ? await this.recentBoxes("A") : step === "boxB" ? await this.recentBoxes("B") : [];
    return {
      step,
      targetRow: this.targetRow,
      stepNo: Math.max(1, st.indexOf(step) + 1),
      total: known ? st.length : null,
      title,
      hint:
        step === "boxB" && c?.label === "B"
          ? "Pilih B yang pernah diinput, atau scan B baru"
          : step === "name" && this.draft.nameFound === true
            ? "Nama dari daftar CIF sudah terisi; koreksi bila perlu, lalu simpan."
          : step === "name" && this.draft.cif === "NA"
            ? "CIF tidak ada. Ketik nama manual, atau tekan Tidak ada (NA)."
            : step === "name" && this.draft.nameFound === false
              ? "CIF tidak ada di daftar CIF (Label B). Ketik nama manual, atau Tidak ada (NA)."
            : hint,
      input,
      mask,
      expect: ({ boxLama: "box", boxA: "box", boxB: "box", folder: "folder", cif: "cif", name: "name", date: "date", origin: "text", period: "text" } as Record<string, Expect>)[step] ?? "none",
      canSkip,
      canNone: step === "cif" || step === "date" || (step === "name" && !this.draft.nameFound),
      noneLabel: step === "date" ? "Tidak ada (-)" : "Tidak ada (NA)",
      canBack: step !== "boxLama",
      reuse: this.reuseValue(),
      recent,
      suggestion: step === "name" && this.draft.nameFound ? (this.draft.name ?? null) : null,
      nameRequired: step === "name" && this.draft.nameFound === false,
      ori:
        step === "folder" && c?.kind === "individual" && !this.cfg.askOriCopyCategories.includes(c.n)
          ? { auto: INDIVIDUAL.has(c.n), copy: !!this.draft.copy }
          : null,
      summary: step === "done" && this.last ? this.last.summary : this.summary(),
      needConfirm: this.confirm?.msg ?? null,
      category: c,
      last: this.last,
    };
  }
}
