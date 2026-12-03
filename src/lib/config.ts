import fs from "node:fs";
import path from "node:path";

export interface ScanConfig {
  sheetName: string;
  workbookMatch: string;
  startRow: number;
  patterns: { cif: string; folder: string; boxLama: string; boxA: string; boxB: string };
  autosaveEvery: number;
  followRowInExcel: boolean;
  uppercaseNames: boolean;
  askOriCopyCategories: number[];
}

const DEFAULTS: ScanConfig = {
  sheetName: "Data Entry",
  workbookMatch: "Indexing_HSBC",
  startRow: 5,
  patterns: {
    cif: "\\d{3}-\\d{6}",
    folder: "\\d{10}",
    boxLama: "\\d{8}",
    boxA: "\\d{8}",
    boxB: "\\d{8}",
  },
  autosaveEvery: 25,
  followRowInExcel: true,
  uppercaseNames: true,
  askOriCopyCategories: [],
};

export const ROOT = process.cwd();
export const DATA_DIR = path.join(ROOT, "data");
export const UPLOAD_DIR = path.join(ROOT, "uploads");

export function loadConfig(): ScanConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(ROOT, "scan.config.json"), "utf8"));
    return { ...DEFAULTS, ...raw, patterns: { ...DEFAULTS.patterns, ...(raw.patterns ?? {}) } };
  } catch {
    return DEFAULTS;
  }
}
