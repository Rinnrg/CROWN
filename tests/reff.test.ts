// Memeriksa pembacaan REFF memakai data ASLI dari file .xlsb (tests/fixtures/reff.json).
import assert from "node:assert/strict";
import fs from "node:fs";
import { defaultCategories, INDIVIDUAL, parseCategories, type Cell } from "../src/lib/engine";

const rows = JSON.parse(fs.readFileSync("tests/fixtures/reff.json", "utf8")) as Cell[][];
const cats = parseCategories(rows);
assert.equal(Object.keys(cats).length, 43);
const def = defaultCategories();
let individual = 0;
const labels: Record<string, number> = {};
for (let n = 1; n <= 43; n++) {
  const c = cats[n];
  assert.ok(c.name.length > 3 && c.name !== `Kategori ${n}`, `nama kategori ${n} terbaca`);
  assert.equal(c.label, def[n].label, `label kategori ${n} sama dengan rumus Excel`);
  assert.equal(c.kind === "individual", INDIVIDUAL.has(n), `jenis kategori ${n}`);
  labels[c.label] = (labels[c.label] ?? 0) + 1;
  if (c.kind === "individual") individual++;
}
assert.equal(individual, 17);
assert.deepEqual(labels, { "A / B": 16, B: 9, C: 17, D: 1 });
console.log("REFF asli OK:", JSON.stringify(labels), "| individual:", individual, "| contoh:", cats[1].name.slice(0, 45), "→", cats[1].label);
