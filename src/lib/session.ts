import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { loadConfig, UPLOAD_DIR, type ScanConfig } from "./config";
import { defaultCategories, norm, serialToText, type Backend, type CategoryInfo, type Cell, type CellWrite, type Level } from "./engine";
import { ExcelBusy, MacExcelBackend } from "./excel-mac";
import { WindowsExcelBackend } from "./excel-windows";
import { MemoryBackend } from "./memory";
import { pairedCount } from "./pairing";
import { Wizard } from "./wizard";

export interface Msg {
  id: number;
  t: string;
  level: Level;
  msg: string;
}

export interface TableRow {
  row: number;
  empty: boolean;
  operator: string;
  no: string;
  folder: string;
  boxLama: string;
  box: string;
  kategori: string;
  cif: string;
  nama: string;
  tanggal: string;
  oriCopy: string;
  label: string;
}

const COLUMNS = "ABCDEFGHIJKLM";
const INPUT_COLUMNS = ["A", "C", "D", "F", "J"] as const;
const FORMULA_COLUMNS = ["E", "G", "H", "I", "L", "M"] as const;

function shiftFormulaRows(formula: string, offset: number) {
  return formula.split(/("(?:[^"]|"")*")/g).map((part, index) => {
    if (index % 2) return part;
    return part.replace(/(^|[^A-Z0-9_])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Z0-9_])/gi,
      (_match, prefix: string, colAbs: string, col: string, rowAbs: string, row: string) =>
        `${prefix}${colAbs}${col}${rowAbs ? `$${row}` : Number(row) + offset}`,
    );
  }).join("");
}

function isFormulaTemplate(row: string[]) {
  const formula = (column: string) => String(row[COLUMNS.indexOf(column)] ?? "");
  const e = formula("E"), g = formula("G"), h = formula("H"), i = formula("I"), l = formula("L"), m = formula("M");
  return e.includes('"Cek Nomor Box A"') && e.includes('"Cek Nomor Box B"') &&
    g.startsWith("=") && h.includes('"INDIVIDUAL"') &&
    i.includes('"ISI MANUAL"') && i.includes('"KOLOM D KOSONG"') &&
    l.includes('"Original"') && m.startsWith("=");
}

function hasInputData(row: Record<string, Cell>) {
  return INPUT_COLUMNS.some((column) => norm(row[column]));
}

export class Session {
  cfg: ScanConfig = loadConfig();
  readonly kind: "excel-mac" | "excel-windows" | "demo";
  backend: Backend;
  wizard!: Wizard;
  cats: Record<number, CategoryInfo> = defaultCategories();
  msgs: Msg[] = [];
  mid = 0;
  filePath = "";
  origName = "";
  lastUpload = ""; // nama berkas upload terakhir (untuk dicocokkan di Excel)
  operator = "";
  dataVersion = 0;
  phoneSeen = 0;
  private cache: { v: number; rows: TableRow[] } | null = null;
  private chain: Promise<unknown> = Promise.resolve();

  constructor() {
    const want = process.env.SCAN_BACKEND;
    this.kind =
      want === "demo" || (!["mac", "windows"].includes(want ?? "") && !["darwin", "win32"].includes(process.platform))
        ? "demo"
        : want === "windows" || (want !== "mac" && process.platform === "win32")
          ? "excel-windows"
          : "excel-mac";
    this.backend =
      this.kind === "demo"
        ? new MemoryBackend()
        : this.kind === "excel-windows"
          ? new WindowsExcelBackend(this.cfg)
          : new MacExcelBackend(this.cfg);
    this.newWizard();
    if (this.kind === "demo") this.say("info", "MODE DEMO: tanpa Excel (data hanya di memori). Jalankan di Mac atau Windows untuk menulis ke Excel.");
  }

  private newWizard() {
    this.wizard = new Wizard(
      this.backend,
      this.cfg,
      () => this.cats,
      (l, m) => this.say(l, m),
      () => this.bump(),
      (l) => this.recentBoxes(l),
    );
    this.wizard.operator = this.operator;
  }

  private bump() {
    this.dataVersion += 1;
    this.cache = null;
  }

  say = (level: Level, msg: string) => {
    this.mid += 1;
    this.msgs.push({ id: this.mid, t: new Date().toTimeString().slice(0, 8), level, msg });
    if (this.msgs.length > 300) this.msgs.shift();
    console.log(`[${level.toUpperCase().padEnd(4)}] ${msg}`);
  };

  /** Antrian: hanya satu operasi Excel pada satu waktu. */
  run<T>(fn: () => Promise<T>): Promise<T> {
    const r = this.chain.then(fn);
    this.chain = r.then(
      () => undefined,
      () => undefined,
    );
    return r;
  }

  private excel(): MacExcelBackend | WindowsExcelBackend {
    if (this.backend instanceof MacExcelBackend || this.backend instanceof WindowsExcelBackend) return this.backend;
    throw new ExcelBusy("Backend Excel tidak tersedia.");
  }

  // ---------- koneksi / upload ----------
  async connect(name?: string) {
    if (this.kind === "demo") {
      (this.backend as MemoryBackend).reset(name || "demo.xlsb");
      this.origName = "demo.xlsb";
      this.afterOpen();
      this.say("ok", "Terhubung ke workbook DEMO.");
      return;
    }
    const names = await this.excel().listWorkbooks();
    if (!names.length) throw new ExcelBusy("Tidak ada workbook terbuka di Excel. Buka file .xlsb dulu atau upload lewat halaman ini.");
    const pick =
      name ||
      (this.lastUpload && names.find((n) => n === this.lastUpload)) ||
      names.find((n) => n.toLowerCase().includes(this.cfg.workbookMatch.toLowerCase())) ||
      names[0];
    await this.excel().attach(pick);
    this.filePath = (await this.excel().fullPath()) || "";
    this.origName = path.basename(this.filePath) || pick;
    await this.afterOpen();
    this.say("ok", `Terhubung ke '${pick}'.`);
  }

  private async afterOpen() {
    this.cats = await this.backend.categories();
    this.newWizard();
    this.bump();
  }

  /** Mulai dari No. 1: kosongkan baris contoh, HANYA jika itu satu-satunya baris yang terisi. */
  async startFresh() {
    const xl = this.backend;
    const start = this.cfg.startRow;
    const vals = (await xl.colValues("C", start, await xl.lastRow())).map(norm);
    const filled = vals.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
    if (!filled.length) return this.say("ok", "Template masih kosong, mulai dari No. 1.");
    if (filled.length === 1 && filled[0] === 0) {
      for (const col of "ACDFJ") {
        const addr = `${col}${start}`;
        if (!(await xl.formula(addr)).startsWith("=")) await xl.setFormula(addr, "");
      }
      this.bump();
      return this.say("ok", `Baris contoh (baris ${start}) dikosongkan, mulai dari No. 1.`);
    }
    this.say("warn", `File sudah berisi ${filled.length} baris data; TIDAK dikosongkan, dilanjutkan dari baris kosong berikutnya.`);
  }

  async receiveUpload(name: string, body: ReadableStream<Uint8Array>, fresh: boolean) {
    const ext = path.extname(name).toLowerCase();
    if (![".xlsb", ".xlsx", ".xlsm"].includes(ext)) throw new ExcelBusy("File harus .xlsb / .xlsx / .xlsm");
    const safe = path.basename(name).replace(/[^\w.\- ]/g, "_");
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
    const dest = path.join(UPLOAD_DIR, `${stamp}_${safe}`);
    await pipeline(Readable.fromWeb(body as never), fs.createWriteStream(dest));
    const size = fs.statSync(dest).size;
    if (size === 0) {
      fs.rmSync(dest, { force: true });
      throw new ExcelBusy("File kosong (0 byte) / upload tidak sampai ke server. Coba upload ulang.");
    }
    this.say("ok", `File diterima (${(size / 1e6).toFixed(1)} MB). Membuka di Excel…`);
    if (this.kind === "demo") (this.backend as MemoryBackend).reset(path.basename(dest));
    else {
      this.lastUpload = path.basename(dest);
      try {
        await this.excel().openFile(dest);
      } catch (e) {
        throw new ExcelBusy(`${(e as Error).message} File sudah tersimpan di: ${dest} — buka manual di Excel (klik dua kali), lalu tekan "Pakai file yang sudah terbuka".`);
      }
    }
    this.filePath = dest;
    this.origName = safe;
    await this.afterOpen();
    if (fresh) await this.startFresh();
    this.say("ok", `Siap! '${safe}' terbuka. Hasil scan langsung ditulis ke file ini.`);
  }

  async save() {
    this.say("info", "Menyimpan workbook…");
    await this.backend.save();
    this.say("ok", "Workbook disimpan.");
  }

  async deleteRow(row: number) {
    if (!this.backend.connected) throw new Error("Belum terhubung ke workbook Excel.");
    const start = this.cfg.startRow;
    const last = await this.backend.lastRow();
    if (!Number.isSafeInteger(row) || row < start || row > last) {
      throw new Error(`Baris harus berada di antara ${start} dan ${last}.`);
    }

    const current = await this.backend.getRow(row);
    if (!hasInputData(current)) throw new Error(`Baris ${row} kosong; tidak ada data untuk dihapus.`);
    const folder = norm(current.C);

    const formulas = await this.backend.formulaRows(start, last);
    const templateIndex = formulas.findIndex(isFormulaTemplate);
    if (templateIndex < 0) {
      throw new Error("Tidak menemukan baris template dengan rumus standar. Tidak ada data yang diubah.");
    }

    const templateRow = start + templateIndex;
    const template = formulas[templateIndex];
    const writes: CellWrite[] = INPUT_COLUMNS.map((column) => ({
      addr: `${column}${row}`,
      mode: "formula",
      value: "",
    }));
    for (const column of FORMULA_COLUMNS) {
      const formula = String(template[COLUMNS.indexOf(column)] ?? "");
      writes.push({
        addr: `${column}${row}`,
        mode: "formula",
        value: shiftFormulaRows(formula, row - templateRow),
      });
    }

    await this.backend.writeBatch(writes);
    await this.backend.recalc(row);
    this.bump();
    this.say("info", `Baris ${row}${folder ? ` (folder ${folder})` : ""} dikosongkan dan rumus dipulihkan.`);
  }

  async startWizard(target: unknown) {
    if (target === undefined) {
      if (this.wizard.targetRow !== null && this.wizard.step === "boxLama" && !Object.keys(this.wizard.draft).length) return;
      this.wizard.start();
      return;
    }
    if (typeof target !== "number" || !Number.isSafeInteger(target)) throw new Error("Nomor baris input tidak valid.");
    const last = await this.backend.lastRow();
    if (target < this.cfg.startRow || target > last) throw new Error(`Baris input harus berada di antara ${this.cfg.startRow} dan ${last}.`);
    const row = await this.backend.getRow(target);
    if (hasInputData(row)) throw new Error(`Baris ${target} sudah berisi data; pilih baris kosong.`);
    this.wizard.start(target);
  }

  // ---------- data tabel (untuk layar komputer & riwayat box) ----------
  async tableRows(forceRefresh = false): Promise<TableRow[]> {
    if (!this.backend.connected) return [];
    if (!forceRefresh && this.cache && this.cache.v === this.dataVersion) return this.cache.rows;
    const xl = this.backend;
    const start = this.cfg.startRow;
    const colC = (await xl.colValues("C", start, await xl.lastRow())).map(norm);
    let lastFilled = -1;
    colC.forEach((v, i) => {
      if (v) lastFilled = i;
    });
    const rows: TableRow[] = [];
    const displayLast = Math.min(lastFilled + 1, colC.length - 1);
    if (displayLast >= 0) {
      const data = await xl.readRows(start, start + displayLast);
      data.forEach((r, i) => {
        const values = Object.fromEntries([...COLUMNS].map((column, index) => [column, r[index] ?? null])) as Record<string, Cell>;
        const empty = !hasInputData(values);
        const cell = (column: string) => norm(values[column]);
        rows.push({
          row: start + i,
          empty,
          operator: empty ? "" : cell("A"),
          no: cell("B"),
          folder: empty ? "" : cell("C"),
          boxLama: empty ? "" : cell("D"),
          box: empty ? "" : cell("E"),
          kategori: empty ? "" : cell("F"),
          cif: empty ? "" : cell("H"),
          nama: empty ? "" : cell("I"),
          tanggal: empty ? "" : typeof values.J === "number" && values.J >= 20000 ? serialToText(values.J) : cell("J"),
          oriCopy: empty ? "" : cell("L"),
          label: empty ? "" : cell("M"),
        });
      });
    }
    this.cache = { v: this.dataVersion, rows };
    return rows;
  }

  /** Box A / B yang pernah diinput (terbaru dulu), diambil dari kolom E yang berisi nomor box asli. */
  async recentBoxes(l: "A" | "B"): Promise<string[]> {
    const out: string[] = [];
    const add = (v?: string) => v && !out.includes(v) && out.push(v);
    add(this.wizard?.sticky[l === "A" ? "boxA" : "boxB"]);
    try {
      for (const r of (await this.tableRows()).slice().reverse()) {
        if (r.label.toLowerCase() !== `label ${l.toLowerCase()}`) continue;
        if (!r.box || /^(cek nomor|belum terlabel)/i.test(r.box)) continue;
        add(r.box);
        if (out.length >= 6) break;
      }
    } catch {
      /* riwayat hanya bantuan */
    }
    return out.slice(0, 6);
  }

  async diagnose() {
    try {
      return await this.backend.diagnose();
    } catch (e) {
      return [{ status: "fail" as const, label: "Diagnosa", detail: (e as Error).message }];
    }
  }

  // ---------- state ----------
  async state(since = 0) {
    const w = this.wizard;
    return {
      connected: this.backend.connected,
      workbook: this.backend.name,
      file: this.origName,
      mode: this.kind,
      done: w.doneCount,
      operator: this.operator,
      dataVersion: this.dataVersion,
      phoneOnline: Date.now() - this.phoneSeen < 15000,
      paired: pairedCount(),
      patterns: this.cfg.patterns,
      cats: Object.values(this.cats),
      wizard: await w.view(),
      msgs: this.msgs.filter((m) => m.id > since),
      lastId: this.mid,
    };
  }

  /** Jalankan aksi; kembalikan state terbaru. */
  act(action: string, body: Record<string, unknown>) {
    const since = Number(body.since ?? 0);
    return this.run(async () => {
      try {
        if (action === "state") {
          if (body.client === "phone") this.phoneSeen = Date.now();
          return this.state(since);
        }
        if (action === "connect") await this.connect(body.name as string | undefined);
        else if (!this.backend.connected) throw new ExcelBusy("Belum ada file Excel. Upload file .xlsb di komputer dulu.");
        else {
          const w = this.wizard;
          if (body.client === "phone") this.phoneSeen = Date.now();
          switch (action) {
            case "operator":
              this.operator = String(body.text ?? "").trim();
              w.operator = this.operator;
              break;
            case "wiz_start":
              await this.startWizard(body.row);
              break;
            case "wiz_input":
              await w.input(String(body.value ?? ""), !!body.force);
              break;
            case "wiz_reuse":
              await w.reuse();
              break;
            case "wiz_skip":
              await w.skip();
              break;
            case "wiz_none":
              await w.none();
              break;
            case "wiz_back":
              w.back();
              break;
            case "wiz_cancel":
              w.cancel();
              break;
            case "wiz_copy":
              w.setCopy(!!body.copy);
              break;
            case "undo":
              await w.undoLast();
              break;
            case "save":
              await this.save();
              break;
          }
          if (w.needAutosave) {
            w.needAutosave = false;
            await this.save();
          }
        }
      } catch (e) {
        this.say("err", e instanceof ExcelBusy ? e.message : `Error: ${(e as Error).message}`);
      }
      return this.state(since);
    });
  }
}

const g = globalThis as unknown as { __scanSession?: Session };
/** Singleton (tahan hot-reload dev server). */
export function getSession(): Session {
  const session = (g.__scanSession ??= new Session());
  const backendPrototype =
    session.kind === "demo" ? MemoryBackend.prototype :
      session.kind === "excel-windows" ? WindowsExcelBackend.prototype : MacExcelBackend.prototype;
  if (Object.getPrototypeOf(session.backend) !== backendPrototype) Object.setPrototypeOf(session.backend, backendPrototype);
  if (Object.getPrototypeOf(session.wizard) !== Wizard.prototype) Object.setPrototypeOf(session.wizard, Wizard.prototype);
  if (Object.getPrototypeOf(session) !== Session.prototype) Object.setPrototypeOf(session, Session.prototype);
  return session;
}
