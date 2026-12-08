import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BarcodeType } from '@ops/contracts';
import { loadConfig } from '../config/env.js';
import { renderBarcodePngBuffer, renderBarcodeSvg } from '../modules/wh03/wh03.barcode.utils.js';
import { createPool } from './connection.js';

function makeValidEan13(prefix12: string): string {
  let sum = 0;
  for (let i = prefix12.length - 1, pos = 0; i >= 0; i -= 1, pos += 1) {
    sum += Number(prefix12[i]) * (pos % 2 === 0 ? 3 : 1);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${prefix12}${check}`;
}

interface DemoProductSpec {
  clientCode: 'BOAT-IN' | 'AMAZON-QA' | 'FLIPKART-DEMO';
  skuCode: string;
  name: string;
  category: 'Electronics' | 'Accessories' | 'Home Appliances' | 'Clothing' | 'Packaging Materials';
  imageFile: string | null;
  weightKg: number | null;
  dims: [number, number, number] | null;
  unitBarcode?: { value: string; type: BarcodeType; isPrimary: boolean };
  innerPackQty?: number;
  cartonQty?: number;
  cartonBarcode?: { value: string; type: BarcodeType; isPrimary: boolean };
}

const DEMO_PRODUCTS: DemoProductSpec[] = [
  { clientCode: 'BOAT-IN', skuCode: 'BOAT-AD141-BLK', name: 'boAt Airdopes 141 TWS Earbuds', category: 'Electronics', imageFile: 'electronics.svg', weightKg: 0.12, dims: [10, 8, 4], unitBarcode: { value: makeValidEan13('890600000101'), type: 'EAN13', isPrimary: true }, innerPackQty: 10, cartonQty: 40, cartonBarcode: { value: 'BOAT-AD141-CTN40', type: 'CODE128', isPrimary: true } },
  { clientCode: 'BOAT-IN', skuCode: 'BOAT-RKD255-BLU', name: 'boAt Rockerz 255 Pro+ Neckband', category: 'Electronics', imageFile: 'electronics.svg', weightKg: 0.15, dims: [16, 12, 3], unitBarcode: { value: makeValidEan13('890600000102'), type: 'EAN13', isPrimary: true }, cartonQty: 30, cartonBarcode: { value: 'WK-BOATIN-CTN-102', type: 'INTERNAL', isPrimary: true } },
  { clientCode: 'BOAT-IN', skuCode: 'BOAT-STN350-RED', name: 'boAt Stone 350 Bluetooth Speaker', category: 'Electronics', imageFile: 'electronics.svg', weightKg: 0.55, dims: [14, 14, 10], unitBarcode: { value: makeValidEan13('890600000103'), type: 'EAN13', isPrimary: true }, cartonQty: 12 },
  { clientCode: 'BOAT-IN', skuCode: 'BOAT-WAV-CALL', name: 'boAt Wave Call Smartwatch', category: 'Electronics', imageFile: 'electronics.svg', weightKg: 0.14, dims: null, unitBarcode: { value: 'WK-BOATIN-UNT-104', type: 'INTERNAL', isPrimary: true } },
  { clientCode: 'BOAT-IN', skuCode: 'BOAT-CBL-USBC', name: 'boAt Rugged USB-C Cable 1.5m', category: 'Accessories', imageFile: 'accessories.svg', weightKg: 0.06, dims: [12, 6, 2], innerPackQty: 25, cartonQty: 100 }, // No barcode
  { clientCode: 'BOAT-IN', skuCode: 'BOAT-PWR-10K', name: 'boAt EnergyShroom 10000mAh Powerbank', category: 'Accessories', imageFile: 'accessories.svg', weightKg: 0.28, dims: [15, 8, 3], unitBarcode: { value: makeValidEan13('890600000106'), type: 'EAN13', isPrimary: true }, cartonQty: 24, cartonBarcode: { value: 'BOAT-PWR10K-CTN24', type: 'CODE128', isPrimary: true } },
  { clientCode: 'BOAT-IN', skuCode: 'BOAT-ADP-20W', name: 'boAt 20W PD Wall Charger', category: 'Accessories', imageFile: null, weightKg: null, dims: null }, // No image, no dims, no barcode

  { clientCode: 'AMAZON-QA', skuCode: 'AMZ-ECHO-DOT5', name: 'Amazon Echo Dot 5th Gen', category: 'Electronics', imageFile: 'electronics.svg', weightKg: 0.42, dims: [12, 12, 11], unitBarcode: { value: makeValidEan13('890600000201'), type: 'EAN13', isPrimary: true }, cartonQty: 10, cartonBarcode: { value: 'AMZ-ECHO5-CTN10', type: 'CODE128', isPrimary: true } },
  { clientCode: 'AMAZON-QA', skuCode: 'AMZ-FIRE-TV4K', name: 'Amazon Fire TV Stick 4K', category: 'Electronics', imageFile: 'electronics.svg', weightKg: 0.18, dims: [14, 9, 3], unitBarcode: { value: makeValidEan13('890600000202'), type: 'EAN13', isPrimary: true }, innerPackQty: 12, cartonQty: 48 },
  { clientCode: 'AMAZON-QA', skuCode: 'AMZ-KTL-15L', name: 'Amazon Basics Electric Kettle 1.5L', category: 'Home Appliances', imageFile: 'home-appliances.svg', weightKg: 1.15, dims: [22, 18, 24], unitBarcode: { value: makeValidEan13('890600000203'), type: 'EAN13', isPrimary: true }, cartonQty: 6, cartonBarcode: { value: 'AMZ-KTL15L-CTN6', type: 'CODE128', isPrimary: true } },
  { clientCode: 'AMAZON-QA', skuCode: 'AMZ-TOAST-2S', name: 'Amazon Basics 2-Slice Toaster', category: 'Home Appliances', imageFile: 'home-appliances.svg', weightKg: 1.35, dims: [28, 18, 19], unitBarcode: { value: makeValidEan13('890600000204'), type: 'EAN13', isPrimary: true } },
  { clientCode: 'AMAZON-QA', skuCode: 'AMZ-HDMI-2M', name: 'Amazon Basics Braided HDMI 2m', category: 'Accessories', imageFile: 'accessories.svg', weightKg: 0.11, dims: null, unitBarcode: { value: 'AMZ-HDMI-2M-U', type: 'CODE128', isPrimary: true }, cartonQty: 50 },
  { clientCode: 'AMAZON-QA', skuCode: 'AMZ-BOX-MED', name: 'Amazon Corrugated Mailer Box Medium', category: 'Packaging Materials', imageFile: 'packaging-materials.svg', weightKg: 0.25, dims: [30, 25, 15], unitBarcode: { value: 'WK-AMZQA-UNT-206', type: 'INTERNAL', isPrimary: true }, cartonQty: 25 },
  { clientCode: 'AMAZON-QA', skuCode: 'AMZ-TAPE-48MM', name: 'Amazon Branded Packing Tape 48mm', category: 'Packaging Materials', imageFile: 'packaging-materials.svg', weightKg: 0.19, dims: [11, 11, 5], cartonQty: 36 }, // No barcode

  { clientCode: 'FLIPKART-DEMO', skuCode: 'FK-SMART-BLB9W', name: 'Flipkart SmartBuy 9W Wi-Fi Bulb', category: 'Home Appliances', imageFile: 'home-appliances.svg', weightKg: 0.09, dims: [7, 7, 12], unitBarcode: { value: makeValidEan13('890600000301'), type: 'EAN13', isPrimary: true }, innerPackQty: 10, cartonQty: 60, cartonBarcode: { value: 'FK-BLB9W-CTN60', type: 'CODE128', isPrimary: true } },
  { clientCode: 'FLIPKART-DEMO', skuCode: 'FK-POLO-NVY-L', name: 'Flipkart Classic Cotton Polo Navy L', category: 'Clothing', imageFile: 'clothing.svg', weightKg: 0.24, dims: [32, 24, 3], unitBarcode: { value: makeValidEan13('890600000302'), type: 'EAN13', isPrimary: true }, cartonQty: 40 },
  { clientCode: 'FLIPKART-DEMO', skuCode: 'FK-HOODIE-GRY-M', name: 'Flipkart Fleece Hoodie Grey M', category: 'Clothing', imageFile: 'clothing.svg', weightKg: 0.52, dims: null, unitBarcode: { value: 'WK-FKDEMO-UNT-303', type: 'INTERNAL', isPrimary: true } },
  { clientCode: 'FLIPKART-DEMO', skuCode: 'FK-DENIM-32', name: 'Flipkart Slim Fit Denim Jeans 32', category: 'Clothing', imageFile: 'clothing.svg', weightKg: 0.61, dims: [36, 28, 4], unitBarcode: { value: makeValidEan13('890600000304'), type: 'EAN13', isPrimary: true }, cartonQty: 20, cartonBarcode: { value: 'FK-DENIM32-CTN20', type: 'CODE128', isPrimary: true } },
  { clientCode: 'FLIPKART-DEMO', skuCode: 'FK-AIRFRY-4L', name: 'Flipkart MarQ Digital Air Fryer 4L', category: 'Home Appliances', imageFile: 'home-appliances.svg', weightKg: 3.8, dims: [34, 34, 38], unitBarcode: { value: makeValidEan13('890600000305'), type: 'EAN13', isPrimary: true }, cartonQty: 2 },
  { clientCode: 'FLIPKART-DEMO', skuCode: 'FK-BUBBLE-ROLL', name: 'Flipkart Protective Bubble Wrap Roll', category: 'Packaging Materials', imageFile: 'packaging-materials.svg', weightKg: 1.4, dims: null }, // No dims, no barcode
];

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('Refusing to run WH-03 demo seed in NODE_ENV=production.');
    process.exit(1);
  }

  const config = loadConfig();
  const pool = createPool(config);
  if (!pool) throw new Error('DATABASE_URL is required');

  const whRes = await pool.query<{ id: string }>(
    `SELECT id FROM warehouses WHERE status = 'active' ORDER BY created_at ASC LIMIT 1`,
  );
  const warehouseId = whRes.rows[0]?.id;
  if (!warehouseId) throw new Error('No active warehouse found');

  const clientsMeta: Array<{ code: DemoProductSpec['clientCode']; name: string }> = [
    { code: 'BOAT-IN', name: 'boAt Lifestyle India' },
    { code: 'AMAZON-QA', name: 'Amazon QA Demo' },
    { code: 'FLIPKART-DEMO', name: 'Flipkart Demo Retail' },
  ];

  const clientIds = new Map<string, string>();
  for (const cm of clientsMeta) {
    const existing = await pool.query<{ id: string }>('SELECT id FROM clients WHERE code = $1', [cm.code]);
    const cid = existing.rows[0]?.id ?? randomUUID();
    if (!existing.rows[0]) {
      await pool.query(
        `INSERT INTO clients (id, code, legal_name, display_name, status, billing_email, billing_address)
         VALUES ($1, $2, $3, $3, 'active', $4, 'Indore Hub, MP')`,
        [cid, cm.code, cm.name, `${cm.code.toLowerCase()}@demo.local`],
      );
    }
    await pool.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active)
       VALUES ($1, $2, $3, true) ON CONFLICT DO NOTHING`,
      [randomUUID(), cid, warehouseId],
    );
    clientIds.set(cm.code, cid);
  }

  // Seed 3 global packaging templates
  const templates = [
    { name: 'Electronics Carton', uomCode: 'carton', mult: 20, weight: 6.5 },
    { name: 'Small Inner Pack', uomCode: 'inner_pack', mult: 10, weight: 1.5 },
    { name: 'Standard Pallet', uomCode: 'pallet', mult: 200, weight: 120 },
  ];
  for (const t of templates) {
    await pool.query(
      `INSERT INTO packaging_templates (id, scope, client_id, name, uom_code, base_quantity_multiplier, weight_kg)
       VALUES ($1, 'global', NULL, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING`,
      [randomUUID(), t.name, t.uomCode, t.mult, t.weight],
    );
  }

  const barcodeOutDir = join(process.cwd(), '..', 'frontend', 'public', 'demo-assets', 'barcodes');
  await mkdir(barcodeOutDir, { recursive: true });

  const csvLines = [
    'clientCode,skuCode,name,category,baseUom,status,weightKg,lengthCm,widthCm,heightCm,uomCode,uomMultiplier,barcodeValue,barcodeType,isPrimaryBarcode',
  ];

  for (const p of DEMO_PRODUCTS) {
    const clientId = clientIds.get(p.clientCode)!;
    const existingProd = await pool.query<{ id: string }>(
      'SELECT id FROM products WHERE client_id = $1 AND sku_code = $2',
      [clientId, p.skuCode],
    );
    const productId = existingProd.rows[0]?.id ?? randomUUID();

    if (!existingProd.rows[0]) {
      await pool.query(
        `INSERT INTO products (
           id, client_id, sku_code, name, category, base_uom, status,
           weight_kg, length_cm, width_cm, height_cm
         ) VALUES ($1,$2,$3,$4,$5,'unit','active',$6,$7,$8,$9)`,
        [
          productId,
          clientId,
          p.skuCode,
          p.name,
          p.category,
          p.weightKg,
          p.dims?.[0] ?? null,
          p.dims?.[1] ?? null,
          p.dims?.[2] ?? null,
        ],
      );

      await pool.query(
        `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, weight_kg, is_base)
         VALUES ($1, $2, 'unit', 1, $3, true) ON CONFLICT DO NOTHING`,
        [randomUUID(), productId, p.weightKg],
      );

      if (p.innerPackQty) {
        await pool.query(
          `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
           VALUES ($1, $2, 'inner_pack', $3, false) ON CONFLICT DO NOTHING`,
          [randomUUID(), productId, p.innerPackQty],
        );
      }

      if (p.cartonQty) {
        await pool.query(
          `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, is_base)
           VALUES ($1, $2, 'carton', $3, false) ON CONFLICT DO NOTHING`,
          [randomUUID(), productId, p.cartonQty],
        );
      }

      if (p.imageFile) {
        await pool.query(
          `INSERT INTO product_media (id, product_id, client_id, media_type, url, file_name, mime_type, display_order, is_primary)
           VALUES ($1, $2, $3, 'image', $4, $5, 'image/svg+xml', 0, true)`,
          [randomUUID(), productId, clientId, `/demo-assets/products/${p.imageFile}`, p.imageFile],
        );
      }
    }

    const barcodesToSeed: Array<{ uomCode: 'unit' | 'carton'; value: string; type: BarcodeType; isPrimary: boolean }> = [];
    if (p.unitBarcode) barcodesToSeed.push({ uomCode: 'unit', ...p.unitBarcode });
    if (p.cartonBarcode) barcodesToSeed.push({ uomCode: 'carton', ...p.cartonBarcode });

    for (const bc of barcodesToSeed) {
      await pool.query(
        `INSERT INTO product_barcodes (id, product_id, client_id, uom_code, barcode_value, barcode_type, is_primary)
         VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
        [randomUUID(), productId, clientId, bc.uomCode, bc.value, bc.type, bc.isPrimary],
      );

      const svg = renderBarcodeSvg({ value: bc.value, barcodeType: bc.type, includeText: true });
      const png = await renderBarcodePngBuffer({ value: bc.value, barcodeType: bc.type, includeText: true });
      await writeFile(join(barcodeOutDir, `${p.skuCode}-${bc.uomCode}.svg`), svg, 'utf8');
      await writeFile(join(barcodeOutDir, `${p.skuCode}-${bc.uomCode}.png`), png);
    }

    csvLines.push(
      [
        p.clientCode,
        p.skuCode,
        p.name,
        p.category,
        'unit',
        'active',
        p.weightKg ?? '',
        p.dims?.[0] ?? '',
        p.dims?.[1] ?? '',
        p.dims?.[2] ?? '',
        'unit',
        '',
        p.unitBarcode?.value ?? '',
        p.unitBarcode?.type ?? '',
        p.unitBarcode ? String(p.unitBarcode.isPrimary) : '',
      ].join(','),
    );
  }

  const fixturesDir = join(process.cwd(), 'test', 'fixtures');
  await mkdir(fixturesDir, { recursive: true });
  await writeFile(join(fixturesDir, 'wh03-demo-20-products.csv'), csvLines.join('\n'), 'utf8');

  console.log(`Seeded ${DEMO_PRODUCTS.length} WH-03 demo products, 3 packaging templates, and barcode SVGs/PNGs.`);
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
