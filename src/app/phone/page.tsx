"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Scanner from "@/components/Scanner";
import { AuthError, beep, captureAgent, getToken, maskCif, maskDate, pair, post, type AppState } from "@/lib/client";

export default function Phone() {
  const [st, setSt] = useState<AppState | null>(null);
  const [screen, setScreen] = useState<"home" | "wizard">("home");
  const [notice, setNotice] = useState<{ level: string; msg: string } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(false);
  const [val, setVal] = useState("");
  const [q, setQ] = useState("");
  const [op, setOp] = useState("");
  const [needPair, setNeedPair] = useState(false);
  const [codeIn, setCodeIn] = useState("");
  const [pairErr, setPairErr] = useState("");
  const [pairing, setPairing] = useState(false);
  const lastId = useRef(0), lastSent = useRef(""), busyRef = useRef(false);
  const statePollGeneration = useRef(0);

  const apply = useCallback((s: AppState, sound = true) => {
    setSt(s); setErr("");
    lastId.current = s.lastId;
    if (s.msgs.length) {
      const bad = [...s.msgs].reverse().find((m) => m.level === "err" || m.level === "warn");
      const ok = s.msgs.some((m) => m.level === "ok");
      setNotice(bad ? { level: bad.level, msg: bad.msg } : ok ? { level: "ok", msg: s.msgs.filter((m) => m.level === "ok").at(-1)!.msg } : null);
      if (sound) beep(!s.msgs.some((m) => m.level === "err"));
    }
  }, []);

  const act = useCallback(async (body: Record<string, unknown>) => {
    if (busyRef.current) return;
    statePollGeneration.current += 1;
    busyRef.current = true; setBusy(true); setNotice(null);
    try { apply(await post({ ...body, client: "phone", since: lastId.current })); }
    catch (e) { if (e instanceof AuthError) setNeedPair(true); else { setErr((e as Error).message); beep(false); } }
    busyRef.current = false; setBusy(false);
  }, [apply]);

  const submit = useCallback((value: string, force = false) => { lastSent.current = value; return act({ action: "wiz_input", value, force }); }, [act]);

  useEffect(() => {
    try { captureAgent(); } catch (e) { setErr((e as Error).message); }
    setOp(localStorage.getItem("op") ?? "");
    const authed = () => !!getToken();
    const tick = async () => {
      if (busyRef.current || !authed()) return;
      const generation = ++statePollGeneration.current;
      try {
        const state = await post({ action: "state", client: "phone", since: lastId.current });
        if (generation !== statePollGeneration.current || busyRef.current) return;
        apply(state, false);
        setNeedPair(false);
      }
      catch (e) {
        if (generation !== statePollGeneration.current || busyRef.current) return;
        if (e instanceof AuthError) { setNeedPair(true); setSt(null); } else setErr((e as Error).message);
      }
    };
    // Tanpa token HP dan tanpa kunci laptop -> langsung layar input kode
    if (authed()) void tick(); else setNeedPair(true);
    const id = setInterval(tick, 4000);
    return () => { clearInterval(id); statePollGeneration.current += 1; };
  }, [apply]);

  const w = st?.wizard;
  // reset isian tiap pindah langkah
  useEffect(() => {
    setManual(false);
    setVal(w?.step === "name" ? (w.suggestion ?? "") : "");
    setQ("");
  }, [w?.step, w?.suggestion]);
  // setelah tersimpan: otomatis lanjut ke input berikutnya
  useEffect(() => {
    if (w?.step !== "done") return;
    const id = setTimeout(() => void act({ action: "wiz_start" }), 4000);
    return () => clearTimeout(id);
  }, [w?.step, act]);

  const cats = useMemo(() => {
    const all = st?.cats ?? [];
    const s = q.trim().toLowerCase();
    return s ? all.filter((c) => String(c.n) === s || c.name.toLowerCase().includes(s)) : all;
  }, [st?.cats, q]);

  async function doPair() {
    if (codeIn.length !== 6 || pairing) return;
    setPairing(true); setPairErr("");
    try {
      localStorage.removeItem("phoneToken");
      await pair(codeIn);
      setCodeIn(""); setNeedPair(false); setErr("");
      apply(await post({ action: "state", client: "phone", since: 0 }), false);
    } catch (e) { setPairErr((e as Error).message); setCodeIn(""); beep(false); }
    setPairing(false);
  }

  if (needPair || !st) {
    if (!needPair) return <div className="wrap narrow"><h1>Scan Indexing</h1><div className="card">{err || "Menghubungkan…"}</div></div>;
    return (
      <div className="wrap narrow">
        <h1>Scan Indexing</h1>
        <div className="card" style={{ textAlign: "center" }}>
          <h2>Masukkan kode</h2>
          <div className="small mut">Buka web di laptop, tekan <b>Scan</b> lalu <b>Buat kode</b>. Ketik 6 digit kode yang muncul di sini.</div>
          <input className="big" style={{ marginTop: 14, fontSize: 32, letterSpacing: 8 }} value={codeIn} inputMode="numeric" pattern="[0-9]*" maxLength={6} autoFocus
            placeholder="••••••" autoComplete="one-time-code" onChange={(e) => setCodeIn(e.target.value.replace(/\D/g, "").slice(0, 6))}
            onKeyDown={(e) => { if (e.key === "Enter") void doPair(); }} />
          {pairErr && <div className="note err">{pairErr}</div>}
          <button className="btn big" style={{ marginTop: 12 }} disabled={codeIn.length !== 6 || pairing} onClick={() => void doPair()}>{pairing ? "Menghubungkan…" : "Hubungkan"}</button>
        </div>
      </div>
    );
  }

  // ---------------- HOME ----------------
  if (screen === "home" || !w) {
    return (
      <div className="wrap narrow">
        <h1>Scan Indexing</h1>
        {err && <div className="note err">{err}</div>}
        {!st.connected ? (
          <div className="card"><b>Belum ada file Excel.</b><div className="small mut">Upload file .xlsb di komputer dulu, lalu buka halaman ini lagi.</div></div>
        ) : (
          <>
            <div className="card"><b>{st.file || st.workbook}</b><div className="small mut">Sesi ini: {st.done} baris tersimpan</div></div>
            <button className="btn big" style={{ margin: "8px 0" }} onClick={() => { setScreen("wizard"); void act({ action: "wiz_start" }); }}>📷 Scan untuk Input</button>
            <button className="btn big gray" disabled style={{ margin: "8px 0" }}>Cek Kategori Box<div className="small" style={{ fontWeight: 400 }}>Dalam perbaikan (maintenance)</div></button>
            <div className="card">
              <div className="small mut">Nama petugas (kolom A, opsional)</div>
              <input style={{ width: "100%", marginTop: 6 }} value={op} onChange={(e) => setOp(e.target.value)}
                onBlur={() => { localStorage.setItem("op", op); void act({ action: "operator", text: op }); }} placeholder="mis. Dwi Prasetyo U" />
            </div>
          </>
        )}
      </div>
    );
  }

  // ---------------- WIZARD ----------------
  const scanStep = w.input === "scan";
  const numeric = w.step === "boxLama" || w.step === "folder" || w.step === "cif";
  const onVal = (v: string) => setVal(w.step === "name" ? v.toUpperCase() : w.mask === "cif" ? maskCif(v) : w.mask === "date" ? maskDate(v) : v);
  const pct = w.total ? Math.min(100, (100 * w.stepNo) / w.total) : 8;

  const manualBox = (okLabel = "OK") => (
    <div style={{ marginTop: 10 }}>
      <input className="big" autoFocus value={val} onChange={(e) => onVal(e.target.value)} inputMode={numeric || w.mask === "date" ? "numeric" : "text"}
        placeholder={w.mask === "cif" ? "018-110973" : w.mask === "date" ? "dd/mm/yyyy" : "ketik di sini"} autoCapitalize={w.step === "name" ? "characters" : "off"} autoCorrect="off" autoComplete="off"
        onKeyDown={(e) => { if (e.key === "Enter" && val.trim()) void submit(val); }} />
      <div className="row" style={{ marginTop: 8 }}>
        <button className="btn grow" disabled={busy || !val.trim()} onClick={() => void submit(val)}>{okLabel}</button>
        {w.canSkip && <button className="btn ghost" disabled={busy} onClick={() => void act({ action: "wiz_skip" })}>Lewati</button>}
      </div>
      {w.canNone && <button className="btn ghost" style={{ width: "100%", marginTop: 8 }} disabled={busy} onClick={() => void act({ action: "wiz_none" })}>{w.noneLabel}</button>}
    </div>
  );

  return (
    <div className="wrap narrow">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <button className="btn ghost" onClick={() => setScreen("home")}>‹ Menu</button>
        <span className="small mut">{w.step === "done" ? "Selesai" : `Langkah ${w.stepNo}${w.total ? `/${w.total}` : ""}`}</span>
        {w.step !== "done" && <button className="btn ghost" onClick={() => void act({ action: "wiz_cancel" })}>✕ Batal</button>}
      </div>
      <div className="bar"><div style={{ width: `${w.step === "done" ? 100 : pct}%` }} /></div>
      {err && <div className="note err">{err}</div>}

      {w.step === "done" && w.last ? (
        <div className="card success">
          <div className="tick">✓</div>
          <h2>Baris {w.last.row} tersimpan di Excel</h2>
          <div className="kv" style={{ textAlign: "left", marginTop: 8 }}>{w.summary.map(([a, b]) => <span key={a} style={{ display: "contents" }}><b>{a}</b><span>{b}</span></span>)}</div>
          {w.last.warnings.map((m) => <div key={m} className="note warn">{m}</div>)}
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn grow" onClick={() => void act({ action: "wiz_start" })}>Input berikutnya</button>
            <button className="btn red" disabled={busy} onClick={async () => { await act({ action: "undo" }); await act({ action: "wiz_start" }); }}>Batalkan</button>
          </div>
          <div className="small mut" style={{ marginTop: 6 }}>Lanjut otomatis dalam beberapa detik…</div>
        </div>
      ) : (
        <>
          <div className="card">
            <h2>{w.title}</h2>
            <div className="small mut">{w.hint}</div>
            {w.targetRow !== null && <div className="small" style={{ marginTop: 6 }}><span className="pill">Baris Excel {w.targetRow}</span></div>}
            {w.category && w.step !== "category" && <div className="small" style={{ marginTop: 4 }}><span className="pill">Kategori {w.category.n} · Label {w.category.label}</span></div>}
            {notice && <div className={`note ${notice.level === "err" ? "err" : notice.level === "warn" ? "warn" : "ok"}`}>{notice.msg}</div>}

            {w.needConfirm && (
              <div className="note warn">{w.needConfirm}
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn green grow" onClick={() => void submit(lastSent.current, true)}>Tetap pakai</button>
                  <button className="btn ghost" onClick={() => void act({ action: "wiz_back" })}>Ulangi</button>
                </div>
              </div>
            )}

            {(w.reuse || w.recent.length > 0) && (
              <div className="row" style={{ marginTop: 10 }}>
                {w.reuse && <button className="chip pri" disabled={busy} onClick={() => void act({ action: "wiz_reuse" })}>Pakai lagi: {w.step === "category" ? `kategori ${w.reuse}` : w.reuse}</button>}
                {w.recent.filter((r) => r !== w.reuse).map((r) => <button key={r} className="chip" disabled={busy} onClick={() => void submit(r)}>{r}</button>)}
                {w.recent.length > 0 && <span className="small mut">pernah diinput</span>}
              </div>
            )}

            {w.input === "category" && (
              <div style={{ marginTop: 10 }}>
                <input style={{ width: "100%" }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari / ketik nomor kategori" inputMode="search"
                  onKeyDown={(e) => { if (e.key === "Enter" && /^\d+$/.test(q.trim())) void submit(q.trim()); }} />
                <div className="list" style={{ marginTop: 8 }}>
                  {cats.map((c) => (
                    <button key={c.n} className="item" disabled={busy} onClick={() => void submit(String(c.n))}>
                      <span className="no">{c.n}</span><span>{c.name.replace(/^\d+\.?\s*/, "")}</span>
                      <span className="lab">{c.label}{c.kind === "individual" ? " · CIF" : ""}</span>
                    </button>
                  ))}
                  {!cats.length && <div className="item mut">Tidak ada kategori cocok.</div>}
                </div>
              </div>
            )}

            {w.input === "name" && (
              <div style={{ marginTop: 10 }}>
                {w.suggestion && <div className="small mut">Terisi dari daftar CIF; nama dapat diedit.</div>}
                {manualBox("Simpan nama")}
              </div>
            )}

            {w.input === "date" && (
              <div style={{ marginTop: 10 }}>
                {manualBox("Simpan tanggal")}
                <div className="row" style={{ marginTop: 8 }}>
                  <span className="small mut">atau pilih dari kalender:</span>
                  <input type="date" onChange={(e) => e.target.value && void submit(e.target.value)} />
                </div>
              </div>
            )}

            {w.input === "text" && manualBox("Simpan")}

            {w.input === "choice" && (
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn green grow" disabled={busy} onClick={() => void submit("Original")}>Original</button>
                <button className="btn gray grow" disabled={busy} onClick={() => void submit("Copy")}>Copy</button>
              </div>
            )}

            {w.step === "folder" && w.ori && (
              <div className="row" style={{ marginTop: 10 }}>
                <span className="small mut grow">Dokumen: <b>{w.ori.copy ? "Copy" : "Original (otomatis)"}</b></span>
                <button className="chip" onClick={() => void act({ action: "wiz_copy", copy: !w.ori!.copy })}>{w.ori.copy ? "Kembalikan ke Original" : "Ubah ke Copy"}</button>
              </div>
            )}

            {scanStep && (
              <div style={{ marginTop: 10 }}>
                {!manual ? (
                  <div className="row">
                    <button className="btn ghost grow" onClick={() => setManual(true)}>⌨ Input manual</button>
                    {w.canNone && <button className="btn ghost" disabled={busy} onClick={() => void act({ action: "wiz_none" })}>{w.noneLabel}</button>}
                    {w.canSkip && <button className="btn ghost" disabled={busy} onClick={() => void act({ action: "wiz_skip" })}>Lewati</button>}
                  </div>
                ) : manualBox("Simpan")}
              </div>
            )}
          </div>

          {w.expect !== "none" && (
            <div className="card" style={{ padding: 10 }}>
              <Scanner
                expect={w.expect}
                patterns={st.patterns}
                live={scanStep}
                busy={busy}
                onAuto={(v) => void submit(v)}
                onPick={(v, c) => {
                  // barcode = pasti, langsung dikirim; hasil teks (OCR) diisikan ke kolom agar bisa diperiksa/diperbaiki dulu
                  if (c.source === "barcode") void submit(v);
                  else { onVal(v); setManual(true); }
                }}
              />
            </div>
          )}

          {w.summary.length > 0 && (
            <div className="card">
              <div className="small mut" style={{ marginBottom: 6 }}>Ringkasan input ini</div>
              <div className="kv">{w.summary.map(([a, b]) => <span key={a} style={{ display: "contents" }}><b>{a}</b><span>{b}</span></span>)}</div>
            </div>
          )}
          {w.canBack && <button className="btn ghost" style={{ width: "100%" }} disabled={busy} onClick={() => void act({ action: "wiz_back" })}>‹ Kembali ke langkah sebelumnya</button>}
        </>
      )}
    </div>
  );
}
