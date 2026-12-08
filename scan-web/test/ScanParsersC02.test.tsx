// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ACCEPTED_BARCODE_DETECTOR_FORMATS } from '../src/components/CameraScanner.js';
import { ScanInputBar } from '../src/components/ScanInputBar.js';
import { parseGs1Barcode, parseLocationScan } from '../src/utils/scanParsers.js';

describe('C02 — Barcode Parsing, Symbologies & Rapid-Scan Debounce', () => {
  it('supports all required WMS camera symbologies including DataMatrix', () => {
    expect(ACCEPTED_BARCODE_DETECTOR_FORMATS).toEqual(
      expect.arrayContaining([
        'code_128',
        'ean_13',
        'upc_a',
        'upc_e',
        'itf',
        'qr_code',
        'code_39',
        'data_matrix',
      ]),
    );
  });

  it('parses parenthesized GS1 AIs (01 GTIN, 17 expiry, 10 batch, 21 serial, 37 count)', () => {
    const parsed = parseGs1Barcode('(01)04006381333931(17)271231(10)LOT-A1(21)SER-999(37)24');
    expect(parsed.isGs1).toBe(true);
    expect(parsed.primaryCode).toBe('04006381333931');
    expect(parsed.gtin).toBe('04006381333931');
    expect(parsed.expiryDate).toBe('2027-12-31');
    expect(parsed.batchNumber).toBe('LOT-A1');
    expect(parsed.serialNumber).toBe('SER-999');
    expect(parsed.count).toBe(24);
  });

  it('parses raw FNC1 GS1-128 / DataMatrix payloads with AIM prefix ]C1 and SSCC (00)', () => {
    const fnc1 = '\x1D';
    const gs1 = parseGs1Barcode(`]C101040063813339311727020010B202${fnc1}21SN001`);
    expect(gs1.isGs1).toBe(true);
    expect(gs1.gtin).toBe('04006381333931');
    expect(gs1.expiryDate).toBe('2027-02-28');
    expect(gs1.batchNumber).toBe('B202');
    expect(gs1.serialNumber).toBe('SN001');

    const sscc = parseGs1Barcode(']C100006141411234567890');
    expect(sscc.isGs1).toBe(true);
    expect(sscc.sscc).toBe('006141411234567890');
    expect(sscc.primaryCode).toBe('006141411234567890');
  });

  it('falls back cleanly for plain barcodes and parses LOC QR payloads', () => {
    const plain = parseGs1Barcode('E012345-SKU');
    expect(plain.isGs1).toBe(false);
    expect(plain.primaryCode).toBe('E012345-SKU');

    const qr = parseLocationScan('LOC:wh01:a-01-02');
    expect(qr).toEqual({
      raw: 'LOC:wh01:a-01-02',
      isQr: true,
      warehouseCode: 'WH01',
      locationCode: 'A-01-02',
    });
  });

  it('suppresses accidental rapid duplicate HID scans within 250ms while allowing distinct manual entries', () => {
    const onScan = vi.fn();
    render(
      <ScanInputBar
        id="c02-scan"
        label="Barcode"
        placeholder="Scan barcode"
        allowCamera={false}
        onScan={onScan}
      />,
    );

    const input = screen.getByLabelText('Barcode');
    const form = input.closest('form')!;

    fireEvent.change(input, { target: { value: 'SKU-001' } });
    fireEvent.submit(form);
    fireEvent.change(input, { target: { value: 'SKU-001' } });
    fireEvent.submit(form);

    expect(onScan).toHaveBeenCalledTimes(1);

    fireEvent.change(input, { target: { value: 'SKU-002' } });
    fireEvent.submit(form);
    expect(onScan).toHaveBeenCalledTimes(2);
    expect(onScan).toHaveBeenNthCalledWith(2, 'SKU-002');
  });
});
