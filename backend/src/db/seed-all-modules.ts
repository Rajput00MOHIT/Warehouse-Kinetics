import { pathToFileURL } from 'node:url';
import { loadConfig } from '../config/env.js';
import { createPool, withTransaction, type DbPool } from './connection.js';

const IDS = {
  // Warehouses (existing WH-IND-02 / MUM-WH-01 will be looked up if present, fallback deterministic)
  whFallback1: 'a2000000-0000-4000-8000-000000000001',
  whFallback2: 'a2000000-0000-4000-8000-000000000002',
  whFallback3: 'a2000000-0000-4000-8000-000000000003',

  // Zones
  zone1: 'b2000000-0000-4000-8000-000000000001',
  zone2: 'b2000000-0000-4000-8000-000000000002',
  zone3: 'b2000000-0000-4000-8000-000000000003',

  // Locations
  locRecv1: 'd2000000-0000-4000-8000-000000000001',
  locPick1: 'd2000000-0000-4000-8000-000000000002',
  locPick2: 'd2000000-0000-4000-8000-000000000003',
  locReserve1: 'd2000000-0000-4000-8000-000000000004',
  locStage1: 'd2000000-0000-4000-8000-000000000005',
  locDispatch1: 'd2000000-0000-4000-8000-000000000006',
  locQuarantine1: 'd2000000-0000-4000-8000-000000000007',

  // Clients
  client1: 'c2000000-0000-4000-8000-000000000001',
  client2: 'c2000000-0000-4000-8000-000000000002',
  client3: 'c2000000-0000-4000-8000-000000000003',

  // Allocations
  alloc1: 'c2100000-0000-4000-8000-000000000001',
  alloc2: 'c2100000-0000-4000-8000-000000000002',
  alloc3: 'c2100000-0000-4000-8000-000000000003',

  // Contracts
  contract1: 'c2200000-0000-4000-8000-000000000001',
  contract2: 'c2200000-0000-4000-8000-000000000002',
  contract3: 'c2200000-0000-4000-8000-000000000003',

  // Rate Card Rules
  rate1: 'c2300000-0000-4000-8000-000000000001',
  rate2: 'c2300000-0000-4000-8000-000000000002',
  rate3: 'c2300000-0000-4000-8000-000000000003',
  rate4: 'c2300000-0000-4000-8000-000000000004',

  // Client Contacts
  contact1: 'c2400000-0000-4000-8000-000000000001',
  contact2: 'c2400000-0000-4000-8000-000000000002',
  contact3: 'c2400000-0000-4000-8000-000000000003',

  // Products
  prod1: 'e2000000-0000-4000-8000-000000000001',
  prod2: 'e2000000-0000-4000-8000-000000000002',
  prod3: 'e2000000-0000-4000-8000-000000000003',

  // UOMs, Barcodes, Media, Packaging
  uom1: 'e2100000-0000-4000-8000-000000000001',
  uom2: 'e2100000-0000-4000-8000-000000000002',
  uom3: 'e2100000-0000-4000-8000-000000000003',
  bar1: 'e2200000-0000-4000-8000-000000000001',
  bar2: 'e2200000-0000-4000-8000-000000000002',
  bar3: 'e2200000-0000-4000-8000-000000000003',
  med1: 'e2300000-0000-4000-8000-000000000001',
  med2: 'e2300000-0000-4000-8000-000000000002',
  med3: 'e2300000-0000-4000-8000-000000000003',
  pkgLvl1: 'e2400000-0000-4000-8000-000000000001',
  pkgLvl2: 'e2400000-0000-4000-8000-000000000002',
  pkgLvl3: 'e2400000-0000-4000-8000-000000000003',

  // WH-04 Inbound & Receipts & QC
  inb1: 'f2010000-0000-4000-8000-000000000001',
  inb2: 'f2010000-0000-4000-8000-000000000002',
  inb3: 'f2010000-0000-4000-8000-000000000003',
  inbLine1: 'f2020000-0000-4000-8000-000000000001',
  inbLine2: 'f2020000-0000-4000-8000-000000000002',
  inbLine3: 'f2020000-0000-4000-8000-000000000003',
  rcpt1: 'f2030000-0000-4000-8000-000000000001',
  rcpt2: 'f2030000-0000-4000-8000-000000000002',
  rcpt3: 'f2030000-0000-4000-8000-000000000003',
  rcptLine1: 'f2040000-0000-4000-8000-000000000001',
  rcptLine2: 'f2040000-0000-4000-8000-000000000002',
  rcptLine3: 'f2040000-0000-4000-8000-000000000003',
  qc1: 'f2050000-0000-4000-8000-000000000001',
  qc2: 'f2050000-0000-4000-8000-000000000002',
  qc3: 'f2050000-0000-4000-8000-000000000003',

  // WH-05 Putaway
  put1: 'f2100000-0000-4000-8000-000000000001',
  put2: 'f2100000-0000-4000-8000-000000000002',
  put3: 'f2100000-0000-4000-8000-000000000003',
  putPlc1: 'f2110000-0000-4000-8000-000000000001',
  putPlc2: 'f2110000-0000-4000-8000-000000000002',
  putPlc3: 'f2110000-0000-4000-8000-000000000003',

  // WH-06 Inventory, Ledger, Adjustments, Cycle Counts
  bal1: 'f2200000-0000-4000-8000-000000000001',
  bal2: 'f2200000-0000-4000-8000-000000000002',
  bal3: 'f2200000-0000-4000-8000-000000000003',
  bal4: 'f2200000-0000-4000-8000-000000000004',
  led1: 'f2210000-0000-4000-8000-000000000001',
  led2: 'f2210000-0000-4000-8000-000000000002',
  led3: 'f2210000-0000-4000-8000-000000000003',
  led4: 'f2210000-0000-4000-8000-000000000004',
  adj1: 'f2220000-0000-4000-8000-000000000001',
  adj2: 'f2220000-0000-4000-8000-000000000002',
  adj3: 'f2220000-0000-4000-8000-000000000003',
  cc1: 'f2230000-0000-4000-8000-000000000001',
  cc2: 'f2230000-0000-4000-8000-000000000002',
  cc3: 'f2230000-0000-4000-8000-000000000003',
  ccLine1: 'f2240000-0000-4000-8000-000000000001',
  ccLine2: 'f2240000-0000-4000-8000-000000000002',
  ccLine3: 'f2240000-0000-4000-8000-000000000003',

  // WH-07 Movements & Slotting
  mov1: 'f2300000-0000-4000-8000-000000000001',
  mov2: 'f2300000-0000-4000-8000-000000000002',
  mov3: 'f2300000-0000-4000-8000-000000000003',
  slotRun1: 'f2310000-0000-4000-8000-000000000001',
  slotRun2: 'f2310000-0000-4000-8000-000000000002',
  slotRun3: 'f2310000-0000-4000-8000-000000000003',
  slotRec1: 'f2320000-0000-4000-8000-000000000001',
  slotRec2: 'f2320000-0000-4000-8000-000000000002',
  slotRec3: 'f2320000-0000-4000-8000-000000000003',

  // WH-08 Outbound Orders & Allocations
  out1: 'f2400000-0000-4000-8000-000000000001',
  out2: 'f2400000-0000-4000-8000-000000000002',
  out3: 'f2400000-0000-4000-8000-000000000003',
  outLine1: 'f2410000-0000-4000-8000-000000000001',
  outLine2: 'f2410000-0000-4000-8000-000000000002',
  outLine3: 'f2410000-0000-4000-8000-000000000003',
  ordAlloc1: 'f2420000-0000-4000-8000-000000000001',
  ordAlloc2: 'f2420000-0000-4000-8000-000000000002',
  ordAlloc3: 'f2420000-0000-4000-8000-000000000003',

  // WH-09 Pick Waves & Pick Tasks
  wave1: 'f2500000-0000-4000-8000-000000000001',
  wave2: 'f2500000-0000-4000-8000-000000000002',
  wave3: 'f2500000-0000-4000-8000-000000000003',
  waveOrd1: 'f2510000-0000-4000-8000-000000000001',
  waveOrd2: 'f2510000-0000-4000-8000-000000000002',
  waveOrd3: 'f2510000-0000-4000-8000-000000000003',
  pick1: 'f2520000-0000-4000-8000-000000000001',
  pick2: 'f2520000-0000-4000-8000-000000000002',
  pick3: 'f2520000-0000-4000-8000-000000000003',
  pickLine1: 'f2530000-0000-4000-8000-000000000001',
  pickLine2: 'f2530000-0000-4000-8000-000000000002',
  pickLine3: 'f2530000-0000-4000-8000-000000000003',

  // WH-10 Packing & Cartons
  carton1: 'f2600000-0000-4000-8000-000000000001',
  carton2: 'f2600000-0000-4000-8000-000000000002',
  carton3: 'f2600000-0000-4000-8000-000000000003',
  pack1: 'f2610000-0000-4000-8000-000000000001',
  pack2: 'f2610000-0000-4000-8000-000000000002',
  pack3: 'f2610000-0000-4000-8000-000000000003',
  packLine1: 'f2620000-0000-4000-8000-000000000001',
  packLine2: 'f2620000-0000-4000-8000-000000000002',
  packLine3: 'f2620000-0000-4000-8000-000000000003',
  pkg1: 'f2630000-0000-4000-8000-000000000001',
  pkg2: 'f2630000-0000-4000-8000-000000000002',
  pkg3: 'f2630000-0000-4000-8000-000000000003',
  pkgItem1: 'f2640000-0000-4000-8000-000000000001',
  pkgItem2: 'f2640000-0000-4000-8000-000000000002',
  pkgItem3: 'f2640000-0000-4000-8000-000000000003',

  // WH-11 Dispatch & Shipments
  load1: 'f2700000-0000-4000-8000-000000000001',
  load2: 'f2700000-0000-4000-8000-000000000002',
  load3: 'f2700000-0000-4000-8000-000000000003',
  ship1: 'f2710000-0000-4000-8000-000000000001',
  ship2: 'f2710000-0000-4000-8000-000000000002',
  ship3: 'f2710000-0000-4000-8000-000000000003',
  shipPkg1: 'f2720000-0000-4000-8000-000000000001',
  shipPkg2: 'f2720000-0000-4000-8000-000000000002',
  shipPkg3: 'f2720000-0000-4000-8000-000000000003',

  // WH-12 RMA & Returns
  rma1: 'f2800000-0000-4000-8000-000000000001',
  rma2: 'f2800000-0000-4000-8000-000000000002',
  rma3: 'f2800000-0000-4000-8000-000000000003',
  rmaLine1: 'f2810000-0000-4000-8000-000000000001',
  rmaLine2: 'f2810000-0000-4000-8000-000000000002',
  rmaLine3: 'f2810000-0000-4000-8000-000000000003',
  retRcpt1: 'f2820000-0000-4000-8000-000000000001',
  retRcpt2: 'f2820000-0000-4000-8000-000000000002',
  retRcpt3: 'f2820000-0000-4000-8000-000000000003',

  // WH-13 Billing
  billRun1: 'f2900000-0000-4000-8000-000000000001',
  billRun2: 'f2900000-0000-4000-8000-000000000002',
  billRun3: 'f2900000-0000-4000-8000-000000000003',
  billStmt1: 'f2910000-0000-4000-8000-000000000001',
  billStmt2: 'f2910000-0000-4000-8000-000000000002',
  billStmt3: 'f2910000-0000-4000-8000-000000000003',
  billStmtLine1: 'f2920000-0000-4000-8000-000000000001',
  billStmtLine2: 'f2920000-0000-4000-8000-000000000002',
  billStmtLine3: 'f2920000-0000-4000-8000-000000000003',
  billEvt1: 'f2930000-0000-4000-8000-000000000001',
  billEvt2: 'f2930000-0000-4000-8000-000000000002',
  billEvt3: 'f2930000-0000-4000-8000-000000000003',
  billAdj1: 'f2940000-0000-4000-8000-000000000001',
  billAdj2: 'f2940000-0000-4000-8000-000000000002',
  billAdj3: 'f2940000-0000-4000-8000-000000000003',

  // WH-15 Integrations, Carriers, Printers
  conn1: 'f3000000-0000-4000-8000-000000000001',
  conn2: 'f3000000-0000-4000-8000-000000000002',
  conn3: 'f3000000-0000-4000-8000-000000000003',
  carAcc1: 'f3010000-0000-4000-8000-000000000001',
  carAcc2: 'f3010000-0000-4000-8000-000000000002',
  carAcc3: 'f3010000-0000-4000-8000-000000000003',
  carBk1: 'f3020000-0000-4000-8000-000000000001',
  carBk2: 'f3020000-0000-4000-8000-000000000002',
  carBk3: 'f3020000-0000-4000-8000-000000000003',
  prt1: 'f3030000-0000-4000-8000-000000000001',
  prt2: 'f3030000-0000-4000-8000-000000000002',
  prt3: 'f3030000-0000-4000-8000-000000000003',

  // GATE
  gate1: 'f3100000-0000-4000-8000-000000000001',
  gate2: 'f3100000-0000-4000-8000-000000000002',
  gate3: 'f3100000-0000-4000-8000-000000000003',
  gateMov1: 'f3110000-0000-4000-8000-000000000001',
  gateMov2: 'f3110000-0000-4000-8000-000000000002',
  gateMov3: 'f3110000-0000-4000-8000-000000000003',

  // EQUIP
  eq1: 'f3200000-0000-4000-8000-000000000001',
  eq2: 'f3200000-0000-4000-8000-000000000002',
  eq3: 'f3200000-0000-4000-8000-000000000003',
  eqInsp1: 'f3210000-0000-4000-8000-000000000001',
  eqInsp2: 'f3210000-0000-4000-8000-000000000002',
  eqInsp3: 'f3210000-0000-4000-8000-000000000003',
  eqAssign1: 'f3220000-0000-4000-8000-000000000001',
  eqAssign2: 'f3220000-0000-4000-8000-000000000002',
  eqAssign3: 'f3220000-0000-4000-8000-000000000003',

  // LABOUR
  shift1: 'f3300000-0000-4000-8000-000000000001',
  shift2: 'f3300000-0000-4000-8000-000000000002',
  shift3: 'f3300000-0000-4000-8000-000000000003',
  shiftAssign1: 'f3310000-0000-4000-8000-000000000001',
  shiftAssign2: 'f3310000-0000-4000-8000-000000000002',
  shiftAssign3: 'f3310000-0000-4000-8000-000000000003',
  att1: 'f3320000-0000-4000-8000-000000000001',
  att2: 'f3320000-0000-4000-8000-000000000002',
  att3: 'f3320000-0000-4000-8000-000000000003',
  labAct1: 'f3330000-0000-4000-8000-000000000001',
  labAct2: 'f3330000-0000-4000-8000-000000000002',
  labAct3: 'f3330000-0000-4000-8000-000000000003',

  // DAMAGE, VAS, RTV, REPLENISH, CROSSDOCK, WORK
  dmg1: 'f3400000-0000-4000-8000-000000000001',
  dmg2: 'f3400000-0000-4000-8000-000000000002',
  dmg3: 'f3400000-0000-4000-8000-000000000003',
  vas1: 'f3410000-0000-4000-8000-000000000001',
  vas2: 'f3410000-0000-4000-8000-000000000002',
  vas3: 'f3410000-0000-4000-8000-000000000003',
  sro1: 'f3420000-0000-4000-8000-000000000001',
  sro2: 'f3420000-0000-4000-8000-000000000002',
  sro3: 'f3420000-0000-4000-8000-000000000003',
  sroLine1: 'f3430000-0000-4000-8000-000000000001',
  sroLine2: 'f3430000-0000-4000-8000-000000000002',
  sroLine3: 'f3430000-0000-4000-8000-000000000003',
  repPol1: 'f3440000-0000-4000-8000-000000000001',
  repPol2: 'f3440000-0000-4000-8000-000000000002',
  repPol3: 'f3440000-0000-4000-8000-000000000003',
  repRec1: 'f3450000-0000-4000-8000-000000000001',
  repRec2: 'f3450000-0000-4000-8000-000000000002',
  repRec3: 'f3450000-0000-4000-8000-000000000003',
  cd1: 'f3460000-0000-4000-8000-000000000001',
  cd2: 'f3460000-0000-4000-8000-000000000002',
  cd3: 'f3460000-0000-4000-8000-000000000003',
  wrk1: 'f3470000-0000-4000-8000-000000000001',
  wrk2: 'f3470000-0000-4000-8000-000000000002',
  wrk3: 'f3470000-0000-4000-8000-000000000003',
};

function svgAssetDataUri(title: string, subtitle: string, bg: string, fg: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><rect width="320" height="320" rx="24" fill="${bg}"/><rect x="24" y="24" width="272" height="272" rx="16" fill="#FFFFFF" stroke="${fg}" stroke-width="3"/><text x="160" y="148" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#1F1F1F">${title}</text><text x="160" y="182" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#595959">${subtitle}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export async function seedAllModules(pool: DbPool): Promise<void> {
  await withTransaction(pool, async (tx) => {
    // 0. Resolve existing users (preserving mohitrajput12560@gmail.com / mohit@gmail.com)
    const usersRes = await tx.query<{ id: string; email: string }>(
      `SELECT id, email FROM users WHERE is_active = true ORDER BY created_at ASC`,
    );
    if (usersRes.rows.length === 0) {
      throw new Error('No active users found in database. Create at least one admin user first.');
    }
    const actorPrimary =
      usersRes.rows.find((u) => u.email.toLowerCase() === 'mohitrajput12560@gmail.com')?.id ??
      usersRes.rows.find((u) => u.email.toLowerCase() === 'mohit@gmail.com')?.id ??
      usersRes.rows[0]!.id;
    const actorSecondary =
      usersRes.rows.find((u) => u.id !== actorPrimary)?.id ?? actorPrimary;
    const actorTertiary =
      usersRes.rows.find((u) => u.id !== actorPrimary && u.id !== actorSecondary)?.id ?? actorSecondary;

    // 1. WH-01: Warehouses, Zones, Locations
    await tx.query(
      `INSERT INTO warehouses (id, code, name, warehouse_type, working_days, address_line1, city, state, postal_code, timezone, status)
       VALUES
         ($1, 'DEMO-WH-01', 'Central Fulfillment Hub', 'fulfillment', '["mon","tue","wed","thu","fri","sat"]'::jsonb, '101 Logistics Park', 'Indore', 'MP', '452001', 'Asia/Kolkata', 'active'),
         ($2, 'DEMO-WH-02', 'West Coast Cold Chain', 'cold_storage', '["mon","tue","wed","thu","fri","sat"]'::jsonb, '202 Reefer Way', 'Mumbai', 'MH', '400001', 'Asia/Kolkata', 'active'),
         ($3, 'DEMO-WH-03', 'North Regional Cross-Dock', 'distribution', '["mon","tue","wed","thu","fri"]'::jsonb, '303 Freight Blvd', 'Delhi', 'DL', '110001', 'Asia/Kolkata', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.whFallback1, IDS.whFallback2, IDS.whFallback3],
    );

    const whRes = await tx.query<{ id: string; code: string }>(
      `SELECT id, code FROM warehouses WHERE status = 'active' ORDER BY created_at ASC LIMIT 3`,
    );
    const wh1 = whRes.rows[0]?.id ?? IDS.whFallback1;
    const wh2 = whRes.rows[1]?.id ?? wh1;
    const wh3 = whRes.rows[2]?.id ?? wh1;

    await tx.query(
      `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status, env_temp_min_c, env_temp_max_c, is_food_grade)
       VALUES
         ($1, $4, 'DEMO-Z-AMB', 'Ambient Fast-Pick Zone', 'ambient', 'non_hazardous', 'shared', 'active', 15, 28, false),
         ($2, $4, 'DEMO-Z-CHL', 'Chilled Food Storage Zone', 'chilled', 'non_hazardous', 'shared', 'active', 2, 8, true),
         ($3, $4, 'DEMO-Z-DOCK', 'Inbound & Dispatch Dock Zone', 'ambient', 'non_hazardous', 'shared', 'active', 15, 32, false)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.zone1, IDS.zone2, IDS.zone3, wh1],
    );

    await tx.query(
      `INSERT INTO locations (
         id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type,
         is_leaf_storable, is_receiving_eligible, is_putaway_eligible, is_picking_eligible, is_replenishment_eligible, is_dispatch_eligible,
         capacity_enforcement, usable_capacity_pct, max_volume, volume_unit, max_weight, weight_unit, max_units, unit_of_measure, status
       ) VALUES
         ($1, $8, $10, 'DEMO-RCV-01', 'BAR-DEMO-RCV-01', 'LOC:DEMO-RCV-01', 'dock', 'receiving', true, true, false, false, false, false, 'advisory', 95, 20, 'm3', 5000, 'kg', 1000, 'unit', 'active'),
         ($2, $8, $9, 'DEMO-PCK-01', 'BAR-DEMO-PCK-01', 'LOC:DEMO-PCK-01', 'bin', 'storage', true, false, true, true, true, false, 'strict', 90, 4, 'm3', 800, 'kg', 500, 'unit', 'active'),
         ($3, $8, $9, 'DEMO-PCK-02', 'BAR-DEMO-PCK-02', 'LOC:DEMO-PCK-02', 'bin', 'storage', true, false, true, true, true, false, 'strict', 90, 4, 'm3', 800, 'kg', 500, 'unit', 'active'),
         ($4, $8, $9, 'DEMO-RSV-01', 'BAR-DEMO-RSV-01', 'LOC:DEMO-RSV-01', 'bin', 'storage', true, false, true, true, true, false, 'strict', 95, 8, 'm3', 1500, 'kg', 1000, 'unit', 'active'),
         ($5, $8, $10, 'DEMO-STG-01', 'BAR-DEMO-STG-01', 'LOC:DEMO-STG-01', 'dock', 'staging', true, false, true, true, false, true, 'advisory', 95, 12, 'm3', 2500, 'kg', 800, 'unit', 'active'),
         ($6, $8, $10, 'DEMO-DSP-01', 'BAR-DEMO-DSP-01', 'LOC:DEMO-DSP-01', 'dock', 'dispatch', true, false, false, false, false, true, 'none', 100, 15, 'm3', 4000, 'kg', 1200, 'unit', 'active'),
         ($7, $8, $9, 'DEMO-QRN-01', 'BAR-DEMO-QRN-01', 'LOC:DEMO-QRN-01', 'bin', 'quarantine', true, false, true, false, false, false, 'advisory', 100, 5, 'm3', 800, 'kg', 300, 'unit', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.locRecv1, IDS.locPick1, IDS.locPick2, IDS.locReserve1, IDS.locStage1, IDS.locDispatch1, IDS.locQuarantine1, wh1, IDS.zone1, IDS.zone3],
    );

    // 2. WH-02: Clients, Allocations, Contracts, Rate Card Rules, Contacts
    await tx.query(
      `INSERT INTO clients (id, code, legal_name, display_name, billing_email, billing_address, status, tax_country, currency)
       VALUES
         ($1, 'DEMO-CLI-01', 'Apex Consumer Goods Pvt Ltd', 'Apex Consumer Goods', 'billing@apexgoods.example', '12 MG Road, Indore', 'active', 'IN', 'INR'),
         ($2, 'DEMO-CLI-02', 'FreshHarvest Foods India Ltd', 'FreshHarvest Foods', 'accounts@freshharvest.example', '45 Bandra Complex, Mumbai', 'active', 'IN', 'INR'),
         ($3, 'DEMO-CLI-03', 'VoltTech Electronics Corp', 'VoltTech Electronics', 'finance@volttech.example', '88 Cyber Hub, Gurugram', 'active', 'IN', 'INR')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.client1, IDS.client2, IDS.client3],
    );

    await tx.query(
      `INSERT INTO client_warehouse_allocations (id, client_id, warehouse_id, is_active, notes)
       VALUES
         ($1, $4, $7, true, 'Primary ambient allocation'),
         ($2, $5, $7, true, 'Chilled & ambient allocation'),
         ($3, $6, $7, true, 'Electronics allocation in WH1'),
         ('c2100000-0000-4000-8000-000000000004', $6, $8, true, 'Regional electronics allocation in WH2')
       ON CONFLICT DO NOTHING`,
      [IDS.alloc1, IDS.alloc2, IDS.alloc3, IDS.client1, IDS.client2, IDS.client3, wh1, wh2],
    );

    await tx.query(
      `INSERT INTO client_contracts (
         id, client_id, warehouse_id, contract_number, version, status, effective_date,
         billing_frequency, free_storage_days, minimum_billing_amount, default_tax_rate_percent, auto_billing_enabled, created_by, approved_by, approved_at
       ) VALUES
         ($1, $4, $7, 'CNT-DEMO-001', 1, 'active', '2026-01-01', 'monthly', 7, 15000, 18, true, $9, $10, NOW()),
         ($2, $5, $7, 'CNT-DEMO-002', 1, 'active', '2026-02-01', 'monthly', 5, 22000, 18, true, $9, $10, NOW()),
         ($3, $6, $8, 'CNT-DEMO-003', 1, 'active', '2026-03-01', 'biweekly', 10, 18000, 18, false, $9, $10, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [IDS.contract1, IDS.contract2, IDS.contract3, IDS.client1, IDS.client2, IDS.client3, wh1, wh2, actorPrimary, actorSecondary],
    );

    await tx.query(
      `INSERT INTO rate_card_rules (id, contract_id, charge_category, activity_type, billing_unit, rate_amount, scope_key)
       VALUES
         ($1, $5, 'handling', 'inbound_receiving', 'unit', 4.50, 'handling:inbound_receiving:unit:any'),
         ($2, $5, 'storage', 'storage_daily_bin', 'bin_day', 25.00, 'storage:storage_daily_bin:bin_day:any'),
         ($3, $6, 'handling', 'picking', 'unit', 6.00, 'handling:picking:unit:any'),
         ($4, $7, 'special', 'vas_manual', 'unit', 12.00, 'special:vas_manual:unit:any')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.rate1, IDS.rate2, IDS.rate3, IDS.rate4, IDS.contract1, IDS.contract2, IDS.contract3],
    );

    await tx.query(
      `INSERT INTO client_contacts (id, client_id, name, role, email, phone, is_primary)
       VALUES
         ($1, $4, 'Aarav Mehta', 'operations', 'aarav@apexgoods.example', '+91-9820011001', true),
         ($2, $5, 'Priya Nair', 'billing', 'priya@freshharvest.example', '+91-9820011002', true),
         ($3, $6, 'Rohan Kapoor', 'admin', 'rohan@volttech.example', '+91-9820011003', true)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.contact1, IDS.contact2, IDS.contact3, IDS.client1, IDS.client2, IDS.client3],
    );

    // 3. WH-03: Products, UOMs, Barcodes, Media Assets, Packaging Levels
    await tx.query(
      `INSERT INTO products (
         id, client_id, sku_code, name, description, category, base_uom, status,
         environment_type, hazard_class, picking_rule, track_expiry, shelf_life_days, weight_kg, length_cm, width_cm, height_cm,
         is_fragile, is_stackable, is_temperature_sensitive, is_food_grade, brand
       ) VALUES
         ($1, $4, 'DEMO-SKU-001', 'Apex Ceramic Coffee Mug Set', '6-pack retail ceramic mug carton', 'Home & Kitchen', 'unit', 'active', 'ambient', 'non_hazardous', 'FIFO', false, null, 1.80, 28, 20, 14, true, false, false, false, 'ApexHome'),
         ($2, $5, 'DEMO-SKU-002', 'FreshHarvest Organic Almond Milk 1L', 'UHT tetra pack 12-unit case', 'Beverages', 'unit', 'active', 'chilled', 'non_hazardous', 'FEFO', true, 180, 1.05, 22, 10, 8, false, true, true, true, 'FreshHarvest'),
         ($3, $6, 'DEMO-SKU-003', 'VoltTech USB-C GaN 65W Charger', 'Compact fast-charging adapter box', 'Electronics', 'unit', 'active', 'ambient', 'non_hazardous', 'FIFO', false, null, 0.35, 12, 9, 5, false, true, false, false, 'VoltTech')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.prod1, IDS.prod2, IDS.prod3, IDS.client1, IDS.client2, IDS.client3],
    );

    await tx.query(
      `INSERT INTO product_uoms (id, product_id, uom_code, base_quantity_multiplier, weight_kg, length_cm, width_cm, height_cm, is_base)
       VALUES
         ($1, $4, 'unit', 1, 1.80, 28, 20, 14, true),
         ($2, $5, 'unit', 1, 1.05, 22, 10, 8, true),
         ($3, $6, 'unit', 1, 0.35, 12, 9, 5, true)
       ON CONFLICT DO NOTHING`,
      [IDS.uom1, IDS.uom2, IDS.uom3, IDS.prod1, IDS.prod2, IDS.prod3],
    );

    await tx.query(
      `INSERT INTO product_barcodes (id, product_id, client_id, uom_code, barcode_value, barcode_type, is_primary)
       VALUES
         ($1, $4, $7, 'unit', '8909000001011', 'EAN13', true),
         ($2, $5, $8, 'unit', '8909000001028', 'EAN13', true),
         ($3, $6, $9, 'unit', '8909000001035', 'EAN13', true)
       ON CONFLICT DO NOTHING`,
      [IDS.bar1, IDS.bar2, IDS.bar3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.client1, IDS.client2, IDS.client3],
    );

    await tx.query(
      `INSERT INTO product_media (id, product_id, client_id, media_type, url, file_name, mime_type, file_size_bytes, display_order, is_primary, caption)
       VALUES
         ($1, $4, $7, 'image', $10, 'demo-sku-001-mug.svg', 'image/svg+xml', 512, 1, true, 'Apex Ceramic Mug Set Packaging'),
         ($2, $5, $8, 'image', $11, 'demo-sku-002-milk.svg', 'image/svg+xml', 512, 1, true, 'FreshHarvest Almond Milk 1L'),
         ($3, $6, $9, 'image', $12, 'demo-sku-003-charger.svg', 'image/svg+xml', 512, 1, true, 'VoltTech 65W GaN Charger')
       ON CONFLICT (id) DO NOTHING`,
      [
        IDS.med1,
        IDS.med2,
        IDS.med3,
        IDS.prod1,
        IDS.prod2,
        IDS.prod3,
        IDS.client1,
        IDS.client2,
        IDS.client3,
        svgAssetDataUri('DEMO-SKU-001', 'Ceramic Mug Set', '#E8F4FD', '#1677FF'),
        svgAssetDataUri('DEMO-SKU-002', 'Almond Milk 1L', '#ECFDF5', '#10B981'),
        svgAssetDataUri('DEMO-SKU-003', '65W GaN Charger', '#F5F3FF', '#6366F1'),
      ],
    );

    await tx.query(
      `INSERT INTO product_packaging_levels (id, product_id, client_id, packaging_level, child_qty, total_base_qty, ti_per_layer, hi_layers, packaging_material, barcode_value, status)
       VALUES
         ($1, $4, $7, 'case', 6, 6, 8, 4, 'corrugated', 'CASE-DEMO-001', 'active'),
         ($2, $5, $8, 'case', 12, 12, 10, 5, 'corrugated', 'CASE-DEMO-002', 'active'),
         ($3, $6, $9, 'case', 20, 20, 12, 6, 'corrugated', 'CASE-DEMO-003', 'active')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.pkgLvl1, IDS.pkgLvl2, IDS.pkgLvl3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.client1, IDS.client2, IDS.client3],
    );

    // 4. WH-04: Inbound Orders, Receipts, QC Inspections
    await tx.query(
      `INSERT INTO inbound_orders (id, warehouse_id, client_id, inbound_number, reference_type, reference_number, supplier_name, carrier_name, vehicle_number, status, created_by)
       VALUES
         ($1, $4, $5, 'INB-DEMO-001', 'PO', 'PO-DEMO-1001', 'Apex Ceramics Factory', 'BlueDart Freight', 'MP09-AB-1101', 'expected', $8),
         ($2, $4, $6, 'INB-DEMO-002', 'ASN', 'ASN-DEMO-1002', 'FreshHarvest Dairy Plant', 'ColdExpress', 'MH02-CD-2202', 'receiving', $8),
         ($3, $4, $7, 'INB-DEMO-003', 'PO', 'PO-DEMO-1003', 'VoltTech Shenzhen Depot', 'Delhivery Cargo', 'DL01-EF-3303', 'completed', $8)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.inb1, IDS.inb2, IDS.inb3, wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO inbound_lines (id, inbound_order_id, client_id, line_number, product_id, expected_uom_code, expected_qty, uom_multiplier_snapshot, expected_base_qty, received_accepted_base_qty, line_status)
       VALUES
         ($1, $4, $7, 1, $10, 'unit', 60, 1, 60, 0, 'open'),
         ($2, $5, $8, 1, $11, 'unit', 80, 1, 80, 40, 'partially_received'),
         ($3, $6, $9, 1, $12, 'unit', 100, 1, 100, 100, 'received')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.inbLine1, IDS.inbLine2, IDS.inbLine3, IDS.inb1, IDS.inb2, IDS.inb3, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3],
    );

    await tx.query(
      `INSERT INTO receipts (id, warehouse_id, client_id, inbound_order_id, grn_number, receiving_location_id, quarantine_location_id, is_blind_receiving, carrier_name, vehicle_number, status, has_discrepancies, received_by, approved_by, approved_at, completed_at)
       VALUES
         ($1, $4, $5, $8, 'GRN-DEMO-001', $11, $12, false, 'BlueDart Freight', 'MP09-AB-1101', 'in_progress', false, $13, null, null, null),
         ($2, $4, $6, $9, 'GRN-DEMO-002', $11, $12, false, 'ColdExpress', 'MH02-CD-2202', 'completed', false, $13, $14, NOW(), NOW()),
         ($3, $4, $7, $10, 'GRN-DEMO-003', $11, $12, false, 'Delhivery Cargo', 'DL01-EF-3303', 'completed', false, $13, $14, NOW(), NOW())
       ON CONFLICT (id) DO NOTHING`,
      [IDS.rcpt1, IDS.rcpt2, IDS.rcpt3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.inb1, IDS.inb2, IDS.inb3, IDS.locRecv1, IDS.locQuarantine1, actorPrimary, actorSecondary],
    );

    await tx.query(
      `INSERT INTO receipt_lines (id, receipt_id, inbound_line_id, client_id, product_id, counted_uom_code, uom_multiplier_snapshot, counted_qty, accepted_qty, damaged_qty, rejected_qty, accepted_base_qty, putaway_handoff_status, recorded_by)
       VALUES
         ($1, $4, $7, $10, $13, 'unit', 1, 30, 30, 0, 0, 30, 'none', $16),
         ($2, $5, $8, $11, $14, 'unit', 1, 40, 40, 0, 0, 40, 'awaiting_putaway', $16),
         ($3, $6, $9, $12, $15, 'unit', 1, 100, 100, 0, 0, 100, 'putaway_completed', $16)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.rcptLine1, IDS.rcptLine2, IDS.rcptLine3, IDS.rcpt1, IDS.rcpt2, IDS.rcpt3, IDS.inbLine1, IDS.inbLine2, IDS.inbLine3, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO inbound_qc_inspections (id, warehouse_id, receipt_id, receipt_line_id, product_id, inspection_type, expected_value, observed_value, inspected_qty_base, accepted_qty_base, rejected_qty_base, quarantined_qty_base, outcome, inspector_id, status)
       VALUES
         ($1, $4, $5, $8, $11, 'visual', 'Intact packaging', 'Intact', 30, 30, 0, 0, 'accepted', $14, 'completed'),
         ($2, $4, $6, $9, $12, 'temperature', '2C - 8C', '5.2C', 40, 40, 0, 0, 'accepted', $14, 'completed'),
         ($3, $4, $7, $10, $13, 'quantity', '100 units', '100 units', 100, 100, 0, 0, 'accepted', $14, 'completed')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.qc1, IDS.qc2, IDS.qc3, wh1, IDS.rcpt1, IDS.rcpt2, IDS.rcpt3, IDS.rcptLine1, IDS.rcptLine2, IDS.rcptLine3, IDS.prod1, IDS.prod2, IDS.prod3, actorPrimary],
    );

    // 5. WH-05: Putaway Tasks & Placements
    await tx.query(
      `INSERT INTO putaway_tasks (id, task_number, warehouse_id, client_id, receipt_id, receipt_line_id, source_location_id, planned_location_id, status, priority, target_qty_base, placed_qty_base, assigned_to, completed_at, created_by)
       VALUES
         ($1, 'PUT-DEMO-001', $4, $5, $8, $11, $14, $15, 'pending', 'normal', 30, 0, null, null, $17),
         ($2, 'PUT-DEMO-002', $4, $6, $9, $12, $14, $16, 'in_progress', 'high', 40, 20, $17, null, $17),
         ($3, 'PUT-DEMO-003', $4, $7, $10, $13, $14, $15, 'completed', 'normal', 100, 100, $17, NOW(), $17)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.put1, IDS.put2, IDS.put3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.rcpt1, IDS.rcpt2, IDS.rcpt3, IDS.rcptLine1, IDS.rcptLine2, IDS.rcptLine3, IDS.locRecv1, IDS.locPick1, IDS.locPick2, actorPrimary],
    );

    await tx.query(
      `INSERT INTO putaway_placements (id, task_id, receipt_line_id, warehouse_id, client_id, product_id, source_location_id, planned_location_id, actual_location_id, placed_uom_code, uom_multiplier_snapshot, placed_qty, placed_base_qty, wh06_posting_status, placed_by)
       VALUES
         ($1, $4, $7, $10, $11, $14, $17, $18, $18, 'unit', 1, 10, 10, 'pending', $20),
         ($2, $5, $8, $10, $12, $15, $17, $19, $19, 'unit', 1, 20, 20, 'pending', $20),
         ($3, $6, $9, $10, $13, $16, $17, $18, $18, 'unit', 1, 100, 100, 'pending', $20)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.putPlc1, IDS.putPlc2, IDS.putPlc3, IDS.put1, IDS.put2, IDS.put3, IDS.rcptLine1, IDS.rcptLine2, IDS.rcptLine3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locRecv1, IDS.locPick1, IDS.locPick2, actorPrimary],
    );

    // 6. WH-06: Inventory Balances, Ledger, Adjustments, Cycle Counts
    await tx.query(
      `INSERT INTO inventory_balances (id, warehouse_id, client_id, product_id, location_id, base_uom, stock_state, on_hand_qty_base, reserved_qty_base)
       VALUES
         ($1, $5, $6, $9, $12, 'unit', 'available', 120, 20),
         ($2, $5, $7, $10, $13, 'unit', 'available', 90, 15),
         ($3, $5, $8, $11, $14, 'unit', 'available', 150, 10),
         ($4, $5, $6, $9, $15, 'unit', 'quarantined', 8, 0)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.bal1, IDS.bal2, IDS.bal3, IDS.bal4, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locPick1, IDS.locPick2, IDS.locReserve1, IDS.locQuarantine1],
    );

    await tx.query(
      `INSERT INTO inventory_ledger_entries (id, entry_number, warehouse_id, client_id, product_id, location_id, balance_id, base_uom, stock_state, movement_type, qty_delta_base, balance_after_base, source_module, source_entity_type, source_entity_id, reason_code, idempotency_key, actor_id, actor_role)
       VALUES
         ($1, 'LED-DEMO-001', $5, $6, $9, $12, $16, 'unit', 'available', 'adjustment_in', 120, 120, 'WH-05', 'putaway_task', $20, 'demo_seed', 'demo-led-1', $23, 'warehouse_admin'),
         ($2, 'LED-DEMO-002', $5, $7, $10, $13, $17, 'unit', 'available', 'adjustment_in', 90, 90, 'WH-05', 'putaway_task', $21, 'demo_seed', 'demo-led-2', $23, 'warehouse_admin'),
         ($3, 'LED-DEMO-003', $5, $8, $11, $14, $18, 'unit', 'available', 'adjustment_in', 150, 150, 'WH-05', 'putaway_task', $22, 'demo_seed', 'demo-led-3', $23, 'warehouse_admin'),
         ($4, 'LED-DEMO-004', $5, $6, $9, $15, $19, 'unit', 'quarantined', 'adjustment_in', 8, 8, 'WH-06', 'damage_hold', $20, 'demo_quarantine', 'demo-led-4', $23, 'warehouse_admin')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.led1, IDS.led2, IDS.led3, IDS.led4, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locPick1, IDS.locPick2, IDS.locReserve1, IDS.locQuarantine1, IDS.bal1, IDS.bal2, IDS.bal3, IDS.bal4, IDS.put1, IDS.put2, IDS.put3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO inventory_adjustments (id, adjustment_number, warehouse_id, client_id, product_id, location_id, stock_state, direction, qty_base, reason_code, reason_notes, status, ledger_entry_id, requested_by, approved_by, approved_at)
       VALUES
         ($1, 'ADJ-DEMO-001', $4, $5, $8, $11, 'available', 'increase', 5, 'found_stock', 'Found 5 extra cartons during audit', 'pending_approval', null, $14, null, null),
         ($2, 'ADJ-DEMO-002', $4, $6, $9, $12, 'available', 'decrease', 2, 'damaged_in_bin', 'Two dented packs removed from bin', 'approved', $16, $14, $15, NOW()),
         ($3, 'ADJ-DEMO-003', $4, $7, $10, $13, 'available', 'increase', 3, 'recount_variance', 'Rejected duplicate adjustment request', 'rejected', null, $14, $15, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [IDS.adj1, IDS.adj2, IDS.adj3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locPick1, IDS.locPick2, IDS.locReserve1, actorPrimary, actorSecondary, IDS.led2],
    );

    await tx.query(
      `INSERT INTO cycle_count_sessions (id, count_number, warehouse_id, client_id, scope_type, is_blind, status, assigned_to, created_by, approved_by, approved_at)
       VALUES
         ($1, 'CC-DEMO-001', $4, $5, 'location', false, 'draft', $8, $9, null, null),
         ($2, 'CC-DEMO-002', $4, $6, 'product', true, 'in_progress', $8, $9, null, null),
         ($3, 'CC-DEMO-003', $4, $7, 'mixed', false, 'completed', $8, $9, $10, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [IDS.cc1, IDS.cc2, IDS.cc3, wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary, actorPrimary, actorSecondary],
    );

    await tx.query(
      `INSERT INTO cycle_count_lines (id, session_id, warehouse_id, client_id, product_id, location_id, stock_state, system_qty_snapshot, counted_qty_base, final_counted_qty_base, variance_qty_base, line_status)
       VALUES
         ($1, $4, $7, $8, $11, $14, 'available', 120, null, null, null, 'pending'),
         ($2, $5, $7, $9, $12, $15, 'available', 90, 89, 89, -1, 'counted'),
         ($3, $6, $7, $10, $13, $16, 'available', 150, 150, 150, 0, 'approved')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.ccLine1, IDS.ccLine2, IDS.ccLine3, IDS.cc1, IDS.cc2, IDS.cc3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locPick1, IDS.locPick2, IDS.locReserve1],
    );

    // 7. WH-07: Internal Movement Tasks & Slotting
    await tx.query(
      `INSERT INTO internal_movement_tasks (id, task_number, task_type, warehouse_id, client_id, product_id, source_location_id, destination_location_id, stock_state, target_qty_base, moved_qty_base, status, priority, assigned_to, assigned_at, completed_at, created_by)
       VALUES
         ($1, 'MOV-DEMO-001', 'internal_movement', $4, $5, $8, $11, $12, 'available', 15, 0, 'pending', 'normal', null, null, null, $14),
         ($2, 'MOV-DEMO-002', 'replenishment', $4, $6, $9, $11, $13, 'available', 20, 10, 'in_progress', 'high', $14, NOW(), null, $14),
         ($3, 'MOV-DEMO-003', 'internal_movement', $4, $7, $10, $11, $12, 'available', 25, 25, 'completed', 'normal', $14, NOW(), NOW(), $14)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.mov1, IDS.mov2, IDS.mov3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locReserve1, IDS.locPick1, IDS.locPick2, actorPrimary],
    );

    await tx.query(
      `INSERT INTO slotting_analysis_runs (id, run_number, warehouse_id, status, skus_analyzed, locations_analyzed, recommendations_generated, velocity_mismatch_count, run_by)
       VALUES
         ($1, 'SLOT-RUN-DEMO-001', $4, 'completed', 3, 7, 2, 1, $5),
         ($2, 'SLOT-RUN-DEMO-002', $4, 'completed', 5, 7, 1, 1, $5),
         ($3, 'SLOT-RUN-DEMO-003', $4, 'completed', 8, 7, 3, 2, $5)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.slotRun1, IDS.slotRun2, IDS.slotRun3, wh1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO slotting_recommendations (id, recommendation_number, run_id, warehouse_id, client_id, product_id, from_location_id, to_location_id, recommended_qty_base, reason_code, abc_class, pick_count_30d, priority, explanation, expected_benefit, status)
       VALUES
         ($1, 'SLOT-REC-DEMO-001', $4, $7, $8, $11, $14, $15, 24, 'velocity_mismatch', 'A', 48, 'high', 'Move fast-moving mugs closer to packing station', 'Reduces pick walk time by 28%', 'draft'),
         ($2, 'SLOT-REC-DEMO-002', $5, $7, $9, $12, $14, $16, 30, 'consolidation', 'B', 22, 'medium', 'Consolidate chilled almond milk into primary pick face', 'Frees 1 reserve slot', 'approved'),
         ($3, 'SLOT-REC-DEMO-003', $6, $7, $10, $13, $14, $15, 40, 'velocity_mismatch', 'A', 65, 'high', 'Relocate 65W charger to ergonomic waist-height bin', 'Improves pick rate by 18%', 'executed')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.slotRec1, IDS.slotRec2, IDS.slotRec3, IDS.slotRun1, IDS.slotRun2, IDS.slotRun3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locReserve1, IDS.locPick1, IDS.locPick2],
    );

    // 8. WH-08: Outbound Orders & Order Allocations
    await tx.query(
      `INSERT INTO outbound_orders (id, order_number, order_reference, warehouse_id, client_id, status, priority, created_by, released_by, released_at)
       VALUES
         ($1, 'OUT-DEMO-001', 'SO-DEMO-2001', $4, $5, 'confirmed', 'normal', $8, null, null),
         ($2, 'OUT-DEMO-002', 'SO-DEMO-2002', $4, $6, 'allocated', 'high', $8, null, null),
         ($3, 'OUT-DEMO-003', 'SO-DEMO-2003', $4, $7, 'released_to_picking', 'urgent', $8, $8, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [IDS.out1, IDS.out2, IDS.out3, wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO outbound_order_lines (id, order_id, line_number, warehouse_id, client_id, product_id, ordered_uom_code, uom_multiplier_snapshot, ordered_qty, ordered_base_qty, allocated_base_qty, line_status)
       VALUES
         ($1, $4, 1, $7, $8, $11, 'unit', 1, 10, 10, 0, 'open'),
         ($2, $5, 1, $7, $9, $12, 'unit', 1, 15, 15, 15, 'allocated'),
         ($3, $6, 1, $7, $10, $13, 'unit', 1, 10, 10, 10, 'released')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.outLine1, IDS.outLine2, IDS.outLine3, IDS.out1, IDS.out2, IDS.out3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3],
    );

    await tx.query(
      `INSERT INTO order_allocations (id, order_id, order_line_id, warehouse_id, client_id, product_id, location_id, balance_id, stock_state, allocated_base_qty, picked_base_qty, status, allocated_by)
       VALUES
         ($1, $4, $7, $10, $11, $14, $17, $20, 'available', 10, 0, 'reserved', $23),
         ($2, $5, $8, $10, $12, $15, $18, $21, 'available', 15, 5, 'partially_picked', $23),
         ($3, $6, $9, $10, $13, $16, $19, $22, 'available', 10, 10, 'picked', $23)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.ordAlloc1, IDS.ordAlloc2, IDS.ordAlloc3, IDS.out1, IDS.out2, IDS.out3, IDS.outLine1, IDS.outLine2, IDS.outLine3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locPick1, IDS.locPick2, IDS.locReserve1, IDS.bal1, IDS.bal2, IDS.bal3, actorPrimary],
    );

    // 9. WH-09: Pick Waves & Pick Tasks
    await tx.query(
      `INSERT INTO pick_waves (id, wave_number, warehouse_id, wave_type, status, priority, notes, released_by, released_at, completed_at, created_by)
       VALUES
         ($1, 'WAV-DEMO-001', $4, 'batch', 'draft', 'normal', 'Morning batch wave', null, null, null, $5),
         ($2, 'WAV-DEMO-002', $4, 'priority', 'released', 'high', 'Express cold-chain wave', $5, NOW(), null, $5),
         ($3, 'WAV-DEMO-003', $4, 'cluster', 'completed', 'urgent', 'Completed electronics wave', $5, NOW(), NOW(), $5)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.wave1, IDS.wave2, IDS.wave3, wh1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO pick_tasks (id, task_number, warehouse_id, client_id, order_id, status, priority, staging_location_id, assigned_to, assigned_at, completed_at, created_by, wave_id)
       VALUES
         ($1, 'PCK-DEMO-001', $4, $5, $8, 'pending', 'normal', $11, null, null, null, $12, $13),
         ($2, 'PCK-DEMO-002', $4, $6, $9, 'in_progress', 'high', $11, $12, NOW(), null, $12, $14),
         ($3, 'PCK-DEMO-003', $4, $7, $10, 'completed', 'urgent', $11, $12, NOW(), NOW(), $12, $15)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.pick1, IDS.pick2, IDS.pick3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.out1, IDS.out2, IDS.out3, IDS.locStage1, actorPrimary, IDS.wave1, IDS.wave2, IDS.wave3],
    );

    await tx.query(
      `INSERT INTO pick_wave_orders (id, wave_id, order_id, warehouse_id, client_id, tote_code, pick_task_id)
       VALUES
         ($1, $4, $7, $10, $11, 'TOTE-DEMO-01', $14),
         ($2, $5, $8, $10, $12, 'TOTE-DEMO-02', $15),
         ($3, $6, $9, $10, $13, 'TOTE-DEMO-03', $16)
       ON CONFLICT DO NOTHING`,
      [IDS.waveOrd1, IDS.waveOrd2, IDS.waveOrd3, IDS.wave1, IDS.wave2, IDS.wave3, IDS.out1, IDS.out2, IDS.out3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.pick1, IDS.pick2, IDS.pick3],
    );

    await tx.query(
      `INSERT INTO pick_task_lines (id, task_id, order_allocation_id, order_line_id, warehouse_id, client_id, product_id, location_id, base_uom, target_base_qty, picked_base_qty, status)
       VALUES
         ($1, $4, $7, $10, $13, $14, $17, $20, 'unit', 10, 0, 'pending'),
         ($2, $5, $8, $11, $13, $15, $18, $21, 'unit', 15, 5, 'in_progress'),
         ($3, $6, $9, $12, $13, $16, $19, $22, 'unit', 10, 10, 'picked')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.pickLine1, IDS.pickLine2, IDS.pickLine3, IDS.pick1, IDS.pick2, IDS.pick3, IDS.ordAlloc1, IDS.ordAlloc2, IDS.ordAlloc3, IDS.outLine1, IDS.outLine2, IDS.outLine3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locPick1, IDS.locPick2, IDS.locReserve1],
    );

    // 10. WH-10: Carton Types, Pack Tasks, Packages
    await tx.query(
      `INSERT INTO carton_types (id, warehouse_id, carton_code, name, internal_length_cm, internal_width_cm, internal_height_cm, max_weight_kg, tare_weight_kg, buffer_percent, is_active)
       VALUES
         ($1, $4, 'DEMO-BOX-S', 'Small Courier Box', 30, 20, 15, 10, 0.2, 5, true),
         ($2, $4, 'DEMO-BOX-M', 'Medium Standard Carton', 50, 40, 30, 25, 0.4, 5, true),
         ($3, $4, 'DEMO-BOX-L', 'Large Master Carton', 70, 50, 40, 40, 0.8, 5, true)
       ON CONFLICT DO NOTHING`,
      [IDS.carton1, IDS.carton2, IDS.carton3, wh1],
    );

    await tx.query(
      `INSERT INTO pack_tasks (id, task_number, warehouse_id, client_id, order_id, pick_task_id, status, priority, staging_location_id, assigned_to, assigned_at, completed_at, created_by)
       VALUES
         ($1, 'PAK-DEMO-001', $4, $5, $8, $11, 'pending', 'normal', $14, null, null, null, $15),
         ($2, 'PAK-DEMO-002', $4, $6, $9, $12, 'in_progress', 'high', $14, $15, NOW(), null, $15),
         ($3, 'PAK-DEMO-003', $4, $7, $10, $13, 'packed', 'urgent', $14, $15, NOW(), NOW(), $15)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.pack1, IDS.pack2, IDS.pack3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.out1, IDS.out2, IDS.out3, IDS.pick1, IDS.pick2, IDS.pick3, IDS.locStage1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO pack_task_lines (id, task_id, pick_task_line_id, order_allocation_id, order_line_id, warehouse_id, client_id, product_id, base_uom, picked_base_qty, packed_base_qty, status)
       VALUES
         ($1, $4, $7, $10, $13, $16, $17, $20, 'unit', 10, 0, 'pending'),
         ($2, $5, $8, $11, $14, $16, $18, $21, 'unit', 15, 5, 'in_progress'),
         ($3, $6, $9, $12, $15, $16, $19, $22, 'unit', 10, 10, 'packed')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.packLine1, IDS.packLine2, IDS.packLine3, IDS.pack1, IDS.pack2, IDS.pack3, IDS.pickLine1, IDS.pickLine2, IDS.pickLine3, IDS.ordAlloc1, IDS.ordAlloc2, IDS.ordAlloc3, IDS.outLine1, IDS.outLine2, IDS.outLine3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3],
    );

    await tx.query(
      `INSERT INTO pack_packages (id, package_number, lpn_code, task_id, warehouse_id, client_id, order_id, carton_type_code, status, weight_kg, length_cm, width_cm, height_cm, sealed_by, sealed_at, created_by)
       VALUES
         ($1, 'PKG-DEMO-001', 'LPN-DEMO-001', $4, $7, $8, $11, 'DEMO-BOX-S', 'open', 3.5, 30, 20, 15, null, null, $14),
         ($2, 'PKG-DEMO-002', 'LPN-DEMO-002', $5, $7, $9, $12, 'DEMO-BOX-M', 'sealed', 12.0, 50, 40, 30, $14, NOW(), $14),
         ($3, 'PKG-DEMO-003', 'LPN-DEMO-003', $6, $7, $10, $13, 'DEMO-BOX-M', 'sealed', 5.2, 50, 40, 30, $14, NOW(), $14)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.pkg1, IDS.pkg2, IDS.pkg3, IDS.pack1, IDS.pack2, IDS.pack3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.out1, IDS.out2, IDS.out3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO pack_package_items (id, package_id, task_id, task_line_id, warehouse_id, client_id, product_id, base_uom, packed_qty_base, idempotency_key, request_fingerprint, packed_by)
       VALUES
         ($1, $4, $7, $10, $13, $14, $17, 'unit', 2, 'demo-ppi-1', 'fp-ppi-1', $20),
         ($2, $5, $8, $11, $13, $15, $18, 'unit', 5, 'demo-ppi-2', 'fp-ppi-2', $20),
         ($3, $6, $9, $12, $13, $16, $19, 'unit', 10, 'demo-ppi-3', 'fp-ppi-3', $20)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.pkgItem1, IDS.pkgItem2, IDS.pkgItem3, IDS.pkg1, IDS.pkg2, IDS.pkg3, IDS.pack1, IDS.pack2, IDS.pack3, IDS.packLine1, IDS.packLine2, IDS.packLine3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, actorPrimary],
    );

    // 11. WH-11: Dispatch Loads & Shipments
    await tx.query(
      `INSERT INTO dispatch_loads (id, load_number, warehouse_id, dispatch_location_id, status, carrier_name, service_level, vehicle_number, driver_name, dispatched_by, dispatched_at, created_by)
       VALUES
         ($1, 'LOAD-DEMO-001', $4, $5, 'draft', 'BlueDart', 'express', 'MP09-LD-01', 'Ramesh Yadav', null, null, $6),
         ($2, 'LOAD-DEMO-002', $4, $5, 'loading', 'Delhivery', 'surface', 'MP09-LD-02', 'Suresh Verma', null, null, $6),
         ($3, 'LOAD-DEMO-003', $4, $5, 'dispatched', 'Shiprocket', 'air_express', 'MP09-LD-03', 'Vikram Singh', $6, NOW(), $6)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.load1, IDS.load2, IDS.load3, wh1, IDS.locDispatch1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO shipments (id, shipment_number, warehouse_id, client_id, order_id, pack_task_id, load_id, dispatch_location_id, status, consignee_name, consignee_phone, consignee_email, delivery_address_line1, delivery_city, delivery_state, delivery_postal_code, delivery_country, carrier_name, service_level, tracking_number, dispatched_by, dispatched_at, created_by)
       VALUES
         ($1, 'SHP-DEMO-001', $4, $5, $8, $11, $14, $17, 'staged', 'Neha Sharma', '+91-9811100001', 'neha@example.com', '14 Vijay Nagar', 'Indore', 'MP', '452010', 'IN', 'BlueDart', 'express', 'BD-TRK-001', null, null, $18),
         ($2, 'SHP-DEMO-002', $4, $6, $9, $12, $15, $17, 'loading', 'Karan Malhotra', '+91-9811100002', 'karan@example.com', '22 Koregaon Park', 'Pune', 'MH', '411001', 'IN', 'Delhivery', 'surface', 'DL-TRK-002', null, null, $18),
         ($3, 'SHP-DEMO-003', $4, $7, $10, $13, $16, $17, 'dispatched', 'Ananya Roy', '+91-9811100003', 'ananya@example.com', '8 Park Street', 'Kolkata', 'WB', '700016', 'IN', 'Shiprocket', 'air_express', 'SR-TRK-003', $18, NOW(), $18)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.ship1, IDS.ship2, IDS.ship3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.out1, IDS.out2, IDS.out3, IDS.pack1, IDS.pack2, IDS.pack3, IDS.load1, IDS.load2, IDS.load3, IDS.locDispatch1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO shipment_packages (id, shipment_id, package_id, warehouse_id, client_id, lpn_code, verified_lpn_code, verified_by, verified_at)
       VALUES
         ($1, $4, $7, $10, $11, 'LPN-DEMO-001', null, null, null),
         ($2, $5, $8, $10, $12, 'LPN-DEMO-002', 'LPN-DEMO-002', $14, NOW()),
         ($3, $6, $9, $10, $13, 'LPN-DEMO-003', 'LPN-DEMO-003', $14, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [IDS.shipPkg1, IDS.shipPkg2, IDS.shipPkg3, IDS.ship1, IDS.ship2, IDS.ship3, IDS.pkg1, IDS.pkg2, IDS.pkg3, wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary],
    );

    // 12. WH-12: RMA Requests, Lines, Return Receipts
    await tx.query(
      `INSERT INTO rma_requests (id, rma_number, warehouse_id, client_id, return_type, order_id, shipment_id, carrier_name, tracking_number, reason_code, notes, status, closed_at, created_by)
       VALUES
         ($1, 'RMA-DEMO-001', $4, $5, 'customer_return', $8, $11, 'BlueDart', 'RET-TRK-001', 'damaged_in_transit', 'Customer reported chipped mug handle', 'expected', null, $14),
         ($2, 'RMA-DEMO-002', $4, $6, 'carrier_rto', $9, $12, 'Delhivery', 'RET-TRK-002', 'undeliverable_address', 'Consignee unreachable after 3 attempts', 'received', null, $14),
         ($3, 'RMA-DEMO-003', $4, $7, 'customer_return', $10, $13, 'Shiprocket', 'RET-TRK-003', 'wrong_item_ordered', 'Unopened box returned for restock', 'dispositioned', NOW(), $14)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.rma1, IDS.rma2, IDS.rma3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.out1, IDS.out2, IDS.out3, IDS.ship1, IDS.ship2, IDS.ship3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO rma_lines (id, rma_id, warehouse_id, client_id, product_id, base_uom, expected_base_qty, received_base_qty, inspected_base_qty, dispositioned_base_qty, status)
       VALUES
         ($1, $4, $7, $8, $11, 'unit', 2, 0, 0, 0, 'expected'),
         ($2, $5, $7, $9, $12, 'unit', 5, 5, 0, 0, 'received'),
         ($3, $6, $7, $10, $13, 'unit', 3, 3, 3, 3, 'dispositioned')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.rmaLine1, IDS.rmaLine2, IDS.rmaLine3, IDS.rma1, IDS.rma2, IDS.rma3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3],
    );

    await tx.query(
      `INSERT INTO return_receipts (id, receipt_number, rma_id, rma_line_id, warehouse_id, client_id, product_id, location_id, base_uom, received_qty_base, ledger_entry_id, idempotency_key, request_fingerprint, received_by)
       VALUES
         ($1, 'RR-DEMO-001', $4, $7, $10, $11, $14, $17, 'unit', 2, $18, 'demo-rr-1', 'fp-rr-1', $19),
         ($2, 'RR-DEMO-002', $5, $8, $10, $12, $15, $17, 'unit', 5, $18, 'demo-rr-2', 'fp-rr-2', $19),
         ($3, 'RR-DEMO-003', $6, $9, $10, $13, $16, $17, 'unit', 3, $18, 'demo-rr-3', 'fp-rr-3', $19)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.retRcpt1, IDS.retRcpt2, IDS.retRcpt3, IDS.rma1, IDS.rma2, IDS.rma3, IDS.rmaLine1, IDS.rmaLine2, IDS.rmaLine3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locQuarantine1, IDS.led4, actorPrimary],
    );

    // 13. WH-13: Billing Runs, Statements, Lines, Events, Adjustments
    await tx.query(
      `INSERT INTO billing_runs (id, run_number, warehouse_id, client_id, period_start_utc, period_end_utc, status, prepared_by, approved_by, approved_at, finalized_at, idempotency_key, request_fingerprint)
       VALUES
         ($1, 'BRN-DEMO-001', $4, $5, '2026-10-01T00:00:00Z', '2026-10-31T23:59:59Z', 'finalized', $8, $9, NOW(), NOW(), 'demo-br-1', 'fp-br-1'),
         ($2, 'BRN-DEMO-002', $4, $6, '2026-11-01T00:00:00Z', '2026-11-30T23:59:59Z', 'approved', $8, $9, NOW(), null, 'demo-br-2', 'fp-br-2'),
         ($3, 'BRN-DEMO-003', $4, $7, '2026-12-01T00:00:00Z', '2026-12-15T23:59:59Z', 'draft', $8, null, null, null, 'demo-br-3', 'fp-br-3')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.billRun1, IDS.billRun2, IDS.billRun3, wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary, actorSecondary],
    );

    await tx.query(
      `INSERT INTO billing_statements (id, statement_number, billing_run_id, warehouse_id, client_id, contract_id, contract_version, currency, period_start_utc, period_end_utc, charges_subtotal, minimum_billing_topup, pre_tax_total, tax_rate_percent, tax_amount, statement_total, status, payment_status, finalized_at)
       VALUES
         ($1, 'STM-DEMO-001', $4, $7, $8, $11, 1, 'INR', '2026-10-01T00:00:00Z', '2026-10-31T23:59:59Z', 12000, 3000, 15000, 18, 2700, 17700, 'finalized', 'paid', NOW()),
         ($2, 'STM-DEMO-002', $5, $7, $9, $12, 1, 'INR', '2026-11-01T00:00:00Z', '2026-11-30T23:59:59Z', 22000, 0, 22000, 18, 3960, 25960, 'approved', 'unpaid', null),
         ($3, 'STM-DEMO-003', $6, $14, $10, $13, 1, 'INR', '2026-12-01T00:00:00Z', '2026-12-15T23:59:59Z', 18000, 0, 18000, 18, 3240, 21240, 'draft', 'unpaid', null)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.billStmt1, IDS.billStmt2, IDS.billStmt3, IDS.billRun1, IDS.billRun2, IDS.billRun3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.contract1, IDS.contract2, IDS.contract3, wh2],
    );

    await tx.query(
      `INSERT INTO billable_events (id, warehouse_id, client_id, source_module, source_entity_type, source_entity_id, activity_type, charge_category, billing_unit, quantity, event_timestamp, contract_id, contract_version, rate_card_rule_id, rate_amount, calculated_amount, currency, status, billing_run_id, idempotency_key, request_fingerprint, created_by)
       VALUES
         ($1, $4, $5, 'WH-04', 'receipt', $8, 'inbound_receiving', 'handling', 'unit', 100, NOW(), $11, 1, $14, 4.50, 450.00, 'INR', 'rated', $17, 'demo-be-1', 'fp-be-1', $19),
         ($2, $4, $6, 'WH-09', 'pick_task', $9, 'picking', 'handling', 'unit', 50, NOW(), $12, 1, $15, 6.00, 300.00, 'INR', 'rated', $18, 'demo-be-2', 'fp-be-2', $19),
         ($3, $20, $7, 'VAS', 'vas_work_order', $10, 'vas_manual', 'special', 'unit', 25, NOW(), $13, 1, $16, 12.00, 300.00, 'INR', 'held_missing_rate', null, 'demo-be-3', 'fp-be-3', $19)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.billEvt1, IDS.billEvt2, IDS.billEvt3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.rcpt1, IDS.pick2, IDS.vas1, IDS.contract1, IDS.contract2, IDS.contract3, IDS.rate1, IDS.rate3, IDS.rate4, IDS.billRun1, IDS.billRun2, actorPrimary, wh2],
    );

    await tx.query(
      `INSERT INTO billing_statement_lines (id, statement_id, line_type, billable_event_id, activity_type, charge_category, billing_unit, quantity, rate_amount, raw_amount, rounded_amount)
       VALUES
         ($1, $4, 'event_charge', $7, 'inbound_receiving', 'handling', 'unit', 100, 4.50, 450.00, 450.00),
         ($2, $5, 'event_charge', $8, 'picking', 'handling', 'unit', 50, 6.00, 300.00, 300.00),
         ($3, $6, 'event_charge', $9, 'vas_manual', 'special', 'unit', 25, 12.00, 300.00, 300.00)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.billStmtLine1, IDS.billStmtLine2, IDS.billStmtLine3, IDS.billStmt1, IDS.billStmt2, IDS.billStmt3, IDS.billEvt1, IDS.billEvt2, IDS.billEvt3],
    );

    await tx.query(
      `INSERT INTO billing_adjustments (id, adjustment_number, warehouse_id, client_id, statement_id, adjustment_type, amount, reason, status, created_by, approved_by, approved_at, idempotency_key, request_fingerprint)
       VALUES
         ($1, 'BADJ-DEMO-001', $4, $5, $8, 'credit', 500, 'Early onboarding promotional credit', 'approved', $11, $12, NOW(), 'demo-badj-1', 'fp-badj-1'),
         ($2, 'BADJ-DEMO-002', $4, $6, $9, 'debit', 750, 'Special cold-chain pallet wrap surcharge', 'pending_approval', $11, null, null, 'demo-badj-2', 'fp-badj-2'),
         ($3, 'BADJ-DEMO-003', $13, $7, $10, 'credit', 250, 'SLA delay rebate', 'pending_approval', $11, null, null, 'demo-badj-3', 'fp-badj-3')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.billAdj1, IDS.billAdj2, IDS.billAdj3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.billStmt1, IDS.billStmt2, IDS.billStmt3, actorPrimary, actorSecondary, wh2],
    );

    // 14. WH-15: Integration Connectors, Carriers, Printers
    await tx.query(
      `INSERT INTO integration_connectors (id, warehouse_id, client_id, connector_code, name, connector_type, auth_mode, endpoint_url, status, created_by)
       VALUES
         ($1, $4, $5, 'CONN-DEMO-ERP', 'SAP S/4HANA Order Sync', 'bidirectional', 'hmac_sha256', 'https://erp.example.com/webhooks/wms', 'active', $8),
         ($2, $4, $6, 'CONN-DEMO-SHOPIFY', 'Shopify D2C Fulfillment Hook', 'outbound_webhook', 'api_key', 'https://shop.example.com/api/fulfillment', 'active', $8),
         ($3, $4, $7, 'CONN-DEMO-EDI', 'EDI 940/945 Inbound Gateway', 'inbound_webhook', 'hmac_and_api_key', null, 'paused', $8)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.conn1, IDS.conn2, IDS.conn3, wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO carrier_accounts (id, warehouse_id, connector_id, provider_code, account_name, account_code, environment, default_service_code, is_active, created_by)
       VALUES
         ($1, $4, $5, 'shiprocket', 'Shiprocket Sandbox Hub', 'CAR-SR-01', 'sandbox', 'air_express', true, $8),
         ($2, $4, $6, 'delhivery', 'Delhivery Surface Account', 'CAR-DL-01', 'sandbox', 'surface', true, $8),
         ($3, $4, $7, 'bluedart', 'BlueDart Priority Air', 'CAR-BD-01', 'sandbox', 'express', true, $8)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.carAcc1, IDS.carAcc2, IDS.carAcc3, wh1, IDS.conn1, IDS.conn2, IDS.conn3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO carrier_bookings (id, shipment_id, warehouse_id, client_id, carrier_account_id, provider_code, service_code, awb_tracking_number, booking_status, carrier_tracking_status, quoted_rate, currency, idempotency_key, booked_by)
       VALUES
         ($1, $4, $7, $8, $11, 'bluedart', 'express', 'AWB-BD-10001', 'booked', 'shipment_created', 145.00, 'INR', 'demo-cb-1', $14),
         ($2, $5, $7, $9, $12, 'delhivery', 'surface', 'AWB-DL-10002', 'label_ready', 'picked_up', 110.00, 'INR', 'demo-cb-2', $14),
         ($3, $6, $7, $10, $13, 'shiprocket', 'air_express', 'AWB-SR-10003', 'label_ready', 'in_transit', 180.00, 'INR', 'demo-cb-3', $14)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.carBk1, IDS.carBk2, IDS.carBk3, IDS.ship1, IDS.ship2, IDS.ship3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.carAcc3, IDS.carAcc2, IDS.carAcc1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO label_printers (id, warehouse_id, printer_name, printer_type, printer_model, connection_method, host_ip, port, print_language, label_size, assigned_station, status, created_by)
       VALUES
         ($1, $4, 'Zebra Pack Station 01', 'thermal_zebra', 'Zebra ZD421', 'tcp_9100', '192.168.10.41', 9100, 'zpl', '4x6', 'PACK-01', 'active', $5),
         ($2, $4, 'Zebra Receiving Dock 01', 'thermal_zebra', 'Zebra ZT411', 'tcp_9100', '192.168.10.42', 9100, 'zpl', '4x2', 'RCV-01', 'active', $5),
         ($3, $4, 'Dispatch Manifest Laser', 'cups_laser', 'HP LaserJet Pro', 'cups', '192.168.10.43', 631, 'html', '4x6', 'DSP-01', 'active', $5)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.prt1, IDS.prt2, IDS.prt3, wh1, actorPrimary],
    );

    // 15. GATE: Gate Passes & Gate Movements
    await tx.query(
      `INSERT INTO gate_passes (id, pass_number, warehouse_id, direction, vehicle_number, vehicle_type, carrier_name, driver_name, driver_phone, status, dock_location_id, yard_slot, inbound_order_id, dispatch_load_id, checked_in_at, checked_out_at, checked_in_by, checked_out_by, created_by)
       VALUES
         ($1, 'GP-DEMO-001', $4, 'inbound', 'MP09-AB-1101', 'truck', 'BlueDart Freight', 'Mahesh Patel', '+91-9876500001', 'checked_in', $5, 'YARD-A1', $7, null, NOW(), null, $9, null, $9),
         ($2, 'GP-DEMO-002', $4, 'outbound', 'MP09-LD-02', 'container', 'Delhivery', 'Suresh Verma', '+91-9876500002', 'at_dock', $6, 'YARD-B2', null, $8, NOW(), null, $9, null, $9),
         ($3, 'GP-DEMO-003', $4, 'outbound', 'MP09-LD-03', 'van', 'Shiprocket', 'Vikram Singh', '+91-9876500003', 'checked_out', $6, 'YARD-B3', null, null, NOW() - INTERVAL '2 hours', NOW(), $9, $9, $9)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.gate1, IDS.gate2, IDS.gate3, wh1, IDS.locRecv1, IDS.locDispatch1, IDS.inb1, IDS.load2, actorPrimary],
    );

    await tx.query(
      `INSERT INTO gate_movements (id, gate_pass_id, warehouse_id, event_type, from_status, to_status, to_location_id, to_yard_slot, actor_id, actor_role)
       VALUES
         ($1, $4, $7, 'checked_in', 'registered', 'checked_in', $8, 'YARD-A1', $10, 'warehouse_admin'),
         ($2, $5, $7, 'dock_arrived', 'dock_assigned', 'at_dock', $9, 'YARD-B2', $10, 'warehouse_admin'),
         ($3, $6, $7, 'checked_out', 'work_completed', 'checked_out', $9, 'YARD-B3', $10, 'warehouse_admin')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.gateMov1, IDS.gateMov2, IDS.gateMov3, IDS.gate1, IDS.gate2, IDS.gate3, wh1, IDS.locRecv1, IDS.locDispatch1, actorPrimary],
    );

    // 16. EQUIP: Equipment, Inspections, Assignments
    await tx.query(
      `INSERT INTO equipment (id, warehouse_id, asset_tag, name, category, status, condition, serial_number, model_number, manufacturer, operating_hours, battery_charge_percent)
       VALUES
         ($1, $4, 'FLT-DEMO-01', 'Electric Counterbalance Forklift #1', 'forklift', 'available', 'excellent', 'SN-FLT-8801', 'E16C', 'Linde', 412.5, 92),
         ($2, $4, 'RCH-DEMO-02', 'Narrow-Aisle Reach Truck #2', 'reach_truck', 'in_use', 'good', 'SN-RCH-8802', 'R14S', 'Toyota', 780.0, 74),
         ($3, $4, 'SCN-DEMO-03', 'Zebra TC57 Handheld Scanner #3', 'rf_scanner', 'available', 'excellent', 'SN-SCN-8803', 'TC57', 'Zebra', 120.0, 98)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.eq1, IDS.eq2, IDS.eq3, wh1],
    );

    await tx.query(
      `INSERT INTO equipment_inspections (id, equipment_id, warehouse_id, inspector_user_id, inspection_type, result, odometer_hours, notes)
       VALUES
         ($1, $4, $7, $8, 'pre_shift', 'pass', 412.5, 'Brakes, horn, and forks OK'),
         ($2, $5, $7, $8, 'pre_shift', 'pass', 780.0, 'Mast hydraulics and battery OK'),
         ($3, $6, $7, $8, 'routine_safety', 'pass', 120.0, 'Laser trigger and Wi-Fi verified')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.eqInsp1, IDS.eqInsp2, IDS.eqInsp3, IDS.eq1, IDS.eq2, IDS.eq3, wh1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO equipment_assignments (id, equipment_id, warehouse_id, user_id, status, checkout_operating_hours, checkout_condition)
       VALUES
         ($1, $4, $7, $8, 'returned', 410.0, 'excellent'),
         ($2, $5, $7, $9, 'active', 780.0, 'good'),
         ($3, $6, $7, $10, 'active', 120.0, 'excellent')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.eqAssign1, IDS.eqAssign2, IDS.eqAssign3, IDS.eq1, IDS.eq2, IDS.eq3, wh1, actorPrimary, actorSecondary, actorTertiary],
    );

    // 17. LABOUR: Workforce Profiles, Shift Schedules, Assignments, Attendance, Activities
    await tx.query(
      `INSERT INTO workforce_profiles (user_id, badge_number, primary_role, skills, employment_type, status, hourly_rate)
       VALUES
         ($1, 'BADGE-101', 'warehouse_admin', '["receiving","putaway","picking","packing","dispatch"]'::jsonb, 'full_time', 'active', 450),
         ($2, 'BADGE-102', 'warehouse_manager', '["receiving","cycle_count","dispatch"]'::jsonb, 'full_time', 'active', 400),
         ($3, 'BADGE-103', 'receiving_operator', '["receiving","putaway","forklift"]'::jsonb, 'full_time', 'active', 260)
       ON CONFLICT (user_id) DO NOTHING`,
      [actorPrimary, actorSecondary, actorTertiary],
    );

    await tx.query(
      `INSERT INTO shift_schedules (id, warehouse_id, shift_name, schedule_date, start_time, end_time, supervisor_id, status, target_headcount, actual_headcount, created_by)
       VALUES
         ($1, $4, 'Morning Shift A', CURRENT_DATE, '06:00', '14:00', $5, 'in_progress', 8, 6, $5),
         ($2, $4, 'Afternoon Shift B', CURRENT_DATE, '14:00', '22:00', $6, 'scheduled', 8, 0, $5),
         ($3, $4, 'Night Replenishment Shift', CURRENT_DATE + 1, '22:00', '06:00', $5, 'scheduled', 4, 0, $5)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.shift1, IDS.shift2, IDS.shift3, wh1, actorPrimary, actorSecondary],
    );

    await tx.query(
      `INSERT INTO shift_assignments (id, shift_schedule_id, warehouse_id, user_id, assigned_role, assigned_zone_id, attendance_status, assigned_by)
       VALUES
         ($1, $4, $7, $8, 'warehouse_admin', $11, 'checked_in', $8),
         ($2, $5, $7, $9, 'warehouse_manager', $11, 'scheduled', $8),
         ($3, $6, $7, $10, 'receiving_operator', $12, 'scheduled', $8)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.shiftAssign1, IDS.shiftAssign2, IDS.shiftAssign3, IDS.shift1, IDS.shift2, IDS.shift3, wh1, actorPrimary, actorSecondary, actorTertiary, IDS.zone1, IDS.zone3],
    );

    await tx.query(
      `INSERT INTO attendance_records (id, warehouse_id, user_id, employee_id, shift_schedule_id, shift_assignment_id, clock_in_at, attendance_date, attendance_day, timezone, status)
       VALUES
         ($1, $4, $5, 'EMP-101', $8, $11, NOW() - INTERVAL '3 hours', CURRENT_DATE, CURRENT_DATE, 'Asia/Kolkata', 'clocked_in'),
         ($2, $4, $6, 'EMP-102', $9, $12, NOW() - INTERVAL '2 hours', CURRENT_DATE, CURRENT_DATE, 'Asia/Kolkata', 'clocked_in'),
         ($3, $4, $7, 'EMP-103', $10, $13, NOW() - INTERVAL '1 hour', CURRENT_DATE, CURRENT_DATE, 'Asia/Kolkata', 'clocked_in')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.att1, IDS.att2, IDS.att3, wh1, actorPrimary, actorSecondary, actorTertiary, IDS.shift1, IDS.shift2, IDS.shift3, IDS.shiftAssign1, IDS.shiftAssign2, IDS.shiftAssign3],
    );

    await tx.query(
      `INSERT INTO labour_activities (id, shift_assignment_id, warehouse_id, user_id, activity_type, reference_entity_type, reference_entity_id, units_processed, duration_minutes)
       VALUES
         ($1, $4, $7, $8, 'receiving', 'receipt', $11, 30, 18),
         ($2, $5, $7, $9, 'picking', 'pick_task', $12, 15, 12),
         ($3, $6, $7, $10, 'packing', 'pack_task', $13, 10, 9)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.labAct1, IDS.labAct2, IDS.labAct3, IDS.shiftAssign1, IDS.shiftAssign2, IDS.shiftAssign3, wh1, actorPrimary, actorSecondary, actorTertiary, IDS.rcpt1, IDS.pick2, IDS.pack3],
    );

    // 18. DAMAGE, VAS, RTV, REPLENISH, CROSSDOCK, WORK
    await tx.query(
      `INSERT INTO damage_incidents (id, incident_number, warehouse_id, client_id, product_id, location_id, target_location_id, source_workflow, damage_category, damage_severity, status, qty_damaged_base, reason_description, reported_by, approval_status)
       VALUES
         ($1, 'DMG-DEMO-001', $4, $5, $8, $11, $14, 'receiving', 'inbound_transit', 'moderate', 'reported', 4, 'Outer carton crushed during transit unloading', $15, 'pending'),
         ($2, 'DMG-DEMO-002', $4, $6, $9, $12, $14, 'storage', 'packaging_crush', 'minor', 'inspecting', 2, 'Leaking tetra pack spotted on lower rack', $15, 'pending'),
         ($3, 'DMG-DEMO-003', $4, $7, $10, $13, $14, 'picking', 'handling_accident', 'minor', 'pending_approval', 1, 'Dropped adapter box during pick', $15, 'pending')
       ON CONFLICT (id) DO NOTHING`,
      [IDS.dmg1, IDS.dmg2, IDS.dmg3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locRecv1, IDS.locPick2, IDS.locReserve1, IDS.locQuarantine1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO vas_work_orders (id, work_order_number, warehouse_id, client_id, work_type, parent_product_id, target_location_id, quantity, status, notes, created_by, completed_by, completed_at)
       VALUES
         ($1, 'VAS-DEMO-001', $4, $5, 'relabeling', $8, $11, 25, 'draft', 'Apply MRP barcode stickers for retail launch', $12, null, null),
         ($2, 'VAS-DEMO-002', $4, $6, 'bundling', $9, $11, 40, 'in_progress', '2-pack promotional shrink wrap bundle', $12, null, null),
         ($3, 'VAS-DEMO-003', $4, $7, 'kit_assembly', $10, $11, 15, 'completed', 'Bundle charger with braided USB-C cable', $12, $12, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [IDS.vas1, IDS.vas2, IDS.vas3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locStage1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO supplier_return_orders (id, return_number, warehouse_id, client_id, supplier_name, source_inbound_order_id, status, reason_code, total_qty_base, total_debit_amount, currency, requested_by, approved_by, approved_at)
       VALUES
         ($1, 'RTV-DEMO-001', $4, $5, 'Apex Ceramics Factory', $8, 'draft', 'damaged_in_transit', 4, 1800, 'INR', $11, null, null),
         ($2, 'RTV-DEMO-002', $4, $6, 'FreshHarvest Dairy Plant', $9, 'approved', 'short_expiry', 6, 900, 'INR', $11, $12, NOW()),
         ($3, 'RTV-DEMO-003', $4, $7, 'VoltTech Shenzhen Depot', $10, 'shipped', 'manufacturing_defect', 2, 2400, 'INR', $11, $12, NOW())
       ON CONFLICT (id) DO NOTHING`,
      [IDS.sro1, IDS.sro2, IDS.sro3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.inb1, IDS.inb2, IDS.inb3, actorPrimary, actorSecondary],
    );

    await tx.query(
      `INSERT INTO supplier_return_lines (id, supplier_return_id, warehouse_id, client_id, product_id, location_id, stock_state, qty_base, unit_cost, line_debit_amount)
       VALUES
         ($1, $4, $7, $8, $11, $14, 'quarantined', 4, 450, 1800),
         ($2, $5, $7, $9, $12, $14, 'quarantined', 6, 150, 900),
         ($3, $6, $7, $10, $13, $14, 'quarantined', 2, 1200, 2400)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.sroLine1, IDS.sroLine2, IDS.sroLine3, IDS.sro1, IDS.sro2, IDS.sro3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locQuarantine1],
    );

    await tx.query(
      `INSERT INTO replenishment_policies (id, warehouse_id, client_id, product_id, pick_location_id, policy_type, min_qty_base, max_qty_base, lead_time_hours, is_active, created_by)
       VALUES
         ($1, $4, $5, $8, $11, 'min_max', 20, 100, 4, true, $14),
         ($2, $4, $6, $9, $12, 'min_max', 25, 120, 2, true, $14),
         ($3, $4, $7, $10, $13, 'demand_triggered', 30, 150, 4, true, $14)
       ON CONFLICT DO NOTHING`,
      [IDS.repPol1, IDS.repPol2, IDS.repPol3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locPick1, IDS.locPick2, IDS.locReserve1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO replenishment_recommendations (id, recommendation_number, warehouse_id, client_id, product_id, policy_id, destination_location_id, suggested_source_location_id, current_pick_qty_base, recommended_qty_base, remaining_qty_base, priority, status, explanation, created_by)
       VALUES
         ($1, 'REP-DEMO-001', $4, $5, $8, $11, $14, $16, 18, 40, 40, 'normal', 'suggested', 'Pick face below min threshold (18 < 20)', $17),
         ($2, 'REP-DEMO-002', $4, $6, $9, $12, $15, $16, 15, 50, 50, 'high', 'planned', 'Cold-chain pick bin replenishment for active wave', $17),
         ($3, 'REP-DEMO-003', $4, $7, $10, $13, $14, $16, 150, 30, 0, 'normal', 'completed', 'Completed demand-triggered top-up', $17)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.repRec1, IDS.repRec2, IDS.repRec3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.repPol1, IDS.repPol2, IDS.repPol3, IDS.locPick1, IDS.locPick2, IDS.locReserve1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO cross_dock_plans (id, plan_number, warehouse_id, client_id, product_id, mode, inbound_order_id, inbound_line_id, outbound_order_id, outbound_line_id, source_location_id, staging_location_id, planned_qty_base, received_qty_base, staged_qty_base, status, eligibility_status, explanation, created_by)
       VALUES
         ($1, 'XD-DEMO-001', $4, $5, $8, 'planned', $11, $14, $17, $20, $23, $24, 10, 0, 0, 'proposed_match', 'eligible', 'Direct dock-to-dock match for PO-DEMO-1001 -> SO-DEMO-2001', $25),
         ($2, 'XD-DEMO-002', $4, $6, $9, 'opportunistic', $12, $15, $18, $21, $23, $24, 15, 15, 0, 'confirmed', 'eligible', 'Expedite chilled almond milk direct to outbound staging', $25),
         ($3, 'XD-DEMO-003', $4, $7, $10, 'planned', $13, $16, $19, $22, $23, $24, 10, 10, 10, 'staged', 'eligible', 'Staged at outbound dock for Shiprocket pickup', $25)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.cd1, IDS.cd2, IDS.cd3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.inb1, IDS.inb2, IDS.inb3, IDS.inbLine1, IDS.inbLine2, IDS.inbLine3, IDS.out1, IDS.out2, IDS.out3, IDS.outLine1, IDS.outLine2, IDS.outLine3, IDS.locRecv1, IDS.locStage1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO work_items (id, work_number, warehouse_id, client_id, zone_id, work_category, source_module, source_entity_type, source_entity_id, source_reference, priority, priority_score, status, assigned_to)
       VALUES
         ($1, 'WRK-DEMO-001', $4, $5, $8, 'putaway', 'WH-05', 'putaway_task', $10, 'PUT-DEMO-001', 'normal', 60, 'available', null),
         ($2, 'WRK-DEMO-002', $4, $6, $8, 'picking', 'WH-09', 'pick_task', $11, 'PCK-DEMO-002', 'high', 85, 'in_progress', $13),
         ($3, 'WRK-DEMO-003', $4, $7, $9, 'packing', 'WH-10', 'pack_task', $12, 'PAK-DEMO-003', 'urgent', 95, 'completed', $13)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.wrk1, IDS.wrk2, IDS.wrk3, wh1, IDS.client1, IDS.client2, IDS.client3, IDS.zone1, IDS.zone3, IDS.put1, IDS.pick2, IDS.pack3, actorPrimary],
    );

    // 19. SPATIAL MAPPING & PICK-PATH ROUTING (on both wh1 and DEMO-WH-01)
    const spatialWarehouses = Array.from(new Set([wh1, IDS.whFallback1]));
    for (let wi = 0; wi < spatialWarehouses.length; wi++) {
      const sWh = spatialWarehouses[wi]!;
      const pfx = wi === 0 ? 'f35' : 'f36';
      const nStart = `${pfx}00000-0000-4000-8000-000000000001`;
      const nAisleA = `${pfx}00000-0000-4000-8000-000000000002`;
      const nAisleB = `${pfx}00000-0000-4000-8000-000000000003`;
      const nPack = `${pfx}00000-0000-4000-8000-000000000004`;

      // Ensure DEMO-WH-01 also has its own zone & mapped locations
      if (sWh === IDS.whFallback1 && sWh !== wh1) {
        const dZone = 'b2900000-0000-4000-8000-000000000001';
        await tx.query(
          `INSERT INTO zones (id, warehouse_id, code, name, environment_type, hazard_class, client_allocation_mode, status)
           VALUES ($1, $2, 'DWH1-Z-MAIN', 'Central Fulfillment Main Zone', 'ambient', 'non_hazardous', 'shared', 'active')
           ON CONFLICT (id) DO NOTHING`,
          [dZone, sWh],
        );
        await tx.query(
          `INSERT INTO locations (
             id, warehouse_id, zone_id, location_code, barcode_value, qr_payload, level_type, location_type,
             is_leaf_storable, is_receiving_eligible, is_putaway_eligible, is_picking_eligible, is_dispatch_eligible,
             aisle_code, coord_x, coord_y, coord_z, status
           ) VALUES
             ('d2900000-0000-4000-8000-000000000001', $1, $2, 'DWH1-RCV-01', 'BAR-DWH1-RCV-01', 'LOC:DWH1-RCV-01', 'dock', 'receiving', true, true, false, false, false, 'DOCK', 2, 2, 0, 'active'),
             ('d2900000-0000-4000-8000-000000000002', $1, $2, 'DWH1-A01-01', 'BAR-DWH1-A01-01', 'LOC:DWH1-A01-01', 'bin', 'storage', true, false, true, true, false, 'A01', 12, 8, 1.2, 'active'),
             ('d2900000-0000-4000-8000-000000000003', $1, $2, 'DWH1-B01-01', 'BAR-DWH1-B01-01', 'LOC:DWH1-B01-01', 'bin', 'storage', true, false, true, true, false, 'B01', 24, 14, 1.2, 'active'),
             ('d2900000-0000-4000-8000-000000000004', $1, $2, 'DWH1-STG-01', 'BAR-DWH1-STG-01', 'LOC:DWH1-STG-01', 'dock', 'staging', true, false, false, false, true, 'PACK', 32, 4, 0, 'active')
           ON CONFLICT (id) DO NOTHING`,
          [sWh, dZone],
        );
      }

      await tx.query(
        `INSERT INTO warehouse_pathway_nodes (id, warehouse_id, node_code, node_type, aisle_code, coord_x, coord_y, is_start_point, is_active)
         VALUES
           ($1, $5, 'NODE-START-01', 'dock', 'DOCK', 2, 2, true, true),
           ($2, $5, 'NODE-AISLE-A1', 'aisle_entry', 'A01', 12, 8, false, true),
           ($3, $5, 'NODE-AISLE-B1', 'intersection', 'B01', 24, 14, false, true),
           ($4, $5, 'NODE-PACK-01', 'packing_station', 'PACK', 32, 4, false, true)
         ON CONFLICT (id) DO NOTHING`,
        [nStart, nAisleA, nAisleB, nPack, sWh],
      );

      // Link locations in this warehouse to spatial coords & nodes if missing
      if (sWh === wh1) {
        await tx.query(
          `UPDATE locations SET coord_x = 2, coord_y = 2, coord_z = 0, spatial_node_id = $2 WHERE id = $1 AND coord_x IS NULL`,
          [IDS.locRecv1, nStart],
        );
        await tx.query(
          `UPDATE locations SET coord_x = 12, coord_y = 8, coord_z = 1.2, spatial_node_id = $2 WHERE id = $1 AND coord_x IS NULL`,
          [IDS.locPick1, nAisleA],
        );
        await tx.query(
          `UPDATE locations SET coord_x = 24, coord_y = 14, coord_z = 1.2, spatial_node_id = $2 WHERE id = $1 AND coord_x IS NULL`,
          [IDS.locPick2, nAisleB],
        );
        await tx.query(
          `UPDATE locations SET coord_x = 32, coord_y = 4, coord_z = 0, spatial_node_id = $2 WHERE id = $1 AND coord_x IS NULL`,
          [IDS.locStage1, nPack],
        );
      } else {
        await tx.query(
          `UPDATE locations SET spatial_node_id = $2 WHERE warehouse_id = $1 AND location_code = 'DWH1-RCV-01' AND spatial_node_id IS NULL`,
          [sWh, nStart],
        );
        await tx.query(
          `UPDATE locations SET spatial_node_id = $2 WHERE warehouse_id = $1 AND location_code = 'DWH1-A01-01' AND spatial_node_id IS NULL`,
          [sWh, nAisleA],
        );
        await tx.query(
          `UPDATE locations SET spatial_node_id = $2 WHERE warehouse_id = $1 AND location_code = 'DWH1-B01-01' AND spatial_node_id IS NULL`,
          [sWh, nAisleB],
        );
        await tx.query(
          `UPDATE locations SET spatial_node_id = $2 WHERE warehouse_id = $1 AND location_code = 'DWH1-STG-01' AND spatial_node_id IS NULL`,
          [sWh, nPack],
        );
      }

      await tx.query(
        `INSERT INTO warehouse_pathway_edges (id, warehouse_id, from_node_id, to_node_id, distance_m, is_bidirectional, is_blocked, block_reason, penalty_factor)
         VALUES
           ($1, $5, $6, $7, 11.7, true, false, null, 1.00),
           ($2, $5, $7, $8, 13.4, true, false, null, 1.00),
           ($3, $5, $8, $9, 12.8, true, false, null, 1.00),
           ($4, $5, $7, $9, 20.4, true, true, 'Temporary forklift aisle maintenance', 1.50)
         ON CONFLICT (id) DO NOTHING`,
        [`${pfx}10000-0000-4000-8000-000000000001`, `${pfx}10000-0000-4000-8000-000000000002`, `${pfx}10000-0000-4000-8000-000000000003`, `${pfx}10000-0000-4000-8000-000000000004`, sWh, nStart, nAisleA, nAisleB, nPack],
      );
    }

    // 20. ENVIRONMENTAL MONITORING, KIT BOMS, PUT WALLS, POLICIES, MAINTENANCE & EVIDENCE
    await tx.query(
      `INSERT INTO environmental_readings (id, warehouse_id, zone_id, location_id, source_system, device_id, recorded_temp_c, recorded_humidity_pct, recorded_by)
       VALUES
         ('f3700000-0000-4000-8000-000000000001', $1, $2, $4, 'iot_sensor', 'TEMP-SENS-AMB-01', 23.4, 48.0, $6),
         ('f3700000-0000-4000-8000-000000000002', $1, $3, $5, 'iot_sensor', 'TEMP-SENS-CHL-01', 9.8, 62.5, $6),
         ('f3700000-0000-4000-8000-000000000003', $1, $3, $5, 'manual_probe', 'PROBE-02', 4.6, 55.0, $6)
       ON CONFLICT (id) DO NOTHING`,
      [wh1, IDS.zone1, IDS.zone2, IDS.locPick1, IDS.locPick2, actorPrimary],
    );

    await tx.query(
      `INSERT INTO environmental_violations (id, warehouse_id, zone_id, location_id, reading_id, violation_type, measured_value, threshold_min, threshold_max, affected_sku_count, affected_qty_base, status)
       VALUES
         ('f3710000-0000-4000-8000-000000000001', $1, $3, $5, 'f3700000-0000-4000-8000-000000000002', 'temperature_high', 9.8, 2.0, 8.0, 1, 90, 'open'),
         ('f3710000-0000-4000-8000-000000000002', $1, $2, $4, 'f3700000-0000-4000-8000-000000000001', 'humidity_high', 72.0, 30.0, 65.0, 1, 120, 'acknowledged'),
         ('f3710000-0000-4000-8000-000000000003', $1, $3, $5, 'f3700000-0000-4000-8000-000000000003', 'temperature_low', 1.2, 2.0, 8.0, 1, 40, 'resolved')
       ON CONFLICT (id) DO NOTHING`,
      [wh1, IDS.zone1, IDS.zone2, IDS.locPick1, IDS.locPick2],
    );

    await tx.query(
      `INSERT INTO kit_boms (id, client_id, parent_product_id, name, is_active, created_by)
       VALUES
         ('f3800000-0000-4000-8000-000000000001', $1, $4, 'Gift Mug Combo BOM', true, $7),
         ('f3800000-0000-4000-8000-000000000002', $2, $5, 'Almond Milk 6-Pack Tray', true, $7),
         ('f3800000-0000-4000-8000-000000000003', $3, $6, 'GaN Charger Travel Kit', true, $7)
       ON CONFLICT (id) DO NOTHING`,
      [IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO kit_bom_components (id, bom_id, component_product_id, qty_per_kit)
       VALUES
         ('f3810000-0000-4000-8000-000000000001', 'f3800000-0000-4000-8000-000000000001', $1, 2),
         ('f3810000-0000-4000-8000-000000000002', 'f3800000-0000-4000-8000-000000000002', $2, 6),
         ('f3810000-0000-4000-8000-000000000003', 'f3800000-0000-4000-8000-000000000003', $3, 1)
       ON CONFLICT DO NOTHING`,
      [IDS.prod1, IDS.prod2, IDS.prod3],
    );

    await tx.query(
      `INSERT INTO put_walls (id, warehouse_id, wall_code, name, zone_id, status, total_compartments, created_by)
       VALUES
         ('f3900000-0000-4000-8000-000000000001', $1, 'PW-DEMO-01', 'Sortation Wall Alpha', $2, 'active', 12, $3),
         ('f3900000-0000-4000-8000-000000000002', $1, 'PW-DEMO-02', 'Express Sortation Wall Beta', $2, 'active', 16, $3),
         ('f3900000-0000-4000-8000-000000000003', $1, 'PW-DEMO-03', 'Returns Sortation Wall Gamma', $2, 'maintenance', 8, $3)
       ON CONFLICT DO NOTHING`,
      [wh1, IDS.zone3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO client_shelf_life_rules (id, warehouse_id, client_id, product_id, min_remaining_shelf_life_days, min_remaining_shelf_life_pct, allow_missing_expiry, allow_override, is_active, created_by)
       VALUES
         ('f3a00000-0000-4000-8000-000000000001', $1, $2, $5, 30, 50, false, true, true, $8),
         ('f3a00000-0000-4000-8000-000000000002', $1, $3, $6, 45, 60, false, false, true, $8),
         ('f3a00000-0000-4000-8000-000000000003', $1, $4, $7, 90, 75, true, true, true, $8)
       ON CONFLICT DO NOTHING`,
      [wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO client_gs1_prefixes (id, client_id, gs1_company_prefix, extension_digit, next_serial_seq, license_reference, is_active, created_by)
       VALUES
         ('f3b00000-0000-4000-8000-000000000001', $1, '8901001', '0', 1001, 'GS1-IN-APEX-2026', true, $4),
         ('f3b00000-0000-4000-8000-000000000002', $2, '8902002', '0', 2001, 'GS1-IN-FRESH-2026', true, $4),
         ('f3b00000-0000-4000-8000-000000000003', $3, '8903003', '0', 3001, 'GS1-IN-VOLT-2026', true, $4)
       ON CONFLICT DO NOTHING`,
      [IDS.client1, IDS.client2, IDS.client3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO count_policies (id, warehouse_id, client_id, policy_name, policy_type, abc_class, frequency_days, is_blind, dual_count_required, variance_threshold_pct, variance_threshold_qty, is_active, created_by)
       VALUES
         ('f3c00000-0000-4000-8000-000000000001', $1, $2, 'Class A Weekly Blind Count', 'abc_periodic', 'A', 7, true, true, 1.0, 2, true, $5),
         ('f3c00000-0000-4000-8000-000000000002', $1, $3, 'Pick Discrepancy Auto-Trigger', 'event_triggered', 'B', 30, true, false, 2.5, 5, true, $5),
         ('f3c00000-0000-4000-8000-000000000003', $1, $4, 'Quarterly Wall-to-Wall Audit', 'wall_to_wall', 'ALL', 90, false, true, 0.5, 1, true, $5)
       ON CONFLICT (id) DO NOTHING`,
      [wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO order_release_policies (id, warehouse_id, client_id, policy_name, cutoff_time_local, approach_window_minutes, max_active_pick_tasks, max_active_pack_tasks, max_pending_release_orders, allow_urgent_bypass_capacity, is_active, created_by)
       VALUES
         ('f3d00000-0000-4000-8000-000000000001', $1, $2, 'Apex Standard 17:00 Cutoff', '17:00', 60, 25, 20, 50, true, true, $5),
         ('f3d00000-0000-4000-8000-000000000002', $1, $3, 'Cold Chain Express 15:30 Cutoff', '15:30', 45, 15, 15, 30, true, true, $5),
         ('f3d00000-0000-4000-8000-000000000003', $1, $4, 'VoltTech Same-Day 19:00 Cutoff', '19:00', 30, 40, 30, 80, true, true, $5)
       ON CONFLICT (id) DO NOTHING`,
      [wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO pick_strategy_rules (id, warehouse_id, client_id, rule_name, strategy_type, min_lines, max_lines, require_multi_zone, max_orders_per_batch, priority_order, is_active, created_by)
       VALUES
         ('f3e00000-0000-4000-8000-000000000001', $1, $2, 'Single-Line Discrete Pick', 'discrete', 1, 1, false, 1, 1, true, $5),
         ('f3e00000-0000-4000-8000-000000000002', $1, $3, 'Multi-Order Cluster Wave', 'cluster', 2, 10, false, 8, 2, true, $5),
         ('f3e00000-0000-4000-8000-000000000003', $1, $4, 'Multi-Zone Pick-and-Pass', 'zone_pick_and_pass', 4, 50, true, 12, 3, true, $5)
       ON CONFLICT (id) DO NOTHING`,
      [wh1, IDS.client1, IDS.client2, IDS.client3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO replenishment_slotting_rules (id, warehouse_id, client_id, product_id, pick_location_id, min_qty_base, max_qty_base, preferred_replenish_uom, is_active, created_by, updated_by)
       VALUES
         ('f3f00000-0000-4000-8000-000000000001', $1, $2, $5, $8, 20, 100, 'unit', true, $11, $11),
         ('f3f00000-0000-4000-8000-000000000002', $1, $3, $6, $9, 25, 120, 'unit', true, $11, $11),
         ('f3f00000-0000-4000-8000-000000000003', $1, $4, $7, $10, 30, 150, 'unit', true, $11, $11)
       ON CONFLICT DO NOTHING`,
      [wh1, IDS.client1, IDS.client2, IDS.client3, IDS.prod1, IDS.prod2, IDS.prod3, IDS.locPick1, IDS.locPick2, IDS.locReserve1, actorPrimary],
    );

    await tx.query(
      `INSERT INTO equipment_maintenance_logs (id, equipment_id, warehouse_id, type, status, priority, title, description, reported_by, technician_name, cost, downtime_minutes)
       VALUES
         ('f4000000-0000-4000-8000-000000000001', $2, $1, 'preventive', 'completed', 'low', '400-Hour Hydraulic Oil Service', 'Replaced hydraulic filter and topped fluid', $5, 'Vikram Tech', 3200, 45),
         ('f4000000-0000-4000-8000-000000000002', $3, $1, 'corrective', 'scheduled', 'medium', 'Mast Roller Calibration', 'Scheduled alignment check before peak wave', $5, 'Ramesh MHE', 1800, 30),
         ('f4000000-0000-4000-8000-000000000003', $4, $1, 'inspection_repair', 'completed', 'low', 'Scanner Screen Guard Replacement', 'Replaced tempered glass and battery latch', $5, 'IT Support', 650, 15)
       ON CONFLICT (id) DO NOTHING`,
      [wh1, IDS.eq1, IDS.eq2, IDS.eq3, actorPrimary],
    );

    await tx.query(
      `INSERT INTO damage_evidence (id, incident_id, evidence_type, file_name, file_url, mime_type, file_size_bytes, caption, uploaded_by)
       VALUES
         ('f4100000-0000-4000-8000-000000000001', $1, 'photo', 'dmg-001-carton.svg', $4, 'image/svg+xml', 512, 'Crushed outer carton corner at Dock 1', $7),
         ('f4100000-0000-4000-8000-000000000002', $2, 'photo', 'dmg-002-leak.svg', $5, 'image/svg+xml', 512, 'Punctured tetra pack inside bin', $7),
         ('f4100000-0000-4000-8000-000000000003', $3, 'inspection_report', 'dmg-003-report.svg', $6, 'image/svg+xml', 512, 'QC inspection summary for dropped box', $7)
       ON CONFLICT (id) DO NOTHING`,
      [
        IDS.dmg1,
        IDS.dmg2,
        IDS.dmg3,
        svgAssetDataUri('DMG-DEMO-001', 'Crushed Carton Evidence', '#FEF2F2', '#DC2626'),
        svgAssetDataUri('DMG-DEMO-002', 'Leaking Pack Evidence', '#FFFBEB', '#D97706'),
        svgAssetDataUri('DMG-DEMO-003', 'Inspection Report', '#EFF6FF', '#2563EB'),
        actorPrimary,
      ],
    );
  });

  console.log('[seed-all-modules] Seeded 3+ records/assets across all WMS modules successfully.');
}

async function main(): Promise<void> {
  const config = loadConfig();
  if (!config.DATABASE_URL) {
    throw new Error('DATABASE_URL must be set to run seed:all.');
  }
  const pool = createPool(config);
  if (!pool) {
    throw new Error('Database pool unavailable.');
  }
  try {
    await seedAllModules(pool);
  } finally {
    await pool.end();
  }
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  void main().catch((err) => {
    console.error('[seed-all-modules] Failed:', err);
    process.exit(1);
  });
}
