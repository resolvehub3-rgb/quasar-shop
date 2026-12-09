export function escposInit(): Buffer { return Buffer.from([0x1b, 0x40]); }
export function escposAlign(n: number): Buffer { return Buffer.from([0x1b, 0x61, n]); }
export function escposBold(on: boolean): Buffer { return Buffer.from([0x1b, 0x45, on ? 1 : 0]); }
export function escposText(s: string): Buffer { return Buffer.from(String(s ?? ''), 'utf8'); }
export function escposNewline(): Buffer { return Buffer.from([0x0a]); }
export function escposCut(): Buffer { return Buffer.from([0x1d, 0x56, 0x00]); }
export function escposDrawerKick(): Buffer {
  // ESC p 0 25 250 (pin 2)
  return Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]);
}

/** GS ! n — set character size. 0x00 = normal (Font A, 12x24). 0x11 = double width+height. */
export function escposCharSize(widthMultiplier: number, heightMultiplier: number): Buffer {
  // nibble packing: high nibble = width (0-7), low nibble = height (0-7)
  const w = Math.min(7, Math.max(0, widthMultiplier)) << 4;
  const h = Math.min(7, Math.max(0, heightMultiplier)) & 0x0f;
  return Buffer.from([0x1d, 0x21, w | h]);
}

/** ESC 2 — set default line spacing (24 dots for Font A) */
export function escposLineSpacingDefault(): Buffer { return Buffer.from([0x1b, 0x32]); }

/** ESC 3 n — set custom line spacing to n dots */
export function escposLineSpacing(n: number): Buffer { return Buffer.from([0x1b, 0x33, n]); }

/**
 * Wrap text to fit within `maxWidth` characters.
 * Handles long words by breaking them mid-word.
 */
function wrapText(text: string, maxWidth: number): string[] {
  if (!text) return [''];
  const words = String(text).split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (current.length === 0) {
      if (word.length <= maxWidth) {
        current = word;
      } else {
        // Break long word across lines
        for (let i = 0; i < word.length; i += maxWidth) {
          lines.push(word.slice(i, i + maxWidth));
        }
        current = lines.pop() || '';
      }
    } else if (current.length + 1 + word.length <= maxWidth) {
      current += ' ' + word;
    } else {
      lines.push(current);
      if (word.length <= maxWidth) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxWidth) {
          lines.push(word.slice(i, i + maxWidth));
        }
        current = lines.pop() || '';
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/**
 * Push a text line with automatic word wrapping.
 * Left-aligned by default (caller sets alignment before).
 */
function pushWrapped(chunks: Buffer[], text: string, maxWidth: number): void {
  const lines = wrapText(text, maxWidth);
  for (const l of lines) {
    chunks.push(escposText(l));
    chunks.push(escposNewline());
  }
}

export interface ReceiptPayload {
  shopName?: string;
  shopPhone?: string | null;
  shopAddress?: string | null;
  receiptHeader?: string | null;
  receiptFooter?: string | null;
  receiptNumber: string;
  clientTxRef: string;
  date: string;
  cashierName: string;
  paperWidth?: string;
  items: Array<{ product_name: string; unit_name?: string; quantity: number; unit_price: number; line_total: number }>;
  subtotal: number;
  discount?: number;
  total: number;
  payments?: Array<{ method: string; network?: string; amount: number }>;
  changeGiven?: number;
  reprint?: boolean;
}

export function buildReceipt(payload: ReceiptPayload): Buffer {
  const is58 = payload.paperWidth === '58mm';
  // 80mm paper: 48 chars/line (Font A, standard size)
  // 58mm paper: 32 chars/line (Font A, standard size)
  const width = is58 ? 32 : 48;
  const line = (ch: string) => ch.repeat(width);
  const chunks: Buffer[] = [];
  const push = (b: Buffer) => chunks.push(b);

  // --- Printer initialization ---
  push(escposInit());              // ESC @  — reset printer
  push(escposLineSpacingDefault()); // ESC 2  — set line spacing to 24 dots
  push(escposCharSize(0, 0));      // GS ! 0 — normal character size (Font A, 12x24)
  push(escposAlign(1));            // ESC a 1 — center align

  // --- Header ---
  push(escposBold(true));
  pushWrapped(chunks, 'QUSAR VENTURES', width);
  if (payload.reprint) {
    push(escposBold(false));
    pushWrapped(chunks, '** REPRINT **', width);
    push(escposBold(true));
  }
  pushWrapped(chunks, payload.shopName || 'Shop', width);
  push(escposBold(false));
  if (payload.shopAddress) pushWrapped(chunks, payload.shopAddress, width);
  if (payload.shopPhone) pushWrapped(chunks, 'Tel: ' + payload.shopPhone, width);
  if (payload.receiptHeader) pushWrapped(chunks, payload.receiptHeader, width);
  push(escposText(line('-')));
  push(escposNewline());

  // --- Receipt info ---
  push(escposAlign(0));            // ESC a 0 — left align
  pushWrapped(chunks, 'Receipt #: ' + payload.receiptNumber, width);
  pushWrapped(chunks, 'Ref: ' + payload.clientTxRef, width);
  pushWrapped(chunks, 'Date: ' + new Date(payload.date).toLocaleString(), width);
  pushWrapped(chunks, 'Cashier: ' + payload.cashierName, width);
  push(escposText(line('-')));
  push(escposNewline());

  // --- Items ---
  for (const item of payload.items || []) {
    pushWrapped(chunks, item.product_name, width);
    const qty = String(item.quantity);
    const price = Number(item.unit_price).toFixed(2);
    const total = Number(item.line_total).toFixed(2);
    // Right-align the qty x price = total line
    const detail = `  ${qty} x ${price} = ${total}`;
    const padded = detail.padStart(width);
    push(escposText(padded));
    push(escposNewline());
  }
  push(escposText(line('-')));
  push(escposNewline());

  // --- Totals (right-aligned) ---
  push(escposAlign(2));            // ESC a 2 — right align
  pushWrapped(chunks, 'Subtotal: ' + Number(payload.subtotal).toFixed(2), width);
  if (Number(payload.discount) > 0) {
    pushWrapped(chunks, 'Discount: -' + Number(payload.discount).toFixed(2), width);
  }
  push(escposBold(true));
  pushWrapped(chunks, 'TOTAL: ' + Number(payload.total).toFixed(2), width);
  push(escposBold(false));

  // --- Payments ---
  push(escposAlign(0));
  for (const p of payload.payments || []) {
    const label = String(p.method).toUpperCase() + (p.network ? ' (' + p.network + ')' : '');
    const amount = Number(p.amount).toFixed(2);
    // Put label left, amount right on same line
    const gap = width - label.length - amount.length;
    const pad = gap > 1 ? ' '.repeat(gap) : ' ';
    push(escposText(label + pad + amount));
    push(escposNewline());
  }
  if (Number(payload.changeGiven) > 0) {
    const label = 'Change Given';
    const amount = Number(payload.changeGiven).toFixed(2);
    const gap = width - label.length - amount.length;
    const pad = gap > 1 ? ' '.repeat(gap) : ' ';
    push(escposText(label + pad + amount));
    push(escposNewline());
  }
  push(escposText(line('-')));
  push(escposNewline());

  // --- Footer ---
  push(escposAlign(1));
  if (payload.receiptFooter) pushWrapped(chunks, payload.receiptFooter, width);
  pushWrapped(chunks, 'THANK YOU FOR SHOPPING', width);
  pushWrapped(chunks, 'WITH QUSAR VENTURES', width);
  push(escposNewline());
  push(escposCut());

  return Buffer.concat(chunks);
}

export function buildDrawerKick(): Buffer {
  return Buffer.concat([escposInit(), escposDrawerKick()]);
}

export function buildTestReceipt(paperWidth: string): Buffer {
  return buildReceipt({
    shopName: 'QusarShop Test',
    shopAddress: 'Hardware bridge test print',
    receiptNumber: 'TEST-' + Date.now(),
    clientTxRef: 'BRIDGE-TEST',
    date: new Date().toISOString(),
    cashierName: 'Bridge',
    paperWidth,
    items: [{ product_name: 'Test Item', unit_name: 'pcs', quantity: 1, unit_price: 1.0, line_total: 1.0 }],
    subtotal: 1.0,
    discount: 0,
    total: 1.0,
    payments: [{ method: 'cash', amount: 1.0 }],
    changeGiven: 0,
    receiptHeader: 'Printer diagnostics',
    receiptFooter: 'End of test',
  });
}