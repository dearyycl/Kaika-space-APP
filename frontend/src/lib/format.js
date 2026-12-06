/** Format angka ke Rupiah: 25000 -> "Rp 25.000" */
export function formatRupiah(value) {
  const n = Number(value) || 0;
  return 'Rp ' + Math.round(n).toLocaleString('id-ID');
}

/** Harga satuan = harga menu + total topping (harga x qty topping) */
export function unitPrice(menuPrice, toppings = []) {
  const extra = toppings.reduce((s, t) => s + (Number(t.price) || 0) * (Number(t.qty) || 0), 0);
  return (Number(menuPrice) || 0) + extra;
}

export function lineTotal(menuPrice, toppings, qty) {
  return unitPrice(menuPrice, toppings) * Math.max(0, Number(qty) || 0);
}

/** Menu minuman jika punya opsi sugar/ice */
export function hasOptionType(menu, type) {
  return Array.isArray(menu?.options) && menu.options.some((o) => o.type === type);
}

/** Urutan brand: minuman (Kaika Space) dulu, lalu makanan (The Midday). Brand lain di belakang. */
export const BRAND_ORDER = ['Kaika Space', 'The Midday'];
const brandRank = (b) => {
  const i = BRAND_ORDER.indexOf(b);
  return i === -1 ? (b ? BRAND_ORDER.length : -1) : i; // tanpa brand = tidak dipaksa urut
};

/** Urutkan kategori: Kaika Space dulu, lalu The Midday; di dalam brand ikut sort_order. Stabil. */
export function sortCategories(categories = []) {
  return categories
    .map((c, idx) => ({ c, idx }))
    .sort((a, b) => {
      const ra = brandRank(a.c.brand);
      const rb = brandRank(b.c.brand);
      if (ra !== -1 && rb !== -1 && ra !== rb) return ra - rb;
      return a.idx - b.idx;
    })
    .map((x) => x.c);
}

/** Filter "Most ..." yang dikelola admin lewat flag di tabel menus */
export const TAG_FILTERS = [
  { key: 'recommended', label: 'Most Recommended', field: 'is_recommended', icon: '★' },
  { key: 'popular', label: 'Most Popular', field: 'is_popular', icon: '🔥' },
  { key: 'liked', label: 'Most Liked', field: 'is_liked', icon: '♥' },
];

export const SORT_OPTIONS = [
  { key: 'price_asc', label: 'Termurah' },
  { key: 'price_desc', label: 'Termahal' },
];

/** Tag aktif pada sebuah menu (untuk lencana di kartu) */
export function menuTags(menu) {
  return TAG_FILTERS.filter((t) => menu?.[t.field]);
}

/**
 * Terapkan filter tag + urutan harga. Harga SELALU dibaca dari data DB, tanpa pengaturan manual.
 * view = { tag: null | 'recommended' | 'popular' | 'liked', sort: null | 'price_asc' | 'price_desc' }
 */
export function applyMenuView(menus = [], view = {}) {
  const tag = TAG_FILTERS.find((t) => t.key === view.tag);
  let out = tag ? menus.filter((m) => Boolean(m[tag.field])) : menus.slice();
  if (view.sort === 'price_asc') out = out.sort((a, b) => Number(a.price) - Number(b.price));
  if (view.sort === 'price_desc') out = out.sort((a, b) => Number(b.price) - Number(a.price));
  return out;
}

/** Kelompokkan menu per kategori (minuman dulu), opsional dengan filter/urutan */
export function groupMenusByCategory(categories = [], menus = [], view = {}) {
  const visible = applyMenuView(menus, view);
  return sortCategories(categories)
    .map((c) => ({ ...c, items: visible.filter((m) => m.category_id === c.id) }))
    .filter((c) => c.items.length > 0);
}

/** Skala sumbu "rapi" untuk grafik: [0, step, 2*step, ...] sampai >= max */
export function niceTicks(max, count = 4) {
  const m = Number(max) || 0;
  if (m <= 0) return [0, 1];
  const raw = m / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
  const ticks = [];
  for (let v = 0; v < m + step; v += step) ticks.push(v);
  return ticks;
}

/** Angka ringkas untuk sumbu: 1.500.000 -> "1,5jt", 25.000 -> "25rb" */
export function compactRupiah(v) {
  const n = Number(v) || 0;
  const trim = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
  if (n >= 1_000_000) return `${trim(n / 1_000_000)}jt`;
  if (n >= 1_000) return `${trim(n / 1_000)}rb`;
  return String(n);
}

export const METHOD_LABEL = {
  cash: 'Tunai',
  qris: 'QRIS',
  qris_manual: 'QRIS Manual',
  edc_bri: 'EDC BRI',
  edc_mandiri: 'EDC Mandiri',
  transfer_bca: 'Transfer BCA',
  debit: 'Debit',
};

/** Selisih harga varian (ukuran/suhu/jenis) yang dipilih pada satu baris keranjang */
export function variantSum(variants = []) {
  return variants.reduce((s, v) => s + (Number(v.price) || 0), 0);
}

/** Total satu baris keranjang: (harga dasar + varian + add-on) x jumlah */
export function linePrice(line) {
  return lineTotal((Number(line.menu.price) || 0) + variantSum(line.variants), line.toppings || [], line.qty);
}

/** Teks opsi satu baris keranjang: varian • gula • es • add-on */
export function lineOptionsText(line) {
  return [
    ...(line.variants || []).map((v) => v.name),
    line.sugar?.name,
    line.ice?.name,
    ...(line.toppings || []).map((t) => `${t.name} x${t.qty}`),
  ]
    .filter(Boolean)
    .join(' • ');
}

/**
 * Waktu habis sesi (ms epoch) untuk countdown. Utamakan `expires_in` (sisa detik dari server) sehingga
 * tidak bergantung pada zona waktu server/jam perangkat; jatuh ke `expires_at` bila tidak ada.
 */
export function expiryDeadline(session, now = Date.now()) {
  if (session && Number.isFinite(Number(session.expires_in)) && session.expires_in !== null && session.expires_in !== '') {
    return now + Number(session.expires_in) * 1000;
  }
  return new Date(session?.expires_at).getTime();
}

/** Zona waktu bisnis untuk jam yang ditampilkan di UI (WITA, Makassar). */
export const BUSINESS_TZ = 'Asia/Makassar';

export function formatCountdown(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function validateCheckout({ name, table, itemCount }) {
  const errors = {};
  if (!itemCount) errors.cart = 'Keranjang masih kosong.';
  if (!String(name || '').trim()) errors.name = 'Nama wajib diisi.';
  if (!String(table || '').trim()) errors.table = 'Nomor meja wajib diisi.';
  return errors;
}
