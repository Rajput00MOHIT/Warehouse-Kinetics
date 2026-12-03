import type { BillingAdjustment, BillingStatement, BillingStatementLine } from '@ops/contracts';

export interface BillingStatementPdfContext {
  statement: BillingStatement;
  client: {
    code: string;
    legalName: string;
    billingEmail: string;
    billingAddress: string;
    taxIdentifier?: string | null;
  };
  warehouse: {
    code: string;
    name: string;
    addressLine1?: string | null;
    city?: string | null;
    country?: string | null;
  };
  contractNumber?: string | null;
}

function pdfEscape(text: string): string {
  return text
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, Math.max(0, maxLen - 3))}...`;
}

function fmtMoney(currency: string, amount: number): string {
  return `${currency} ${amount.toFixed(2)}`;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return 'N/A';
  return iso.slice(0, 10);
}

/**
 * Generates a deterministic, multi-page PDF 1.4 document for a finalized WH-13 Billing Statement.
 * Uses built-in PDF Type 1 fonts (Helvetica / Helvetica-Bold) with zero native dependencies.
 */
export function generateBillingStatementPdf(ctx: BillingStatementPdfContext): Buffer {
  const { statement, client, warehouse, contractNumber } = ctx;
  const pageWidth = 595;
  const pageHeight = 842;
  const marginX = 42;
  const bottomLimit = 68;

  const pages: string[][] = [];
  let currentOps: string[] = [];
  let y = pageHeight - 48;

  const pushPage = () => {
    pages.push(currentOps);
    currentOps = [];
    y = pageHeight - 48;
  };

  const drawText = (
    x: number,
    yPos: number,
    text: string,
    opts?: { bold?: boolean; size?: number; color?: string },
  ) => {
    const font = opts?.bold ? 'F2' : 'F1';
    const size = opts?.size ?? 10;
    const color = opts?.color ?? '0.08 0.11 0.16 rg';
    currentOps.push(
      `BT /${font} ${size} Tf ${color} 1 0 0 1 ${x.toFixed(2)} ${yPos.toFixed(2)} Tm (${pdfEscape(text)}) Tj ET`,
    );
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, gray = 0.82) => {
    currentOps.push(
      `q ${gray} G 0.7 w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`,
    );
  };

  const drawRect = (x: number, yPos: number, w: number, h: number, fillGray: number) => {
    currentOps.push(
      `q ${fillGray} g ${x.toFixed(2)} ${yPos.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f Q`,
    );
  };

  const drawTableHeader = () => {
    drawRect(marginX, y - 4, pageWidth - marginX * 2, 18, 0.94);
    drawText(marginX + 4, y + 1, 'Activity / Category', { bold: true, size: 9 });
    drawText(marginX + 225, y + 1, 'Unit', { bold: true, size: 9 });
    drawText(marginX + 290, y + 1, 'Qty', { bold: true, size: 9 });
    drawText(marginX + 355, y + 1, 'Rate', { bold: true, size: 9 });
    drawText(marginX + 435, y + 1, 'Amount', { bold: true, size: 9 });
    y -= 22;
  };

  const ensureSpace = (neededHeight: number, repeatTableHeader = false) => {
    if (y - neededHeight < bottomLimit) {
      pushPage();
      drawText(marginX, y, `BILLING STATEMENT - ${statement.statementNumber} (Continued)`, {
        bold: true,
        size: 11,
      });
      y -= 18;
      drawLine(marginX, y, pageWidth - marginX, y);
      y -= 16;
      if (repeatTableHeader) {
        drawTableHeader();
      }
    }
  };

  // --- Page 1 Header ---
  drawText(marginX, y, 'OpsPlatform WMS', { bold: true, size: 16, color: '0.12 0.25 0.69 rg' });
  drawText(pageWidth - marginX - 155, y + 2, 'BILLING STATEMENT', { bold: true, size: 14 });
  y -= 18;
  drawText(marginX, y, `Facility: ${warehouse.name} (${warehouse.code})`, { size: 9 });
  drawText(pageWidth - marginX - 155, y, `Statement #: ${statement.statementNumber}`, {
    bold: true,
    size: 9,
  });
  y -= 13;
  const whAddr = [warehouse.addressLine1, warehouse.city, warehouse.country].filter(Boolean).join(', ');
  if (whAddr) {
    drawText(marginX, y, truncate(whAddr, 60), { size: 8.5, color: '0.35 0.40 0.48 rg' });
  }
  drawText(pageWidth - marginX - 155, y, `Status: ${statement.status.toUpperCase()}`, {
    bold: true,
    size: 9,
    color: '0.05 0.45 0.25 rg',
  });
  y -= 18;
  drawLine(marginX, y, pageWidth - marginX, y);
  y -= 18;

  // --- Bill To & Period Metadata ---
  drawText(marginX, y, 'BILL TO:', { bold: true, size: 9, color: '0.35 0.40 0.48 rg' });
  drawText(marginX + 270, y, 'STATEMENT DETAILS:', { bold: true, size: 9, color: '0.35 0.40 0.48 rg' });
  y -= 14;

  drawText(marginX, y, truncate(`${client.legalName} (${client.code})`, 46), { bold: true, size: 10 });
  drawText(
    marginX + 270,
    y,
    `Period: ${fmtDate(statement.periodStartUtc)} to ${fmtDate(statement.periodEndUtc)}`,
    { size: 9 },
  );
  y -= 13;

  drawText(marginX, y, truncate(client.billingAddress || client.billingEmail, 48), { size: 9 });
  drawText(marginX + 270, y, `Finalized: ${fmtDate(statement.finalizedAt)}`, { size: 9 });
  y -= 13;

  drawText(marginX, y, `Email: ${truncate(client.billingEmail, 40)}`, { size: 9 });
  drawText(
    marginX + 270,
    y,
    `Contract: ${contractNumber ?? statement.contractId.slice(0, 8)} (v${statement.contractVersion})`,
    { size: 9 },
  );
  y -= 13;

  if (client.taxIdentifier) {
    drawText(marginX, y, `Tax ID: ${client.taxIdentifier}`, { size: 9 });
  }
  drawText(marginX + 270, y, `Currency: ${statement.currency}`, { size: 9 });
  y -= 22;

  // --- Charge Lines Table ---
  drawText(marginX, y, 'CHARGE LINE ITEMS', { bold: true, size: 10 });
  y -= 14;
  drawTableHeader();

  const lines: BillingStatementLine[] = statement.lines ?? [];
  if (lines.length === 0) {
    drawText(marginX + 4, y, 'No charge line items recorded for this period.', {
      size: 9,
      color: '0.45 0.50 0.56 rg',
    });
    y -= 18;
  } else {
    for (const line of lines) {
      ensureSpace(18, true);
      const label = truncate(
        `${line.activityType ?? line.lineType} (${line.chargeCategory})`,
        38,
      );
      drawText(marginX + 4, y, label, { size: 8.5 });
      drawText(marginX + 225, y, truncate(line.billingUnit, 12), { size: 8.5 });
      drawText(marginX + 290, y, line.quantity.toFixed(2), { size: 8.5 });
      drawText(marginX + 355, y, line.rateAmount.toFixed(4), { size: 8.5 });
      drawText(marginX + 435, y, fmtMoney(statement.currency, line.roundedAmount), { size: 8.5 });
      y -= 15;
    }
  }

  y -= 8;

  // --- Approved Adjustments (if any) ---
  const approvedAdjustments: BillingAdjustment[] = (statement.adjustments ?? []).filter(
    (a) => a.status === 'approved',
  );
  if (approvedAdjustments.length > 0) {
    ensureSpace(45, false);
    drawText(marginX, y, 'APPROVED ADJUSTMENTS & CREDITS', { bold: true, size: 10 });
    y -= 14;
    for (const adj of approvedAdjustments) {
      ensureSpace(16, false);
      const sign = adj.adjustmentType === 'credit' ? '-' : '+';
      drawText(
        marginX + 4,
        y,
        truncate(`${adj.adjustmentNumber} (${adj.adjustmentType.toUpperCase()}): ${adj.reason}`, 66),
        { size: 8.5 },
      );
      drawText(
        marginX + 435,
        y,
        `${sign}${fmtMoney(statement.currency, adj.amount)}`,
        { size: 8.5 },
      );
      y -= 14;
    }
    y -= 8;
  }

  // --- Summary Totals Box ---
  ensureSpace(105, false);
  drawLine(marginX, y, pageWidth - marginX, y);
  y -= 16;

  const summaryX = pageWidth - marginX - 210;
  const valX = pageWidth - marginX - 80;

  drawText(summaryX, y, 'Charges Subtotal:', { size: 9 });
  drawText(valX, y, fmtMoney(statement.currency, statement.chargesSubtotal), { size: 9 });
  y -= 14;

  drawText(summaryX, y, 'Minimum Billing Top-up:', { size: 9 });
  drawText(valX, y, fmtMoney(statement.currency, statement.minimumBillingTopup), { size: 9 });
  y -= 14;

  drawText(summaryX, y, 'Pre-Tax Total:', { size: 9 });
  drawText(valX, y, fmtMoney(statement.currency, statement.preTaxTotal), { size: 9 });
  y -= 14;

  const taxLabel =
    statement.taxRatePercent !== null
      ? `Tax (${statement.taxRatePercent.toFixed(2)}%):`
      : 'Tax:';
  drawText(summaryX, y, taxLabel, { size: 9 });
  drawText(valX, y, fmtMoney(statement.currency, statement.taxAmount), { size: 9 });
  y -= 16;

  drawRect(summaryX - 6, y - 5, 216, 20, 0.92);
  drawText(summaryX, y, 'TOTAL PAYABLE:', { bold: true, size: 10 });
  drawText(valX, y, fmtMoney(statement.currency, statement.statementTotal), { bold: true, size: 10 });

  pages.push(currentOps);

  // Add Page X of Y footer to every page
  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i += 1) {
    const ops = pages[i]!;
    ops.push(
      `q 0.85 G 0.5 w ${marginX} 44 m ${pageWidth - marginX} 44 l S Q`,
      `BT /F1 8 Tf 0.45 0.50 0.56 rg 1 0 0 1 ${marginX} 30 Tm (${pdfEscape(`Generated from finalized WH-13 snapshot ${statement.statementNumber}`)}) Tj ET`,
      `BT /F1 8 Tf 0.45 0.50 0.56 rg 1 0 0 1 ${pageWidth - marginX - 58} 30 Tm (${pdfEscape(`Page ${i + 1} of ${totalPages}`)}) Tj ET`,
    );
  }

  // Assemble PDF 1.4 objects
  const objects: string[] = [];
  // 1: Catalog
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  // 2: Pages (placeholder kids, filled below)
  const pageObjStart = 5;
  const kidsRefs = pages.map((_, idx) => `${pageObjStart + idx * 2} 0 R`).join(' ');
  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs}] /Count ${pages.length} >>\nendobj\n`);
  // 3: Font F1 (Helvetica)
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  // 4: Font F2 (Helvetica-Bold)
  objects.push('4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n');

  for (let i = 0; i < pages.length; i += 1) {
    const pageObjNum = pageObjStart + i * 2;
    const contentObjNum = pageObjNum + 1;
    const stream = pages[i]!.join('\n');
    const streamLen = Buffer.byteLength(stream, 'utf8');

    objects.push(
      `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`,
    );
    objects.push(
      `${contentObjNum} 0 obj\n<< /Length ${streamLen} >>\nstream\n${stream}\nendstream\nendobj\n`,
    );
  }

  const header = '%PDF-1.4\n';
  const offsets: number[] = [0];
  let bytePos = Buffer.byteLength(header, 'utf8');
  const chunks: string[] = [header];

  for (const obj of objects) {
    offsets.push(bytePos);
    chunks.push(obj);
    bytePos += Buffer.byteLength(obj, 'utf8');
  }

  const xrefOffset = bytePos;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i += 1) {
    const off = String(offsets[i]!).padStart(10, '0');
    xrefLines.push(`${off} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  chunks.push(xrefLines.join(''), trailer);
  return Buffer.from(chunks.join(''), 'utf8');
}
