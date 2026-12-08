import { createHash } from 'node:crypto';
import { validateBarcodeFormat } from './wh03.barcode.utils.js';
import {
  BarcodeTypeSchema,
  CreateProductBarcodeSchema,
  CreateProductSchema,
  CreateProductUomSchema,
  EnvironmentTypeSchema,
  HazardClassSchema,
  PickingRuleSchema,
  ProductBaseUomSchema,
  ProductUomCodeSchema,
  type BarcodeType,
  type CreateProductBarcodeInput,
  type CreateProductInput,
  type CreateProductUomInput,
  type ProductBaseUom,
  type ProductDetail,
  type ProductImportClientSummary,
  type ProductImportCommitResult,
  type ProductImportFieldChange,
  type ProductImportIssue,
  type ProductImportMode,
  type ProductImportPreviewResult,
  type ProductImportRowResult,
  type ProductUomCode,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { Wh01Repository } from '../wh01/wh01.repository.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import {
  parseCsvBoolean,
  parseCsvNumber,
  parseProductImportCsv,
  type ParsedCsvRow,
} from './wh03.csv.js';
import type { Wh03Repository } from './wh03.repository.js';

interface PlannedProductGroup {
  clientId: string;
  clientCode: string;
  clientName: string;
  skuCode: string;
  firstRowNumber: number;
  rawValues: ParsedCsvRow['values'];
  product: CreateProductInput;
  uoms: CreateProductUomInput[];
  barcodes: Array<CreateProductBarcodeInput & { resolvedUomCode: ProductUomCode }>;
  existingProduct?: ProductDetail;
  action: 'create' | 'update' | 'unchanged';
  fieldChanges: ProductImportFieldChange[];
  updatePayload?: Parameters<Wh03Repository['updateProduct']>[2];
  newUoms: CreateProductUomInput[];
  newBarcodes: Array<
    CreateProductBarcodeInput & { resolvedUomCode: ProductUomCode; replaceExistingPrimary: boolean }
  >;
}

export interface EvaluatedImportPlan {
  preview: ProductImportPreviewResult;
  groups: PlannedProductGroup[];
  hasDbConflict: boolean;
  hasPermissionError: boolean;
}

export function computeImportPreviewHash(
  csvContent: string,
  clientId?: string,
  mode: ProductImportMode = 'create_only',
  columnMapping?: Record<string, string>,
): string {
  const mappingPart = columnMapping
    ? JSON.stringify(Object.entries(columnMapping).sort(([a], [b]) => a.localeCompare(b)))
    : '';
  return createHash('sha256')
    .update(`${mode}\n${clientId ?? ''}\n${mappingPart}\n${csvContent}`, 'utf8')
    .digest('hex');
}

function normalizeBarcode(value: string, barcodeType?: BarcodeType): string {
  const trimmed = value.trim();
  if (!barcodeType || barcodeType === 'CODE128' || barcodeType === 'INTERNAL') {
    return trimmed.toUpperCase();
  }
  return trimmed;
}

export async function evaluateProductImport(
  db: SqlQueryable,
  repo: Wh03Repository,
  params: {
    clientId?: string | undefined;
    mode?: ProductImportMode | undefined;
    columnMapping?: Record<string, string> | undefined;
    csvContent: string;
  },
  principal: RequestPrincipal,
): Promise<EvaluatedImportPlan> {
  const mode: ProductImportMode = params.mode ?? 'create_only';
  if (!principal.hasGlobalWarehouseAccess && principal.warehouseIds.length === 0) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have any warehouse-scoped access to import products.',
    });
  }

  const previewHash = computeImportPreviewHash(
    params.csvContent,
    params.clientId,
    mode,
    params.columnMapping,
  );

  let explicitClient: { id: string; code: string; displayName: string; status: string } | null =
    null;
  if (params.clientId) {
    explicitClient = await repo.getClientStatus(db, params.clientId);
    if (!explicitClient) {
      throw new AppError({ statusCode: 404, code: 'NOT_FOUND', message: 'Client not found.' });
    }
    const verdict = await repo.diagnoseClientAccess(db, params.clientId, principal);
    if (verdict !== 'allowed') {
      const message =
        verdict === 'no_user_warehouses'
          ? 'You do not have any warehouse assignments. Contact an administrator in Employee & Access Management (/users) to assign warehouse access.'
          : verdict === 'client_unallocated'
            ? 'This client is not allocated to any active warehouse. Allocate the client to an authorized warehouse in Client & Contract Management (/clients) first.'
            : 'You do not have warehouse-scoped access to this client catalog. The client is not allocated to your assigned warehouse(s).';
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message,
      });
    }
    if (explicitClient.status === 'offboarded') {
      throw new AppError({
        statusCode: 409,
        code: 'CONFLICT',
        message: 'Cannot import products for an offboarded client.',
      });
    }
  }

  let parsed;
  try {
    parsed = parseProductImportCsv(
      params.csvContent,
      Boolean(params.clientId),
      params.columnMapping,
      mode !== 'create_and_update',
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Malformed CSV syntax.';
    if (msg.includes('exceeding the maximum')) {
      throw new AppError({ statusCode: 400, code: 'VALIDATION_ERROR', message: msg });
    }
    const issue: ProductImportIssue = {
      rowNumber: 1,
      skuCode: null,
      field: null,
      code: 'CSV_SYNTAX_ERROR',
      message: msg,
    };
    return {
      preview: {
        previewHash,
        eligibleForCommit: false,
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        warningCount: 0,
        productCount: 0,
        rows: [],
        errors: [issue],
        warnings: [],
      },
      groups: [],
      hasDbConflict: false,
      hasPermissionError: false,
    };
  }

  if (parsed.headerErrors.length > 0) {
    if (parsed.headerErrors.some((e) => e.includes('exceeding the maximum'))) {
      throw new AppError({
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: parsed.headerErrors[0]!,
      });
    }
    const headerIssues: ProductImportIssue[] = parsed.headerErrors.map((msg) => ({
      rowNumber: 1,
      skuCode: null,
      field: null,
      code: 'CSV_HEADER_ERROR',
      message: msg,
    }));
    return {
      preview: {
        previewHash,
        eligibleForCommit: false,
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        warningCount: 0,
        productCount: 0,
        rows: [],
        errors: headerIssues,
        warnings: [],
      },
      groups: [],
      hasDbConflict: false,
      hasPermissionError: false,
    };
  }

  // Resolve all referenced clientCodes
  const clientCodesToFetch = new Set<string>();
  for (const row of parsed.rows) {
    const code = row.values.clientCode?.toUpperCase();
    if (code) clientCodesToFetch.add(code);
  }
  const clientMap = await repo.getClientsByCodes(db, [...clientCodesToFetch]);

  // Check accessibility for each resolved client
  const clientAccessCache = new Map<string, boolean>();
  if (explicitClient) {
    clientAccessCache.set(explicitClient.id, true);
  }
  for (const c of clientMap.values()) {
    if (!clientAccessCache.has(c.id)) {
      clientAccessCache.set(c.id, await repo.isClientAccessible(db, c.id, principal));
    }
  }

  const rowResults: ProductImportRowResult[] = [];
  const allErrors: ProductImportIssue[] = [];
  const allWarnings: ProductImportIssue[] = [];
  const groupsMap = new Map<string, PlannedProductGroup>();
  const seenFileBarcodesByClient = new Map<string, number>();
  const fileBarcodesAcrossClients = new Map<string, Set<string>>();
  const seenPrimaryByProductUom = new Set<string>();
  const candidateBarcodes = new Set<string>();
  const candidateSkus = new Set<string>();
  const candidateClientIds = new Set<string>();

  let hasDbConflict = false;
  let hasPermissionError = false;

  const pushRowError = (
    rowResult: ProductImportRowResult,
    field: string | null,
    code: string,
    message: string,
  ) => {
    const issue: ProductImportIssue = {
      rowNumber: rowResult.rowNumber,
      skuCode: rowResult.skuCode,
      field,
      code,
      message,
    };
    rowResult.errors.push(issue);
    allErrors.push(issue);
    rowResult.status = 'invalid';
  };

  const pushRowWarning = (
    rowResult: ProductImportRowResult,
    field: string | null,
    code: string,
    message: string,
  ) => {
    const issue: ProductImportIssue = {
      rowNumber: rowResult.rowNumber,
      skuCode: rowResult.skuCode,
      field,
      code,
      message,
    };
    rowResult.warnings.push(issue);
    allWarnings.push(issue);
  };

  for (const row of parsed.rows) {
    const v = row.values;
    const rawClientCode = v.clientCode?.toUpperCase() ?? explicitClient?.code ?? null;
    const rawSku = v.skuCode?.toUpperCase() ?? null;
    const rowResult: ProductImportRowResult = {
      rowNumber: row.rowNumber,
      clientCode: rawClientCode,
      skuCode: rawSku,
      name: v.name ?? null,
      status: 'valid',
      errors: [],
      warnings: [],
    };

    // 1. Resolve Client
    let resolvedClient = explicitClient;
    if (v.clientCode) {
      const upperCode = v.clientCode.toUpperCase();
      if (explicitClient && upperCode !== explicitClient.code) {
        pushRowError(
          rowResult,
          'clientCode',
          'CLIENT_MISMATCH',
          `Row clientCode "${upperCode}" does not match selected client "${explicitClient.code}".`,
        );
      } else if (!explicitClient) {
        resolvedClient = clientMap.get(upperCode) ?? null;
        if (!resolvedClient) {
          pushRowError(
            rowResult,
            'clientCode',
            'CLIENT_NOT_FOUND',
            `Client "${upperCode}" does not exist.`,
          );
        }
      }
    } else if (!resolvedClient) {
      pushRowError(rowResult, 'clientCode', 'REQUIRED_FIELD', 'clientCode is required.');
    }

    if (resolvedClient) {
      if (!clientAccessCache.get(resolvedClient.id)) {
        hasPermissionError = true;
        pushRowError(
          rowResult,
          'clientCode',
          'PERMISSION_DENIED',
          `You do not have warehouse-scoped access to client "${resolvedClient.code}".`,
        );
      } else if (resolvedClient.status === 'offboarded') {
        pushRowError(
          rowResult,
          'clientCode',
          'CLIENT_OFFBOARDED',
          `Client "${resolvedClient.code}" is offboarded.`,
        );
      }
    }

    if (!rawSku) {
      pushRowError(rowResult, 'skuCode', 'REQUIRED_FIELD', 'skuCode is required.');
    }

    if (rowResult.status === 'invalid' || !resolvedClient || !rawSku) {
      rowResults.push(rowResult);
      continue;
    }

    const groupKey = `${resolvedClient.id}:${rawSku}`;
    const existingGroup = groupsMap.get(groupKey);
    candidateClientIds.add(resolvedClient.id);
    candidateSkus.add(rawSku);

    if (!existingGroup) {
      // First row for this SKU: must define valid product
      if (!v.name && mode !== 'create_and_update') {
        pushRowError(rowResult, 'name', 'REQUIRED_FIELD', 'name is required for a new SKU.');
      }

      const trackBatch = parseCsvBoolean(v.trackBatch, false);
      const trackSerial = parseCsvBoolean(v.trackSerial, false);
      const trackExpiry = parseCsvBoolean(v.trackExpiry, false);
      if (trackBatch === null) {
        pushRowError(rowResult, 'trackBatch', 'INVALID_BOOLEAN', 'Invalid boolean for trackBatch.');
      }
      if (trackSerial === null) {
        pushRowError(
          rowResult,
          'trackSerial',
          'INVALID_BOOLEAN',
          'Invalid boolean for trackSerial.',
        );
      }
      if (trackExpiry === null) {
        pushRowError(
          rowResult,
          'trackExpiry',
          'INVALID_BOOLEAN',
          'Invalid boolean for trackExpiry.',
        );
      }

      const shelfLifeParsed = parseCsvNumber(v.shelfLifeDays, 0);
      if (shelfLifeParsed.error) {
        pushRowError(rowResult, 'shelfLifeDays', 'INVALID_NUMBER', shelfLifeParsed.error);
      }
      const minShelfParsed = parseCsvNumber(v.minRemainingShelfLifeDays, 0);
      if (minShelfParsed.error) {
        pushRowError(
          rowResult,
          'minRemainingShelfLifeDays',
          'INVALID_NUMBER',
          minShelfParsed.error,
        );
      }
      const weightParsed = parseCsvNumber(v.weightKg, 4);
      if (weightParsed.error) {
        pushRowError(rowResult, 'weightKg', 'INVALID_PRECISION', weightParsed.error);
      }
      const lenParsed = parseCsvNumber(v.lengthCm, 2);
      if (lenParsed.error) {
        pushRowError(rowResult, 'lengthCm', 'INVALID_PRECISION', lenParsed.error);
      }
      const widParsed = parseCsvNumber(v.widthCm, 2);
      if (widParsed.error) {
        pushRowError(rowResult, 'widthCm', 'INVALID_PRECISION', widParsed.error);
      }
      const heiParsed = parseCsvNumber(v.heightCm, 2);
      if (heiParsed.error) {
        pushRowError(rowResult, 'heightCm', 'INVALID_PRECISION', heiParsed.error);
      }

      const baseUomParsed = v.baseUom
        ? ProductBaseUomSchema.safeParse(v.baseUom.toLowerCase())
        : { success: true as const, data: 'unit' as ProductBaseUom };
      if (!baseUomParsed.success) {
        pushRowError(
          rowResult,
          'baseUom',
          'INVALID_ENUM',
          `Unsupported baseUom "${v.baseUom}". Expected unit, kg, or litre.`,
        );
      }

      const statusVal = v.status ? v.status.toLowerCase() : 'draft';
      if (statusVal !== 'draft' && statusVal !== 'active') {
        pushRowError(
          rowResult,
          'status',
          'INVALID_ENUM',
          `Import status must be "draft" or "active" (got "${v.status}").`,
        );
      }

      const envParsed = v.environmentType
        ? EnvironmentTypeSchema.safeParse(v.environmentType.toLowerCase())
        : { success: true as const, data: 'ambient' as const };
      if (!envParsed.success) {
        pushRowError(
          rowResult,
          'environmentType',
          'INVALID_ENUM',
          `Invalid environmentType "${v.environmentType}".`,
        );
      }

      const hazParsed = v.hazardClass
        ? HazardClassSchema.safeParse(v.hazardClass.toLowerCase())
        : { success: true as const, data: 'non_hazardous' as const };
      if (!hazParsed.success) {
        pushRowError(
          rowResult,
          'hazardClass',
          'INVALID_ENUM',
          `Invalid hazardClass "${v.hazardClass}".`,
        );
      }

      const pickParsed = v.pickingRule
        ? PickingRuleSchema.safeParse(v.pickingRule.toUpperCase())
        : { success: true as const, data: 'FIFO' as const };
      if (!pickParsed.success) {
        pushRowError(
          rowResult,
          'pickingRule',
          'INVALID_ENUM',
          `Invalid pickingRule "${v.pickingRule}". Expected FIFO, FEFO, or LIFO.`,
        );
      }

      if (rowResult.status === 'valid') {
        const candidate = CreateProductSchema.safeParse({
          clientId: resolvedClient.id,
          skuCode: rawSku,
          clientSku: v.clientSku ?? null,
          name: v.name ?? (mode === 'create_and_update' ? '__EXISTING_PRODUCT__' : ''),
          description: v.description ?? null,
          category: v.category ?? null,
          baseUom: baseUomParsed.success ? baseUomParsed.data : 'unit',
          status: statusVal,
          environmentType: envParsed.success ? envParsed.data : 'ambient',
          hazardClass: hazParsed.success ? hazParsed.data : 'non_hazardous',
          pickingRule: pickParsed.success ? pickParsed.data : 'FIFO',
          trackBatch: trackBatch ?? false,
          trackSerial: trackSerial ?? false,
          trackExpiry: trackExpiry ?? false,
          shelfLifeDays: shelfLifeParsed.value,
          minRemainingShelfLifeDays: minShelfParsed.value,
          weightKg: weightParsed.value,
          lengthCm: lenParsed.value,
          widthCm: widParsed.value,
          heightCm: heiParsed.value,
        });

        if (!candidate.success) {
          for (const issue of candidate.error.issues) {
            pushRowError(
              rowResult,
              issue.path.join('.') || null,
              'VALIDATION_ERROR',
              issue.message,
            );
          }
        } else {
          const group: PlannedProductGroup = {
            clientId: resolvedClient.id,
            clientCode: resolvedClient.code,
            clientName: resolvedClient.displayName,
            skuCode: rawSku,
            firstRowNumber: row.rowNumber,
            rawValues: v,
            product: candidate.data,
            uoms: [],
            barcodes: [],
            action: 'create',
            fieldChanges: [],
            newUoms: [],
            newBarcodes: [],
          };
          groupsMap.set(groupKey, group);
          validateRowUomAndBarcode(
            row,
            rowResult,
            group,
            pushRowError,
            seenFileBarcodesByClient,
            fileBarcodesAcrossClients,
            seenPrimaryByProductUom,
            candidateBarcodes,
          );
        }
      }
    } else {
      // Subsequent row for same SKU: must be an additional UOM or Barcode row
      if (!v.uomCode && !v.barcodeValue) {
        pushRowError(
          rowResult,
          'skuCode',
          'DUPLICATE_SKU_IN_FILE',
          `Duplicate SKU "${rawSku}" for client "${resolvedClient.code}" (first defined at row ${existingGroup.firstRowNumber}).`,
        );
      } else if (v.name && v.name !== existingGroup.product.name) {
        pushRowError(
          rowResult,
          'name',
          'CONFLICTING_SKU_DEFINITION',
          `Repeated SKU "${rawSku}" has conflicting name "${v.name}" (expected "${existingGroup.product.name}").`,
        );
      } else if (v.baseUom && v.baseUom.toLowerCase() !== existingGroup.product.baseUom) {
        pushRowError(
          rowResult,
          'baseUom',
          'CONFLICTING_SKU_DEFINITION',
          `Repeated SKU "${rawSku}" has conflicting baseUom "${v.baseUom}" (expected "${existingGroup.product.baseUom}").`,
        );
      } else {
        validateRowUomAndBarcode(
          row,
          rowResult,
          existingGroup,
          pushRowError,
          seenFileBarcodesByClient,
          fileBarcodesAcrossClients,
          seenPrimaryByProductUom,
          candidateBarcodes,
        );
      }
    }

    rowResults.push(rowResult);
  }

  // Database conflict, upsert diffing & cross-client warning checks
  const existingProductsMap = await repo.getExistingProductsForImport(
    db,
    [...candidateClientIds],
    [...candidateSkus],
  );
  const existingBarcodes = await repo.findExistingBarcodes(db, [...candidateBarcodes]);
  const existingBarcodeByClient = new Map<string, { skuCode: string }>();
  const existingBarcodeClientsMap = new Map<string, Set<string>>();

  for (const eb of existingBarcodes) {
    existingBarcodeByClient.set(`${eb.clientId}:${eb.barcodeValue}`, { skuCode: eb.skuCode });
    if (!existingBarcodeClientsMap.has(eb.barcodeValue)) {
      existingBarcodeClientsMap.set(eb.barcodeValue, new Set());
    }
    existingBarcodeClientsMap.get(eb.barcodeValue)!.add(eb.clientCode);
  }

  const rowResultByRowNum = new Map<number, ProductImportRowResult>();
  for (const rr of rowResults) {
    rowResultByRowNum.set(rr.rowNumber, rr);
  }

  for (const group of groupsMap.values()) {
    const existing = existingProductsMap.get(`${group.clientId}:${group.skuCode}`);
    const firstRowResult = rowResultByRowNum.get(group.firstRowNumber);

    if (existing) {
      group.existingProduct = existing;
      if (mode === 'create_only') {
        hasDbConflict = true;
        if (firstRowResult) {
          firstRowResult.action = 'skip';
          pushRowError(
            firstRowResult,
            'skuCode',
            'EXISTING_SKU_CONFLICT',
            `SKU "${group.skuCode}" already exists for client "${group.clientCode}".`,
          );
        }
      } else {
        // Mode B: create_and_update
        const rv = group.rawValues;
        if (rv.baseUom && rv.baseUom.toLowerCase() !== existing.baseUom && firstRowResult) {
          pushRowError(
            firstRowResult,
            'baseUom',
            'IMMUTABLE_BASE_UOM',
            `Cannot change baseUom from "${existing.baseUom}" to "${rv.baseUom}" on existing SKU "${group.skuCode}".`,
          );
        }

        const mergedPayload: Parameters<Wh03Repository['updateProduct']>[2] = {
          clientSku: rv.clientSku ? (group.product.clientSku ?? null) : existing.clientSku,
          name: rv.name ? group.product.name : existing.name,
          description: rv.description ? (group.product.description ?? null) : existing.description,
          category: rv.category ? (group.product.category ?? null) : existing.category,
          environmentType: rv.environmentType ? group.product.environmentType : existing.environmentType,
          hazardClass: rv.hazardClass ? group.product.hazardClass : existing.hazardClass,
          pickingRule: rv.pickingRule ? group.product.pickingRule : existing.pickingRule,
          trackBatch: rv.trackBatch ? group.product.trackBatch : existing.trackBatch,
          trackSerial: rv.trackSerial ? group.product.trackSerial : existing.trackSerial,
          trackExpiry: rv.trackExpiry ? group.product.trackExpiry : existing.trackExpiry,
          shelfLifeDays: rv.shelfLifeDays ? (group.product.shelfLifeDays ?? null) : existing.shelfLifeDays,
          minRemainingShelfLifeDays: rv.minRemainingShelfLifeDays
            ? (group.product.minRemainingShelfLifeDays ?? null)
            : existing.minRemainingShelfLifeDays,
          weightKg: rv.weightKg ? (group.product.weightKg ?? null) : existing.weightKg,
          lengthCm: rv.lengthCm ? (group.product.lengthCm ?? null) : existing.lengthCm,
          widthCm: rv.widthCm ? (group.product.widthCm ?? null) : existing.widthCm,
          heightCm: rv.heightCm ? (group.product.heightCm ?? null) : existing.heightCm,
        };

        const changes: ProductImportFieldChange[] = [];
        const diffField = (field: string, oldVal: unknown, newVal: unknown) => {
          const o = oldVal === null || oldVal === undefined ? null : String(oldVal);
          const n = newVal === null || newVal === undefined ? null : String(newVal);
          if (o !== n) {
            changes.push({ field, from: o, to: n });
          }
        };
        diffField('clientSku', existing.clientSku, mergedPayload.clientSku);
        diffField('name', existing.name, mergedPayload.name);
        diffField('description', existing.description, mergedPayload.description);
        diffField('category', existing.category, mergedPayload.category);
        diffField('environmentType', existing.environmentType, mergedPayload.environmentType);
        diffField('hazardClass', existing.hazardClass, mergedPayload.hazardClass);
        diffField('pickingRule', existing.pickingRule, mergedPayload.pickingRule);
        diffField('trackBatch', existing.trackBatch, mergedPayload.trackBatch);
        diffField('trackSerial', existing.trackSerial, mergedPayload.trackSerial);
        diffField('trackExpiry', existing.trackExpiry, mergedPayload.trackExpiry);
        diffField('shelfLifeDays', existing.shelfLifeDays, mergedPayload.shelfLifeDays);
        diffField(
          'minRemainingShelfLifeDays',
          existing.minRemainingShelfLifeDays,
          mergedPayload.minRemainingShelfLifeDays,
        );
        diffField('weightKg', existing.weightKg, mergedPayload.weightKg);
        diffField('lengthCm', existing.lengthCm, mergedPayload.lengthCm);
        diffField('widthCm', existing.widthCm, mergedPayload.widthCm);
        diffField('heightCm', existing.heightCm, mergedPayload.heightCm);

        group.updatePayload = mergedPayload;
        group.fieldChanges = changes;

        const existingUomSet = new Set(existing.uoms.map((u) => u.uomCode));
        for (const uom of group.uoms) {
          if (!existingUomSet.has(uom.uomCode)) {
            group.newUoms.push(uom);
          }
        }

        const existingBcMap = new Map(existing.barcodes.map((b) => [b.barcodeValue, b]));
        for (const bc of group.barcodes) {
          const onThisProduct = existingBcMap.get(bc.barcodeValue);
          if (onThisProduct) {
            if (
              (onThisProduct.uomCode !== bc.resolvedUomCode ||
                onThisProduct.barcodeType !== bc.barcodeType) &&
              firstRowResult
            ) {
              hasDbConflict = true;
              pushRowError(
                firstRowResult,
                'barcodeValue',
                'EXISTING_BARCODE_CONFLICT',
                `Barcode "${bc.barcodeValue}" already exists on SKU "${group.skuCode}" with UOM "${onThisProduct.uomCode}" (${onThisProduct.barcodeType}).`,
              );
            }
          } else {
            const replaceExistingPrimary =
              bc.isPrimary &&
              existing.barcodes.some((eb) => eb.uomCode === bc.resolvedUomCode && eb.isPrimary);
            group.newBarcodes.push({ ...bc, replaceExistingPrimary });
          }
        }

        group.action =
          changes.length > 0 || group.newUoms.length > 0 || group.newBarcodes.length > 0
            ? 'update'
            : 'unchanged';

        if (firstRowResult) {
          firstRowResult.action = group.action;
          firstRowResult.fieldChanges = changes;
        }
      }
    } else {
      if (!group.rawValues.name && firstRowResult) {
        pushRowError(firstRowResult, 'name', 'REQUIRED_FIELD', 'name is required for a new SKU.');
      }
      group.action = 'create';
      group.newUoms = group.uoms;
      group.newBarcodes = group.barcodes.map((b) => ({ ...b, replaceExistingPrimary: false }));
      if (firstRowResult) {
        firstRowResult.action = 'create';
      }
    }
  }

  for (const rowResult of rowResults) {
    if (!rowResult.skuCode || !rowResult.clientCode) {
      rowResult.action = 'error';
      continue;
    }
    const clientId =
      explicitClient?.code === rowResult.clientCode
        ? explicitClient.id
        : clientMap.get(rowResult.clientCode)?.id;
    if (!clientId) {
      rowResult.action = 'error';
      continue;
    }

    const rawRow = parsed.rows[rowResult.rowNumber - 1]!;
    const bcRaw = rawRow.values.barcodeValue;
    if (bcRaw) {
      const bcType = rawRow.values.barcodeType
        ? BarcodeTypeSchema.safeParse(rawRow.values.barcodeType.toUpperCase())
        : null;
      const normBc = normalizeBarcode(bcRaw, bcType?.success ? bcType.data : undefined);

      const dbSameClient = existingBarcodeByClient.get(`${clientId}:${normBc}`);
      if (dbSameClient && (mode === 'create_only' || dbSameClient.skuCode !== rowResult.skuCode)) {
        hasDbConflict = true;
        pushRowError(
          rowResult,
          'barcodeValue',
          'EXISTING_BARCODE_CONFLICT',
          `Barcode "${normBc}" already exists for client "${rowResult.clientCode}" on SKU "${dbSameClient.skuCode}".`,
        );
      }

      // Cross-client barcode warning (DB or within same CSV)
      const dbClients = existingBarcodeClientsMap.get(normBc);
      const otherDbClients = dbClients
        ? [...dbClients].filter((c) => c !== rowResult.clientCode)
        : [];
      const fileClients = fileBarcodesAcrossClients.get(normBc);
      const otherFileClients = fileClients
        ? [...fileClients].filter((c) => c !== rowResult.clientCode)
        : [];

      const otherClients = [...new Set([...otherDbClients, ...otherFileClients])];
      if (otherClients.length > 0) {
        pushRowWarning(
          rowResult,
          'barcodeValue',
          'CROSS_CLIENT_BARCODE_MATCH',
          `Barcode "${normBc}" also appears on other client(s): ${otherClients.join(', ')}. Context-free scans will require client disambiguation.`,
        );
      }
    }

    if (rowResult.status === 'invalid' && !rowResult.action) {
      rowResult.action = 'error';
    }
  }

  // Group preview summary by client
  const clientSummaryMap = new Map<string, ProductImportClientSummary>();
  const ensureClientSummary = (code: string | null): ProductImportClientSummary => {
    const key = code ?? '__UNRESOLVED__';
    let summary = clientSummaryMap.get(key);
    if (!summary) {
      const matched =
        explicitClient && explicitClient.code === code
          ? explicitClient
          : code
            ? clientMap.get(code)
            : undefined;
      summary = {
        clientId: matched?.id ?? null,
        clientCode: code ?? 'UNRESOLVED',
        clientName: matched?.displayName ?? (code ? code : 'Unresolved / Missing Client'),
        totalRows: 0,
        totalProducts: 0,
        newProducts: 0,
        existingProducts: 0,
        updatedProducts: 0,
        unchangedProducts: 0,
        skippedProducts: 0,
        errorCount: 0,
        warningCount: 0,
      };
      clientSummaryMap.set(key, summary);
    }
    return summary;
  };

  for (const rr of rowResults) {
    const s = ensureClientSummary(rr.clientCode);
    s.totalRows += 1;
    s.errorCount += rr.errors.length;
    s.warningCount += rr.warnings.length;
  }

  for (const group of groupsMap.values()) {
    const s = ensureClientSummary(group.clientCode);
    s.totalProducts += 1;
    if (group.existingProduct) {
      s.existingProducts += 1;
      if (mode === 'create_only') {
        s.skippedProducts += 1;
      } else if (group.action === 'update') {
        s.updatedProducts += 1;
      } else {
        s.unchangedProducts += 1;
      }
    } else {
      s.newProducts += 1;
    }
  }

  const validRows = rowResults.filter((r) => r.status === 'valid').length;
  const invalidRows = rowResults.length - validRows;
  const eligibleForCommit = allErrors.length === 0 && groupsMap.size > 0;

  return {
    preview: {
      previewHash,
      mode,
      eligibleForCommit,
      totalRows: rowResults.length,
      validRows,
      invalidRows,
      warningCount: allWarnings.length,
      productCount: groupsMap.size,
      clientSummaries: [...clientSummaryMap.values()].sort((a, b) =>
        a.clientCode.localeCompare(b.clientCode),
      ),
      rows: rowResults,
      errors: allErrors,
      warnings: allWarnings,
    },
    groups: eligibleForCommit ? [...groupsMap.values()] : [],
    hasDbConflict,
    hasPermissionError,
  };
}

function validateRowUomAndBarcode(
  row: ParsedCsvRow,
  rowResult: ProductImportRowResult,
  group: PlannedProductGroup,
  pushRowError: (
    r: ProductImportRowResult,
    field: string | null,
    code: string,
    message: string,
  ) => void,
  seenFileBarcodesByClient: Map<string, number>,
  fileBarcodesAcrossClients: Map<string, Set<string>>,
  seenPrimaryByProductUom: Set<string>,
  candidateBarcodes: Set<string>,
): void {
  const v = row.values;
  let targetUomCode: ProductUomCode = group.product.baseUom;

  if (v.uomCode) {
    const uomParsed = ProductUomCodeSchema.safeParse(v.uomCode.toLowerCase());
    if (!uomParsed.success) {
      pushRowError(
        rowResult,
        'uomCode',
        'INVALID_ENUM',
        `Unsupported uomCode "${v.uomCode}".`,
      );
      return;
    }
    targetUomCode = uomParsed.data;

    if (
      targetUomCode === 'inner_pack' ||
      targetUomCode === 'carton' ||
      targetUomCode === 'pallet'
    ) {
      const multParsed = parseCsvNumber(v.uomMultiplier, 4);
      if (multParsed.error || multParsed.value === null) {
        pushRowError(
          rowResult,
          'uomMultiplier',
          'INVALID_UOM_MULTIPLIER',
          multParsed.error ?? `uomMultiplier is required for packaging UOM "${targetUomCode}".`,
        );
        return;
      }
      if (group.product.trackSerial && !Number.isInteger(multParsed.value)) {
        pushRowError(
          rowResult,
          'uomMultiplier',
          'SERIAL_FRACTIONAL_UOM',
          'Serial-tracked products cannot use fractional packaging multipliers.',
        );
        return;
      }
      const uwParsed = parseCsvNumber(v.uomWeightKg, 4);
      const ulParsed = parseCsvNumber(v.uomLengthCm, 2);
      const uwiParsed = parseCsvNumber(v.uomWidthCm, 2);
      const uhParsed = parseCsvNumber(v.uomHeightCm, 2);
      if (uwParsed.error || ulParsed.error || uwiParsed.error || uhParsed.error) {
        pushRowError(
          rowResult,
          'uomWeightKg',
          'INVALID_PRECISION',
          uwParsed.error ?? ulParsed.error ?? uwiParsed.error ?? uhParsed.error ?? 'Invalid UOM dim.',
        );
        return;
      }

      if (group.uoms.some((u) => u.uomCode === targetUomCode)) {
        pushRowError(
          rowResult,
          'uomCode',
          'DUPLICATE_UOM_IN_FILE',
          `Packaging UOM "${targetUomCode}" is already defined for SKU "${group.skuCode}".`,
        );
        return;
      }

      const uomCandidate = CreateProductUomSchema.safeParse({
        uomCode: targetUomCode,
        baseQuantityMultiplier: multParsed.value,
        weightKg: uwParsed.value,
        lengthCm: ulParsed.value,
        widthCm: uwiParsed.value,
        heightCm: uhParsed.value,
      });
      if (!uomCandidate.success) {
        for (const issue of uomCandidate.error.issues) {
          pushRowError(
            rowResult,
            issue.path.join('.') || 'uomMultiplier',
            'VALIDATION_ERROR',
            issue.message,
          );
        }
        return;
      }
      group.uoms.push(uomCandidate.data);
    } else if (targetUomCode !== group.product.baseUom) {
      pushRowError(
        rowResult,
        'uomCode',
        'UOM_MISMATCH',
        `UOM "${targetUomCode}" does not match product baseUom "${group.product.baseUom}".`,
      );
      return;
    }
  }

  if (v.barcodeValue) {
    if (!v.barcodeType) {
      pushRowError(
        rowResult,
        'barcodeType',
        'REQUIRED_FIELD',
        'barcodeType is required when barcodeValue is provided.',
      );
      return;
    }
    const bcTypeParsed = BarcodeTypeSchema.safeParse(v.barcodeType.toUpperCase());
    if (!bcTypeParsed.success) {
      pushRowError(
        rowResult,
        'barcodeType',
        'INVALID_ENUM',
        `Invalid barcodeType "${v.barcodeType}".`,
      );
      return;
    }
    const isPrimary = parseCsvBoolean(v.isPrimaryBarcode, false);
    if (isPrimary === null) {
      pushRowError(
        rowResult,
        'isPrimaryBarcode',
        'INVALID_BOOLEAN',
        'Invalid boolean for isPrimaryBarcode.',
      );
      return;
    }

    const normBc = normalizeBarcode(v.barcodeValue, bcTypeParsed.data);
    const bcCandidate = CreateProductBarcodeSchema.safeParse({
      uomCode: targetUomCode,
      barcodeValue: normBc,
      barcodeType: bcTypeParsed.data,
      isPrimary,
    });
    if (!bcCandidate.success) {
      for (const issue of bcCandidate.error.issues) {
        pushRowError(
          rowResult,
          issue.path.join('.') || 'barcodeValue',
          'VALIDATION_ERROR',
          issue.message,
        );
      }
      return;
    }

    const formatError = validateBarcodeFormat(normBc, bcTypeParsed.data);
    if (formatError) {
      pushRowError(
        rowResult,
        'barcodeValue',
        'VALIDATION_ERROR',
        formatError,
      );
      return;
    }

    const clientBcKey = `${group.clientId}:${normBc}`;
    const prevRow = seenFileBarcodesByClient.get(clientBcKey);
    if (prevRow !== undefined) {
      pushRowError(
        rowResult,
        'barcodeValue',
        'DUPLICATE_BARCODE_IN_FILE',
        `Duplicate barcode "${normBc}" for client "${group.clientCode}" (first seen at row ${prevRow}).`,
      );
      return;
    }
    seenFileBarcodesByClient.set(clientBcKey, row.rowNumber);

    if (isPrimary) {
      const primaryKey = `${group.clientId}:${group.skuCode}:${targetUomCode}`;
      if (seenPrimaryByProductUom.has(primaryKey)) {
        pushRowError(
          rowResult,
          'isPrimaryBarcode',
          'MULTIPLE_PRIMARY_BARCODES',
          `Multiple primary barcodes specified for SKU "${group.skuCode}" UOM "${targetUomCode}".`,
        );
        return;
      }
      seenPrimaryByProductUom.add(primaryKey);
    }

    if (!fileBarcodesAcrossClients.has(normBc)) {
      fileBarcodesAcrossClients.set(normBc, new Set());
    }
    fileBarcodesAcrossClients.get(normBc)!.add(group.clientCode);
    candidateBarcodes.add(normBc);

    group.barcodes.push({
      ...bcCandidate.data,
      resolvedUomCode: targetUomCode,
    });
  }
}

export async function executeAtomicProductImport(
  tx: SqlQueryable,
  repo: Wh03Repository,
  wh01Repo: Wh01Repository,
  plan: EvaluatedImportPlan,
  previewHash: string,
  actor: AuditActorContext,
): Promise<ProductImportCommitResult> {
  const productIds: string[] = [];
  let productsCreated = 0;
  let productsUpdated = 0;
  let productsUnchanged = 0;
  let uomsCreated = 0;
  let barcodesCreated = 0;
  const clientIds = new Set<string>();

  for (const group of plan.groups) {
    clientIds.add(group.clientId);

    if (group.action === 'unchanged') {
      productsUnchanged += 1;
      if (group.existingProduct) {
        productIds.push(group.existingProduct.id);
      }
      continue;
    }

    if (group.action === 'update' && group.existingProduct) {
      const existing = group.existingProduct;
      if (group.fieldChanges.length > 0 && group.updatePayload) {
        await repo.updateProduct(tx, existing.id, group.updatePayload);
      }
      productsUpdated += 1;
      productIds.push(existing.id);

      for (const uom of group.newUoms) {
        await repo.insertProductUom(tx, {
          productId: existing.id,
          uomCode: uom.uomCode,
          baseQuantityMultiplier: uom.baseQuantityMultiplier,
          weightKg: uom.weightKg ?? null,
          lengthCm: uom.lengthCm ?? null,
          widthCm: uom.widthCm ?? null,
          heightCm: uom.heightCm ?? null,
          isBase: false,
        });
        uomsCreated += 1;
      }

      for (const bc of group.newBarcodes) {
        if (bc.replaceExistingPrimary) {
          await repo.clearPrimaryBarcodeForUom(tx, existing.id, bc.resolvedUomCode);
        }
        await repo.insertProductBarcode(tx, {
          productId: existing.id,
          clientId: existing.clientId,
          uomCode: bc.resolvedUomCode,
          barcodeValue: bc.barcodeValue,
          barcodeType: bc.barcodeType,
          isPrimary: bc.isPrimary,
        });
        barcodesCreated += 1;
      }
      continue;
    }

    const created = await repo.insertProduct(tx, {
      clientId: group.product.clientId,
      skuCode: group.product.skuCode,
      clientSku: group.product.clientSku ?? null,
      name: group.product.name,
      description: group.product.description ?? null,
      category: group.product.category ?? null,
      baseUom: group.product.baseUom,
      status: group.product.status,
      environmentType: group.product.environmentType,
      hazardClass: group.product.hazardClass,
      pickingRule: group.product.pickingRule,
      trackBatch: group.product.trackBatch,
      trackSerial: group.product.trackSerial,
      trackExpiry: group.product.trackExpiry,
      shelfLifeDays: group.product.shelfLifeDays ?? null,
      minRemainingShelfLifeDays: group.product.minRemainingShelfLifeDays ?? null,
      weightKg: group.product.weightKg ?? null,
      lengthCm: group.product.lengthCm ?? null,
      widthCm: group.product.widthCm ?? null,
      heightCm: group.product.heightCm ?? null,
    });
    productsCreated += 1;
    productIds.push(created.id);

    await repo.insertProductUom(tx, {
      productId: created.id,
      uomCode: created.baseUom,
      baseQuantityMultiplier: 1,
      weightKg: created.weightKg,
      lengthCm: created.lengthCm,
      widthCm: created.widthCm,
      heightCm: created.heightCm,
      isBase: true,
    });
    uomsCreated += 1;

    for (const uom of group.uoms) {
      await repo.insertProductUom(tx, {
        productId: created.id,
        uomCode: uom.uomCode,
        baseQuantityMultiplier: uom.baseQuantityMultiplier,
        weightKg: uom.weightKg ?? null,
        lengthCm: uom.lengthCm ?? null,
        widthCm: uom.widthCm ?? null,
        heightCm: uom.heightCm ?? null,
        isBase: false,
      });
      uomsCreated += 1;
    }

    for (const bc of group.barcodes) {
      await repo.insertProductBarcode(tx, {
        productId: created.id,
        clientId: created.clientId,
        uomCode: bc.resolvedUomCode,
        barcodeValue: bc.barcodeValue,
        barcodeType: bc.barcodeType,
        isPrimary: bc.isPrimary,
      });
      barcodesCreated += 1;
    }
  }

  await wh01Repo.insertAuditLog(tx, {
    entityType: 'product',
    entityId: productIds[0]!,
    warehouseId: null,
    action: 'bulk_import',
    actorId: actor.actorId,
    actorRole: actor.actorRole,
    sourceSystem: 'web_api',
    requestId: actor.requestId,
    previousValue: null,
    newValue: {
      importRef: previewHash,
      mode: plan.preview.mode ?? 'create_only',
      clientIds: [...clientIds],
      productsCreated,
      productsUpdated,
      productsUnchanged,
      uomsCreated,
      barcodesCreated,
      totalRows: plan.preview.totalRows,
    },
    reason: null,
  });

  return {
    importRef: previewHash,
    mode: plan.preview.mode ?? 'create_only',
    productsCreated,
    productsUpdated,
    productsUnchanged,
    uomsCreated,
    barcodesCreated,
    warningCount: plan.preview.warningCount,
    productIds,
  };
}
