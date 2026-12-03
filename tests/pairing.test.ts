import assert from "node:assert/strict";
import { _setClockForTest, activeCode, createCode, isPhoneToken, pairedCount, redeem, revokeAll } from "../src/lib/pairing";

let t = 1_000_000;
_setClockForTest(() => t);
revokeAll();

// kode 6 digit, sekali pakai
const c = createCode();
assert.match(c.code, /^\d{6}$/);
assert.deepEqual(activeCode()?.code, c.code);
const r = redeem(c.code);
assert.ok(r.ok);
const token = (r as { token: string }).token;
assert.ok(isPhoneToken(token)); assert.ok(!isPhoneToken("palsu")); assert.ok(!isPhoneToken(null));
assert.equal(pairedCount(), 1);
const again = redeem(c.code);
assert.ok(!again.ok, "kode tidak boleh dipakai dua kali");

// spasi / tanda baca pada input ditoleransi ("482 915")
const c2 = createCode();
assert.ok(redeem(`${c2.code.slice(0, 3)} ${c2.code.slice(3)}`).ok);
assert.equal(pairedCount(), 2);

// kode baru membatalkan kode lama
const old = createCode(); const fresh = createCode();
if (old.code !== fresh.code) assert.ok(!redeem(old.code).ok);
assert.ok(redeem(fresh.code).ok);

// kedaluwarsa (10 menit)
const c3 = createCode(); t += 10 * 60 * 1000 + 1;
const exp = redeem(c3.code); assert.ok(!exp.ok && /kedaluwarsa/i.test(exp.error)); assert.equal(activeCode(), null);

// salah -> sisa percobaan -> dikunci -> bisa lagi setelah 60 dtk
const c4 = createCode();
const wrong = c4.code === "000000" ? "111111" : "000000";
for (let i = 1; i <= 4; i++) { const f = redeem(wrong); assert.ok(!f.ok && f.status === 400); }
const lock = redeem(wrong); assert.ok(!lock.ok && lock.status === 429);
const stillLocked = redeem(c4.code); assert.ok(!stillLocked.ok && stillLocked.status === 429, "kode benar pun ditolak saat dikunci");
t += 61_000; const c5 = createCode(); assert.ok(redeem(c5.code).ok);

// belum ada kode / format salah
revokeAll(); assert.equal(pairedCount(), 0); assert.ok(!isPhoneToken(token), "token dicabut");
const none = redeem("123456"); assert.ok(!none.ok);
createCode(); const short = redeem("123"); assert.ok(!short.ok);

_setClockForTest(null);
console.log("pairing OK");
