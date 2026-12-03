import { randomUUID } from 'node:crypto';
import {
  LABEL_EXECUTE_ROLES,
  LABEL_MANAGE_ROLES,
  LABEL_READ_ROLES,
  type CreateLabelTemplateInput,
  type GenerateLabelInput,
  type GeneratedLabel,
  type LabelEntityType,
  type LabelFormat,
  type LabelPrintLog,
  type LabelSize,
  type LabelSummary,
  type LabelTemplate,
  type ListPrintLogsQuery,
  type PrintLabelInput,
  type ReprintReason,
  type Role,
  type UpdateLabelTemplateInput,
} from '@ops/contracts';
import {
  generateCode128Svg,
  generateQrSvg,
  generateZplLabel,
  renderLabelHtml,
} from '@ops/contracts';
import { AppError } from '../../utils/errors.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { withTransaction, type DbPool } from '../../db/connection.js';
import { LabelRepository, type ResolvedEntityData } from './label.repository.js';

function assertWarehouseScope(principal: RequestPrincipal, warehouseId: string): void {
  if (principal.hasGlobalWarehouseAccess) return;
  if (principal.warehouseIds.length === 0 || !principal.warehouseIds.includes(warehouseId)) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: `User does not have access to warehouse ${warehouseId}.`,
    });
  }
}

function assertHasRole(principal: RequestPrincipal, allowedRoles: readonly Role[]): void {
  const match = principal.roles.some((r) => allowedRoles.includes(r as Role));
  if (!match) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'User does not have permission to perform this action.',
    });
  }
}

export class LabelService {
  private repo = new LabelRepository();

  constructor(private db: DbPool) {}

  async generateLabel(
    principal: RequestPrincipal,
    input: GenerateLabelInput,
  ): Promise<GeneratedLabel> {
    assertHasRole(principal, LABEL_READ_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    const entity = await this.repo.resolveEntityData(
      this.db,
      input.warehouseId,
      input.entityType,
      input.entityId,
    );

    if (!entity) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `${input.entityType.toUpperCase()} asset with ID/Code "${input.entityId}" was not found in warehouse ${input.warehouseId}.`,
      });
    }

    // Determine default size if not provided
    const labelSize: LabelSize = input.labelSize ||
      (input.entityType === 'package' || input.entityType === 'gate_pass' ? '4x6' : '4x2');
    const format: LabelFormat = input.format || 'svg';

    // Generate Barcode SVG & QR SVG
    const barcodeSvg = generateCode128Svg(entity.barcodeValue, {
      height: labelSize === '2x1' ? 40 : 65,
      barWidth: labelSize === '4x6' ? 3 : 2,
      includeText: true,
    });

    const qrSvg = entity.qrPayload
      ? generateQrSvg(entity.qrPayload, {
          size: labelSize === '4x6' ? 140 : 85,
        })
      : null;

    // Generate ZPL
    const zplPayload = generateZplLabel({
      entityType: entity.entityType,
      reference: entity.entityReference,
      title: entity.title,
      subtitle: entity.subtitle,
      barcode: entity.barcodeValue,
      qr: entity.qrPayload,
      size: labelSize,
      metadata: entity.metadata,
    });

    // Generate HTML
    const htmlPayload = renderLabelHtml({
      title: entity.title,
      subtitle: entity.subtitle,
      reference: entity.entityReference,
      entityType: entity.entityType,
      size: labelSize,
      barcodeSvg,
      qrSvg,
      metadata: entity.metadata,
    });

    return {
      entityType: entity.entityType,
      entityId: entity.entityId,
      entityReference: entity.entityReference,
      labelSize,
      format,
      title: entity.title,
      subtitle: entity.subtitle,
      barcodeValue: entity.barcodeValue,
      barcodeSymbology: 'CODE128',
      barcodeSvg,
      qrPayload: entity.qrPayload || null,
      qrSvg,
      zplPayload,
      svgPayload: barcodeSvg,
      htmlPayload,
      metadata: entity.metadata,
    };
  }

  async printLabel(
    principal: RequestPrincipal,
    input: PrintLabelInput,
  ): Promise<{ label: GeneratedLabel; printLog: LabelPrintLog }> {
    assertHasRole(principal, LABEL_EXECUTE_ROLES);
    assertWarehouseScope(principal, input.warehouseId);

    if (input.isReprint && !input.reprintReason) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: 'A valid reprint reason is required when reprinting labels.',
      });
    }

    const label = await this.generateLabel(principal, {
      warehouseId: input.warehouseId,
      entityType: input.entityType,
      entityId: input.entityId,
      templateId: input.templateId,
      labelSize: input.labelSize,
      format: input.format,
    });

    const logId = randomUUID();
    const printLog = await withTransaction(this.db, async (client) => {
      return this.repo.createPrintLog(
        client,
        logId,
        input.warehouseId,
        principal.userId,
        input,
        label.entityReference,
        label.metadata,
      );
    });

    return { label, printLog };
  }

  async reprintLabel(
    principal: RequestPrincipal,
    logId: string,
    reason: ReprintReason,
  ): Promise<{ label: GeneratedLabel; printLog: LabelPrintLog }> {
    assertHasRole(principal, LABEL_EXECUTE_ROLES);
    const existing = await this.repo.findPrintLogById(this.db, logId);
    if (!existing) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Label print log with ID "${logId}" was not found.`,
      });
    }

    assertWarehouseScope(principal, existing.warehouseId);

    return this.printLabel(principal, {
      warehouseId: existing.warehouseId,
      entityType: existing.entityType,
      entityId: existing.entityId,
      templateId: existing.templateId || undefined,
      labelSize: existing.labelSize,
      format: existing.format,
      copies: existing.copies,
      isReprint: true,
      reprintReason: reason,
    });
  }

  async listPrintLogs(
    principal: RequestPrincipal,
    query: ListPrintLogsQuery,
  ): Promise<{ items: LabelPrintLog[]; total: number; limit: number; offset: number }> {
    assertHasRole(principal, LABEL_READ_ROLES);

    if (query.warehouseId) {
      assertWarehouseScope(principal, query.warehouseId);
    } else if (!principal.hasGlobalWarehouseAccess) {
      if (principal.warehouseIds.length === 1) {
        query.warehouseId = principal.warehouseIds[0];
      }
    }

    const { items, total } = await this.repo.listPrintLogs(this.db, query);
    return {
      items,
      total,
      limit: query.limit ?? 50,
      offset: query.offset ?? 0,
    };
  }

  async getLabelSummary(
    principal: RequestPrincipal,
    warehouseId?: string,
  ): Promise<LabelSummary> {
    assertHasRole(principal, LABEL_READ_ROLES);
    if (warehouseId) {
      assertWarehouseScope(principal, warehouseId);
    }
    return this.repo.getLabelSummary(this.db, warehouseId);
  }

  // Templates
  async listTemplates(
    principal: RequestPrincipal,
    warehouseId?: string,
    entityType?: LabelEntityType,
  ): Promise<LabelTemplate[]> {
    assertHasRole(principal, LABEL_READ_ROLES);
    if (warehouseId) {
      assertWarehouseScope(principal, warehouseId);
    }
    return this.repo.listTemplates(this.db, warehouseId, entityType);
  }

  async getTemplate(principal: RequestPrincipal, id: string): Promise<LabelTemplate> {
    assertHasRole(principal, LABEL_READ_ROLES);
    const template = await this.repo.findTemplateById(this.db, id);
    if (!template) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Label template with ID "${id}" was not found.`,
      });
    }
    if (template.warehouseId) {
      assertWarehouseScope(principal, template.warehouseId);
    }
    return template;
  }

  async createTemplate(
    principal: RequestPrincipal,
    input: CreateLabelTemplateInput,
  ): Promise<LabelTemplate> {
    assertHasRole(principal, LABEL_MANAGE_ROLES);
    if (input.warehouseId) {
      assertWarehouseScope(principal, input.warehouseId);
    }

    const id = randomUUID();
    return this.repo.createTemplate(this.db, id, input);
  }

  async updateTemplate(
    principal: RequestPrincipal,
    id: string,
    input: UpdateLabelTemplateInput,
  ): Promise<LabelTemplate> {
    assertHasRole(principal, LABEL_MANAGE_ROLES);
    const template = await this.getTemplate(principal, id);
    if (template.warehouseId) {
      assertWarehouseScope(principal, template.warehouseId);
    }

    const updated = await this.repo.updateTemplate(this.db, id, input);
    if (!updated) {
      throw new AppError({
        statusCode: 404,
        code: 'NOT_FOUND',
        message: `Label template with ID "${id}" was not found.`,
      });
    }
    return updated;
  }
}
