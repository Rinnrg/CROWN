"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiUrl, captureAgent, captureKey, getAgentUrl, getKey, post, saveAgentConnection, type AppState, type Msg, type TableRow } from "@/lib/client";
import type { Check } from "@/lib/engine";

function mergeLogs(current: Msg[], incoming: Msg[]) {
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) {
    if (!byId.has(message.id)) byId.set(message.id, message);
  }
  return [...byId.values()].slice(-100);
}

export default function Desktop() {
  const [st, setSt] = useState<AppState | null>(null);
  const [rows, setRows] = useState<TableRow[]>([]);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState("");
  const [showUp, setShowUp] = useState(false);
  const [showScan, setShowScan] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [fresh, setFresh] = useState(true);
  const [prog, setProg] = useState<number | null>(null);
  const [upMsg, setUpMsg] = useState("");
  const [link, setLink] = useState("");
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);
  const [needKey, setNeedKey] = useState(false);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [alts, setAlts] = useState<string[]>([]);
  const [code, setCode] = useState<{ value: string; exp: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const pairedAtCreate = useRef(0);
  const [keyIn, setKeyIn] = useState("");
  const [agentUrlIn, setAgentUrlIn] = useState("");
  const [agentKeyIn, setAgentKeyIn] = useState("");
  const [agentUrlSaved, setAgentUrlSaved] = useState("");
  const [remoteSite, setRemoteSite] = useState(false);
  const [newRow, setNewRow] = useState<number | null>(null);
  const [deletingRow, setDeletingRow] = useState<number | null>(null);
  const [inputRow, setInputRow] = useState<number | null>(null);
  const version = useRef(-1), lastId = useRef(0), prevLatest = useRef<number | null>(null);
  const lastTableRefresh = useRef(0);
  const [log, setLog] = useState<Msg[]>([]);

  const loadTable = useCallback(async () => {
    const r = await post<{ rows: TableRow[]; total: number; version: number }>({ action: "table" });
    setRows(r.rows); setTotal(r.total); version.current = r.version;
    const latest = [...r.rows].reverse().find((row) => !row.empty)?.row ?? null;
    if (prevLatest.current !== null && latest !== null && latest !== prevLatest.current) { setNewRow(latest); setTimeout(() => setNewRow(null), 3000); }
    prevLatest.current = latest;
  }, []);

  const poll = useCallback(async () => {
    const host = typeof location === "undefined" ? "localhost" : location.hostname;
    const isLocalHost = /^(localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/i.test(host);
    if (!isLocalHost && !getAgentUrl()) return;
    try {
      const s = await post({ action: "state", client: "desktop", since: lastId.current });
      setSt(s); setErr(""); setNeedKey(false);
      if (s.msgs.length) setLog((o) => mergeLogs(o, s.msgs));
      lastId.current = s.lastId;
      if (s.connected && (s.dataVersion !== version.current || Date.now() - lastTableRefresh.current >= 5000)) {
        lastTableRefresh.current = Date.now();
        await loadTable();
      }
    } catch (e) {
      const m = (e as Error).message;
      setErr(m);
      if (e instanceof Error && /kunci/i.test(m)) setNeedKey(true);
    }
  }, [loadTable]);

  useEffect(() => {
    try { captureAgent(); } catch (e) { setErr((e as Error).message); }
    captureKey();
    const host = location.hostname;
    const remote = !/^(localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/i.test(host);
    const savedAgentUrl = getAgentUrl();
    if (remote && /Macintosh/i.test(navigator.userAgent) && getKey() && savedAgentUrl) {
      try {
        const savedAgent = new URL(savedAgentUrl);
        const privateIp = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(savedAgent.hostname);
        if (privateIp) saveAgentConnection(`${savedAgent.protocol}//localhost${savedAgent.port ? `:${savedAgent.port}` : ""}`, getKey());
      } catch (error) {
        setErr(`Alamat agent tersimpan tidak valid: ${(error as Error).message}`);
      }
    }
    setAgentUrlIn(getAgentUrl());
    setAgentUrlSaved(getAgentUrl());
    setAgentKeyIn(getKey());
    setRemoteSite(remote);
    void poll();
    const id = setInterval(poll, 2000);
    return () => clearInterval(id);
  }, [poll]);

  function connectAgent() {
    try {
      saveAgentConnection(agentUrlIn, agentKeyIn);
      setAgentUrlIn(getAgentUrl());
      setAgentUrlSaved(getAgentUrl());
      setErr("");
      setNeedKey(false);
      void poll();
    } catch (e) {
      setErr((e as Error).message);
    }
  }

  async function deleteLine(row: number) {
    if (!window.confirm(`Baris ${row} akan dikosongkan dan rumus Excel dipulihkan. Baris lain tidak bergeser. Lanjutkan?`)) return;
    setDeletingRow(row);
    try {
      await post({ action: "delete_row", row });
      await poll();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setDeletingRow(null);
    }
  }

  async function inputLine(row: number, no: string) {
    if (!window.confirm(`Mulai input untuk No. ${no || row}? Jika ada wizard yang sedang berjalan, wizard akan dimulai ulang.`)) return;
    const needsPair = !st?.paired;
    setInputRow(row);
    try {
      const state = await post<AppState>({ action: "wiz_start", row, since: st?.lastId ?? 0 });
      const failure = state.msgs.find((message) => message.level === "err");
      if (failure) { setErr(failure.msg); return; }
      await poll();
      if (needsPair) await openScan();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setInputRow(null);
    }
  }

  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  // kode sekali pakai: hilang begitu dipakai HP atau kedaluwarsa
  useEffect(() => {
    if (!code) return;
    if (now > code.exp || (st && st.paired > pairedAtCreate.current)) setCode(null);
  }, [now, st, code]);

  async function makeCode() {
    try {
      const r = await post<{ code: string; expiresAt: number; paired: number }>({ action: "pair_create" });
      pairedAtCreate.current = r.paired;
      setCode({ value: r.code, exp: r.expiresAt });
    } catch (e) { setErr((e as Error).message); }
  }

  async function revokePhones() {
    if (!confirm("Putuskan semua HP yang sudah terhubung? HP harus memasukkan kode baru.")) return;
    await post({ action: "pair_revoke" }); setCode(null); void poll();
  }

  async function runDiagnose() {
    setDiagBusy(true);
    try { setChecks((await post<{ checks: Check[] }>({ action: "diagnose" })).checks); }
    catch (e) { setErr((e as Error).message); }
    setDiagBusy(false);
  }

  async function openScan() {
    setShowScan(true);
    try {
      const { url, alternatives } = await post<{ url: string; alternatives: string[] }>({ action: "link" });
      setLink(url);
      setAlts(alternatives ?? []);
      const QR = await import("qrcode");
      setQr(await QR.toDataURL(url, { margin: 1, width: 440 }));
    } catch (e) { setErr((e as Error).message); }
  }

  function upload() {
    if (!file) return setUpMsg("Pilih file .xlsb dulu.");
    if (!/\.(xlsb|xlsx|xlsm)$/i.test(file.name)) return setUpMsg("File harus .xlsb / .xlsx / .xlsm");
    const x = new XMLHttpRequest();
    x.open("POST", apiUrl(`/api/upload?name=${encodeURIComponent(file.name)}&fresh=${fresh ? 1 : 0}&since=${lastId.current}`));
    x.setRequestHeader("X-Key", getKey());
    setProg(0);
    x.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      setProg((100 * e.loaded) / e.total);
      setUpMsg(e.loaded < e.total ? `Mengunggah… ${Math.round((100 * e.loaded) / e.total)}%` : "Terkirim. Excel sedang membuka file (file besar bisa 1 menit)…");
    };
    x.onload = async () => {
      setProg(null);
      let s: Partial<AppState> & { error?: string };
      try { s = JSON.parse(x.responseText); }
      catch { return setUpMsg(`Respon server tidak valid (HTTP ${x.status}). Lihat Terminal untuk detail error.`); }
      if (x.status === 401) { setNeedKey(true); return setUpMsg("Kunci akses kosong/salah. Isi kunci akses di kotak di atas, lalu upload lagi."); }
      if (!Array.isArray(s.msgs)) return setUpMsg(`Upload gagal (HTTP ${x.status}): ${s.error ?? "respon tidak dikenali"}`);
      const ok = s as AppState;
      setSt(ok); lastId.current = ok.lastId;
      setLog((o) => mergeLogs(o, ok.msgs));
      const lastErr = [...ok.msgs].reverse().find((m) => m.level === "err");
      setUpMsg(ok.connected ? "Selesai. Data Excel ditampilkan di bawah." : `Gagal membuka file${lastErr ? `: ${lastErr.msg}` : ""}`);
      if (!ok.connected) void runDiagnose();
      if (ok.connected) { setShowUp(false); version.current = -1; try { await loadTable(); } catch (e) { setErr((e as Error).message); } }
    };
    x.onerror = () => { setProg(null); setUpMsg("Koneksi ke server terputus."); };
    x.send(file);
  }

  const connected = !!st?.connected;
  const scanPanel = showScan && st ? (
    <div className="card">
      <div className="row" style={{ alignItems: "flex-start" }}>
        {qr ? <img className="qr" src={qr} alt="QR halaman HP" /> : <div className="qr" />}
        <div className="grow">
          <h2>Sambungkan HP</h2>
          <ol className="small" style={{ paddingLeft: 18, margin: "0 0 10px" }}>
            <li>HP dan laptop di Wi-Fi yang sama.</li>
            <li>Scan QR ini dengan kamera HP (atau buka link di bawah). Bila ada peringatan sertifikat, pilih <b>Lanjutkan</b>.</li>
            <li>Tekan <b>Buat kode</b>, lalu ketik 6 digit kode itu di HP.</li>
          </ol>
          <div className="row">
            <input readOnly className="grow small" value={link} onFocus={(e) => e.target.select()} />
            <button className="btn ghost" onClick={() => { void navigator.clipboard?.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? "Tersalin ✓" : "Salin"}</button>
          </div>
          {alts.length > 0 && <div className="small mut">HP tidak bisa membuka? Coba alamat lain: {alts.map((a) => <code key={a} style={{ marginRight: 8 }}>{a}</code>)}</div>}
          <div style={{ margin: "12px 0", textAlign: "center" }}>
            {code ? (
              <>
                <div style={{ fontSize: 44, fontWeight: 800, letterSpacing: 8 }}>{code.value.slice(0, 3)} {code.value.slice(3)}</div>
                <div className="small mut">sekali pakai · berlaku {Math.max(0, Math.floor((code.exp - now) / 60000))}:{String(Math.max(0, Math.floor(((code.exp - now) % 60000) / 1000))).padStart(2, "0")}</div>
                <button className="btn ghost" style={{ marginTop: 6 }} onClick={makeCode}>Buat kode baru</button>
              </>
            ) : (
              <button className="btn green" onClick={makeCode}>🔑 Buat kode</button>
            )}
          </div>
          <div className="row">
            <span className={`pill ${st.phoneOnline ? "ok" : ""}`}>{st.phoneOnline ? "HP terhubung ✓" : st.paired ? `${st.paired} HP terpasang (tidak aktif)` : "Menunggu HP…"}</span>
            {st.paired > 0 && <button className="btn ghost" onClick={revokePhones}>Putuskan semua HP</button>}
            <a className="btn ghost" href={link || "/phone"} target="_blank" rel="noreferrer">Scan di perangkat ini</a>
            <button className="btn ghost" onClick={() => setShowScan(false)}>Tutup</button>
          </div>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <div className="wrap">
      <h1>Scan Indexing {st?.mode === "demo" && <span className="pill">MODE DEMO</span>}</h1>
      {err && <div className="note err">{err}</div>}

      {(remoteSite || agentUrlSaved) && (
        <div className="card">
          <h2>Hubungkan Excel di laptop ini</h2>
          <div className="small mut">Pertama kali, klik dua kali <code>Install-Scan-Indexing.command</code> (Mac) atau <code>Install-Scan-Indexing.vbs</code> (Windows) di laptop Excel untuk mengatur agent otomatis. Setelah itu agent aktif saat login dan Vercel terbuka dengan key laptop ini. Di Mac, alamat agent otomatis memakai localhost agar tidak terpengaruh perubahan IP Wi-Fi. Membuka website Vercel saja tidak menjalankan agent.</div>
          <div className="row" style={{ marginTop: 8 }}>
            <input className="grow" value={agentUrlIn} onChange={(e) => setAgentUrlIn(e.target.value)} placeholder="https://192.168.1.25:3000" autoCapitalize="off" autoCorrect="off" />
            <input className="grow" type="password" value={agentKeyIn} onChange={(e) => setAgentKeyIn(e.target.value)} placeholder="Kunci agent (.scan_key)" autoCapitalize="off" autoCorrect="off" />
            <button className="btn" disabled={!agentUrlIn.trim() || !agentKeyIn.trim()} onClick={connectAgent}>Hubungkan</button>
          </div>
          <div className="small mut" style={{ marginTop: 6 }}>Agent: {agentUrlSaved || "belum terhubung"} · key dan alamat hanya disimpan di browser ini.</div>
        </div>
      )}

      {remoteSite && !agentUrlSaved && (
        <div className="card">
          <b>Agent lokal belum tersambung.</b>
          <div className="small mut">QR dan kode pairing dibuat oleh agent di laptop Excel, jadi belum bisa muncul sampai agent berjalan dan berhasil dihubungkan. Pasang agent otomatis di laptop Excel; jika agent sudah dipasang, pastikan laptop sudah login dan agent masih berjalan.</div>
        </div>
      )}

      {remoteSite && agentUrlSaved && !st && (
        <div className="card">
          <b>Belum bisa menghubungi agent.</b>
          <div className="small mut">Pastikan agent masih berjalan, alamatnya benar, key sesuai dengan laptop ini, dan browser sudah menerima sertifikat HTTPS agent.</div>
        </div>
      )}

      {st && !connected && (
        <div className="card">
          <div className="row">
            <div className="grow">
              <b>Agent tersambung; workbook belum dibuka.</b>
              <div className="small mut">Anda sudah bisa menampilkan QR dan membuat kode untuk menghubungkan HP.</div>
            </div>
            <button className="btn" onClick={openScan}>📷 QR &amp; kode HP</button>
          </div>
        </div>
      )}

      {needKey && !remoteSite && (
        <div className="card">
          <h2>Kunci akses</h2>
          <div className="small mut">Kunci tampil di Terminal tempat <code>npm run dev</code> dijalankan (setelah <code>?k=</code>), atau di file <code>.scan_key</code>.</div>
          <div className="row" style={{ marginTop: 8 }}>
            <input className="grow" value={keyIn} onChange={(e) => setKeyIn(e.target.value)} placeholder="tempel kunci akses" autoCapitalize="off" autoCorrect="off" />
            <button className="btn" disabled={!keyIn.trim()} onClick={() => { localStorage.setItem("k", keyIn.trim()); setKeyIn(""); setNeedKey(false); setErr(""); void poll(); }}>Simpan</button>
          </div>
        </div>
      )}

      {checks && (
        <div className="card">
          <div className="row"><h2 className="grow" style={{ margin: 0 }}>Cek koneksi Excel</h2>
            <button className="btn ghost" disabled={diagBusy} onClick={runDiagnose}>{diagBusy ? "Memeriksa…" : "Cek lagi"}</button>
            <button className="btn ghost" onClick={() => setChecks(null)}>Tutup</button></div>
          <div style={{ marginTop: 8 }}>
            {checks.map((c, i) => (
              <div key={i} style={{ padding: "6px 0", borderBottom: "1px solid var(--bd)" }}>
                <b style={{ color: c.status === "ok" ? "var(--ok)" : c.status === "warn" ? "var(--warn)" : "var(--err)" }}>{c.status === "ok" ? "✓" : c.status === "warn" ? "⚠" : "✗"}</b> {c.label}
                {c.detail && <span className="small mut"> — {c.detail}</span>}
                {c.fix && c.status !== "ok" && <div className="small" style={{ marginLeft: 18 }}>➜ {c.fix}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {(!remoteSite || (agentUrlSaved && st)) && (!connected || showUp) && (
        <div className="card">
          <h2>1. Upload file Excel (.xlsb)</h2>
          <div className="row">
            <input type="file" className="grow" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button className="btn green" disabled={prog !== null} onClick={upload}>Upload &amp; buka</button>
          </div>
          <label className="small mut" style={{ display: "block", margin: "8px 0" }}>
            <input type="checkbox" checked={fresh} onChange={(e) => setFresh(e.target.checked)} /> Mulai dari No. 1 (kosongkan baris contoh bila itu satu-satunya isi)
          </label>
          {prog !== null && <div className="bar"><div style={{ width: `${prog}%` }} /></div>}
          <div className="small mut">{upMsg}</div>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn ghost" onClick={() => { setShowUp(false); void post({ action: "connect" }).then(setSt).then(() => runDiagnose()); }}>Pakai file yang sudah terbuka di Excel</button>
            <button className="btn ghost" disabled={diagBusy} onClick={runDiagnose}>{diagBusy ? "Memeriksa…" : "Cek koneksi Excel"}</button>
          </div>
        </div>
      )}

      {scanPanel}

      {connected && (
        <>
          <div className="card">
            <div className="row">
              <div className="grow">
                <b>{st!.file || st!.workbook}</b>
                <div className="small mut">{total} baris terisi · sesi ini: {st!.done} baris · HP: <span className={`pill ${st!.phoneOnline ? "ok" : ""}`}>{st!.phoneOnline ? "terhubung" : "belum terhubung"}</span></div>
              </div>
              <button className="btn" onClick={openScan}>📷 Scan</button>
              <button className="btn ghost" onClick={() => { const url = new URL(apiUrl("/api/download"), location.href); url.searchParams.set("k", getKey()); location.href = url.toString(); }}>Unduh .xlsb</button>
              <button className="btn ghost" onClick={() => void post({ action: "save" }).then(setSt)}>Simpan</button>
              <button className="btn ghost" disabled={diagBusy} onClick={runDiagnose}>{diagBusy ? "Memeriksa…" : "Cek koneksi Excel"}</button>
              <button className="btn ghost" onClick={() => setShowUp(true)}>Ganti file</button>
            </div>
          </div>

          <div className="card">
            <h2>Data Excel (Data Entry) <span className="small mut">· terlama di atas · diperbarui otomatis</span></h2>
            <div className="tablewrap">
              <table>
                <thead><tr>{["Nama Petugas", "No", "No. Folder", "Box Lama", "Box A/B", "Kat.", "CIF / Detail 2", "Nama / Unit", "Tanggal / Periode", "Ori/Copy", "Label", "Aksi"].map((h) => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.row} className={`${r.row === newRow ? "new " : ""}${r.empty ? "empty" : ""}`}>
                      <td>{r.operator || "—"}</td><td>{r.no}</td><td>{r.folder}</td><td>{r.boxLama}</td><td>{r.box}</td><td>{r.kategori}</td>
                      <td>{r.cif}</td><td>{r.nama}</td><td>{r.tanggal}</td><td>{r.oriCopy}</td><td>{r.label}</td>
                      <td>{r.empty
                        ? <button className="btn green" disabled={deletingRow !== null || inputRow !== null} onClick={() => void inputLine(r.row, r.no)}>{inputRow === r.row ? "Menyiapkan…" : "Input"}</button>
                        : <button className="btn red" disabled={deletingRow !== null || inputRow !== null} onClick={() => void deleteLine(r.row)}>{deletingRow === r.row ? "Menghapus…" : "Hapus"}</button>}
                      </td>
                    </tr>
                  ))}
                  {!total && <tr><td colSpan={12} className="mut">Belum ada baris terisi. Tekan Scan atau Input untuk mulai.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <details className="card"><summary className="small mut">Log</summary>
        <div className="log">{log.map((m) => <div key={m.id} className={m.level}>{m.t}  {m.msg}</div>)}</div>
      </details>
    </div>
  );
}
