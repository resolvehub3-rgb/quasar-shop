import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { StockMovementRecord, ReceiptSnapshot, ShopSettings } from '../types/database';
import { formatGHS } from './posCalculations';

export function exportStorebookToExcel(rows: StockMovementRecord[], filename = 'storebook-ledger.xlsx') {
  const data = rows.map((r) => ({
    'Date & Time': new Date(r.created_at).toLocaleString(),
    Product: r.products?.name || r.product_id,
    'Transaction Ref': r.transaction_ref,
    'Movement Type': r.movement_type,
    Description: r.description,
    'Stock In': Number(r.stock_in),
    'Stock Out': Number(r.stock_out),
    'Running Balance': Number(r.running_balance),
    Unit: r.products?.measurement_units?.code || '',
    'Actor': `${r.actor_name} (${r.actor_type})`,
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Storebook');
  XLSX.writeFile(wb, filename);
}

export function exportStorebookToPdf(
  rows: StockMovementRecord[],
  shopName = 'Provision Shop',
  filename = 'storebook-ledger.pdf'
) {
  const doc = new jsPDF({ orientation: 'landscape' });
  doc.setFontSize(14);
  doc.text(`${shopName} — Storebook Stock Movement Ledger`, 14, 16);
  doc.setFontSize(9);
  doc.text(`Generated: ${new Date().toLocaleString()} | Records: ${rows.length}`, 14, 22);

  autoTable(doc, {
    startY: 28,
    head: [['Date & Time', 'Product', 'Ref', 'Type', 'Description', 'In', 'Out', 'Balance', 'User']],
    body: rows.map((r) => [
      new Date(r.created_at).toLocaleString(),
      r.products?.name || r.product_id,
      r.transaction_ref,
      r.movement_type.replace(/_/g, ' '),
      r.description,
      Number(r.stock_in).toFixed(2),
      Number(r.stock_out).toFixed(2),
      `${Number(r.running_balance).toFixed(2)} ${r.products?.measurement_units?.code || ''}`.trim(),
      r.actor_name,
    ]),
    styles: { fontSize: 8 },
    headStyles: { fillColor: [230, 0, 0] },
  });

  doc.save(filename);
}

export function exportReceiptToPdf(receipt: ReceiptSnapshot, shop?: ShopSettings | null) {
  const doc = new jsPDF({ unit: 'mm', format: [80, 200] });
  let y = 10;
  doc.setFontSize(12);
  const shopName = shop?.shop_name || 'Provision Shop';
  const shopNameLines = doc.splitTextToSize(shopName, 72);
  doc.text(shopNameLines, 40, y, { align: 'center' });
  y += shopNameLines.length * 5;
  doc.setFontSize(8);
  if (shop?.address) {
    const addressLines = doc.splitTextToSize(shop.address, 72);
    doc.text(addressLines, 40, y, { align: 'center' });
    y += addressLines.length * 3.5;
  }
  if (shop?.phone) {
    doc.text(`Tel: ${shop.phone}`, 40, y, { align: 'center' });
    y += 4;
  }
  if (shop?.receipt_header) {
    const headerLines = doc.splitTextToSize(shop.receipt_header, 72);
    doc.text(headerLines, 40, y, { align: 'center' });
    y += headerLines.length * 3.5;
  }
  y += 2;
  doc.text(`Receipt: ${receipt.receipt_number}`, 5, y);
  y += 4;
  doc.text(`Date: ${new Date(receipt.date).toLocaleString()}`, 5, y);
  y += 4;
  doc.text(`Cashier: ${receipt.cashier_name}`, 5, y);
  y += 5;

  autoTable(doc, {
    startY: y,
    margin: { left: 4, right: 4 },
    head: [['Item', 'Qty', 'Total']],
    body: receipt.items.map((item) => [
      `${item.product_name} (${item.unit_name})`,
      String(item.quantity),
      formatGHS(item.line_total),
    ]),
    styles: { fontSize: 7, cellPadding: 1.5, overflow: 'linebreak', cellWidth: 'wrap' },
    columnStyles: {
      0: { cellWidth: 'auto' },
      1: { cellWidth: 15 },
      2: { cellWidth: 22 },
    },
    headStyles: { fillColor: [31, 41, 55] },
  });

  const finalY = (doc as any).lastAutoTable?.finalY + 5 || y + 30;
  doc.setFontSize(9);
  doc.text(`Subtotal: ${formatGHS(receipt.subtotal)}`, 75, finalY, { align: 'right' });
  if (receipt.discount > 0) {
    doc.text(`Discount: -${formatGHS(receipt.discount)}`, 75, finalY + 4, { align: 'right' });
  }
  doc.setFontSize(10);
  doc.text(`TOTAL: ${formatGHS(receipt.total)}`, 75, finalY + 9, { align: 'right' });
  doc.setFontSize(8);
  if (receipt.change_given > 0) {
    doc.text(`Change: ${formatGHS(receipt.change_given)}`, 75, finalY + 14, { align: 'right' });
  }

  let payY = finalY + (receipt.change_given > 0 ? 19 : 14);
  receipt.payments.forEach((p) => {
    doc.setFontSize(8);
    const methodLabel = `${p.method}${p.network ? ` (${p.network})` : ''}`;
    doc.text(methodLabel, 5, payY);
    doc.text(formatGHS(p.amount), 75, payY, { align: 'right' });
    payY += 4;
  });

  if (shop?.receipt_footer) {
    payY += 2;
    const footerLines = doc.splitTextToSize(shop.receipt_footer, 72);
    doc.setFontSize(7);
    doc.text(footerLines, 40, payY, { align: 'center' });
  }

  doc.save(`${receipt.receipt_number}.pdf`);
}
