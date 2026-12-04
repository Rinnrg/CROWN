/** Backend Excel for Mac lewat AppleScript (osascript). Menulis langsung ke workbook yang terbuka. */
import { execFile } from "node:child_process";
import path from "node:path";
import type { Backend, Cell, CategoryInfo, CellWrite, CifLookup, Check, TextMode } from "./engine";
import { defaultCategories, parseCategories } from "./engine";
import type { ScanConfig } from "./config";

const SEP = String.fromCharCode(30); // pemisah sel
const RSEP = String.fromCharCode(29); // pemisah baris

export class ExcelBusy extends Error {}

// Semua skrip memakai bentuk AppleScript yang paling konservatif untuk Excel:
//  - pemisah ASCII character di LUAR blok `tell Excel`
//  - satu perintah `value of range` untuk membaca (hasil diurai di luar tell)
//  - baris pertama "-- as:<nama>" dipakai untuk menamai skrip pada pesan error
const AS_ENC = String.raw`
on enc(v)
	try
		set cl to class of v
		if cl is integer or cl is real then return "n" & (v as text)
		if cl is date then return "d" & ((year of v) as text) & "-" & ((month of v as integer) as text) & "-" & ((day of v) as text)
		return "s" & (v as text)
	on error
		return "s"
	end try
end enc
`;

const AS_RANGE =
  "-- as:range" +
  AS_ENC +
  String.raw`
on run argv
	set bookName to item 1 of argv
	set sheetName to item 2 of argv
	set cellAddr to item 3 of argv
	set sepC to ASCII character 30
	set sepR to ASCII character 29
	tell application "Microsoft Excel"
		set theVals to value of range cellAddr of worksheet sheetName of workbook bookName
	end tell
	if class of theVals is not list then set theVals to {{theVals}}
	set out to ""
	repeat with rw in theVals
		repeat with v in (contents of rw)
			set out to out & enc(contents of v) & sepC
		end repeat
		set out to out & sepR
	end repeat
	return out
end run
`;

const AS_FORMULAS =
  "-- as:formulas" +
  AS_ENC +
  String.raw`
on run argv
	set bookName to item 1 of argv
	set sheetName to item 2 of argv
	set cellAddr to item 3 of argv
	set sepC to ASCII character 30
	set sepR to ASCII character 29
	tell application "Microsoft Excel"
		set theVals to formula of range cellAddr of worksheet sheetName of workbook bookName
	end tell
	if class of theVals is not list then set theVals to {{theVals}}
	set out to ""
	repeat with rw in theVals
		repeat with v in (contents of rw)
			set out to out & enc(contents of v) & sepC
		end repeat
		set out to out & sepR
	end repeat
	return out
end run
`;

const AS_EVAL = String.raw`-- as:evaluate
on run argv
	set bookName to item 1 of argv
	set sheetName to item 2 of argv
	set theExpr to item 3 of argv
	tell application "Microsoft Excel"
		set theBook to workbook bookName
		set theSheet to worksheet sheetName of theBook
		set r to evaluate name theExpr
	end tell
	return r as text
end run
`;

const AS_SEPARATOR = String.raw`-- as:separator
tell application "Microsoft Excel" to get international data type list separator`;

const AS_FORMULA = String.raw`-- as:formula
on run argv
	set bookName to item 1 of argv
	set sheetName to item 2 of argv
	set cellAddr to item 3 of argv
	tell application "Microsoft Excel"
		set theFormula to formula of range cellAddr of worksheet sheetName of workbook bookName
	end tell
	return theFormula as text
end run
`;

const AS_SET = String.raw`-- as:set
on run argv
	set bookName to item 1 of argv
	set sheetName to item 2 of argv
	set cellAddr to item 3 of argv
	set setMode to item 4 of argv
	set newVal to item 5 of argv
	set txtFlag to item 6 of argv
	tell application "Microsoft Excel"
		set theRange to range cellAddr of worksheet sheetName of workbook bookName
		if setMode is "text" then
			if txtFlag is not "0" then
				if (number format of theRange) is not "@" then set newVal to "'" & newVal
			end if
			set value of theRange to newVal
		else if setMode is "int" then
			set value of theRange to (newVal as integer)
		else if setMode is "formula" then
			set formula of theRange to newVal
		end if
	end tell
	return "ok"
end run
`;

const AS_BATCH = String.raw`-- as:batch
on run argv
	set bookName to item 1 of argv
	set sheetName to item 2 of argv
	tell application "Microsoft Excel"
		repeat with i from 3 to (count of argv) by 4
			set cellAddr to item i of argv
			set setMode to item (i + 1) of argv
			set newVal to item (i + 2) of argv
			set txtFlag to item (i + 3) of argv
			set theRange to range cellAddr of worksheet sheetName of workbook bookName
			if setMode is "text" then
				if txtFlag is not "0" then
					if (number format of theRange) is not "@" then set newVal to "'" & newVal
				end if
				set value of theRange to newVal
			else if setMode is "int" then
				set value of theRange to (newVal as integer)
			else if setMode is "formula" then
				set formula of theRange to newVal
			end if
		end repeat
	end tell
	return "ok"
end run
`;

const AS_SELECT = String.raw`-- as:select
on run argv
	set bookName to item 1 of argv
	set sheetName to item 2 of argv
	set cellAddr to item 3 of argv
	try
		tell application "Microsoft Excel"
			select range cellAddr of worksheet sheetName of workbook bookName
		end tell
	end try
	return "ok"
end run
`;

const AS_LIST = String.raw`-- as:list
on run argv
	set sepC to ASCII character 30
	tell application "Microsoft Excel"
		set bookNames to name of every workbook
	end tell
	if class of bookNames is not list then set bookNames to {bookNames}
	set out to ""
	repeat with bk in bookNames
		set out to out & (bk as text) & sepC
	end repeat
	return out
end run
`;

const AS_RUNNING = `-- as:running
return (application "Microsoft Excel" is running) as text`;

const AS_OPEN = String.raw`-- as:open
on run argv
	set fileRef to POSIX file (item 1 of argv)
	tell application "Microsoft Excel"
		activate
		open fileRef
	end tell
	return "ok"
end run
`;

const AS_PATH = String.raw`-- as:path
on run argv
	set bookName to item 1 of argv
	tell application "Microsoft Excel"
		set fullName to full name of workbook bookName
	end tell
	try
		return POSIX path of (fullName as alias)
	on error
		return fullName
	end try
end run
`;

const AS_SAVE = String.raw`-- as:save
on run argv
	set bookName to item 1 of argv
	tell application "Microsoft Excel"
		save workbook bookName
	end tell
	return "ok"
end run
`;

const AS_NEWWB = String.raw`-- as:newworkbook
tell application "Microsoft Excel"
	set w to make new workbook
	return name of w
end tell
`;

const AS_CLOSE_NOSAVE = String.raw`-- as:close
on run argv
	set bookName to item 1 of argv
	tell application "Microsoft Excel"
		close workbook bookName saving no
	end tell
	return "ok"
end run
`;

function dec(tok: string | undefined): Cell {
  if (!tok) return null;
  const t = tok[0];
  const v = tok.slice(1);
  if (t === "n") {
    const n = Number(v.replace(",", "."));
    return Number.isNaN(n) ? v : n;
  }
  if (t === "d") {
    const [y, m, d] = v.split("-").map(Number);
    if (y && m && d) return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
    return v;
  }
  return v === "" ? null : v;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class MacExcelBackend implements Backend {
  wbName = "";
  sheet: string;
  constructor(private cfg: ScanConfig) {
    this.sheet = cfg.sheetName;
  }
  get name() {
    return this.wbName;
  }
  get connected() {
    return !!this.wbName;
  }

  /**
   * Jalankan AppleScript. Error "sibuk/timeout" diulang; error perintah/parameter (-50, -1728, ...)
   * langsung dilaporkan lengkap dengan nama skrip, tanpa disamarkan sebagai "Excel tidak merespons".
   */
  async osa(script: string, args: (string | number)[] = [], timeoutMs = 60000, tries = 4): Promise<string> {
    const label = script.match(/--\s*as:(\w+)/)?.[1] ?? "inline";
    let last = "";
    for (let i = 0; i < tries; i++) {
      try {
        return await new Promise<string>((resolve, reject) =>
          execFile("osascript", ["-e", script, ...args.map(String)], { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
            err ? reject(new Error(stderr || err.message)) : resolve(stdout.replace(/\n$/, "")),
          ),
        );
      } catch (e) {
        last = (e as Error).message.trim();
        if (last.includes("-1743") || /not allowed|tidak diizinkan/i.test(last)) {
          throw new ExcelBusy(
            "macOS belum mengizinkan kontrol Excel. Buka System Settings > Privacy & Security > Automation, lalu izinkan Terminal (atau aplikasi yang menjalankan npm) mengontrol Microsoft Excel.",
          );
        }
        // kesalahan perintah/parameter: mengulang tidak akan membantu
        if (/\(-(50|1700|1701|1728|1708|2740|2741|2753|10006|10010)\)/.test(last)) {
          throw new ExcelBusy(`Excel menolak perintah '${label}': ${last.slice(0, 220)}`);
        }
        await sleep(600);
      }
    }
    throw new ExcelBusy(`Excel tidak menyelesaikan perintah '${label}' (sedang edit sel / dialog terbuka?). Tekan Esc di Excel lalu ulangi. [${last.slice(0, 160)}]`);
  }

  private a(...extra: (string | number)[]) {
    return [this.wbName, this.sheet, ...extra];
  }

  // ---- koneksi ----
  async listWorkbooks(): Promise<string[]> {
    if ((await this.osa(AS_RUNNING)) !== "true") return [];
    return (await this.osa(AS_LIST)).split(SEP).filter(Boolean);
  }
  async attach(name: string) {
    this.wbName = name;
    await this.lastRow(); // uji: gagal bila sheet tidak ada
  }
  async openFile(file: string) {
    const name = path.basename(file);
    if ((await this.listWorkbooks()).includes(name)) {
      throw new ExcelBusy(`'${name}' sudah terbuka di Excel. Tutup dulu atau pakai tombol "Pakai yang sudah terbuka".`);
    }
    await this.osa(AS_OPEN, [path.resolve(file)], 600000);
    const maxWait = Number(process.env.EXCEL_OPEN_WAIT_MS ?? 120000);
    for (let waited = 0; waited < maxWait; waited += 500) {
      if ((await this.listWorkbooks()).includes(name)) {
        this.wbName = name;
        await this.lastRow();
        return;
      }
      await sleep(500);
    }
    throw new ExcelBusy("Excel belum selesai membuka file. Cek apakah ada dialog di layar Mac (mis. izin akses file).");
  }
  async fullPath(): Promise<string> {
    try {
      return await this.osa(AS_PATH, [this.wbName]);
    } catch {
      return "";
    }
  }
  async readRange(sheet: string, addr: string): Promise<Cell[][]> {
    const out = await this.osa(AS_RANGE, [this.wbName, sheet, addr]);
    return out
      .split(RSEP)
      .filter((r) => r.length)
      .map((r) => r.split(SEP).slice(0, -1).map(dec));
  }

  async categories(): Promise<Record<number, CategoryInfo>> {
    try {
      return parseCategories(await this.readRange("REFF", "A2:E44"));
    } catch {
      return defaultCategories(); // REFF tidak terbaca -> aturan cadangan
    }
  }

  /** Cari CIF dengan rumus Excel yang sama seperti kolom I/M (VLOOKUP ke CIF & CIF B). */
  async lookupCif(cif: string): Promise<CifLookup | null> {
    if (!/^\d{3}-\d{6}$/.test(cif)) return null;
    try {
      const separator = await this.osa(AS_SEPARATOR);
      if (separator !== "," && separator !== ";") return null;
      const book = this.wbName.replace(/'/g, "''");
      const q = `"${cif}"`;
      const cifRange = `'[${book}]CIF'!$A:$A`;
      const cifLookup = `'[${book}]CIF'!$A:$B`;
      const cifBLookup = `'[${book}]CIF B'!$A:$B`;
      const expression =
        `IF(ISNUMBER(MATCH(${q}${separator}${cifRange}${separator}0))${separator}"1"${separator}"0")&"|"&` +
        `IFERROR(VLOOKUP(${q}${separator}${cifLookup}${separator}2${separator}FALSE())${separator}` +
        `IFERROR(VLOOKUP(${q}${separator}${cifBLookup}${separator}2${separator}FALSE())${separator}""))`;
      const out = await this.osa(AS_EVAL, [this.wbName, this.sheet, expression]);
      if (!out.includes("|")) return null;
      const i = out.indexOf("|");
      const name = out.slice(i + 1).trim();
      return { inCif: out.slice(0, i) === "1", name: name || null };
    } catch {
      return null;
    }
  }

  // ---- Backend ----
  async lastRow() {
    const vals = await this.colValues("B", 1, 1500);
    let last = 0;
    vals.forEach((v, i) => {
      if (v !== null && v !== "") last = i + 1;
    });
    return last;
  }
  async colValues(col: string, r1: number, r2: number) {
    return (await this.readRange(this.sheet, `${col}${r1}:${col}${r2}`)).map((r) => r[0] ?? null);
  }
  async readRows(r1: number, r2: number): Promise<Cell[][]> {
    return this.readRange(this.sheet, `A${r1}:M${r2}`);
  }
  async getRow(row: number) {
    const r = (await this.readRange(this.sheet, `A${row}:M${row}`))[0] ?? [];
    return Object.fromEntries("ABCDEFGHIJKLM".split("").map((c, i) => [c, r[i] ?? null])) as Record<string, Cell>;
  }
  async rowFormulas(row: number) {
    const out = await this.osa(AS_FORMULAS, this.a(`A${row}:M${row}`));
    const vals = (out.split(RSEP).find(Boolean) ?? "").split(SEP).slice(0, -1).map(dec);
    return Object.fromEntries("ABCDEFGHIJKLM".split("").map((c, i) => [c, String(vals[i] ?? "")]));
  }
  async formulaRows(r1: number, r2: number) {
    const out = await this.osa(AS_FORMULAS, this.a(`A${r1}:M${r2}`));
    return out.split(RSEP).filter(Boolean).map((line) =>
      line.split(SEP).slice(0, -1).map((value) => String(dec(value) ?? "")),
    );
  }
  async formula(addr: string) {
    return this.osa(AS_FORMULA, this.a(addr));
  }
  async setFormula(addr: string, f: string) {
    await this.osa(AS_SET, this.a(addr, "formula", f, "0"));
  }
  async set(addr: string, value: string | number, text?: TextMode) {
    if (typeof value === "number") {
      await this.osa(AS_SET, this.a(addr, "int", Math.trunc(value), "0"));
      return;
    }
    const flag = text === "force" || (text && /^[\d.]+$/.test(value)) ? "1" : "0";
    await this.osa(AS_SET, this.a(addr, "text", value, flag));
  }
  async writeBatch(writes: CellWrite[]) {
    if (!writes.length) return;
    const args: (string | number)[] = [this.wbName, this.sheet];
    for (const write of writes) {
      if (write.mode === "formula") {
        args.push(write.addr, "formula", String(write.value), "0");
      } else if (typeof write.value === "number") {
        args.push(write.addr, "int", Math.trunc(write.value), "0");
      } else {
        const flag = write.text === "force" || (write.text && /^[\d.]+$/.test(write.value)) ? "1" : "0";
        args.push(write.addr, "text", write.value, flag);
      }
    }
    await this.osa(AS_BATCH, args);
  }
  async recalc(_row: number) {
    /* kalkulasi Excel otomatis; pastikan Formulas > Calculation Options = Automatic */
  }
  async goto(row: number) {
    if (!this.cfg.followRowInExcel) return;
    try {
      await this.osa(AS_SELECT, this.a(`C${row}`), 10000);
    } catch {
      /* hanya kosmetik */
    }
  }
  async save() {
    await this.osa(AS_SAVE, [this.wbName], 300000);
  }

  /** Periksa tiap tahap koneksi; berhenti di tahap pertama yang gagal total. */
  async diagnose(): Promise<Check[]> {
    const out: Check[] = [];
    const add = (status: Check["status"], label: string, detail = "", fix?: string) => out.push({ status, label, detail, fix });
    const msg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 160);

    let running = false;
    try {
      running = (await this.osa(AS_RUNNING, [], 15000, 1)) === "true";
    } catch (e) {
      add("fail", "Menjalankan AppleScript (osascript)", msg(e), "Pastikan ini berjalan di macOS dan Terminal punya izin.");
      return out;
    }
    if (!running) {
      add("fail", "Microsoft Excel terbuka", "Excel belum berjalan.", "Buka aplikasi Microsoft Excel (desktop), lalu tekan Cek lagi.");
      return out;
    }
    add("ok", "Microsoft Excel terbuka");

    try {
      const v = await this.osa('tell application "Microsoft Excel" to return version', [], 25000, 1);
      add("ok", "Izin kontrol Excel (Automation)", `Excel ${v}`);
    } catch (e) {
      add("fail", "Izin kontrol Excel (Automation)", msg(e), "Klik Izinkan pada dialog macOS. Atau: System Settings > Privacy & Security > Automation > aktifkan Microsoft Excel untuk Terminal (aplikasi tempat npm run dev dijalankan).");
      return out;
    }

    let names: string[] = [];
    try {
      names = await this.listWorkbooks();
    } catch (e) {
      add("fail", "Daftar workbook di Excel", msg(e));
      return out;
    }
    if (!names.length) {
      add("fail", "Workbook terbuka di Excel", "Tidak ada workbook yang terbuka.", "Upload file lewat web, atau buka file .xlsb di Excel lalu pilih 'Pakai file yang sudah terbuka'.");
      return out;
    }
    if (!this.wbName) {
      add("warn", "Terhubung ke workbook", `Excel membuka: ${names.join(", ")}`, "Upload file lewat web, atau tekan 'Pakai file yang sudah terbuka'.");
      return out;
    }
    if (!names.includes(this.wbName)) {
      add("fail", "Workbook terhubung masih terbuka", `'${this.wbName}' tidak ditemukan (Excel membuka: ${names.join(", ")}).`, "Upload ulang file atau tekan 'Pakai file yang sudah terbuka'.");
      return out;
    }
    add("ok", "Workbook terhubung", this.wbName);

    try {
      const last = await this.lastRow();
      if (last >= this.cfg.startRow) add("ok", `Sheet '${this.sheet}' terbaca`, `nomor urut terakhir di baris ${last}`);
      else add("warn", `Sheet '${this.sheet}' terbaca`, "kolom B (nomor urut) kosong", "Pastikan ini file master yang benar.");
    } catch (e) {
      add("fail", `Sheet '${this.sheet}' terbaca`, msg(e), `Pastikan ada sheet bernama '${this.sheet}' di file ini.`);
      return out;
    }

    try {
      const rows = (await this.readRange("REFF", "A2:E44")).filter((r) => Number(r[0]) > 0);
      add(rows.length === 43 ? "ok" : "warn", "Sheet REFF (43 kategori)", `${rows.length} kategori terbaca`, rows.length === 43 ? undefined : "Aturan cadangan dipakai untuk kategori yang tidak terbaca.");
    } catch (e) {
      add("warn", "Sheet REFF", msg(e), "Aturan cadangan dipakai (hasil tetap sesuai rumus Excel).");
    }

    try {
      const vals = (await this.colValues("C", this.cfg.startRow, await this.lastRow())).map((v) => (v === null ? "" : String(v).trim()));
      const free = vals.filter((v) => !v).length;
      add(free > 0 ? "ok" : "warn", "Baris kosong untuk input", `${free} baris tersedia`, free > 0 ? undefined : "Seret rumus ke bawah dulu agar ada baris baru.");
    } catch {
      /* tidak kritis */
    }

    try {
      const c = (await this.osa('tell application "Microsoft Excel" to return (calculation as text)', [], 15000, 1)).toLowerCase();
      add(c.includes("automatic") && !c.includes("semi") ? "ok" : "warn", "Perhitungan rumus otomatis", c, "Excel > Formulas > Calculation Options > Automatic.");
    } catch {
      add("warn", "Perhitungan rumus otomatis", "tidak bisa dicek", "Pastikan Formulas > Calculation Options = Automatic.");
    }

    try {
      const lk = await this.lookupCif("000-000000");
      add(lk ? "ok" : "warn", "Pencarian nama dari daftar CIF", lk ? "berfungsi" : "tidak tersedia", lk ? undefined : "Nama customer akan diisi manual (hasil di Excel tetap benar).");
    } catch {
      add("warn", "Pencarian nama dari daftar CIF", "tidak tersedia", "Nama customer akan diisi manual.");
    }
    return out;
  }

  // ---- self-test pada workbook kosong sementara ----
  async selfTest(): Promise<boolean> {
    const name = await this.osa(AS_NEWWB);
    const t = new MacExcelBackend(this.cfg);
    t.wbName = name;
    t.sheet = "Sheet1";
    let ok = true;
    const check = (label: string, cond: boolean, got?: unknown) => {
      ok &&= cond;
      console.log(`  ${cond ? "OK    " : "GAGAL "} ${label}${cond ? "" : " -> " + JSON.stringify(got)}`);
    };
    try {
      console.log(`Workbook uji: ${name}`);
      await t.set("A1", "0012", true);
      check("angka berawalan 0 tetap TEKS di sel General", (await t.getRow(1)).A === "0012", (await t.getRow(1)).A);
      await t.set("A2", "018-110973", "force");
      check("CIF 018-110973 tersimpan sebagai teks", (await t.getRow(2)).A === "018-110973");
      await t.set("A3", "2024", "force");
      check("periode '2024' tetap teks", (await t.getRow(3)).A === "2024", (await t.getRow(3)).A);
      await t.set("A4", 11);
      check("angka bulat (kategori)", (await t.getRow(4)).A === 11);
      await t.setFormula("A5", "=A4*2");
      const r5 = await t.getRow(5);
      check("rumus dibaca & dihitung", (await t.formula("A5")) === "=A4*2" && r5.A === 22, r5.A);
      await t.setFormula("A5", "");
      check("hapus isi sel (undo)", (await t.getRow(5)).A === null || (await t.getRow(5)).A === "");
      await t.set("A6", 45366);
      await this.osa(`tell application "Microsoft Excel" to set number format of range "A6" of worksheet "Sheet1" of workbook "${name}" to "m/d/yyyy"`);
      const v = (await t.getRow(6)).A;
      check("tanggal terbaca balik sebagai serial 45366", v === 45366, v);
      const rows = await t.readRows(1, 4);
      check("baca banyak baris (A1:M4)", rows.length === 4 && rows[0][0] === "0012" && rows[3][0] === 11, rows);
      const ev = await this.osa(AS_EVAL, [name, "Sheet1", "A4*3"]);
      check("evaluate rumus (dipakai pencarian CIF)", ev === "33", ev);
      const col = await t.colValues("A", 1, 4);
      check("baca kolom sekaligus", col[0] === "0012" && col[3] === 11, col);
    } finally {
      try {
        await this.osa(AS_CLOSE_NOSAVE, [name]);
      } catch {
        /* abaikan */
      }
    }
    console.log(ok ? "\nHASIL: SEMUA OK - siap dipakai" : "\nHASIL: ADA YANG GAGAL - kirim output ini ke saya");
    return ok;
  }
}
