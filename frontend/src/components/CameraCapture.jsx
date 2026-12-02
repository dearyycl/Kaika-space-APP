import { useEffect, useRef, useState } from 'react';

/** Ambil ukuran tampil maksimum 640px, tetap proporsional (fungsi murni agar mudah diuji). */
export function fitSize(w, h, max = 640) {
  if (!w || !h) return { w: max, h: Math.round((max * 3) / 4) };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * k), h: Math.round(h * k) };
}

/**
 * Capture foto absensi: kamera depan (getUserMedia) -> video -> canvas -> Blob JPEG.
 * Bila kamera tidak tersedia/ditolak, tersedia cadangan input file (kamera ponsel lewat capture="user").
 * onCapture(blob, previewUrl)
 */
export default function CameraCapture({ onCapture, onClear, disabled = false }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [state, setState] = useState('idle'); // idle | live | taken | fallback
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState('');

  const stop = () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; };
  useEffect(() => stop, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const start = async () => {
    setErr('');
    if (!navigator.mediaDevices?.getUserMedia) { setState('fallback'); setErr('Kamera tidak didukung peramban ini. Gunakan tombol ambil foto.'); return; }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
      streamRef.current = s;
      setState('live');
      requestAnimationFrame(() => { if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play?.().catch(() => {}); } });
    } catch {
      setState('fallback'); setErr('Izin kamera ditolak/tidak ada kamera. Gunakan tombol ambil foto.');
    }
  };

  const snap = () => {
    const v = videoRef.current;
    const { w, h } = fitSize(v?.videoWidth, v?.videoHeight);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(v, 0, 0, w, h);
    c.toBlob((blob) => {
      if (!blob) { setErr('Gagal mengambil foto, coba lagi.'); return; }
      stop();
      const url = URL.createObjectURL(blob);
      setPreview(url); setState('taken'); onCapture(blob, url);
    }, 'image/jpeg', 0.85);
  };

  const fromFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    setPreview(url); setState('taken'); onCapture(f, url);
  };

  const retake = () => { setPreview(null); setState('idle'); onClear?.(); };

  return (
    <div className="cam">
      {state === 'live' && <video ref={videoRef} className="cam__view" playsInline muted aria-label="Pratinjau kamera" />}
      {state === 'taken' && preview && <img className="cam__view" src={preview} alt="Foto absen" />}
      {(state === 'idle' || state === 'fallback') && <div className="cam__view cam__view--empty" aria-hidden="true">📷</div>}
      {err && <p className="hint" role="status">{err}</p>}
      <div className="cam__actions">
        {state === 'idle' && <button type="button" className="btn btn--primary" disabled={disabled} onClick={start}>Aktifkan kamera</button>}
        {state === 'live' && <button type="button" className="btn btn--primary" onClick={snap}>Ambil foto</button>}
        {state === 'fallback' && (
          <label className="btn btn--primary">Ambil foto<input type="file" accept="image/*" capture="user" hidden onChange={fromFile} /></label>
        )}
        {state === 'taken' && <button type="button" className="btn btn--ghost" onClick={retake}>Ulangi foto</button>}
      </div>
    </div>
  );
}
