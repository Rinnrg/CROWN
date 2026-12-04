// Menguji MacExcelBackend + Session end-to-end memakai osascript TIRUAN (PATH=/tmp/fakebin).
// Membuktikan urutan argumen, parsing hasil, upload -> buka -> wizard -> tabel, dan penanganan error.
import assert from "node:assert/strict";
import fs from "node:fs";
import { Readable } from "node:stream";
import { Session } from "../src/lib/session";
import { defaultFormula } from "../src/lib/memory";

const STATE = process.env.FAKE_XL_STATE!;
const xl = (patch: Record<string, unknown> = {}) => {
  const st = JSON.parse(fs.readFileSync(STATE, "utf8"));
  Object.assign(st, patch);
  fs.writeFileSync(STATE, JSON.stringify(st));
  return st;
};
const sheet = (s: Session) => JSON.parse(fs.readFileSync(STATE, "utf8")).workbooks[s.backend.name].sheets["Data Entry"] as { cells: Record<string, unknown>; formulas?: Record<string, string> };
const stream = (b: Buffer) => Readable.toWeb(Readable.from([b])) as ReadableStream<Uint8Array>;
const last = (s: Session) => s.msgs.at(-1)!.msg;

async function main() {
  fs.writeFileSync(STATE, JSON.stringify({ running: true, workbooks: {}, saves: 0, deny: false, calc: "calculation automatic", log: [] }));
  const s = new Session();
  assert.equal(s.kind, "excel-mac");
  const file = Buffer.from("PK-xlsb-palsu".repeat(1000));

  // 1) belum ada workbook di Excel
  let st = await s.act("connect", {});
  assert.equal(st.connected, false); assert.match(last(s), /Tidak ada workbook/);

  // 2) diagnosa: semua tahap sebelum workbook
  let checks = await s.run(() => s.diagnose());
  assert.equal(checks[0].status, "ok"); assert.equal(checks[1].status, "ok");
  assert.equal(checks.at(-1)!.status, "fail"); assert.match(checks.at(-1)!.fix ?? "", /Upload/);

  // 3) upload -> buka di Excel -> terhubung
  await s.run(() => s.receiveUpload("Indexing HSBC.xlsb", stream(file), true));
  st = await s.run(() => s.state(0));
  assert.equal(st.connected, true, "terhubung setelah upload");
  assert.match(st.workbook, /Indexing HSBC\.xlsb$/);
  assert.equal(Object.keys(s.cats).length, 43);
  assert.match(s.cats[1].name, /Pembukaan Rekening/); assert.equal(s.cats[26].label, "C");
  assert.ok(fs.existsSync(s.filePath) && fs.statSync(s.filePath).size === file.length, "file tersimpan di uploads/");
  assert.ok(s.msgs.some((m) => /Template masih kosong/.test(m.msg)));

  // 4) diagnosa setelah terhubung: semua OK
  checks = await s.run(() => s.diagnose());
  assert.ok(checks.every((c) => c.status === "ok"), JSON.stringify(checks.filter((c) => c.status !== "ok")));
  assert.ok(checks.some((c) => /Pencarian nama/.test(c.label) && c.status === "ok"));

  // 5) wizard lewat Session -> tertulis ke "Excel"
  const A = (a: string, b: Record<string, unknown> = {}) => s.act(a, { client: "phone", ...b });
  await A("operator", { text: "Petugas Test" });
  await A("wiz_start");
  for (const v of ["00571772", "1", "A-0012", "B-0034", "018110973"]) st = await A("wiz_input", { value: v });
  assert.equal(st.wizard.step, "name"); assert.equal(st.wizard.suggestion, "MR FAHRUROZI MOHAMMAD");
  await A("wiz_input", { value: "MR FAHRUROZI MOHAMMAD" }); await A("wiz_input", { value: "15032024" });
  const logBeforeWrite = xl().log.length;
  st = await A("wiz_input", { value: "0002000001" });
  const writeScripts = xl().log.slice(logBeforeWrite) as string[];
  assert.equal(writeScripts.filter((x) => x.startsWith("-- as:formulas")).length, 1, "formula snapshot dibaca sekali untuk satu baris");
  assert.equal(writeScripts.filter((x) => x.startsWith("-- as:batch")).length, 1, "sel ditulis dalam satu batch");
  assert.equal(st.wizard.step, "done", st.msgs.map((m) => m.msg).join(" | "));
  assert.equal(st.wizard.last!.row, 5, "baris pertama = No. 1 (baris 5)"); assert.equal(st.wizard.last!.label, "Label A");
  let sh = sheet(s);
  const cells = sh.cells;
  assert.equal(cells.C5, "0002000001"); assert.equal(cells.D5, "00571772"); assert.equal(cells.F5, 1); assert.equal(cells.J5, 45366);
  // RUMUS tidak ditimpa: hanya teks di dalam kutip yang diganti
  const fm = sh.formulas ?? {};
  assert.ok(fm.H5.startsWith('=IF(F5="", "", IF(OR(AND(F5>=11') && fm.H5.endsWith('D5), "018-110973"))'), "H5: " + fm.H5);
  assert.ok(!fm.H5.includes('"INDIVIDUAL"'));
  assert.ok(fm.E5.startsWith('=IF(G5="TIDAK DIGUNAKAN"') && fm.E5.includes('"A-0012"') && fm.E5.includes('"B-0034"') && !fm.E5.includes("Cek Nomor Box"), "E5: " + fm.E5);
  assert.equal(fm.I5, undefined, "rumus nama (I) tidak disentuh"); assert.equal(fm.L5, undefined); assert.equal(cells.I5, undefined); assert.equal(cells.H5, undefined); assert.equal(cells.E5, undefined);
  assert.equal((JSON.parse(fs.readFileSync(STATE, "utf8")).overwrites ?? []).length, 0, "tidak ada sel berumus yang ditimpa");

  // 6) tabel dibaca dari "Excel"
  const rows = await s.run(() => s.tableRows());
  assert.equal(rows.length, 2, "baris data diikuti satu baris kosong untuk input berikutnya");
  assert.equal(rows[0].empty, false);
  assert.equal(rows[1].empty, true);
  assert.deepEqual([rows[0].row, rows[0].operator, rows[0].folder, rows[0].box, rows[0].cif, rows[0].nama, rows[0].tanggal, rows[0].oriCopy, rows[0].label],
    [5, "Petugas Test", "0002000001", "A-0012", "018-110973", "MR FAHRUROZI MOHAMMAD", "15/03/2024", "Original", "Label A"]);
  const withGap = xl();
  const gapCells = withGap.workbooks[s.backend.name].sheets["Data Entry"].cells;
  gapCells.A7 = "Petugas Lama";
  gapCells.C7 = "0002000003";
  fs.writeFileSync(STATE, JSON.stringify(withGap));
  const ordered = await s.run(() => s.tableRows(true));
  assert.deepEqual(ordered.map((r) => [r.row, r.no, r.empty]), [[5, "1", false], [6, "2", true], [7, "3", false], [8, "4", true]]);
  st = await A("wiz_start", { row: 6 });
  assert.equal(st.wizard.targetRow, 6, "Input mengunci wizard ke baris kosong yang dipilih");
  await A("wiz_cancel");
  const restoreGap = xl();
  delete restoreGap.workbooks[s.backend.name].sheets["Data Entry"].cells.A7;
  delete restoreGap.workbooks[s.backend.name].sheets["Data Entry"].cells.C7;
  fs.writeFileSync(STATE, JSON.stringify(restoreGap));
  await s.run(() => s.tableRows(true));
  const externalEdit = xl();
  for (const column of "ACDFJ") delete externalEdit.workbooks[s.backend.name].sheets["Data Entry"].cells[`${column}5`];
  fs.writeFileSync(STATE, JSON.stringify(externalEdit));
  assert.equal((await s.run(() => s.tableRows())).length, 2, "cached table stays unchanged without forced refresh");
  assert.deepEqual((await s.run(() => s.tableRows(true))).map((r) => r.empty), [true], "forced refresh observes external Excel deletion");
  externalEdit.workbooks[s.backend.name].sheets["Data Entry"].cells.A5 = "Petugas Test";
  externalEdit.workbooks[s.backend.name].sheets["Data Entry"].cells.C5 = "0002000001";
  fs.writeFileSync(STATE, JSON.stringify(externalEdit));
  assert.deepEqual((await s.run(() => s.tableRows(true))).map((r) => r.empty), [false, true], "forced refresh observes external Excel restoration");

  // 7) siklus kedua: CIF tidak ada, Tidak ada (NA / -), undo mengembalikan rumus
  await A("wiz_start"); await A("wiz_reuse"); await A("wiz_reuse"); await A("wiz_reuse"); await A("wiz_reuse");
  await A("wiz_none"); await A("wiz_none"); await A("wiz_none");
  st = await A("wiz_input", { value: "0002000002" });
  assert.equal(st.wizard.last!.row, 6); assert.equal(st.wizard.last!.label, "Label B");
  sh = sheet(s);
  assert.equal(sh.cells.J6, "-"); assert.ok(sh.formulas!.H6.endsWith('"NA"))'), "H6: " + sh.formulas!.H6);
  assert.ok(sh.formulas!.I6.includes('"NA", "KOLOM D KOSONG"'), "I6: " + sh.formulas!.I6); assert.ok(sh.formulas!.E6.includes('"B-0034"'));
  await A("undo");
  sh = sheet(s);
  assert.ok(!("C6" in sh.cells) && !("F6" in sh.cells) && !("J6" in sh.cells), "undo mengosongkan sel input");
  assert.ok(!Object.keys(sh.formulas ?? {}).some((k) => k.endsWith("6")), "undo mengembalikan rumus baris 6 persis seperti semula: " + Object.keys(sh.formulas ?? {}).join(","));
  assert.equal((await s.run(() => s.tableRows())).length, 2, "baris terisi tetap diikuti placeholder kosong");

  // 8) simpan
  await A("save"); assert.ok(JSON.parse(fs.readFileSync(STATE, "utf8")).saves >= 1);

  // 9) hapus satu baris: input dikosongkan dan seluruh rumus template dipulihkan
  await s.run(() => s.deleteRow(5));
  const deleted = await s.backend.getRow(5);
  for (const column of "ACDFJ") assert.ok(deleted[column] === null || deleted[column] === "", `${column}5 harus kosong`);
  const restored = await s.backend.rowFormulas(5);
  for (const column of "EGHILM") assert.equal(restored[column], defaultFormula(column, 5), `rumus ${column}5 dipulihkan`);
  assert.deepEqual((await s.run(() => s.tableRows())).map((r) => r.empty), [true]);

  // 10) file bernama sama sudah terbuka -> pesan jelas, tidak crash
  xl();
  await s.run(async () => { try { await s.receiveUpload("Indexing HSBC.xlsb", stream(file), true); } catch (e) { s.say("err", (e as Error).message); } });
  // (nama berkas upload memakai cap waktu, jadi tidak bentrok) -> tetap terhubung
  assert.equal((await s.state(0)).connected, true);

  // 11) izin Automation ditolak -> pesan petunjuk (muncul saat Excel benar-benar diakses)
  xl({ deny: true });
  st = await A("save");
  assert.ok(st.msgs.some((m) => m.level === "err" && /Automation/.test(m.msg)), "pesan izin: " + st.msgs.map((m) => m.msg).join("|"));
  checks = await s.run(() => s.diagnose());
  assert.ok(checks.some((c) => c.status === "fail" && /Izin/.test(c.label) && /Automation/.test(c.fix ?? "")));
  xl({ deny: false });

  // 12) Excel ditutup -> diagnosa memberi petunjuk
  xl({ running: false });
  checks = await s.run(() => s.diagnose());
  assert.equal(checks[0].status, "fail"); assert.match(checks[0].fix ?? "", /Buka aplikasi Microsoft Excel/);
  xl({ running: true });

  // 11b) error parameter -50 (seperti laporan di Mac asli): pesan menyebut nama perintah, tidak disamarkan "tidak merespons"
  xl({ param_error: true });
  checks = await s.run(() => s.diagnose());
  const bad = checks.find((c) => c.status === "fail")!;
  assert.match(bad.detail, /menolak perintah 'list'/); assert.match(bad.detail, /\(-50\)/); assert.doesNotMatch(bad.detail, /tidak merespons/);
  xl({ param_error: false });

  // 12) Excel tidak pernah membuka file (dialog macet) -> pesan berisi lokasi file untuk dibuka manual
  process.env.EXCEL_OPEN_WAIT_MS = "1200";
  xl({ workbooks: {}, noopen: true });
  const s2 = new Session();
  await s2.run(async () => { try { await s2.receiveUpload("Macet.xlsb", stream(file), false); } catch (e) { s2.say("err", (e as Error).message); } });
  const errMsg = s2.msgs.filter((m) => m.level === "err").at(-1)!.msg;
  assert.match(errMsg, /belum selesai membuka/); assert.match(errMsg, /File sudah tersimpan di: .*Macet\.xlsb/); assert.match(errMsg, /Pakai file yang sudah terbuka/);
  assert.equal((await s2.state(0)).connected, false);
  // user membuka manual (klik dua kali) lalu tekan "Pakai file yang sudah terbuka" -> terhubung
  xl({ noopen: false });
  const path = errMsg.match(/File sudah tersimpan di: (\S+)/)![1];
  const st2 = JSON.parse(fs.readFileSync(STATE, "utf8"));
  st2.workbooks[path.split("/").pop()!] = { path, sheets: { "Data Entry": { cells: {} }, REFF: { cells: {} }, CIF: { cells: {} }, "CIF B": { cells: {} } } };
  fs.writeFileSync(STATE, JSON.stringify(st2));
  const st3 = await s2.act("connect", {});
  assert.equal(st3.connected, true); assert.match(st3.workbook, /Macet\.xlsb$/, "connect memilih berkas upload terakhir");

  console.log("mac-integration OK");
}
main().catch((e) => { console.error(e); process.exit(1); });
