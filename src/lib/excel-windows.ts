/** Backend Excel untuk Windows melalui PowerShell dan COM Automation. */
import { execFile } from "node:child_process";
import path from "node:path";
import type { Backend, Cell, CategoryInfo, CellWrite, CifLookup, Check, TextMode } from "./engine";
import { defaultCategories, parseCategories } from "./engine";
import type { ScanConfig } from "./config";
import { ExcelBusy } from "./excel-mac";

type Operation =
  | "running"
  | "version"
  | "list"
  | "open"
  | "path"
  | "range"
  | "formulas"
  | "evaluate"
  | "formula"
  | "batch"
  | "select"
  | "save"
  | "calculation";

const COLUMNS = "ABCDEFGHIJKLM";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class WindowsExcelBackend implements Backend {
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

  private async call<T>(operation: Operation, payload: Record<string, unknown> = {}, timeout = 60000): Promise<T> {
    const script = path.join(process.cwd(), "scripts", "excel-windows.ps1");
    const args = [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-STA",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      script,
      operation,
      JSON.stringify({ ...payload, workbook: this.wbName, sheet: this.sheet }),
    ];

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const stdout = await new Promise<string>((resolve, reject) =>
          execFile("powershell.exe", args, { timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (error, output, stderr) =>
            error ? reject(new Error(stderr.trim() || error.message)) : resolve(output.trim()),
          ),
        );
        return JSON.parse(stdout) as T;
      } catch (error) {
        const message = (error as Error).message;
        if (/ENOENT|not recognized as an internal or external command/i.test(message)) {
          throw new ExcelBusy("PowerShell tidak ditemukan. Jalankan aplikasi ini di Windows dengan PowerShell bawaan.");
        }
        if (attempt < 2 && /0x80010001|application is busy|call was rejected/i.test(message)) {
          await sleep(500);
          continue;
        }
        throw new ExcelBusy(`Excel Windows (${operation}): ${message.slice(0, 240)}`);
      }
    }
    throw new ExcelBusy(`Excel Windows (${operation}) gagal setelah dicoba ulang.`);
  }

  async listWorkbooks(): Promise<string[]> {
    if (!(await this.call<boolean>("running"))) return [];
    return this.call<string[]>("list");
  }

  async attach(name: string) {
    this.wbName = name;
    await this.lastRow();
  }

  async openFile(file: string) {
    const name = path.basename(file);
    if ((await this.listWorkbooks()).includes(name)) {
      throw new ExcelBusy(`'${name}' sudah terbuka di Excel. Tutup dulu atau pakai tombol "Pakai yang sudah terbuka".`);
    }
    await this.call("open", { path: path.resolve(file) }, 600000);
    this.wbName = name;
    await this.lastRow();
  }

  async fullPath(): Promise<string> {
    try {
      return await this.call<string>("path");
    } catch {
      return "";
    }
  }

  async readRange(sheet: string, address: string): Promise<Cell[][]> {
    const rows = await this.call<unknown>("range", { sheet, address });
    if (!Array.isArray(rows)) throw new ExcelBusy(`Excel mengembalikan data range yang tidak valid: ${address}`);
    return rows.map((row) => {
      const values = Array.isArray(row) ? row : [row];
      return values.map((value) => (typeof value === "string" || typeof value === "number" ? value : null));
    });
  }

  async categories(): Promise<Record<number, CategoryInfo>> {
    try {
      return parseCategories(await this.readRange("REFF", "A2:E44"));
    } catch {
      return defaultCategories();
    }
  }

  async lookupCif(cif: string): Promise<CifLookup | null> {
    if (!/^\d{3}-\d{6}$/.test(cif)) return null;
    const q = `"${cif}"`;
    const expression =
      `IF(ISNUMBER(MATCH(${q},CIF!$A:$A,0)),"1","0")&"|"&` +
      `IFERROR(VLOOKUP(${q},CIF!$A:$B,2,FALSE()),IFERROR(VLOOKUP(${q},'CIF B'!$A:$B,2,FALSE()),""))`;
    try {
      const output = await this.call<string>("evaluate", { expression });
      if (!output.includes("|")) return null;
      const separator = output.indexOf("|");
      const name = output.slice(separator + 1).trim();
      return { inCif: output.slice(0, separator) === "1", name: name || null };
    } catch {
      return null;
    }
  }

  async lastRow() {
    const values = await this.colValues("B", 1, 1500);
    let last = 0;
    values.forEach((value, index) => {
      if (value !== null && value !== "") last = index + 1;
    });
    return last;
  }

  async colValues(col: string, r1: number, r2: number) {
    return (await this.readRange(this.sheet, `${col}${r1}:${col}${r2}`)).map((row) => row[0] ?? null);
  }

  async readRows(r1: number, r2: number) {
    return this.readRange(this.sheet, `A${r1}:M${r2}`);
  }

  async getRow(row: number) {
    const values = (await this.readRange(this.sheet, `A${row}:M${row}`))[0] ?? [];
    return Object.fromEntries([...COLUMNS].map((column, index) => [column, values[index] ?? null])) as Record<string, Cell>;
  }

  async rowFormulas(row: number) {
    const values = await this.call<unknown>("formulas", { address: `A${row}:M${row}` });
    const first = Array.isArray(values) && Array.isArray(values[0]) ? values[0] : [];
    return Object.fromEntries([...COLUMNS].map((column, index) => [column, String(first[index] ?? "")]));
  }

  async formulaRows(r1: number, r2: number) {
    const values = await this.call<unknown>("formulas", { address: `A${r1}:M${r2}` });
    const rows = Array.isArray(values) && Array.isArray(values[0]) ? values : Array.isArray(values) ? [values] : [];
    return rows.map((row) => Array.isArray(row) ? row.map((value) => String(value ?? "")) : []);
  }

  async formula(address: string) {
    return this.call<string>("formula", { address });
  }

  async setFormula(address: string, formula: string) {
    await this.writeBatch([{ addr: address, mode: "formula", value: formula }]);
  }

  async set(address: string, value: string | number, text?: TextMode) {
    await this.writeBatch([{ addr: address, mode: "value", value, text }]);
  }

  async writeBatch(writes: CellWrite[]) {
    if (writes.length) await this.call("batch", { writes });
  }

  async recalc(_row: number) {
    /* Excel calculates formulas automatically when its calculation mode is Automatic. */
  }

  async goto(row: number) {
    if (!this.cfg.followRowInExcel) return;
    try {
      await this.call("select", { address: `C${row}` }, 15000);
    } catch {
      /* Navigating to the current row is cosmetic. */
    }
  }

  async save() {
    await this.call("save", {}, 300000);
  }

  async diagnose(): Promise<Check[]> {
    const checks: Check[] = [];
    const add = (status: Check["status"], label: string, detail = "", fix?: string) =>
      checks.push({ status, label, detail, fix });

    let running = false;
    try {
      running = await this.call<boolean>("running", {}, 15000);
    } catch (error) {
      add("fail", "PowerShell / Excel COM", (error as Error).message, "Jalankan server di Windows dengan Microsoft Excel desktop terpasang.");
      return checks;
    }
    if (!running) {
      add("fail", "Microsoft Excel terbuka", "Excel belum berjalan.", "Buka Microsoft Excel desktop, lalu tekan Cek lagi.");
      return checks;
    }
    add("ok", "Microsoft Excel terbuka");

    try {
      add("ok", "Excel COM Automation", `Excel ${await this.call<string>("version")}`);
    } catch (error) {
      add("fail", "Excel COM Automation", (error as Error).message, "Jalankan server dari akun Windows yang sama dengan Excel.");
      return checks;
    }

    const names = await this.listWorkbooks();
    if (!names.length) {
      add("fail", "Workbook terbuka di Excel", "Tidak ada workbook yang terbuka.", "Buka file .xlsb atau upload file melalui web.");
      return checks;
    }
    if (!this.wbName || !names.includes(this.wbName)) {
      add("warn", "Workbook terhubung", `Excel membuka: ${names.join(", ")}`, "Upload file atau tekan 'Pakai file yang sudah terbuka'.");
      return checks;
    }
    add("ok", "Workbook terhubung", this.wbName);

    try {
      const last = await this.lastRow();
      add(last >= this.cfg.startRow ? "ok" : "warn", `Sheet '${this.sheet}' terbaca`, `nomor urut terakhir di baris ${last}`);
    } catch (error) {
      add("fail", `Sheet '${this.sheet}' terbaca`, (error as Error).message, `Pastikan workbook memiliki sheet '${this.sheet}'.`);
      return checks;
    }
    try {
      const rows = (await this.readRange("REFF", "A2:E44")).filter((row) => Number(row[0]) > 0);
      add(rows.length === 43 ? "ok" : "warn", "Sheet REFF (43 kategori)", `${rows.length} kategori terbaca`);
    } catch (error) {
      add("warn", "Sheet REFF", (error as Error).message, "Aturan kategori cadangan akan dipakai.");
    }
    try {
      const calculation = await this.call<number>("calculation");
      add(calculation === -4105 ? "ok" : "warn", "Perhitungan rumus otomatis", calculation === -4105 ? "Automatic" : `mode ${calculation}`, "Excel > Formulas > Calculation Options > Automatic.");
    } catch {
      add("warn", "Perhitungan rumus otomatis", "tidak bisa dicek", "Pastikan Calculation Options = Automatic.");
    }
    try {
      const lookup = await this.lookupCif("000-000000");
      add(lookup ? "ok" : "warn", "Pencarian nama dari daftar CIF", lookup ? "berfungsi" : "tidak tersedia", lookup ? undefined : "Nama customer dapat diisi manual.");
    } catch {
      add("warn", "Pencarian nama dari daftar CIF", "tidak tersedia", "Nama customer dapat diisi manual.");
    }
    return checks;
  }
}
