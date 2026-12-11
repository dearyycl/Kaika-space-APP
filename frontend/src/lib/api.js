const BASE = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '');

const TOKEN_KEY = 'kaika_admin_token';
export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export const setToken = (t) => {
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, t);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* sessionStorage tidak tersedia */
  }
};

/** Peran akun yang sedang masuk: 'cashier' (Kasir), 'manager' (Manajemen/Pengelola) atau 'owner' (Owner) */
const ROLE_KEY = 'kaika_admin_role';
const NAME_KEY = 'kaika_admin_name';
export const getRole = () => sessionStorage.getItem(ROLE_KEY) || 'cashier';
export const getAdminName = () => sessionStorage.getItem(NAME_KEY) || '';

/** Hapus token, role, dan nama. Aman dipanggil kapan saja (tidak pernah melempar error). */
export function clearSession() {
  try {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(ROLE_KEY);
    sessionStorage.removeItem(NAME_KEY);
  } catch {
    /* sessionStorage tidak tersedia */
  }
}

/**
 * Simpan sesi login. Aman untuk null / undefined / {} (=> sesi dihapus) dan menerima
 * { token, role, name } maupun { data: { token, role, name } }.
 */
export function setSession(session) {
  const root = session && typeof session === 'object' ? session : {};
  const s = root.data && typeof root.data === 'object' ? root.data : root;
  if (!s.token) {
    clearSession();
    return;
  }
  setToken(s.token);
  try {
    sessionStorage.setItem(ROLE_KEY, s.role || 'cashier');
    sessionStorage.setItem(NAME_KEY, s.name || '');
  } catch {
    /* sessionStorage tidak tersedia */
  }
}

/** Pemberitahuan sesi habis (401 dari endpoint ber-auth): Admin.jsx mendengarkan lalu kembali ke layar Login. */
const expiredListeners = new Set();
export function onAuthExpired(fn) {
  expiredListeners.add(fn);
  return () => expiredListeners.delete(fn);
}
function notifyExpired() {
  expiredListeners.forEach((fn) => {
    try { fn(); } catch { /* abaikan */ }
  });
}

async function request(path, { method = 'GET', body, auth = false, form = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`;
  let payload;
  if (body !== undefined) {
    if (form) payload = body;
    else {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
  }
  const res = await fetch(`${BASE}/api${path}`, { method, headers, body: payload });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* respon kosong */
  }
  if (!res.ok) {
    const err = new Error(data?.message || `Permintaan gagal (${res.status})`);
    err.status = res.status;
    err.errors = data?.errors;
    if (res.status === 401 && auth) {
      clearSession(); // token tidak valid/kedaluwarsa: bersihkan sekali, semua pemanggil berhenti memakai token lama
      notifyExpired();
    }
    throw err;
  }
  return data;
}

/** URL gambar dari DB: absolut dipakai apa adanya, path relatif diawali BASE */
export function imageSrc(url) {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return `${BASE}${url.startsWith('/') ? '' : '/'}${url}`;
}

/** GET terautentikasi dengan query (parameter kosong dibuang) */
function get(path, params = {}) {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));
  const q = new URLSearchParams(clean).toString();
  return request(`${path}${q ? `?${q}` : ''}`, { auth: true });
}

export const api = {
  categories: () => request('/categories'),
  menus: () => request('/menus'),
  checkVoucher: (code, subtotal) => request('/vouchers/check', { method: 'POST', body: { code, subtotal } }),
  createQris: (payload) => request('/payments/qris', { method: 'POST', body: payload }),
  getPayment: (id) => request(`/payments/${id}`),
  // Pantau pesanan pelanggan: kode pantau acak (maks. 10), mengembalikan { data, missing }
  trackOrders: (codes) => request(`/track?codes=${encodeURIComponent(codes.join(','))}`),

  login: (password, role = 'cashier') =>
    request('/admin/login', { method: 'POST', body: { password, role } }),
  logout: async () => {
    try {
      await request('/admin/logout', { method: 'POST', body: {}, auth: true });
    } catch (e) {
      if (e?.status !== 401) throw e; // 401 = sesi sudah berakhir: anggap berhasil
    } finally {
      clearSession();
    }
    return { ok: true };
  },
  adminOrders: () => request('/admin/orders', { auth: true }),
  setOrderStatus: (id, kitchen_status) =>
    request(`/admin/orders/${id}/status`, { method: 'PATCH', body: { kitchen_status }, auth: true }),
  posOrder: (payload) => request('/admin/orders', { method: 'POST', body: payload, auth: true }),
  deleteOrder: (id) => request(`/admin/orders/${id}`, { method: 'DELETE', auth: true }),
  markOrderPaid: (id, payments) => request(`/admin/orders/${id}/paid`, { method: 'PATCH', body: payments ? { payments } : {}, auth: true }),
  sendKitchen: (id, claim = false) => request(`/admin/orders/${id}/send-kitchen`, { method: 'POST', body: claim ? { claim: true } : {}, auth: true }),
  adjustOrder: (id, body) => request(`/admin/orders/${id}/adjust`, { method: 'POST', body, auth: true }),
  posQris: (payload) => request('/admin/pos/qris', { method: 'POST', body: payload, auth: true }),
  checkPosQris: (id) => request(`/admin/pos/qris/${id}`, { auth: true }),
  simulatePaid: (id) => request(`/payments/${id}/simulate-paid`, { method: 'POST', body: {} }),
  adminMenus: () => request('/admin/menus', { auth: true }),
  saveMenu: (id, formData) => {
    if (id) formData.append('_method', 'PUT');
    return request(id ? `/admin/menus/${id}` : '/admin/menus', {
      method: 'POST',
      body: formData,
      form: true,
      auth: true,
    });
  },
  toggleMenu: (id) => request(`/admin/menus/${id}/toggle`, { method: 'PATCH', body: {}, auth: true }),
  deleteMenu: (id) => request(`/admin/menus/${id}`, { method: 'DELETE', auth: true }),
  expenses: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/admin/expenses${q ? `?${q}` : ''}`, { auth: true });
  },
  addExpense: (payload) => request('/admin/expenses', { method: 'POST', body: payload, auth: true }),
  deleteExpense: (id) => request(`/admin/expenses/${id}`, { method: 'DELETE', auth: true }),
  report: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/admin/reports${q ? `?${q}` : ''}`, { auth: true });
  },

  // ----- Kasir: ketersediaan, log, shift -----
  availability: () => request('/admin/availability', { auth: true }),
  todayOrders: () => request('/admin/orders/today', { auth: true }),
  logOverview: (params = {}) => get('/admin/logs/overview', params),
  shiftCurrent: () => request('/admin/shifts/current', { auth: true }),
  shiftOpen: (body) => request('/admin/shifts/open', { method: 'POST', body, auth: true }),
  shiftCash: (body) => request('/admin/shifts/cash', { method: 'POST', body, auth: true }),
  shiftClose: (body) => request('/admin/shifts/close', { method: 'POST', body, auth: true }),
  shifts: (params = {}) => get('/admin/shifts', params),

  // ----- Manajemen / Owner -----
  productReport: (params = {}) => get('/admin/reports/product', params),
  categoriesAdmin: () => request('/categories'),
  saveCategory: (id, body) => request(id ? `/admin/categories/${id}` : '/admin/categories', { method: id ? 'PUT' : 'POST', body, auth: true }),
  deleteCategory: (id) => request(`/admin/categories/${id}`, { method: 'DELETE', auth: true }),
  recipe: (menuId) => request(`/admin/menus/${menuId}/recipe`, { auth: true }),
  saveRecipe: (menuId, items) => request(`/admin/menus/${menuId}/recipe`, { method: 'PUT', body: { items }, auth: true }),
  inventory: (params = {}) => get('/admin/inventory', params),
  ingredients: () => request('/admin/ingredients', { auth: true }),
  saveIngredient: (id, body) => request(id ? `/admin/ingredients/${id}` : '/admin/ingredients', { method: id ? 'PUT' : 'POST', body, auth: true }),
  deleteIngredient: (id) => request(`/admin/ingredients/${id}`, { method: 'DELETE', auth: true }),
  moveStock: (id, body) => request(`/admin/ingredients/${id}/stock`, { method: 'POST', body, auth: true }),
  countStock: (id, body) => request(`/admin/ingredients/${id}/count`, { method: 'POST', body, auth: true }),
  suppliers: () => request('/admin/suppliers', { auth: true }),
  saveSupplier: (body) => request('/admin/suppliers', { method: 'POST', body, auth: true }),
  purchases: () => request('/admin/purchases', { auth: true }),
  addPurchase: (body) => request('/admin/purchases', { method: 'POST', body, auth: true }),
  vouchers: () => request('/admin/vouchers', { auth: true }),
  saveVoucher: (id, body) => request(id ? `/admin/vouchers/${id}` : '/admin/vouchers', { method: id ? 'PUT' : 'POST', body, auth: true }),
  deleteVoucher: (id) => request(`/admin/vouchers/${id}`, { method: 'DELETE', auth: true }),
  customers: (params = {}) => get('/admin/customers', params),

  // ----- Kehadiran -----
  // ----- Portal absen karyawan (publik; dari HP karyawan, wajib PIN + foto) -----
  absenEmployees: () => request('/absen/employees'),
  absenStatus: ({ employeeId, pin }) => request('/absen/status', { method: 'POST', body: { employee_id: Number(employeeId), pin } }),
  absenPunch: (kind, { employeeId, pin, photo }) => {
    const fd = new FormData();
    fd.append('employee_id', employeeId);
    fd.append('pin', pin);
    fd.append('photo', photo, 'absen.jpg');
    return request(`/absen/check-${kind}`, { method: 'POST', body: fd, form: true });
  },
  dashboard: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return request(`/admin/dashboard${q ? `?${q}` : ''}`, { auth: true });
  },
  employees: () => request('/admin/employees', { auth: true }),
  saveEmployee: (id, body) => request(id ? `/admin/employees/${id}` : '/admin/employees', { method: id ? 'PUT' : 'POST', body, auth: true }),
  deleteEmployee: (id) => request(`/admin/employees/${id}`, { method: 'DELETE', auth: true }),
  attendance: (params = {}) => get('/admin/attendance', params),
  attendanceManual: (body) => request('/admin/attendance/manual', { method: 'POST', body, auth: true }),
  attendanceUpdate: (id, body) => request(`/admin/attendance/${id}`, { method: 'PATCH', body, auth: true }),
};
