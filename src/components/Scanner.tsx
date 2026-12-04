"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { findBarcodes, LIVE_ANGLES, loadImage, processPhoto, readLive, type Source } from "@/lib/vision/browser";
import { describeRejected, extractFor, type Candidate, type Expect, type Patterns } from "@/lib/vision/extract";

interface Props {
  expect: Expect;
  patterns: Patterns;
  /** langkah ini menerima barcode otomatis dari pratinjau langsung (box, folder, CIF) */
  live: boolean;
  busy: boolean;
  /** barcode cocok & aman -> kirim langsung */
  onAuto: (value: string) => void;
  /** pengguna memilih kandidat dari hasil foto */
  onPick: (value: string, c: Candidate) => void;
}

type Result = { cands: Candidate[]; rejected: string; thumb: string; usedOcr: boolean; hits: number };

const HINT: Record<Expect, string> = {
  box: "Arahkan ke barcode box (8 digit). Barcode miring/kecil? tekan Foto & baca.",
  folder: "Arahkan ke barcode folder (10 digit). Kecil/miring? tekan Foto & baca.",
  cif: "Posisikan No. CIF tulisan tangan/cetak di dalam kotak tipis dan pastikan fokus, atau tekan Foto & baca teks.",
  name: "Posisikan satu baris nama nasabah di dalam kotak tipis dan pastikan fokus, lalu tekan Foto & baca teks.",
  date: "Foto bagian tanggal pada dokumen, lalu pilih tanggal yang benar.",
  text: "Foto bagian teks pada dokumen, lalu pilih baris yang benar.",
  none: "",
};

const FOCUS_AREA = { x: 0.05, y: 0.39, width: 0.9, height: 0.22 };

function cropToFocusArea(src: Source, displayAspect: number): Source {
  let visibleWidth = src.width;
  let visibleHeight = src.height;
  if (src.width / src.height > displayAspect) visibleWidth = src.height * displayAspect;
  else visibleHeight = src.width / displayAspect;

  const sx = (src.width - visibleWidth) / 2 + FOCUS_AREA.x * visibleWidth;
  const sy = (src.height - visibleHeight) / 2 + FOCUS_AREA.y * visibleHeight;
  const sw = FOCUS_AREA.width * visibleWidth;
  const sh = FOCUS_AREA.height * visibleHeight;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sw));
  canvas.height = Math.max(1, Math.round(sh));
  canvas.getContext("2d")!.drawImage(src.el, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return { el: canvas, width: canvas.width, height: canvas.height };
}

export default function Scanner({ expect, patterns, live, busy, onAuto, onPick }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraAttempt = useRef(0);
  const startingRef = useRef(false);
  const [on, setOn] = useState(false);
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState("");
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [liveMsg, setLiveMsg] = useState("");
  const cancel = useRef(false);
  const last = useRef({ v: "", t: 0 });
  const props = useRef({ expect, patterns, live, busy, onAuto });
  props.current = { expect, patterns, live, busy, onAuto };
  const workingRef = useRef(false);
  workingRef.current = working;

  const stopCamera = useCallback((updateState = true) => {
    cameraAttempt.current += 1;
    startingRef.current = false;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (updateState) {
      setOn(false);
      setStarting(false);
    }
  }, []);

  async function startCamera() {
    if (startingRef.current || streamRef.current) return;
    setErr("");
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      setErr("Kamera langsung butuh HTTPS. Pakai tombol 'Foto dari kamera HP' di bawah (tetap bisa).");
      return;
    }
    const attempt = ++cameraAttempt.current;
    startingRef.current = true;
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (attempt !== cameraAttempt.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const v = videoRef.current;
      if (!v) throw new Error("Pratinjau kamera belum siap.");
      v.srcObject = stream;
      setOn(true);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      if (attempt !== cameraAttempt.current) return;
      await v.play();
      if (attempt !== cameraAttempt.current) return;
      try {
        await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] });
      } catch {
        /* tidak semua perangkat mendukung */
      }
      localStorage.setItem("camOk", "1");
    } catch (e) {
      if (attempt === cameraAttempt.current) {
        streamRef.current?.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        if (videoRef.current) videoRef.current.srcObject = null;
        localStorage.removeItem("camOk");
        setOn(false);
        const error = e instanceof Error ? e : new Error(String(e));
        if (error.name === "AbortError") {
          setErr("Permintaan kamera dibatalkan browser. Ketuk Nyalakan kamera lagi; jika berulang, tutup aplikasi lain yang memakai kamera.");
        } else if (error.name === "NotAllowedError" || error.name === "SecurityError") {
          setErr("Izin kamera ditolak. Izinkan akses kamera untuk situs ini di pengaturan browser, lalu coba lagi.");
        } else if (error.name === "NotFoundError") {
          setErr("Kamera tidak ditemukan pada perangkat ini. Gunakan tombol 'Foto dari kamera HP'.");
        } else if (error.name === "NotReadableError") {
          setErr("Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut, lalu coba lagi.");
        } else {
          setErr(`Kamera gagal (${error.name || "Error"}): ${error.message}. Coba lagi atau gunakan 'Foto dari kamera HP'.`);
        }
      }
    } finally {
      if (attempt === cameraAttempt.current) {
        startingRef.current = false;
        setStarting(false);
      }
    }
  }

  useEffect(() => {
    if (localStorage.getItem("camOk") === "1") void startCamera();
    return () => stopCamera(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- pembacaan langsung: satu frame tiap ~0,4 dtk ----
  useEffect(() => {
    if (!on || !live) return;
    let stop = false;
    let n = 0;
    const tick = async () => {
      const p = props.current;
      const v = videoRef.current;
      if (!stop && v && !p.busy && !workingRef.current && p.live) {
        try {
          const codes = await readLive(v, LIVE_ANGLES[n++ % LIVE_ANGLES.length], p.expect === "cif" ? FOCUS_AREA : undefined);
          if (codes.length) {
            const ex = extractFor(p.expect, { barcodes: codes, lines: [] }, p.patterns);
            const ok = ex.candidates.find((c) => c.source === "barcode");
            const now = Date.now();
            if (ok) {
              if (!(ok.value === last.current.v && now - last.current.t < 2500)) {
                last.current = { v: ok.value, t: now };
                setLiveMsg("");
                p.onAuto(ok.value);
              }
            } else if (ex.rejected.length) {
              setLiveMsg(describeRejected(p.expect, ex.rejected));
            }
          }
        } catch {
          /* frame gagal dibaca: abaikan */
        }
      }
      if (!stop) setTimeout(tick, 250);
    };
    const id = setTimeout(tick, 250);
    return () => {
      stop = true;
      clearTimeout(id);
    };
  }, [on, live]);

  // reset hasil saat pindah langkah
  useEffect(() => {
    setResult(null);
    setLiveMsg("");
    setStatus("");
  }, [expect]);

  const runPhoto = useCallback(async (src: Source, thumb: string) => {
    setWorking(true);
    setResult(null);
    cancel.current = false;
    setStatus("Memproses foto…");
    try {
      const r = await processPhoto(src, props.current.expect, props.current.patterns, setStatus, () => cancel.current);
      const barcode = r.extraction.candidates.filter((c) => c.source === "barcode");
      if (barcode.length === 1 && props.current.expect !== "name" && props.current.expect !== "date" && props.current.expect !== "text") {
        props.current.onAuto(barcode[0].value); // satu barcode cocok -> langsung dipakai
      }
      setResult({ cands: r.extraction.candidates, rejected: describeRejected(props.current.expect, r.extraction.rejected), thumb, usedOcr: r.usedOcr, hits: r.hits.length });
    } catch (e) {
      setErr(`Gagal memproses foto: ${(e as Error).message}`);
    }
    setStatus("");
    setWorking(false);
  }, []);

  /** Ambil foto penuh dari kamera yang sedang menyala. */
  async function shoot() {
    const v = videoRef.current;
    if (!on || !v) return fileRef.current?.click();
    setErr("");
    let blob: Blob | null = null;
    try {
      const track = streamRef.current?.getVideoTracks()[0];
      const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto(): Promise<Blob> } }).ImageCapture;
      if (track && IC) blob = await new IC(track).takePhoto(); // resolusi penuh + autofokus (Android/Chrome)
    } catch {
      blob = null;
    }
    if (!blob) {
      const c = document.createElement("canvas");
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext("2d")!.drawImage(v, 0, 0);
      blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/jpeg", 0.95));
    }
    if (blob) await fromBlob(blob, expect === "cif" || expect === "name");
  }

  async function fromBlob(blob: Blob, focus = false) {
    const { src, url } = await loadImage(blob);
    const preview = videoRef.current?.getBoundingClientRect();
    const displayAspect = preview && preview.height > 0 ? preview.width / preview.height : src.width / src.height;
    await runPhoto(focus ? cropToFocusArea(src, displayAspect) : src, url);
  }

  const fileRef = useRef<HTMLInputElement>(null);
  const label = expect === "name" || expect === "date" || expect === "text" || expect === "cif" ? "📸 Foto & baca teks" : "📸 Foto & baca barcode";
  const showFocus = expect === "cif" || expect === "name";

  return (
    <div className="cam">
      <div className="small mut" style={{ marginBottom: 6 }}>{HINT[expect]}</div>
      <div className="cam-preview" style={{ display: on ? "block" : "none" }}>
        <video ref={videoRef} playsInline muted style={{ display: "block", width: "100%", borderRadius: 12, background: "#000", maxHeight: 260, objectFit: "cover" }} />
        {showFocus && <div className="cam-focus" aria-hidden="true" />}
      </div>
      <div className="row" style={{ marginTop: 6 }}>
        <button className="btn grow" disabled={working || busy} onClick={shoot}>{working ? "Memproses…" : label}</button>
        <button className={on ? "btn gray" : "btn green"} onClick={() => { if (starting || on) stopCamera(); else void startCamera(); }}>{starting ? "Batalkan" : on ? "Matikan kamera" : "Nyalakan kamera"}</button>
      </div>
      <div className="row">
        <button className="btn ghost grow" disabled={working} onClick={() => fileRef.current?.click()}>🖼 Foto dari kamera HP / galeri</button>
        {working && <button className="btn ghost" onClick={() => (cancel.current = true)}>Batal</button>}
      </div>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void fromBlob(f); }} />
      {status && <div className="note">{status}</div>}
      {liveMsg && !result && <div className="note warn">{liveMsg}</div>}
      {err && <div className="note err">{err}</div>}

      {result && (
        <div className="card" style={{ margin: "8px 0 0", padding: 10 }}>
          <div className="row" style={{ alignItems: "flex-start" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={result.thumb} alt="foto" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8 }} />
            <div className="grow small mut">
              {result.cands.length ? `Terbaca ${result.cands.length} kemungkinan${result.usedOcr ? " (dari teks)" : ""}. Ketuk yang benar:` : result.usedOcr ? "Tidak ada yang cocok di foto. Foto ulang lebih dekat/terang, atau ketik manual." : "Barcode tidak terbaca. Foto ulang lebih dekat/terang, atau ketik manual."}
            </div>
          </div>
          {result.rejected && <div className="note warn">{result.rejected}</div>}
          <div style={{ marginTop: 6 }}>
            {result.cands.slice(0, 6).map((c) => (
              <button key={c.value} className="item" style={{ borderRadius: 10, border: "1px solid var(--bd)", marginBottom: 6 }} disabled={busy} onClick={() => { onPick(c.value, c); setResult(null); }}>
                <span style={{ fontWeight: 700, fontSize: 17 }}>{c.value}</span>
                <span className="lab">{c.source === "barcode" ? "barcode" : "teks"}{c.note ? ` · ${c.note}` : ""}</span>
              </button>
            ))}
          </div>
          <button className="btn ghost" style={{ width: "100%" }} onClick={() => setResult(null)}>Tutup</button>
        </div>
      )}
    </div>
  );
}

// dipakai pengujian manual / komponen lain
export { findBarcodes };
