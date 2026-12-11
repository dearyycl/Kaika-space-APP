/**
 * Pesanan yang dipantau pelanggan, disimpan di localStorage perangkat (bertahan saat refresh dan setelah "Pesan Lagi").
 * Bentuk: { items: [{ code, sessionId, table, at }], active: code|null }
 * `code` = kode pantau acak dari server (bukan id order). Fungsi di bawah murni (mudah diuji); hanya load/save yang menyentuh storage.
 */
export const TRACK_KEY = 'kaika.track.v1';
export const TRACK_TTL_MS = 24 * 60 * 60 * 1000; // pesanan lebih dari 24 jam tidak dipantau lagi
export const TRACK_MAX = 10; // sama dengan batas server (OrderTrackingController::MAX_CODES)

export const emptyTracking = () => ({ items: [], active: null });

const validCode = (c) => typeof c === 'string' && /^[A-Za-z0-9]{16,32}$/.test(c);

/** Bersihkan data mentah: buang yang rusak/duplikat/kedaluwarsa, batasi jumlah, pastikan `active` valid. */
export function sanitize(raw, now = Date.now()) {
  const list = Array.isArray(raw?.items) ? raw.items : [];
  const seen = new Set();
  const items = [];
  for (const it of list) {
    if (!it || !validCode(it.code) || seen.has(it.code)) continue;
    const at = Number(it.at) || now;
    if (now - at > TRACK_TTL_MS) continue;
    seen.add(it.code);
    items.push({ code: it.code, sessionId: it.sessionId ?? null, table: it.table ?? null, at });
  }
  const trimmed = items.slice(-TRACK_MAX);
  const active = trimmed.some((i) => i.code === raw?.active) ? raw.active : trimmed.at(-1)?.code ?? null;
  return { items: trimmed, active };
}

/** Tambah pesanan (atau perbarui yang sama). Secara bawaan menjadi pesanan aktif. */
export function addEntry(state, entry, { activate = true, now = Date.now() } = {}) {
  if (!validCode(entry?.code)) return state;
  const others = state.items.filter((i) => i.code !== entry.code);
  const prev = state.items.find((i) => i.code === entry.code);
  const next = { code: entry.code, sessionId: entry.sessionId ?? prev?.sessionId ?? null, table: entry.table ?? prev?.table ?? null, at: prev?.at ?? now };
  const items = [...others, next];
  // lewat batas: buang yang terlama selain yang aktif
  while (items.length > TRACK_MAX) {
    const drop = items.findIndex((i) => i.code !== (activate ? entry.code : state.active));
    items.splice(drop, 1);
  }
  return { items, active: activate ? entry.code : state.active ?? entry.code };
}

export function removeEntry(state, code) {
  const items = state.items.filter((i) => i.code !== code);
  const active = state.active === code ? items.at(-1)?.code ?? null : state.active;
  return { items, active };
}

export function setActive(state, code) {
  return state.items.some((i) => i.code === code) ? { ...state, active: code } : state;
}

function store() {
  try { return window.localStorage; } catch { return null; }
}

export function loadTracking(storage = store()) {
  try {
    const raw = storage?.getItem(TRACK_KEY);
    return raw ? sanitize(JSON.parse(raw)) : emptyTracking();
  } catch {
    return emptyTracking();
  }
}

export function saveTracking(state, storage = store()) {
  try { storage?.setItem(TRACK_KEY, JSON.stringify(state)); } catch { /* penyimpanan diblokir: abaikan */ }
  return state;
}

/** Pintasan: simpan pesanan baru (dari checkout) langsung ke storage dan jadikan aktif. */
export function trackNewOrder(entry, storage = store()) {
  return saveTracking(addEntry(loadTracking(storage), entry), storage);
}

/** Jadikan pesanan aktif di storage (dipakai Payment setelah lunas). */
export function activateTracked(code, storage = store()) {
  return saveTracking(setActive(loadTracking(storage), code), storage);
}

/* ---------- Status pesanan (sisi tampilan) ---------- */

export const STEPS = [
  { id: 'diterima', label: 'Diterima', hint: 'Pembayaran berhasil, pesanan masuk ke dapur/bar.' },
  { id: 'diproses', label: 'Diproses', hint: 'Pesanan sedang disiapkan.' },
  { id: 'selesai', label: 'Siap', hint: 'Pesanan siap, silakan diambil/akan diantar ke meja.' },
];

export const STAGE_LABEL = {
  menunggu_bayar: 'Menunggu pembayaran',
  diterima: 'Diterima',
  diproses: 'Diproses',
  selesai: 'Siap',
  dibatalkan: 'Dibatalkan',
  kedaluwarsa: 'Pembayaran kedaluwarsa',
};

export const stageIndex = (stage) => STEPS.findIndex((s) => s.id === stage);
export const isFinalOrder = (o) => !!o?.final;

/** Kode yang masih perlu di-polling: belum dimuat, atau datanya belum final. */
export function pendingCodes(codes, dataByCode) {
  return codes.filter((c) => !dataByCode[c] || !dataByCode[c].final);
}
