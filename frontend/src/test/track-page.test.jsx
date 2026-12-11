import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Track from '../pages/Track.jsx';
import { CartProvider } from '../context/CartContext.jsx';
import { api } from '../lib/api.js';
import { saveTracking, loadTracking } from '../lib/tracking.js';

const A = 'AAAAAAAAAAAAAAAAAAAA';
const B = 'BBBBBBBBBBBBBBBBBBBB';
const item = { menu_name: 'Latte', quantity: 2, unit_price: 25000, options_text: 'Oat milk', notes: 'less sweet' };
const order = (code, over = {}) => ({
  code, kind: 'order', order_number: code === A ? 'KM-0001' : 'KM-0002', stage: 'diterima', final: false, table_number: '7',
  created_at: '2026-12-07 10:00', items: [item], discount_amount: 0, voucher_code: null, total_amount: 50000,
  payment: { method: 'qris', status: 'paid', paid_at: '2026-12-07 10:01' }, session_id: null, expires_in: null, ...over,
});

const mount = () => render(
  <MemoryRouter initialEntries={['/pesanan']}>
    <CartProvider>
      <Routes>
        <Route path="/pesanan" element={<Track />} />
        <Route path="/menu" element={<p>HALAMAN MENU</p>} />
        <Route path="/payment/:id" element={<p>HALAMAN BAYAR</p>} />
      </Routes>
    </CartProvider>
  </MemoryRouter>
);

describe('Halaman Pantau Pesanan', () => {
  beforeEach(() => {
    localStorage.clear();
    saveTracking({ items: [{ code: A, sessionId: 1, table: '7', at: Date.now() }, { code: B, sessionId: 2, table: '7', at: Date.now() }], active: A });
  });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('menampilkan progres, rincian item/varian/catatan, total dan pembayaran', async () => {
    vi.spyOn(api, 'trackOrders').mockResolvedValue({ data: [order(A), order(B)], missing: [] });
    mount();
    expect(await screen.findByRole('heading', { name: 'KM-0001' })).toBeInTheDocument();
    expect(screen.getByText('Oat milk')).toBeInTheDocument();
    expect(screen.getByText(/Catatan: less sweet/)).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Progres pesanan' })).toBeInTheDocument();
    expect(screen.getByText(/QRIS • Lunas/)).toBeInTheDocument();
  });

  it('switcher berpindah pesanan tanpa menghapus yang lain, "Pesan Lagi" ke /menu dan daftar tetap', async () => {
    vi.spyOn(api, 'trackOrders').mockResolvedValue({ data: [order(A), order(B, { stage: 'diproses' })], missing: [] });
    mount();
    await screen.findByRole('heading', { name: 'KM-0001' });
    await userEvent.click(screen.getByRole('tab', { name: /KM-0002/ }));
    expect(screen.getByRole('heading', { name: 'KM-0002' })).toBeInTheDocument();
    expect(loadTracking().active).toBe(B);
    await userEvent.click(screen.getByRole('button', { name: /Pesan Lagi/ }));
    expect(screen.getByText('HALAMAN MENU')).toBeInTheDocument();
    expect(loadTracking().items).toHaveLength(2);
  });

  it('polling hanya untuk pesanan belum final dan berhenti setelah semuanya final', async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(api, 'trackOrders')
      .mockResolvedValueOnce({ data: [order(A), order(B, { stage: 'selesai', final: true })], missing: [] })
      .mockResolvedValue({ data: [order(A, { stage: 'selesai', final: true })], missing: [] });
    mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[1][0]).toEqual([A]); // B sudah final: tidak di-poll lagi
    const n = spy.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(spy).toHaveBeenCalledTimes(n); // semua final: berhenti
  });

  it('berhenti polling saat unmount', async () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(api, 'trackOrders').mockResolvedValue({ data: [order(A), order(B)], missing: [] });
    const { unmount } = mount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    unmount();
    const n = spy.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(spy).toHaveBeenCalledTimes(n);
  });

  it('sesi menunggu bayar: countdown dan tombol bayar; kode yang hilang di server dibuang dari daftar', async () => {
    vi.spyOn(api, 'trackOrders').mockResolvedValue({
      data: [order(A, { kind: 'session', order_number: null, stage: 'menunggu_bayar', payment: { method: 'qris', status: 'waiting', paid_at: null }, session_id: 1, expires_in: 120 })],
      missing: [B],
    });
    mount();
    expect(await screen.findByRole('timer')).toHaveTextContent('02:00');
    await userEvent.click(screen.getByRole('button', { name: /Bayar Sekarang/ }));
    expect(screen.getByText('HALAMAN BAYAR')).toBeInTheDocument();
    expect(loadTracking().items.map((i) => i.code)).toEqual([A]);
  });

  it('pesanan final bisa dihapus dari pantauan; daftar kosong menampilkan ajakan memesan', async () => {
    saveTracking({ items: [{ code: A, sessionId: 1, table: '7', at: Date.now() }], active: A });
    vi.spyOn(api, 'trackOrders').mockResolvedValue({ data: [order(A, { stage: 'selesai', final: true })], missing: [] });
    mount();
    await userEvent.click(await screen.findByRole('button', { name: 'Hapus dari pantauan' }));
    expect(screen.getByText(/Belum ada pesanan yang dipantau/)).toBeInTheDocument();
    expect(within(document.body).getByRole('button', { name: 'Ke Menu' })).toBeInTheDocument();
  });
});
