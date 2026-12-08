import { PRODUCT_IMPORT_MAX_ROWS } from '@ops/contracts';

export const ALLOWED_PRODUCT_IMPORT_HEADERS = [
  'clientCode',
  'skuCode',
  'clientSku',
  'name',
  'description',
  'category',
  'baseUom',
  'status',
  'environmentType',
  'hazardClass',
  'pickingRule',
  'trackBatch',
  'trackSerial',
  'trackExpiry',
  'shelfLifeDays',
  'minRemainingShelfLifeDays',
  'weightKg',
  'lengthCm',
  'widthCm',
  'heightCm',
  'uomCode',
  'uomMultiplier',
  'uomWeightKg',
  'uomLengthCm',
  'uomWidthCm',
  'uomHeightCm',
  'barcodeValue',
  'barcodeType',
  'isPrimaryBarcode',
] as const;

export type ProductImportHeader = (typeof ALLOWED_PRODUCT_IMPORT_HEADERS)[number];

export interface ParsedCsvRow {
  rowNumber: number; // 1-based data row (CSV line number = rowNumber + 1)
  values: Partial<Record<ProductImportHeader, string>>;
}

export interface CsvParseResult {
  headers: ProductImportHeader[];
  rows: ParsedCsvRow[];
  headerErrors: string[];
}

const ALLOWED_HEADER_SET = new Set<string>(ALLOWED_PRODUCT_IMPORT_HEADERS);

/**
 * Parses RFC-4180 CSV text (UTF-8, optional BOM, comma-delimited, double-quote escaped).
 */
export function parseCsvMatrix(rawCsv: string): string[][] {
  const text = rawCsv.charCodeAt(0) === 0xfeff ? rawCsv.slice(1) : rawCsv;
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (currentField.length > 0) {
        throw new Error('Unexpected quote character inside unquoted CSV field.');
      }
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') {
        i += 1;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Unterminated quoted field in CSV.');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  // Strip trailing completely empty rows
  while (rows.length > 0 && rows[rows.length - 1]!.every((cell) => cell.trim() === '')) {
    rows.pop();
  }

  return rows;
}

export function parseProductImportCsv(
  rawCsv: string,
  hasExplicitClientId: boolean,
  columnMapping?: Record<string, string>,
  requireNameHeader = true,
): CsvParseResult {
  const matrix = parseCsvMatrix(rawCsv);
  if (matrix.length === 0) {
    return {
      headers: [],
      rows: [],
      headerErrors: ['CSV is empty. Header row and at least one data row are required.'],
    };
  }

  const rawHeaders = matrix[0]!.map((h) => h.trim());
  const headerErrors: string[] = [];
  const seenTargets = new Set<string>();
  const resolvedHeaders: Array<ProductImportHeader | null> = [];

  for (const h of rawHeaders) {
    if (!h) {
      headerErrors.push('CSV contains an empty column header.');
      resolvedHeaders.push(null);
      continue;
    }

    let target: string | null = h;
    if (columnMapping) {
      const mapped = columnMapping[h];
      if (mapped === '__IGNORE__' || mapped === undefined) {
        // If columnMapping is provided, allow unmapped extra columns to be skipped unless exact match
        target = mapped === undefined && ALLOWED_HEADER_SET.has(h) ? h : null;
      } else {
        target = mapped.trim();
      }
    }

    if (target === null) {
      resolvedHeaders.push(null);
      continue;
    }

    if (!ALLOWED_HEADER_SET.has(target)) {
      headerErrors.push(`Unsupported CSV column header: "${target}".`);
      resolvedHeaders.push(null);
      continue;
    }
    if (seenTargets.has(target)) {
      headerErrors.push(`Duplicate CSV column header: "${target}".`);
      resolvedHeaders.push(null);
      continue;
    }
    seenTargets.add(target);
    resolvedHeaders.push(target as ProductImportHeader);
  }

  if (!seenTargets.has('skuCode')) {
    headerErrors.push('Required CSV column header "skuCode" is missing.');
  }
  if (requireNameHeader && !seenTargets.has('name')) {
    headerErrors.push('Required CSV column header "name" is missing.');
  }
  if (!hasExplicitClientId && !seenTargets.has('clientCode')) {
    headerErrors.push(
      'CSV column header "clientCode" is required when clientId is not provided in the request.',
    );
  }

  const dataMatrix = matrix.slice(1);
  if (dataMatrix.length === 0) {
    headerErrors.push('CSV contains a header row but no product data rows.');
  } else if (dataMatrix.length > PRODUCT_IMPORT_MAX_ROWS) {
    headerErrors.push(
      `CSV contains ${dataMatrix.length} rows, exceeding the maximum of ${PRODUCT_IMPORT_MAX_ROWS} rows per import.`,
    );
  }

  const activeHeaders = resolvedHeaders.filter((h): h is ProductImportHeader => h !== null);
  if (headerErrors.length > 0) {
    return {
      headers: activeHeaders,
      rows: [],
      headerErrors,
    };
  }

  const rows: ParsedCsvRow[] = [];

  for (let i = 0; i < dataMatrix.length; i += 1) {
    const cells = dataMatrix[i]!;
    if (cells.length !== rawHeaders.length) {
      return {
        headers: activeHeaders,
        rows: [],
        headerErrors: [
          `Row ${i + 1} has ${cells.length} columns, expected ${rawHeaders.length} columns.`,
        ],
      };
    }

    const values: Partial<Record<ProductImportHeader, string>> = {};
    for (let c = 0; c < rawHeaders.length; c += 1) {
      const target = resolvedHeaders[c];
      if (!target) continue;
      const trimmed = cells[c]!.trim();
      if (trimmed.length > 0) {
        values[target] = trimmed;
      }
    }
    rows.push({ rowNumber: i + 1, values });
  }

  return { headers: activeHeaders, rows, headerErrors: [] };
}

export function parseCsvBoolean(raw: string | undefined, defaultValue: boolean): boolean | null {
  if (raw === undefined) return defaultValue;
  const lower = raw.toLowerCase();
  if (lower === 'true' || lower === '1' || lower === 'yes') return true;
  if (lower === 'false' || lower === '0' || lower === 'no') return false;
  return null;
}

export function parseCsvNumber(
  raw: string | undefined,
  maxDecimals: number,
): { value: number | null; error?: string } {
  if (raw === undefined) return { value: null };
  if (!/^-?\d+(\.\d+)?$/.test(raw)) {
    return { value: null, error: `Invalid numeric value "${raw}".` };
  }
  const dotIdx = raw.indexOf('.');
  if (dotIdx !== -1 && raw.length - dotIdx - 1 > maxDecimals) {
    return {
      value: null,
      error: `Value "${raw}" exceeds maximum precision of ${maxDecimals} decimal place(s).`,
    };
  }
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    return { value: null, error: `Invalid finite number "${raw}".` };
  }
  return { value: num };
}
