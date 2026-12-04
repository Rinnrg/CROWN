import assert from "node:assert/strict";
import { loadConfig } from "../src/lib/config";
import { parseDate, type CategoryInfo } from "../src/lib/engine";
import { defaultFormula, MemoryBackend } from "../src/lib/memory";
import { Wizard } from "../src/lib/wizard";

async function main() {
  const cfg = { ...loadConfig(), autosaveEvery: 2 };
  const xl = new MemoryBackend(30);
  xl.reset("demo.xlsb");
  const cats = (await xl.categories()) as Record<number, CategoryInfo>;
  const msgs: [string, string][] = [];
  let changes = 0;
  const w = new Wizard(xl, cfg, () => cats, (l, m) => msgs.push([l, m]), () => changes++, async () => []);
  w.operator = "Dwi";
  const I = (v: string, force = false) => w.input(v, force);
  const val = async (row: number, col: string) => (await xl.getRow(row))[col];
  const fml = (a: string) => xl.formula(a);
  const dflt = (col: string, r: number, ...swap: [string, string][]) => swap.reduce((f, [a, b]) => f.replace(`"${a}"`, `"${b}"`), defaultFormula(col, r));
  /** rumus kolom ini = rumus bawaan (tidak berubah sama sekali) */
  const intact = async (row: number, ...cols: string[]) => { for (const c of cols) assert.equal(await fml(`${c}${row}`), defaultFormula(c, row), `rumus ${c}${row} harus utuh`); };
  const noOverwrite = () => assert.deepEqual(xl.overwrites, [], "tidak boleh ada sel berumus yang ditimpa nilai");
  const steps = () => w.steps().join(">");

  // ===== 1. Individual kat. 1 (A / B), CIF ada di daftar CIF -> Label A =====
  assert.equal(w.step, "boxLama");
  await I("00571772"); assert.equal(w.step, "category");
  await I("1");
  assert.equal(steps(), "boxLama>category>boxA>boxB>cif>name>date>folder");
  await I("A-0012"); await I("B-0034");
  await I("018110973"); // 9 digit -> otomatis berformat 3-6
  assert.equal(w.draft.cif, "018-110973"); assert.equal(w.step, "name");
  let v = await w.view();
  assert.equal(v.suggestion, "MR FAHRUROZI MOHAMMAD"); assert.equal(v.canNone, false, "nama otomatis: tidak ada tombol Tidak ada");
  await I("MR FAHRUROZI MOHAMMAD"); // nama lookup yang tidak dikoreksi tetap memakai rumus
  assert.equal(w.draft.name, "MR FAHRUROZI MOHAMMAD"); assert.equal(w.step, "date");
  await I("31/02/2024"); assert.equal(w.step, "date");
  await I("15032024"); assert.equal(w.step, "folder");
  v = await w.view(); assert.ok(v.ori && v.ori.auto && !v.ori.copy, "Original otomatis, tanpa pilihan");
  await I("0002000001");
  assert.equal(w.step, "done");
  // sel input murni
  assert.equal(await val(6, "A"), "Dwi"); assert.equal(await val(6, "C"), "0002000001"); assert.equal(await val(6, "D"), "00571772");
  assert.equal(await val(6, "F"), 1); assert.equal(await val(6, "J"), parseDate("15032024")!.serial);
  // RUMUS: hanya teks dalam kutip yang berganti
  assert.equal(await fml("H6"), dflt("H", 6, ["INDIVIDUAL", "018-110973"]));
  assert.equal(await fml("E6"), dflt("E", 6, ["Cek Nomor Box A", "A-0012"], ["Cek Nomor Box B", "B-0034"]));
  await intact(6, "G", "I", "L", "M");
  assert.ok((await fml("E6")).startsWith('=IF(G6="TIDAK DIGUNAKAN"'), "kerangka rumus E utuh");
  // hasil hitung Excel
  assert.equal(await val(6, "H"), "018-110973"); assert.equal(await val(6, "I"), "MR FAHRUROZI MOHAMMAD", "nama muncul otomatis");
  assert.equal(await val(6, "M"), "Label A"); assert.equal(await val(6, "E"), "A-0012"); assert.equal(await val(6, "L"), "Original");
  assert.equal(w.last!.label, "Label A"); assert.equal(w.last!.box, "A-0012");
  assert.deepEqual(w.sticky, { boxLama: "00571772", category: 1, boxA: "A-0012", boxB: "B-0034" });
  noOverwrite();

  // ===== 2. siklus berikut: pakai lagi; CIF tidak ada di daftar -> nama manual -> Label B =====
  w.start();
  assert.equal(w.reuseValue(), "00571772");
  await w.reuse(); await w.reuse(); await w.reuse(); await w.reuse(); assert.equal(w.step, "cif");
  await I("999-123456");
  v = await w.view(); assert.equal(v.nameRequired, true); assert.equal(v.canNone, true);
  await I(""); assert.equal(w.step, "name"); // kosong ditolak
  await I("budi santoso"); assert.equal(w.draft.name, "BUDI SANTOSO");
  await I("5/1/2020"); await I("0002000002");
  assert.equal(await fml("I7"), dflt("I", 7, ["ISI MANUAL", "BUDI SANTOSO"]), "hanya teks 'ISI MANUAL' diganti");
  assert.equal(await fml("H7"), dflt("H", 7, ["INDIVIDUAL", "999-123456"]));
  assert.equal(await val(7, "I"), "BUDI SANTOSO"); assert.equal(await val(7, "M"), "Label B"); assert.equal(await val(7, "E"), "B-0034");
  await intact(7, "G", "L", "M");
  assert.ok(w.needAutosave); noOverwrite();

  // ===== 3. CIF hanya ada di CIF B: nama otomatis =====
  w.start(); await I("00571772"); await I("1"); await w.skip(); await w.skip();
  await I("555-123456"); v = await w.view(); assert.equal(v.suggestion, "PT CONTOH SEJAHTERA");
  await I("PT CONTOH SEJAHTERA"); await I("010120"); await I("0002000003");
  assert.equal(await val(8, "I"), "PT CONTOH SEJAHTERA"); assert.equal(await fml("I8"), defaultFormula("I", 8), "rumus nama tidak disentuh");
  assert.equal(await fml("E8"), defaultFormula("E", 8), "box dilewati -> rumus E utuh");
  assert.ok(w.last!.warnings.some((m) => /Box Baru B belum diisi/.test(m)));

  // ===== 4. duplikat: ditolak, lalu dipaksa; undo mengembalikan RUMUS PERSIS seperti semula =====
  await xl.setFormula("C7", ""); // baris kosong di tengah tidak boleh dipakai untuk input terbaru
  w.start(); await I("00571772"); await I("1"); await I("A-1"); await I("B-1"); await I("018-110973"); await I("MR FAHRUROZI MOHAMMAD"); await I("010120");
  await I("0002000001");
  assert.ok(w.confirm?.msg.includes("sudah ada di baris 6")); assert.equal(w.step, "folder");
  await I("0002000001", true); assert.equal(w.step, "done"); assert.equal(w.last!.row, 9);
  assert.notEqual(await fml("H9"), defaultFormula("H", 9));
  await w.undoLast();
  assert.equal(await val(9, "C"), null); await intact(9, "E", "G", "H", "I", "L", "M");
  assert.equal(xl.f.size > 0, true); assert.ok(![...xl.f.keys()].some((k) => k.endsWith("9")), "tidak ada sisa rumus berubah di baris 9");

  // ===== 5. Bulk kat. 11 (label B saja): box B, asal unit, periode; H tetap rumus (=D) =====
  w.start(); await I("00571772"); await I("11");
  assert.equal(steps(), "boxLama>category>boxB>origin>period>folder");
  await I("B-0099"); await I("Divisi Treasury"); await I("2019"); await I("0002000004");
  assert.equal(await fml("I9"), dflt("I", 9, ["KOLOM D KOSONG", "Divisi Treasury"]));
  assert.equal(await fml("E9"), dflt("E", 9, ["Cek Nomor Box B", "B-0099"]));
  assert.equal(await val(9, "J"), "2019"); assert.equal(await val(9, "H"), "00571772"); assert.equal(await val(9, "E"), "B-0099");
  await intact(9, "H", "G", "L", "M"); noOverwrite();

  // ===== 6. Label C: tanpa kolom E (rumus E utuh) =====
  w.start(); await I("00571772"); await I("26");
  assert.equal(steps(), "boxLama>category>origin>period>folder");
  await I("Unit X"); await w.skip(); await I("0002000005");
  await intact(10, "E", "H", "L", "M"); assert.equal(await val(10, "E"), ""); assert.equal(w.last!.label, "Label C");
  assert.equal(await val(10, "I"), "Unit X");

  // ===== 7. Kategori 32: Individual tapi Label C =====
  w.start(); await I("00571772"); await I("32");
  assert.equal(steps(), "boxLama>category>cif>name>date>folder");
  await I("018-110973"); await I("MR FAHRUROZI MOHAMMAD"); await I("15032024"); await I("0002000006");
  await intact(11, "E"); assert.equal(w.last!.label, "Label C");

  // ===== 8. Label D =====
  w.start(); await I("00571772"); await I("43"); await w.skip(); await w.skip(); await I("0002000007");
  assert.equal(w.last!.label, "Label D"); await intact(12, "E", "H", "I", "L", "M");

  // ===== 9. Copy: hanya teks "Original" di rumus L yang diganti =====
  w.start(); await I("00571772"); await I("1"); await I("A-1"); await I("B-1"); await I("018-110973"); await I("MR FAHRUROZI MOHAMMAD"); await I("15032024");
  w.setCopy(true); await I("0002000008");
  assert.equal(await fml("L13"), dflt("L", 13, ["Original", "Copy"])); assert.equal(await val(13, "L"), "Copy");

  // ===== 10. Tidak ada: CIF -> NA, Nama -> NA, Tanggal -> "-" =====
  w.start(); await I("00571772"); await I("1"); await I("A-1"); await I("B-1");
  v = await w.view(); assert.equal(v.step, "cif"); assert.equal(v.canNone, true); assert.equal(v.noneLabel, "Tidak ada (NA)");
  await w.none(); assert.equal(w.step, "name"); assert.equal(w.draft.cif, "NA");
  v = await w.view(); assert.equal(v.canNone, true); assert.equal(v.nameRequired, true);
  await w.none(); assert.equal(w.step, "date");
  v = await w.view(); assert.equal(v.noneLabel, "Tidak ada (-)");
  await w.none(); assert.equal(w.step, "folder"); await I("0002000009");
  assert.equal(await fml("H14"), dflt("H", 14, ["INDIVIDUAL", "NA"])); assert.equal(await fml("I14"), dflt("I", 14, ["ISI MANUAL", "NA"]));
  assert.equal(await val(14, "H"), "NA"); assert.equal(await val(14, "I"), "NA"); assert.equal(await val(14, "J"), "-");
  assert.equal(await val(14, "M"), "Label B"); assert.equal(await val(14, "E"), "B-1"); noOverwrite();
  // CIF ada, nama otomatis: 'Tidak ada' untuk nama ditolak
  w.start(); await I("00571772"); await I("1"); await I("A-1"); await I("B-1"); await I("018-110973");
  await w.none(); assert.equal(w.step, "name"); assert.ok(msgs.at(-1)![1].includes("otomatis"));
  await I("MR FAHRUROZI MOHAMMAD"); await w.none(); await I("0002000010"); assert.equal(await val(15, "J"), "-");

  // ===== 11. Rumus bukan template standar -> aman =====
  // H tanpa "INDIVIDUAL" (kritis): batal total, tidak ada sisa
  xl.f.set("H16", '=IF(F16="","","X")');
  w.start(); await I("00571772"); await I("1"); await I("A-1"); await I("B-1"); await I("018-110973"); await I("MR FAHRUROZI MOHAMMAD"); await I("15032024");
  await assert.rejects(() => I("0002000011"), /tidak memuat "INDIVIDUAL"/);
  assert.equal(await val(16, "C"), null, "rollback: baris kembali kosong"); assert.equal(await fml("H16"), '=IF(F16="","","X")');
  xl.f.delete("H16");
  // E tanpa "Cek Nomor Box A" (tidak kritis): peringatan, data lain tetap masuk
  xl.f.set("E16", '=IF(M16="","","sudah diubah")');
  w.step = "folder"; await I("0002000011");
  assert.ok(w.last!.warnings.some((m) => /E16 tidak memuat "Cek Nomor Box A"/.test(m))); assert.equal(await val(16, "C"), "0002000011");
  xl.f.delete("E16");

  // ===== 12. validasi & navigasi =====
  w.start(); await I("00571772"); await I("99"); assert.equal(w.step, "category");
  await I("1"); await w.skip(); await w.skip(); await I("12-345"); assert.equal(w.step, "cif");
  await w.skip(); assert.equal(w.step, "cif", "CIF wajib");
  w.back(); assert.equal(w.step, "boxB"); w.cancel(); assert.equal(w.step, "boxLama");
  // pencarian CIF tidak tersedia -> nama boleh dilewati (nama tetap dihitung Excel)
  xl.lookupEnabled = false;
  await I("00571772"); await I("1"); await w.skip(); await w.skip(); await I("018-110973");
  v = await w.view(); assert.equal(v.canSkip, true); assert.equal(v.canNone, true);
  assert.ok(changes >= 8);
  noOverwrite();
  await editableCifName();
  await targetedRowSelection();
  console.log("wizard OK (lookup CIF, nama bisa dikoreksi, rumus tetap dipertahankan bila tidak berubah)");
}

async function targetedRowSelection() {
  const xl = new MemoryBackend(12);
  xl.reset("demo.xlsb");
  await xl.set("C6", "0002000001");
  await xl.set("C8", "0002000003");
  const cats = (await xl.categories()) as Record<number, CategoryInfo>;
  const w = new Wizard(xl, loadConfig(), () => cats, () => {}, () => {}, async () => []);
  w.start(7);
  await w.input("00571772");
  await w.input("43");
  await w.skip();
  await w.skip();
  await w.input("0002000004");
  assert.equal(w.last?.row, 7, "wizard menulis ke baris kosong yang dipilih, bukan baris append");
  assert.equal(await xl.formula("M7"), defaultFormula("M", 7), "rumus label row-target dipertahankan");
  assert.equal((await xl.getRow(8)).C, "0002000003", "baris lain tidak bergeser atau tertimpa");
}

async function editableCifName() {
  const xl = new MemoryBackend(12);
  xl.reset("demo.xlsb");
  const cats = (await xl.categories()) as Record<number, CategoryInfo>;
  const w = new Wizard(xl, loadConfig(), () => cats, () => {}, () => {}, async () => []);
  await w.input("00571772");
  await w.input("1");
  await w.skip();
  await w.skip();
  await w.input("018-110973");
  assert.equal((await w.view()).suggestion, "MR FAHRUROZI MOHAMMAD");
  await w.input("NAMA NASABAH KOREKSI");
  assert.equal(w.draft.name, "NAMA NASABAH KOREKSI");
  assert.equal(w.draft.nameManual, true);
  await w.input("15032024");
  await w.input("0002000001");
  assert.equal((await xl.getRow(6)).I, "NAMA NASABAH KOREKSI");
  assert.equal(await xl.formula("I6"), "NAMA NASABAH KOREKSI");
  assert.deepEqual(xl.overwrites, ["I6"]);
  await w.undoLast();
  assert.equal(await xl.formula("I6"), defaultFormula("I", 6));
  assert.equal((await xl.getRow(6)).I, "");
}
main().catch((e) => { console.error(e); process.exit(1); });
