import { useEffect } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import MenuFilters from '../components/MenuFilters.jsx';
import Orders from '../pages/admin/Orders.jsx';
import Cart from '../pages/Cart.jsx';
import { CartProvider, useCart } from '../context/CartContext.jsx';
import { api } from '../lib/api.js';

/* ===== Filter menu ===== */
describe('MenuFilters', () => {
  it('memilih Most Popular memanggil onChange dengan tag', async () => {
    const onChange = vi.fn();
    render(<MenuFilters view={{ tag: null, sort: null }} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: /Most Popular/ }));
    expect(onChange).toHaveBeenCalledWith({ tag: 'popular', sort: null });
  });
  it('klik tag yang sama lagi membatalkannya', async () => {
    const onChange = vi.fn();
    render(<MenuFilters view={{ tag: 'liked', sort: null }} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: /Most Liked/ }));
    expect(onChange).toHaveBeenCalledWith({ tag: null, sort: null });
  });
  it('urutan harga: termurah & termahal', async () => {
    const onChange = vi.fn();
    render(<MenuFilters view={{ tag: null, sort: null }} onChange={onChange} />);
    await userEvent.click(screen.getByRole('button', { name: /Termurah/ }));
    expect(onChange).toHaveBeenLastCalledWith({ tag: null, sort: 'price_asc' });
    await userEvent.click(screen.getByRole('button', { name: /Termahal/ }));
    expect(onChange).toHaveBeenLastCalledWith({ tag: null, sort: 'price_desc' });
  });
  it('Semua = reset filter, dan aktif saat tidak ada filter', async () => {
    const onChange = vi.fn();
    const { rerender } = render(<MenuFilters view={{ tag: null, sort: null }} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-pressed', 'true');
    rerender(<MenuFilters view={{ tag: 'popular', sort: 'price_asc' }} onChange={onChange} />);
    expect(screen.getByRole('button', { name: 'Semua' })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(screen.getByRole('button', { name: 'Semua' }));
    expect(onChange).toHaveBeenCalledWith({ tag: null, sort: null });
  });
});

/* ===== Pesanan Live ===== */
const mkOrder = (over) => ({
  id: 1, order_number: 'KM-0001', customer_name: 'Ani', table_number: '7', total_amount: 43000,
  payment_method: 'cash', status: 'pending', kitchen_status: 'pending',
  items: [{ id: 1, menu_name: 'Wrap', quantity: 1, unit_price: 43000, options_text: '', notes: null }], ...over,
});

describe('Pesanan Live', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(window, 'print').mockImplementation(() => {});
  });

  it('belum lunas: ada Tandai Lunas & Hapus, TIDAK ada Siapkan Pesanan', async () => {
    vi.spyOn(api, 'adminOrders').mockResolvedValue({ data: [mkOrder()] });
    render(<Orders onUnauthorized={vi.fn()} />);
    await screen.findByText('KM-0001');
    expect(screen.getByRole('button', { name: /Tandai Lunas/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hapus Pesanan/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Siapkan Pesanan/ })).toBeNull();
    expect(screen.queryByText('Mulai Masak')).toBeNull();
  });

  it('lunas: muncul Siapkan Pesanan, tanpa Hapus', async () => {
    vi.spyOn(api, 'adminOrders').mockResolvedValue({ data: [mkOrder({ status: 'paid' })] });
    render(<Orders onUnauthorized={vi.fn()} />);
    await screen.findByRole('button', { name: 'Siapkan Pesanan' });
    expect(screen.queryByRole('button', { name: /Hapus Pesanan/ })).toBeNull();
  });

  it('Hapus meminta konfirmasi; Batal tidak menghapus', async () => {
    vi.spyOn(api, 'adminOrders').mockResolvedValue({ data: [mkOrder()] });
    const del = vi.spyOn(api, 'deleteOrder').mockResolvedValue({ ok: true });
    render(<Orders onUnauthorized={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Hapus Pesanan/ }));
    const dlg = screen.getByRole('alertdialog');
    expect(within(dlg).getByText(/KM-0001/)).toBeInTheDocument();
    expect(del).not.toHaveBeenCalled();
    await userEvent.click(within(dlg).getByRole('button', { name: 'Batal' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(del).not.toHaveBeenCalled();
  });

  it('konfirmasi "Ya, hapus" memanggil API hapus', async () => {
    vi.spyOn(api, 'adminOrders').mockResolvedValue({ data: [mkOrder()] });
    const del = vi.spyOn(api, 'deleteOrder').mockResolvedValue({ ok: true });
    render(<Orders onUnauthorized={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Hapus Pesanan/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Ya, hapus' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith(1));
  });

  it('Tandai Lunas memanggil API lunas', async () => {
    vi.spyOn(api, 'adminOrders').mockResolvedValue({ data: [mkOrder()] });
    const paid = vi.spyOn(api, 'markOrderPaid').mockResolvedValue({ data: mkOrder({ status: 'paid' }) });
    localStorage.setItem('kaika_autoprint', '0'); // jangan membuka dialog cetak saat tes
    render(<Orders onUnauthorized={vi.fn()} />);
    await userEvent.click(await screen.findByRole('button', { name: /Tandai Lunas/ }));
    await waitFor(() => expect(paid).toHaveBeenCalledWith(1));
  });

  it('mode Owner (readOnly): tidak ada tombol aksi', async () => {
    vi.spyOn(api, 'adminOrders').mockResolvedValue({ data: [mkOrder(), mkOrder({ id: 2, order_number: 'KM-0002', status: 'paid' })] });
    render(<Orders onUnauthorized={vi.fn()} readOnly />);
    await screen.findByText('KM-0002');
    expect(screen.queryByRole('button', { name: /Tandai Lunas|Hapus Pesanan|Siapkan Pesanan/ })).toBeNull();
    expect(screen.getByText(/Mode pantau/)).toBeInTheDocument();
  });
});

/* ===== Keranjang ===== */
const wrap = { id: 1, name: 'Wrap', price: 38000, options: [{ id: 7, type: 'topping', name: 'Sambel', price: 3000 }] };
function Seed() {
  const { dispatch, count, state } = useCart();
  useEffect(() => {
    dispatch({ type: 'ADD', line: { menu: wrap, qty: 1, sugar: null, ice: null, toppings: [{ id: 7, name: 'Sambel', price: 3000, qty: 2 }], notes: '' } });
  }, [dispatch]);
  return <output data-testid="probe">{count}|{state.items[0]?.toppings[0]?.qty ?? '-'}</output>;
}
const renderCart = () =>
  render(
    <MemoryRouter>
      <CartProvider>
        <Seed />
        <Cart />
      </CartProvider>
    </MemoryRouter>
  );

describe('Halaman Keranjang', () => {
  it('menampilkan item beserta add-on dan tombol Lanjut ke Pembayaran (tanpa pilihan bayar)', async () => {
    renderCart();
    await screen.findByText('Wrap');
    expect(screen.getByText(/Sambel/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lanjut ke Pembayaran' })).toBeInTheDocument();
    expect(screen.queryByText('Metode Pembayaran')).toBeNull();
  });

  it('add-on bisa diketik 12 (tanpa batas 10)', async () => {
    renderCart();
    const input = await screen.findByRole('textbox', { name: /Jumlah Sambel/ });
    await userEvent.clear(input);
    await userEvent.type(input, '12');
    await userEvent.tab();
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('1|12'));
  });

  it('tombol + add-on tetap bisa melewati 10', async () => {
    renderCart();
    const input = await screen.findByRole('textbox', { name: /Jumlah Sambel/ });
    await userEvent.clear(input);
    await userEvent.type(input, '10');
    await userEvent.tab();
    await userEvent.click(screen.getByRole('button', { name: /Tambah Sambel/ }));
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('1|11'));
  });
});
