import { randomBytes } from 'node:crypto';
import bwipjs from 'bwip-js';
import type { BarcodeType } from '@ops/contracts';

export function computeGs1CheckDigit(digitsWithoutCheck: string): number {
  let sum = 0;
  // GS1 mod-10 from right to left (excluding check digit): alternating weights 3, 1, 3, 1...
  for (let i = digitsWithoutCheck.length - 1, pos = 0; i >= 0; i -= 1, pos += 1) {
    const d = Number(digitsWithoutCheck[i]);
    sum += d * (pos % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

export function generateSsccFromPrefix(params: {
  extensionDigit?: string;
  companyPrefix: string;
  serialSequence: number | bigint;
}): string {
  const ext = params.extensionDigit ?? '0';
  if (!/^\d$/.test(ext)) {
    throw new Error('GS1 SSCC extension digit must be a single numeric digit.');
  }
  const prefix = params.companyPrefix.trim();
  if (!/^\d{6,12}$/.test(prefix)) {
    throw new Error('GS1 Company Prefix must be 6 to 12 numeric digits.');
  }
  const serialWidth = 16 - prefix.length;
  const serialStr = String(params.serialSequence);
  if (!/^\d+$/.test(serialStr) || serialStr.length > serialWidth) {
    throw new Error(`SSCC serial sequence exceeds ${serialWidth} digits for prefix length ${prefix.length}.`);
  }
  const body17 = `${ext}${prefix}${serialStr.padStart(serialWidth, '0')}`;
  const check = computeGs1CheckDigit(body17);
  return `${body17}${check}`;
}

export function validateSsccAgainstPrefix(sscc: string, companyPrefix: string): string | null {
  const formatErr = validateBarcodeFormat(sscc, 'SSCC');
  if (formatErr) return formatErr;
  const cleanPrefix = companyPrefix.trim();
  if (!sscc.trim().slice(1).startsWith(cleanPrefix)) {
    return `SSCC does not match licensed GS1 Company Prefix "${cleanPrefix}".`;
  }
  return null;
}

export function validateBarcodeFormat(value: string, barcodeType: BarcodeType): string | null {
  const trimmed = value.trim();
  if (trimmed.length < 2 || trimmed.length > 128) {
    return 'Barcode value must be between 2 and 128 characters.';
  }

  if (barcodeType === 'EAN13') {
    if (!/^\d{13}$/.test(trimmed)) {
      return 'EAN13 barcode must be exactly 13 numeric digits.';
    }
    const expected = computeGs1CheckDigit(trimmed.slice(0, 12));
    if (Number(trimmed[12]) !== expected) {
      return `Invalid EAN13 check digit (expected ${expected}, got ${trimmed[12]}).`;
    }
  } else if (barcodeType === 'UPC') {
    if (!/^\d{12}$/.test(trimmed)) {
      return 'UPC barcode must be exactly 12 numeric digits.';
    }
    const expected = computeGs1CheckDigit(trimmed.slice(0, 11));
    if (Number(trimmed[11]) !== expected) {
      return `Invalid UPC check digit (expected ${expected}, got ${trimmed[11]}).`;
    }
  } else if (barcodeType === 'GTIN14') {
    if (!/^\d{14}$/.test(trimmed)) {
      return 'GTIN14 barcode must be exactly 14 numeric digits.';
    }
    const expected = computeGs1CheckDigit(trimmed.slice(0, 13));
    if (Number(trimmed[13]) !== expected) {
      return `Invalid GTIN14 check digit (expected ${expected}, got ${trimmed[13]}).`;
    }
  } else if (barcodeType === 'SSCC') {
    if (!/^\d{18}$/.test(trimmed)) {
      return 'SSCC barcode must be exactly 18 numeric digits.';
    }
    const expected = computeGs1CheckDigit(trimmed.slice(0, 17));
    if (Number(trimmed[17]) !== expected) {
      return `Invalid SSCC check digit (expected ${expected}, got ${trimmed[17]}).`;
    }
  } else if (barcodeType === 'ISBN') {
    if (!/^(?:\d{9}[\dX]|\d{13})$/.test(trimmed.toUpperCase())) {
      return 'ISBN barcode must be 10 or 13 characters.';
    }
  }

  return null;
}

export function generateInternalBarcodeCandidate(clientCode: string, uomCode: string): string {
  const cleanClient = clientCode.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 6) || 'CL';
  const uomTag =
    uomCode === 'carton'
      ? 'CTN'
      : uomCode === 'inner_pack'
        ? 'INP'
        : uomCode === 'pallet'
          ? 'PLT'
          : 'UNT';
  const rand = randomBytes(3).toString('hex').toUpperCase();
  return `WK-${cleanClient}-${uomTag}-${rand}`;
}

function mapSymbology(barcodeType: BarcodeType): string {
  switch (barcodeType) {
    case 'EAN13':
      return 'ean13';
    case 'UPC':
      return 'upca';
    case 'GTIN14':
      return 'itf14';
    case 'ISBN':
      return 'isbn';
    case 'SSCC':
    case 'CODE128':
    case 'INTERNAL':
    default:
      return 'code128';
  }
}

export function renderBarcodeSvg(params: {
  value: string;
  barcodeType: BarcodeType;
  includeText?: boolean;
}): string {
  const bcid = mapSymbology(params.barcodeType);
  return bwipjs.toSVG({
    bcid,
    text: params.value,
    scale: 2,
    height: 12,
    includetext: params.includeText ?? true,
    textxalign: 'center',
    paddingwidth: 6,
    paddingheight: 4,
    backgroundcolor: 'ffffff',
  });
}

export async function renderBarcodePngBuffer(params: {
  value: string;
  barcodeType: BarcodeType;
  includeText?: boolean;
}): Promise<Buffer> {
  const bcid = mapSymbology(params.barcodeType);
  return bwipjs.toBuffer({
    bcid,
    text: params.value,
    scale: 3,
    height: 14,
    includetext: params.includeText ?? true,
    textxalign: 'center',
    paddingwidth: 8,
    paddingheight: 6,
    backgroundcolor: 'ffffff',
  });
}
