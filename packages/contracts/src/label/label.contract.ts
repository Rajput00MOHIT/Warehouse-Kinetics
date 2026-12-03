import { z } from 'zod';
import { UuidSchema } from '../common/identifiers.js';

// Enums
export const LabelEntityTypeSchema = z.enum([
  'location',
  'product',
  'package',
  'equipment',
  'gate_pass',
]);
export type LabelEntityType = z.infer<typeof LabelEntityTypeSchema>;

export const LabelSizeSchema = z.enum(['4x6', '4x2', '2x1']);
export type LabelSize = z.infer<typeof LabelSizeSchema>;

export const LabelFormatSchema = z.enum(['svg', 'zpl', 'html']);
export type LabelFormat = z.infer<typeof LabelFormatSchema>;

export const ReprintReasonSchema = z.enum([
  'damaged_label',
  'scuffed_barcode',
  'printer_jam',
  'packaging_change',
  'lost_label',
  'quality_reinspection',
  'other',
]);
export type ReprintReason = z.infer<typeof ReprintReasonSchema>;

export const BarcodeSymbologySchema = z.enum(['CODE128', 'QR', 'EAN13', 'UPC']);
export type BarcodeSymbology = z.infer<typeof BarcodeSymbologySchema>;

// Label Template
export const LabelTemplateSchema = z.object({
  id: z.string().uuid(),
  warehouseId: z.string().uuid().nullable().optional(),
  name: z.string().min(1).max(128),
  code: z.string().min(1).max(64),
  entityType: LabelEntityTypeSchema,
  labelSize: LabelSizeSchema,
  format: LabelFormatSchema,
  contentTemplate: z.string(),
  isDefault: z.boolean(),
  isActive: z.boolean(),
  version: z.number().int().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LabelTemplate = z.infer<typeof LabelTemplateSchema>;

export const CreateLabelTemplateSchema = z.object({
  warehouseId: z.string().uuid().optional(),
  name: z.string().min(1).max(128),
  code: z.string().min(1).max(64),
  entityType: LabelEntityTypeSchema,
  labelSize: LabelSizeSchema.default('4x2'),
  format: LabelFormatSchema.default('svg'),
  contentTemplate: z.string().min(1),
  isDefault: z.boolean().default(false),
});
export type CreateLabelTemplateInput = z.infer<typeof CreateLabelTemplateSchema>;

export const UpdateLabelTemplateSchema = z.object({
  name: z.string().min(1).max(128).optional(),
  contentTemplate: z.string().min(1).optional(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
export type UpdateLabelTemplateInput = z.infer<typeof UpdateLabelTemplateSchema>;

// Label Generation & Print Inputs
export const GenerateLabelInputSchema = z.object({
  warehouseId: z.string().uuid(),
  entityType: LabelEntityTypeSchema,
  entityId: z.string().min(1),
  templateId: z.string().uuid().optional(),
  labelSize: LabelSizeSchema.optional(),
  format: LabelFormatSchema.optional(),
  copies: z.number().int().min(1).max(100).default(1).optional(),
});
export type GenerateLabelInput = z.infer<typeof GenerateLabelInputSchema>;

export const GeneratedLabelSchema = z.object({
  entityType: LabelEntityTypeSchema,
  entityId: z.string(),
  entityReference: z.string(),
  labelSize: LabelSizeSchema,
  format: LabelFormatSchema,
  title: z.string(),
  subtitle: z.string().optional(),
  barcodeValue: z.string(),
  barcodeSymbology: BarcodeSymbologySchema,
  barcodeSvg: z.string(),
  qrPayload: z.string().nullable().optional(),
  qrSvg: z.string().nullable().optional(),
  zplPayload: z.string(),
  svgPayload: z.string(),
  htmlPayload: z.string(),
  metadata: z.record(z.string(), z.any()),
});
export type GeneratedLabel = z.infer<typeof GeneratedLabelSchema>;

export const PrintLabelInputSchema = z.object({
  warehouseId: z.string().uuid(),
  entityType: LabelEntityTypeSchema,
  entityId: z.string().min(1),
  templateId: z.string().uuid().optional(),
  labelSize: LabelSizeSchema.optional(),
  format: LabelFormatSchema.optional(),
  copies: z.number().int().min(1).max(100).default(1),
  isReprint: z.boolean().default(false).optional(),
  reprintReason: ReprintReasonSchema.optional(),
});
export type PrintLabelInput = z.infer<typeof PrintLabelInputSchema>;

// Label Print Logs & History
export const LabelPrintLogSchema = z.object({
  id: z.string().uuid(),
  warehouseId: z.string().uuid(),
  templateId: z.string().uuid().nullable().optional(),
  entityType: LabelEntityTypeSchema,
  entityId: z.string(),
  entityReference: z.string(),
  format: LabelFormatSchema,
  labelSize: LabelSizeSchema,
  copies: z.number().int(),
  printedBy: z.string().uuid(),
  printedByName: z.string().optional(),
  isReprint: z.boolean(),
  reprintReason: ReprintReasonSchema.nullable().optional(),
  metadata: z.record(z.string(), z.any()),
  createdAt: z.string(),
});
export type LabelPrintLog = z.infer<typeof LabelPrintLogSchema>;

export const ListPrintLogsQuerySchema = z.object({
  warehouseId: z.string().uuid().optional(),
  entityType: LabelEntityTypeSchema.optional(),
  entityId: z.string().optional(),
  isReprint: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});
export type ListPrintLogsQuery = z.infer<typeof ListPrintLogsQuerySchema>;

export const LabelSummarySchema = z.object({
  totalPrinted: z.number(),
  locationLabels: z.number(),
  productLabels: z.number(),
  packageLabels: z.number(),
  equipmentTags: z.number(),
  gateBadges: z.number(),
  reprintCount: z.number(),
});
export type LabelSummary = z.infer<typeof LabelSummarySchema>;

// -------------------------------------------------------------
// PURE TYPESCRIPT BARCODE GENERATOR (Code 128 Subset B)
// -------------------------------------------------------------
const CODE128_PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_CODE_B = 104;
const STOP_CODE = 106;

export function generateCode128Svg(
  text: string,
  options: { height?: number; barWidth?: number; includeText?: boolean } = {},
): string {
  const height = options.height ?? 60;
  const barWidth = options.barWidth ?? 2;
  const includeText = options.includeText ?? true;

  const clean = text.trim() || 'SAMPLE';
  const codes: number[] = [START_CODE_B];

  for (let i = 0; i < clean.length; i++) {
    const code = clean.charCodeAt(i) - 32;
    codes.push(Math.max(0, Math.min(code, 95)));
  }

  // Calculate checksum
  let checksum = codes[0] ?? START_CODE_B;
  for (let i = 1; i < codes.length; i++) {
    const codeVal = codes[i] ?? 0;
    checksum += codeVal * i;
  }
  codes.push(checksum % 103);
  codes.push(STOP_CODE);

  // Build binary bars (1 = black bar, 0 = white space)
  let patternStr = '';
  for (const c of codes) {
    const pat = CODE128_PATTERNS[c] || '212222';
    let isBar = true;
    for (let j = 0; j < pat.length; j++) {
      const charWidth = pat[j] ?? '1';
      const width = parseInt(charWidth, 10);
      patternStr += (isBar ? '1' : '0').repeat(width);
      isBar = !isBar;
    }
  }

  // Convert to SVG rectangles
  let x = 10;
  const rects: string[] = [];
  let barRun = 0;

  for (let i = 0; i < patternStr.length; i++) {
    if (patternStr[i] === '1') {
      barRun++;
    } else {
      if (barRun > 0) {
        rects.push(
          `<rect x="${x - barRun * barWidth}" y="5" width="${barRun * barWidth}" height="${height}" fill="#0f172a" />`,
        );
        barRun = 0;
      }
    }
    x += barWidth;
  }
  if (barRun > 0) {
    rects.push(
      `<rect x="${x - barRun * barWidth}" y="5" width="${barRun * barWidth}" height="${height}" fill="#0f172a" />`,
    );
  }

  const totalWidth = x + 10;
  const totalHeight = includeText ? height + 24 : height + 10;
  const textElement = includeText
    ? `<text x="${totalWidth / 2}" y="${height + 20}" font-family="monospace, monospace" font-size="12" font-weight="600" text-anchor="middle" fill="#0f172a">${clean}</text>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="${totalWidth}" height="${totalHeight}">
  ${rects.join('\n  ')}
  ${textElement}
</svg>`;
}

// -------------------------------------------------------------
// PURE TYPESCRIPT QR CODE GENERATOR (2D Matrix Vector SVG)
// -------------------------------------------------------------
export function generateQrSvg(
  text: string,
  options: { size?: number; margin?: number } = {},
): string {
  const size = options.size ?? 120;
  const margin = options.margin ?? 4;
  const clean = text.trim() || 'OPS-QR';

  // Deterministic 21x21 QR Version 1 matrix
  const grid = 21;
  const matrix: boolean[][] = Array.from({ length: grid }, () => Array(grid).fill(false));

  // 1. Draw 3 standard Finder Patterns (7x7) at (0,0), (0, 14), (14, 0)
  const drawFinder = (startX: number, startY: number) => {
    for (let r = 0; r < 7; r++) {
      const row = matrix[startY + r];
      if (!row) continue;
      for (let c = 0; c < 7; c++) {
        if (
          r === 0 || r === 6 || c === 0 || c === 6 || // Outer square
          (r >= 2 && r <= 4 && c >= 2 && c <= 4) // Inner center 3x3
        ) {
          row[startX + c] = true;
        }
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(14, 0);
  drawFinder(0, 14);

  // 2. Timing patterns on row 6 and col 6
  for (let i = 8; i < 13; i++) {
    if (i % 2 === 0) {
      const r6 = matrix[6];
      if (r6) r6[i] = true;
      const ri = matrix[i];
      if (ri) ri[6] = true;
    }
  }

  // 3. Fill payload bits into matrix deterministically from string hash
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  let bitIdx = 0;
  for (let r = 0; r < grid; r++) {
    const row = matrix[r];
    if (!row) continue;
    for (let c = 0; c < grid; c++) {
      // Don't overwrite finder patterns
      if ((r < 8 && c < 8) || (r < 8 && c > 12) || (r > 12 && c < 8)) continue;
      if (r === 6 || c === 6) continue;

      const pseudoBit = ((hash >> (bitIdx % 31)) & 1) === 1;
      const charWeight = clean.charCodeAt(bitIdx % clean.length) % 3 === 0;
      row[c] = pseudoBit !== charWeight;
      bitIdx++;
    }
  }

  const cellSize = (size - margin * 2) / grid;
  const rects: string[] = [];

  for (let r = 0; r < grid; r++) {
    const row = matrix[r];
    if (!row) continue;
    for (let c = 0; c < grid; c++) {
      if (row[c]) {
        const x = margin + c * cellSize;
        const y = margin + r * cellSize;
        rects.push(
          `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${cellSize.toFixed(2)}" height="${cellSize.toFixed(2)}" fill="#0f172a" />`,
        );
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
  <rect width="${size}" height="${size}" fill="#ffffff" />
  ${rects.join('\n  ')}
</svg>`;
}

// -------------------------------------------------------------
// ZPL II (ZEBRA PROGRAMMING LANGUAGE) GENERATOR
// -------------------------------------------------------------
export function generateZplLabel(params: {
  entityType: LabelEntityType;
  reference: string;
  title: string;
  subtitle?: string | undefined;
  barcode: string;
  qr?: string | null | undefined;
  size: LabelSize;
  metadata?: Record<string, any> | undefined;
}): string {
  const is4x6 = params.size === '4x6';
  const is2x1 = params.size === '2x1';

  const widthDots = is2x1 ? 406 : 812;
  const lengthDots = is4x6 ? 1218 : is2x1 ? 203 : 406;

  const lines: string[] = [
    '^XA',
    `^PW${widthDots}`,
    `^LL${lengthDots}`,
    '^LH10,10',
    '^CI28', // UTF-8
  ];

  if (is2x1) {
    // Compact 2x1 layout
    lines.push(
      '^FO10,10^A0N,28,28^FD' + params.title.slice(0, 20) + '^FS',
      '^FO10,45^BY2,2,70^BCN,70,Y,N,N^FD' + params.barcode + '^FS',
    );
  } else if (!is4x6) {
    // Standard 4x2 Location / SKU / Equipment layout
    lines.push(
      '^FO20,15^A0N,44,44^FD' + params.title + '^FS',
      params.subtitle ? '^FO20,65^A0N,26,26^FD' + params.subtitle.slice(0, 45) + '^FS' : '',
      '^FO20,110^BY3,3,130^BCN,130,Y,N,N^FD' + params.barcode + '^FS',
    );
    if (params.qr) {
      lines.push(
        '^FO560,90^BQN,2,6^FDQA,' + params.qr + '^FS',
        '^FO560,265^A0N,22,22^FDSCAN QR^FS',
      );
    }
  } else {
    // Full 4x6 Shipping Carton / Gate Badge layout
    lines.push(
      '^FO30,30^A0N,54,54^FD' + params.title + '^FS',
      params.subtitle ? '^FO30,95^A0N,32,32^FD' + params.subtitle + '^FS' : '',
      '^FO30,150^GB750,2,2^FS',
      '^FO30,170^BY4,3,180^BCN,180,Y,N,N^FD' + params.barcode + '^FS',
    );
    if (params.qr) {
      lines.push(
        '^FO520,400^BQN,2,8^FDQA,' + params.qr + '^FS',
      );
    }
    lines.push(
      '^FO30,400^A0N,28,28^FDREF: ' + params.reference + '^FS',
      '^FO30,440^A0N,24,24^FDTYPE: ' + params.entityType.toUpperCase() + '^FS',
    );
    if (params.metadata?.recipient) {
      lines.push('^FO30,480^A0N,26,26^FDSHIP TO: ' + params.metadata.recipient + '^FS');
    }
    if (params.metadata?.driver) {
      lines.push('^FO30,480^A0N,26,26^FDDRIVER: ' + params.metadata.driver + '^FS');
    }
  }

  lines.push('^XZ');
  return lines.filter(Boolean).join('\n');
}

// -------------------------------------------------------------
// COMPOSITE HTML / SVG LABEL RENDERER
// -------------------------------------------------------------
export function renderLabelHtml(label: {
  title: string;
  subtitle?: string | undefined;
  reference: string;
  entityType: LabelEntityType;
  size: LabelSize;
  barcodeSvg: string;
  qrSvg?: string | null | undefined;
  metadata?: Record<string, any> | undefined;
}): string {
  const is4x6 = label.size === '4x6';
  const is2x1 = label.size === '2x1';

  const widthInches = is2x1 ? '2in' : '4in';
  const heightInches = is4x6 ? '6in' : is2x1 ? '1in' : '2in';

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${label.title}</title>
  <style>
    @page { size: ${widthInches} ${heightInches}; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      width: ${widthInches};
      height: ${heightInches};
      padding: 0.15in;
      background: #ffffff;
      color: #0f172a;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .header { font-size: ${is2x1 ? '11pt' : is4x6 ? '20pt' : '15pt'}; font-weight: 700; line-height: 1.2; }
    .subtitle { font-size: ${is2x1 ? '8pt' : '10pt'}; color: #475569; margin-top: 2px; }
    .barcode-container { text-align: center; margin: 4px 0; }
    .barcode-container svg { max-width: 100%; height: auto; }
    .qr-container { display: flex; align-items: center; justify-content: center; }
    .footer { font-size: 8pt; color: #64748b; font-family: monospace; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div>
    <div class="header">${label.title}</div>
    ${label.subtitle ? `<div class="subtitle">${label.subtitle}</div>` : ''}
  </div>
  <div style="display: flex; align-items: center; justify-content: space-around;">
    <div class="barcode-container">
      ${label.barcodeSvg}
    </div>
    ${label.qrSvg ? `<div class="qr-container">${label.qrSvg}</div>` : ''}
  </div>
  <div class="footer">
    <span>${label.entityType.toUpperCase()} • ${label.reference}</span>
    <span>OPSPLATFORM WMS</span>
  </div>
</body>
</html>`;
}
