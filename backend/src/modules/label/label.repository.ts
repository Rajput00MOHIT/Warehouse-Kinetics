import type {
  CreateLabelTemplateInput,
  GenerateLabelInput,
  GeneratedLabel,
  LabelEntityType,
  LabelFormat,
  LabelPrintLog,
  LabelSize,
  LabelSummary,
  LabelTemplate,
  ListPrintLogsQuery,
  PrintLabelInput,
  UpdateLabelTemplateInput,
} from '@ops/contracts';
import {
  generateCode128Svg,
  generateQrSvg,
  generateZplLabel,
  renderLabelHtml,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';

export interface LabelTemplateDbRow {
  id: string;
  warehouse_id: string | null;
  name: string;
  code: string;
  entity_type: LabelEntityType;
  label_size: LabelSize;
  format: LabelFormat;
  content_template: string;
  is_default: boolean;
  is_active: boolean;
  version: number;
  created_at: string | Date;
  updated_at: string | Date;
}

export interface LabelPrintLogDbRow {
  id: string;
  warehouse_id: string;
  template_id: string | null;
  entity_type: LabelEntityType;
  entity_id: string;
  entity_reference: string;
  format: LabelFormat;
  label_size: LabelSize;
  copies: number;
  printed_by: string;
  printed_by_name?: string;
  is_reprint: boolean;
  reprint_reason: string | null;
  metadata: any;
  created_at: string | Date;
}

export function mapTemplateRow(row: LabelTemplateDbRow): LabelTemplate {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    name: row.name,
    code: row.code,
    entityType: row.entity_type,
    labelSize: row.label_size,
    format: row.format,
    contentTemplate: row.content_template,
    isDefault: row.is_default,
    isActive: row.is_active,
    version: row.version,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function mapPrintLogRow(row: LabelPrintLogDbRow): LabelPrintLog {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    templateId: row.template_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityReference: row.entity_reference,
    format: row.format,
    labelSize: row.label_size,
    copies: row.copies,
    printedBy: row.printed_by,
    printedByName: row.printed_by_name,
    isReprint: row.is_reprint,
    reprintReason: (row.reprint_reason as any) || null,
    metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {},
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export interface ResolvedEntityData {
  entityType: LabelEntityType;
  entityId: string;
  entityReference: string;
  title: string;
  subtitle?: string;
  barcodeValue: string;
  qrPayload?: string | null;
  metadata: Record<string, any>;
}

export class LabelRepository {
  // 1. Entity Resolver
  async resolveEntityData(
    db: SqlQueryable,
    warehouseId: string,
    entityType: LabelEntityType,
    entityId: string,
  ): Promise<ResolvedEntityData | null> {
    switch (entityType) {
      case 'location': {
        const sql = `
          SELECT l.*, w.code AS wh_code, z.code AS zone_code
          FROM locations l
          JOIN warehouses w ON w.id = l.warehouse_id
          LEFT JOIN zones z ON z.id = l.zone_id
          WHERE l.warehouse_id = $1
            AND (l.id::text = $2 OR l.location_code = $2)
          LIMIT 1
        `;
        const res = await db.query<any>(sql, [warehouseId, entityId]);
        const loc = res.rows[0];
        if (!loc) return null;

        const barcode = loc.barcode_value || loc.location_code;
        const qr = loc.qr_payload || `LOC:${loc.wh_code}:${loc.location_code}`;

        return {
          entityType: 'location',
          entityId: loc.id,
          entityReference: loc.location_code,
          title: loc.location_code,
          subtitle: loc.zone_code ? `Zone: ${loc.zone_code}` : 'Facility Location',
          barcodeValue: barcode,
          qrPayload: qr,
          metadata: {
            zone: loc.zone_code,
            levelType: loc.level_type,
            locationType: loc.location_type,
            warehouseCode: loc.wh_code,
          },
        };
      }

      case 'product': {
        const sql = `
          SELECT p.*, c.code AS client_code, pb.barcode_value, pb.barcode_type
          FROM products p
          JOIN clients c ON c.id = p.client_id
          LEFT JOIN product_barcodes pb ON pb.product_id = p.id AND pb.is_primary = true
          WHERE p.id::text = $1 OR p.sku_code = $1
          LIMIT 1
        `;
        const res = await db.query<any>(sql, [entityId]);
        const prod = res.rows[0];
        if (!prod) return null;

        const barcode = prod.barcode_value || prod.sku_code;
        const qr = `SKU:${prod.sku_code}`;

        return {
          entityType: 'product',
          entityId: prod.id,
          entityReference: prod.sku_code,
          title: prod.sku_code,
          subtitle: prod.name,
          barcodeValue: barcode,
          qrPayload: qr,
          metadata: {
            productName: prod.name,
            clientCode: prod.client_code,
            uomCode: prod.base_uom || 'unit',
            barcodeType: prod.barcode_type || 'CODE128',
          },
        };
      }

      case 'package': {
        const sql = `
          SELECT pkg.*, ord.order_number, ord.order_reference,
                 shp.carrier_name, shp.tracking_number, shp.consignee_name, shp.delivery_city
          FROM pack_packages pkg
          LEFT JOIN outbound_orders ord ON ord.id = pkg.order_id
          LEFT JOIN shipment_packages sp ON sp.package_id = pkg.id AND sp.is_active = true
          LEFT JOIN shipments shp ON shp.id = sp.shipment_id
          WHERE pkg.warehouse_id = $1
            AND (pkg.id::text = $2 OR pkg.package_number = $2 OR pkg.lpn_code = $2)
          LIMIT 1
        `;
        const res = await db.query<any>(sql, [warehouseId, entityId]);
        const pkg = res.rows[0];
        if (!pkg) return null;

        const barcode = pkg.tracking_number || pkg.lpn_code || pkg.package_number;
        const qr = `PKG:${pkg.package_number}`;

        return {
          entityType: 'package',
          entityId: pkg.id,
          entityReference: pkg.package_number,
          title: pkg.package_number,
          subtitle: pkg.order_number ? `Order: ${pkg.order_number}` : `LPN: ${pkg.lpn_code}`,
          barcodeValue: barcode,
          qrPayload: qr,
          metadata: {
            orderNumber: pkg.order_number || null,
            recipient: pkg.consignee_name || null,
            carrier: pkg.carrier_name || null,
            tracking: pkg.tracking_number || null,
            weight: pkg.weight_kg != null ? Number(pkg.weight_kg) : null,
            lpnCode: pkg.lpn_code,
          },
        };
      }

      case 'equipment': {
        const sql = `
          SELECT eq.*
          FROM equipment eq
          WHERE eq.warehouse_id = $1
            AND (eq.id::text = $2 OR eq.asset_tag = $2)
          LIMIT 1
        `;
        const res = await db.query<any>(sql, [warehouseId, entityId]);
        const eq = res.rows[0];
        if (!eq) return null;

        const qr = `EQ:${eq.asset_tag}`;

        return {
          entityType: 'equipment',
          entityId: eq.id,
          entityReference: eq.asset_tag,
          title: eq.asset_tag,
          subtitle: eq.name,
          barcodeValue: eq.asset_tag,
          qrPayload: qr,
          metadata: {
            equipmentName: eq.name,
            category: eq.category,
            serialNumber: eq.serial_number,
            operatingHours: eq.operating_hours,
          },
        };
      }

      case 'gate_pass': {
        const sql = `
          SELECT gp.*
          FROM gate_passes gp
          WHERE gp.warehouse_id = $1
            AND (gp.id::text = $2 OR gp.pass_number = $2)
          LIMIT 1
        `;
        const res = await db.query<any>(sql, [warehouseId, entityId]);
        const gp = res.rows[0];
        if (!gp) return null;

        const qr = gp.qr_payload || `GATE:${gp.pass_number}`;

        return {
          entityType: 'gate_pass',
          entityId: gp.id,
          entityReference: gp.pass_number,
          title: gp.pass_number,
          subtitle: `Vehicle: ${gp.vehicle_number}`,
          barcodeValue: gp.pass_number,
          qrPayload: qr,
          metadata: {
            vehicleNumber: gp.vehicle_number,
            driverName: gp.driver_name,
            carrierName: gp.carrier_name,
            direction: gp.direction,
          },
        };
      }

      default:
        return null;
    }
  }

  // 2. Template Queries
  async findTemplateById(db: SqlQueryable, id: string): Promise<LabelTemplate | null> {
    const res = await db.query<LabelTemplateDbRow>(
      `SELECT * FROM label_templates WHERE id = $1`,
      [id],
    );
    const row = res.rows[0];
    return row ? mapTemplateRow(row) : null;
  }

  async findDefaultTemplate(
    db: SqlQueryable,
    entityType: LabelEntityType,
    labelSize?: LabelSize,
    warehouseId?: string,
  ): Promise<LabelTemplate | null> {
    const params: unknown[] = [entityType];
    let sql = `
      SELECT * FROM label_templates
      WHERE entity_type = $1 AND is_active = true
    `;

    if (labelSize) {
      params.push(labelSize);
      sql += ` AND label_size = $${params.length}`;
    }

    if (warehouseId) {
      params.push(warehouseId);
      sql += ` AND (warehouse_id = $${params.length} OR warehouse_id IS NULL)`;
    } else {
      sql += ` AND warehouse_id IS NULL`;
    }

    sql += ` ORDER BY is_default DESC, warehouse_id NULLS LAST, created_at ASC LIMIT 1`;

    const res = await db.query<LabelTemplateDbRow>(sql, params);
    const row = res.rows[0];
    return row ? mapTemplateRow(row) : null;
  }

  async listTemplates(
    db: SqlQueryable,
    warehouseId?: string,
    entityType?: LabelEntityType,
  ): Promise<LabelTemplate[]> {
    const conditions: string[] = ['is_active = true'];
    const params: unknown[] = [];

    if (warehouseId) {
      params.push(warehouseId);
      conditions.push(`(warehouse_id = $${params.length} OR warehouse_id IS NULL)`);
    } else {
      conditions.push(`warehouse_id IS NULL`);
    }

    if (entityType) {
      params.push(entityType);
      conditions.push(`entity_type = $${params.length}`);
    }

    const sql = `
      SELECT * FROM label_templates
      WHERE ${conditions.join(' AND ')}
      ORDER BY entity_type ASC, is_default DESC, name ASC
    `;

    const res = await db.query<LabelTemplateDbRow>(sql, params);
    return res.rows.map(mapTemplateRow);
  }

  async createTemplate(
    db: SqlQueryable,
    id: string,
    input: CreateLabelTemplateInput,
  ): Promise<LabelTemplate> {
    const sql = `
      INSERT INTO label_templates (
        id, warehouse_id, name, code, entity_type, label_size,
        format, content_template, is_default, is_active
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
      RETURNING *
    `;

    const res = await db.query<LabelTemplateDbRow>(sql, [
      id,
      input.warehouseId || null,
      input.name,
      input.code,
      input.entityType,
      input.labelSize,
      input.format,
      input.contentTemplate,
      input.isDefault ?? false,
    ]);

    return mapTemplateRow(res.rows[0]!);
  }

  async updateTemplate(
    db: SqlQueryable,
    id: string,
    input: UpdateLabelTemplateInput,
  ): Promise<LabelTemplate | null> {
    const sets: string[] = ['updated_at = CURRENT_TIMESTAMP', 'version = version + 1'];
    const params: unknown[] = [id];

    if (input.name !== undefined) {
      params.push(input.name);
      sets.push(`name = $${params.length}`);
    }
    if (input.contentTemplate !== undefined) {
      params.push(input.contentTemplate);
      sets.push(`content_template = $${params.length}`);
    }
    if (input.isDefault !== undefined) {
      params.push(input.isDefault);
      sets.push(`is_default = $${params.length}`);
    }
    if (input.isActive !== undefined) {
      params.push(input.isActive);
      sets.push(`is_active = $${params.length}`);
    }

    const sql = `
      UPDATE label_templates
      SET ${sets.join(', ')}
      WHERE id = $1
      RETURNING *
    `;

    const res = await db.query<LabelTemplateDbRow>(sql, params);
    const row = res.rows[0];
    return row ? mapTemplateRow(row) : null;
  }

  // 3. Print Logs & History
  async createPrintLog(
    db: SqlQueryable,
    id: string,
    warehouseId: string,
    printedBy: string,
    input: PrintLabelInput,
    entityReference: string,
    metadata: Record<string, any>,
  ): Promise<LabelPrintLog> {
    const sql = `
      INSERT INTO label_print_logs (
        id, warehouse_id, template_id, entity_type, entity_id,
        entity_reference, format, label_size, copies, printed_by,
        is_reprint, reprint_reason, metadata
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *
    `;

    const res = await db.query<LabelPrintLogDbRow>(sql, [
      id,
      warehouseId,
      input.templateId || null,
      input.entityType,
      input.entityId,
      entityReference,
      input.format || 'svg',
      input.labelSize || '4x2',
      input.copies || 1,
      printedBy,
      input.isReprint ?? false,
      input.reprintReason || null,
      JSON.stringify(metadata),
    ]);

    return mapPrintLogRow(res.rows[0]!);
  }

  async findPrintLogById(db: SqlQueryable, id: string): Promise<LabelPrintLog | null> {
    const sql = `
      SELECT l.*, u.full_name AS printed_by_name
      FROM label_print_logs l
      LEFT JOIN users u ON u.id = l.printed_by
      WHERE l.id = $1
    `;
    const res = await db.query<LabelPrintLogDbRow>(sql, [id]);
    const row = res.rows[0];
    return row ? mapPrintLogRow(row) : null;
  }

  async listPrintLogs(
    db: SqlQueryable,
    query: ListPrintLogsQuery,
  ): Promise<{ items: LabelPrintLog[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.warehouseId) {
      params.push(query.warehouseId);
      conditions.push(`l.warehouse_id = $${params.length}`);
    }
    if (query.entityType) {
      params.push(query.entityType);
      conditions.push(`l.entity_type = $${params.length}`);
    }
    if (query.entityId) {
      params.push(query.entityId);
      conditions.push(`(l.entity_id = $${params.length} OR l.entity_reference = $${params.length})`);
    }
    if (query.isReprint !== undefined) {
      params.push(query.isReprint);
      conditions.push(`l.is_reprint = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRes = await db.query<{ total: number }>(
      `SELECT count(*)::int AS total FROM label_print_logs l ${whereClause}`,
      params,
    );
    const total = countRes.rows[0]?.total ?? 0;

    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    params.push(limit);
    params.push(offset);

    const sql = `
      SELECT l.*, u.full_name AS printed_by_name
      FROM label_print_logs l
      LEFT JOIN users u ON u.id = l.printed_by
      ${whereClause}
      ORDER BY l.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `;

    const res = await db.query<LabelPrintLogDbRow>(sql, params);
    return {
      items: res.rows.map(mapPrintLogRow),
      total,
    };
  }

  async getLabelSummary(
    db: SqlQueryable,
    warehouseId?: string,
  ): Promise<LabelSummary> {
    const params: unknown[] = [];
    const whFilter = warehouseId ? `WHERE warehouse_id = $1` : '';
    if (warehouseId) params.push(warehouseId);

    const sql = `
      SELECT
        COUNT(*) AS total_printed,
        COUNT(*) FILTER (WHERE entity_type = 'location') AS location_labels,
        COUNT(*) FILTER (WHERE entity_type = 'product') AS product_labels,
        COUNT(*) FILTER (WHERE entity_type = 'package') AS package_labels,
        COUNT(*) FILTER (WHERE entity_type = 'equipment') AS equipment_tags,
        COUNT(*) FILTER (WHERE entity_type = 'gate_pass') AS gate_badges,
        COUNT(*) FILTER (WHERE is_reprint = true) AS reprint_count
      FROM label_print_logs
      ${whFilter}
    `;

    const res = await db.query<{
      total_printed: string;
      location_labels: string;
      product_labels: string;
      package_labels: string;
      equipment_tags: string;
      gate_badges: string;
      reprint_count: string;
    }>(sql, params);

    const row = res.rows[0];
    return {
      totalPrinted: parseInt(row?.total_printed || '0', 10),
      locationLabels: parseInt(row?.location_labels || '0', 10),
      productLabels: parseInt(row?.product_labels || '0', 10),
      packageLabels: parseInt(row?.package_labels || '0', 10),
      equipmentTags: parseInt(row?.equipment_tags || '0', 10),
      gateBadges: parseInt(row?.gate_badges || '0', 10),
      reprintCount: parseInt(row?.reprint_count || '0', 10),
    };
  }
}
