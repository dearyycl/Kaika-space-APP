import { buildReceipt, receiptToText, printReceipt } from '../lib/receipt.js';

/** Pratinjau struk + tombol cetak ulang. `order` = objek pesanan API. */
export default function Receipt({ order, onClose }) {
  const model = buildReceipt(order);
  return (
    <div className="sheet-backdrop sheet-backdrop--center" onClick={onClose}>
      <div className="modal receipt-modal" role="dialog" aria-modal="true" aria-label={`Struk ${model.number}`} onClick={(e) => e.stopPropagation()}>
        <h3>Struk {model.number}</h3>
        <pre className="receipt-preview" data-testid="receipt-text">{receiptToText(model)}</pre>
        <div className="modal__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose}>Tutup</button>
          <button type="button" className="btn btn--primary" onClick={() => printReceipt(order)}>Cetak Struk</button>
        </div>
      </div>
    </div>
  );
}
