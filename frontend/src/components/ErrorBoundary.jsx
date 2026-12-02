import { Component } from 'react';

/** Mencegah layar putih: error render satu halaman hanya menampilkan pesan + tombol muat ulang halaman itu. */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('Halaman gagal ditampilkan:', error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="card errbox" role="alert">
        <h3>Halaman ini gagal ditampilkan</h3>
        <p className="hint">Data tidak lengkap atau terjadi kesalahan. Menu lain tetap bisa dipakai.</p>
        <button type="button" className="btn btn--primary" onClick={() => this.setState({ error: null })}>Coba lagi</button>
      </div>
    );
  }
}
