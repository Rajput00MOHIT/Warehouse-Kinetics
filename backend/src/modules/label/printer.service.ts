import type { QueryResultRow } from 'pg';
import { randomUUID } from 'node:crypto';
import type { LabelEntityType, LabelFormat, LabelSize } from '@ops/contracts';
import type { DbPool } from '../../db/connection.js';
import { assertWarehouseScope, type RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { LabelService } from './label.service.js';
import { dispatchTcp9100Job } from './printer.adapter.js';

export interface LabelPrinterRecord {
  id: string;
  warehouseId: string;
  printerName: string;
  printerType: 'thermal_zebra' | 'thermal_tsc' | 'cups_laser' | 'browser_fallback';
  printerModel: string | null;
  connectionMethod: 'tcp_9100' | 'cups' | 'browser' | 'zpl_download';
  hostIp: string | null;
  port: number | null;
  printLanguage: 'zpl' | 'html' | 'svg';
  labelSize: '4x6' | '4x2' | '2x1';
  assignedStation: string | null;
  status: 'active' | 'offline' | 'maintenance' | 'inactive';
  createdAt: string;
}

export interface LabelPrintJobRecord {
  id: string;
  printerId: string | null;
  warehouseId: string;
  entityType: string;
  entityId: string;
  copies: number;
  status: 'queued' | 'submitted' | 'processing' | 'completed' | 'failed' | 'cancelled';
  attempts: number;
  errorMessage: string | null;
  submittedAt: string;
  completedAt: string | null;
}

function mapPrinter(row: QueryResultRow): LabelPrinterRecord {
  return {
    id: row.id,
    warehouseId: row.warehouse_id,
    printerName: row.printer_name,
    printerType: row.printer_type,
    printerModel: row.printer_model,
    connectionMethod: row.connection_method,
    hostIp: row.host_ip,
    port: row.port,
    printLanguage: row.print_language,
    labelSize: row.label_size,
    assignedStation: row.assigned_station,
    status: row.status,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
  };
}

function mapJob(row: QueryResultRow): LabelPrintJobRecord {
  return {
    id: row.id,
    printerId: row.printer_id,
    warehouseId: row.warehouse_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    copies: Number(row.copies),
    status: row.status,
    attempts: Number(row.attempts),
    errorMessage: row.error_message,
    submittedAt: row.submitted_at instanceof Date ? row.submitted_at.toISOString() : new Date(row.submitted_at).toISOString(),
    completedAt: row.completed_at
      ? row.completed_at instanceof Date
        ? row.completed_at.toISOString()
        : new Date(row.completed_at).toISOString()
      : null,
  };
}

export class PrinterService {
  constructor(
    private readonly pool: DbPool,
    private readonly labelService: LabelService,
  ) {}

  public async listPrinters(principal: RequestPrincipal, warehouseId?: string): Promise<LabelPrinterRecord[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (warehouseId) {
      assertWarehouseScope(principal, warehouseId);
      params.push(warehouseId);
      conds.push(`warehouse_id = $${params.length}`);
    } else if (!principal.hasGlobalWarehouseAccess) {
      params.push(principal.warehouseIds);
      conds.push(`warehouse_id = ANY($${params.length}::uuid[])`);
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const res = await this.pool.query(`SELECT * FROM label_printers ${where} ORDER BY printer_name ASC`, params);
    return res.rows.map(mapPrinter);
  }

  public async createPrinter(
    principal: RequestPrincipal,
    input: {
      warehouseId: string;
      printerName: string;
      printerType: 'thermal_zebra' | 'thermal_tsc' | 'cups_laser' | 'browser_fallback';
      printerModel?: string | null | undefined;
      connectionMethod: 'tcp_9100' | 'cups' | 'browser' | 'zpl_download';
      hostIp?: string | null | undefined;
      port?: number | undefined;
      printLanguage?: 'zpl' | 'html' | 'svg' | undefined;
      labelSize?: '4x6' | '4x2' | '2x1' | undefined;
      assignedStation?: string | null | undefined;
    },
  ): Promise<LabelPrinterRecord> {
    assertWarehouseScope(principal, input.warehouseId);
    if (input.connectionMethod === 'tcp_9100' && !input.hostIp?.trim()) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: 'hostIp is required for tcp_9100 printers.' });
    }
    const id = randomUUID();
    const res = await this.pool.query(
      `INSERT INTO label_printers (
         id, warehouse_id, printer_name, printer_type, printer_model,
         connection_method, host_ip, port, print_language, label_size, assigned_station, status, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',$12)
       RETURNING *`,
      [
        id,
        input.warehouseId,
        input.printerName.trim(),
        input.printerType,
        input.printerModel ?? null,
        input.connectionMethod,
        input.hostIp?.trim() ?? null,
        input.port ?? 9100,
        input.printLanguage ?? 'zpl',
        input.labelSize ?? '4x6',
        input.assignedStation ?? null,
        principal.userId,
      ],
    );
    return mapPrinter(res.rows[0]!);
  }

  public async submitPrintJob(
    principal: RequestPrincipal,
    input: {
      warehouseId: string;
      printerId: string;
      entityType: LabelEntityType;
      entityId: string;
      copies?: number | undefined;
      labelSize?: LabelSize | undefined;
      format?: LabelFormat | undefined;
    },
  ): Promise<LabelPrintJobRecord> {
    assertWarehouseScope(principal, input.warehouseId);
    const printerRes = await this.pool.query(`SELECT * FROM label_printers WHERE id = $1 AND warehouse_id = $2`, [
      input.printerId,
      input.warehouseId,
    ]);
    if (printerRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Configured printer not found in warehouse.' });
    }
    const printer = mapPrinter(printerRes.rows[0]!);
    if (printer.status !== 'active') {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: `Printer '${printer.printerName}' is ${printer.status}.` });
    }

    const format = input.format ?? printer.printLanguage;
    const labelSize = input.labelSize ?? printer.labelSize;
    const copies = input.copies ?? 1;

    const preview = await this.labelService.generateLabel(principal, {
      warehouseId: input.warehouseId,
      entityType: input.entityType,
      entityId: input.entityId,
      labelSize,
      format,
      copies,
    });

    const payload = preview.zplPayload ?? preview.htmlPayload ?? preview.svgPayload ?? '';
    const jobId = randomUUID();
    await this.pool.query(
      `INSERT INTO label_print_jobs (
         id, printer_id, warehouse_id, entity_type, entity_id, copies, payload, status, attempts, submitted_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'queued', 0, $8)`,
      [jobId, printer.id, input.warehouseId, input.entityType, input.entityId, copies, payload, principal.userId],
    );

    return this.executePrintJob(jobId, printer, payload);
  }

  public async testPrint(
    principal: RequestPrincipal,
    printerId: string,
  ): Promise<LabelPrintJobRecord> {
    const printerRes = await this.pool.query(`SELECT * FROM label_printers WHERE id = $1`, [printerId]);
    if (printerRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Configured printer not found.' });
    }
    const printer = mapPrinter(printerRes.rows[0]!);
    assertWarehouseScope(principal, printer.warehouseId);
    if (printer.status !== 'active') {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: `Printer '${printer.printerName}' is ${printer.status}.`,
      });
    }

    const timestamp = new Date().toISOString();
    const payload =
      printer.printLanguage === 'zpl'
        ? `^XA^FO40,40^A0N,36,36^FDWAREHOUSE KINETICS TEST PRINT^FS^FO40,90^A0N,26,26^FDPrinter: ${printer.printerName} (${printer.labelSize})^FS^FO40,130^A0N,22,22^FDTime: ${timestamp}^FS^XZ`
        : `<div class="label-test"><strong>WAREHOUSE KINETICS TEST PRINT</strong><div>Printer: ${printer.printerName} (${printer.labelSize})</div><div>${timestamp}</div></div>`;

    const jobId = randomUUID();
    await this.pool.query(
      `INSERT INTO label_print_jobs (
         id, printer_id, warehouse_id, entity_type, entity_id, copies, payload, status, attempts, submitted_by
       ) VALUES ($1, $2, $3, 'printer_test', $4, 1, $5, 'queued', 0, $6)`,
      [jobId, printer.id, printer.warehouseId, printer.id, payload, principal.userId],
    );

    return this.executePrintJob(jobId, printer, payload);
  }

  private async executePrintJob(
    jobId: string,
    printer: LabelPrinterRecord,
    payload: string,
  ): Promise<LabelPrintJobRecord> {
    await this.pool.query(
      `UPDATE label_print_jobs SET status = 'submitted', attempts = attempts + 1 WHERE id = $1`,
      [jobId],
    );

    if (printer.connectionMethod === 'tcp_9100') {
      const result = await dispatchTcp9100Job(printer.hostIp ?? '', printer.port ?? 9100, payload);
      const res = await this.pool.query(
        `UPDATE label_print_jobs
         SET status = $2::varchar,
             error_message = $3,
             completed_at = CASE WHEN $2::varchar = 'completed' THEN CURRENT_TIMESTAMP ELSE NULL END
         WHERE id = $1
         RETURNING *`,
        [jobId, result.status, result.errorMessage ?? null],
      );
      return mapJob(res.rows[0]!);
    }

    if (printer.connectionMethod === 'cups') {
      const res = await this.pool.query(
        `UPDATE label_print_jobs
         SET status = 'failed',
             error_message = 'CUPS spooler daemon is not attached in this environment; use Browser or ZPL Download fallback.'
         WHERE id = $1
         RETURNING *`,
        [jobId],
      );
      return mapJob(res.rows[0]!);
    }

    // browser / zpl_download artifact ready
    const res = await this.pool.query(
      `UPDATE label_print_jobs
       SET status = 'completed',
           completed_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *`,
      [jobId],
    );
    return mapJob(res.rows[0]!);
  }

  public async listPrintJobs(principal: RequestPrincipal, warehouseId?: string): Promise<LabelPrintJobRecord[]> {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (warehouseId) {
      assertWarehouseScope(principal, warehouseId);
      params.push(warehouseId);
      conds.push(`warehouse_id = $${params.length}`);
    } else if (!principal.hasGlobalWarehouseAccess) {
      params.push(principal.warehouseIds);
      conds.push(`warehouse_id = ANY($${params.length}::uuid[])`);
    }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const res = await this.pool.query(`SELECT * FROM label_print_jobs ${where} ORDER BY created_at DESC LIMIT 50`, params);
    return res.rows.map(mapJob);
  }

  public async retryPrintJob(principal: RequestPrincipal, jobId: string): Promise<LabelPrintJobRecord> {
    const jobRes = await this.pool.query(`SELECT * FROM label_print_jobs WHERE id = $1`, [jobId]);
    if (jobRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Print job not found.' });
    }
    const job = jobRes.rows[0]!;
    assertWarehouseScope(principal, job.warehouse_id);
    const printerRes = await this.pool.query(`SELECT * FROM label_printers WHERE id = $1`, [job.printer_id]);
    if (printerRes.rows.length === 0) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Printer no longer exists.' });
    }
    return this.executePrintJob(jobId, mapPrinter(printerRes.rows[0]!), job.payload ?? '');
  }
}
