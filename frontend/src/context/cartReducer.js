import { linePrice } from '../lib/format.js';

export const initialCart = { items: [], customerName: '', tableNumber: '', tableLocked: false, contact: '', voucher: '' };

/** Kontak pelanggan: email bila ada '@', selain itu nomor HP/WA. Wajib salah satu (self-order). */
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v ?? '').trim());
export const isPhone = (v) => /^[0-9+\-\s()]{8,20}$/.test(String(v ?? '').trim());
export const isValidContact = (v) => isEmail(v) || isPhone(v);

/** Nomor meja dari QR: huruf/angka/strip, 1-10 karakter */
export const isValidTable = (t) => /^[A-Za-z0-9-]{1,10}$/.test(String(t ?? ''));

/** Kunci unik per konfigurasi item supaya item identik digabung */
export function lineKey(line) {
  const tops = [...(line.toppings || [])]
    .filter((t) => t.qty > 0)
    .sort((a, b) => a.id - b.id)
    .map((t) => `${t.id}x${t.qty}`)
    .join(',');
  const vars = [...(line.variants || [])].map((v) => v.id).sort((a, b) => a - b).join(',');
  return [line.menu.id, vars, line.sugar?.id ?? '-', line.ice?.id ?? '-', tops, (line.notes || '').trim()].join('|');
}

/** Ganti satu baris, hitung ulang kuncinya, dan gabungkan bila kini identik dengan baris lain */
function replaceLine(state, oldKey, line) {
  const key = lineKey(line);
  const rest = state.items.filter((i) => i.key !== oldKey);
  const index = state.items.findIndex((i) => i.key === oldKey);
  const dup = rest.find((i) => i.key === key);
  if (dup) {
    return { ...state, items: rest.map((i) => (i.key === key ? { ...i, qty: i.qty + line.qty } : i)) };
  }
  const items = state.items.map((i) => i);
  items[index] = { ...line, key };
  return { ...state, items };
}

export function cartReducer(state, action) {
  switch (action.type) {
    case 'ADD': {
      const line = { ...action.line, toppings: (action.line.toppings || []).filter((t) => t.qty > 0) };
      const key = lineKey(line);
      const exists = state.items.find((i) => i.key === key);
      if (exists) {
        return {
          ...state,
          items: state.items.map((i) => (i.key === key ? { ...i, qty: i.qty + line.qty } : i)),
        };
      }
      return { ...state, items: [...state.items, { ...line, key }] };
    }
    case 'INC':
      return { ...state, items: state.items.map((i) => (i.key === action.key ? { ...i, qty: i.qty + 1 } : i)) };
    case 'DEC':
      return {
        ...state,
        items: state.items
          .map((i) => (i.key === action.key ? { ...i, qty: i.qty - 1 } : i))
          .filter((i) => i.qty > 0),
      };
    case 'SET_QTY': {
      // ketik jumlah langsung; <= 0 berarti hapus baris
      const qty = Math.floor(Number(action.qty));
      if (!Number.isFinite(qty)) return state;
      return {
        ...state,
        items: state.items
          .map((i) => (i.key === action.key ? { ...i, qty } : i))
          .filter((i) => i.qty > 0),
      };
    }
    case 'SET_TOPPING_QTY': {
      // ubah jumlah satu add-on (mis. Sambel x12) tanpa batas atas; 0 = lepas add-on
      const qty = Math.max(0, Math.floor(Number(action.qty)));
      if (!Number.isFinite(qty)) return state;
      const target = state.items.find((i) => i.key === action.key);
      if (!target) return state;
      const toppings = target.toppings
        .map((t) => (t.id === action.toppingId ? { ...t, qty } : t))
        .filter((t) => t.qty > 0);
      return replaceLine(state, action.key, { ...target, toppings });
    }
    case 'REPLACE':
      // simpan hasil edit lengkap (gula/es/add-on/catatan) dari lembar kustomisasi
      return state.items.some((i) => i.key === action.key)
        ? replaceLine(state, action.key, { ...action.line, toppings: (action.line.toppings || []).filter((t) => t.qty > 0) })
        : state;
    case 'REMOVE':
      return { ...state, items: state.items.filter((i) => i.key !== action.key) };
    case 'SET_CUSTOMER':
      return {
        ...state,
        customerName: action.name ?? state.customerName,
        contact: action.contact ?? state.contact,
        voucher: action.voucher ?? state.voucher,
        // meja hasil scan QR tidak bisa diubah
        tableNumber: state.tableLocked ? state.tableNumber : action.table ?? state.tableNumber,
      };
    case 'LOCK_TABLE':
      return isValidTable(action.table)
        ? { ...state, tableNumber: String(action.table), tableLocked: true }
        : state;
    case 'RESET':
      // sesi dihapus total, kecuali meja dari QR (meja fisik tidak berubah)
      return state.tableLocked
        ? { ...initialCart, tableNumber: state.tableNumber, tableLocked: true }
        : { ...initialCart };
    default:
      return state;
  }
}

export const cartCount = (state) => state.items.reduce((s, i) => s + i.qty, 0);
export const cartTotal = (state) =>
  state.items.reduce((s, i) => s + linePrice(i), 0);

/** Payload sesuai API Laravel */
export function toOrderPayload(state, paymentMethod) {
  const contact = String(state.contact || '').trim();
  return {
    customer_name: state.customerName.trim(),
    table_number: String(state.tableNumber).trim(),
    payment_method: paymentMethod,
    ...(contact ? (isEmail(contact) ? { customer_email: contact } : { customer_phone: contact }) : {}),
    ...(String(state.voucher || '').trim() ? { voucher_code: state.voucher.trim().toUpperCase() } : {}),
    items: state.items.map((i) => ({
      menu_id: i.menu.id,
      quantity: i.qty,
      notes: (i.notes || '').trim() || null,
      selected_variants: (i.variants || []).map((v) => v.id),
      selected_options: [
        ...(i.sugar ? [{ id: i.sugar.id, qty: 1 }] : []),
        ...(i.ice ? [{ id: i.ice.id, qty: 1 }] : []),
        ...i.toppings.filter((t) => t.qty > 0).map((t) => ({ id: t.id, qty: t.qty })),
      ],
    })),
  };
}
