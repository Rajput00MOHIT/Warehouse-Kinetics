import { createHash } from 'node:crypto';
import {
  BarcodeTypeSchema,
  PRODUCT_IMPORT_MAX_ROWS,
  ProductUomCodeSchema,
  type BarcodeType,
  type BulkBarcodeCommitResult,
  type BulkBarcodeImportMode,
  type BulkBarcodePreviewResult,
  type BulkBarcodePreviewRow,
  type ProductImportIssue,
  type ProductUomCode,
} from '@ops/contracts';
import type { SqlQueryable } from '../../db/connection.js';
import type { RequestPrincipal } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { Wh01Repository } from '../wh01/wh01.repository.js';
import type { AuditActorContext } from '../wh01/wh01.service.js';
import { validateBarcodeFormat } from './wh03.barcode.utils.js';
import { parseCsvBoolean, parseCsvMatrix } from './wh03.csv.js';
import type { Wh03Repository } from './wh03.repository.js';

const ALLOWED_BARCODE_HEADERS = new Set([
  'clientCode',
  'skuCode',
  'uomCode',
  'barcodeValue',
  'barcodeType',
  'isPrimaryBarcode',
]);

export interface PlannedBarcodeAction {
  rowNumber: number;
  productId: string;
  clientId: string;
  clientCode: string;
  skuCode: string;
  uomCode: ProductUomCode;
  barcodeValue: string;
  barcodeType: BarcodeType;
  isPrimary: boolean;
  action: 'add' | 'promote_primary' | 'skip';
  existingBarcodeId?: string;
  clearExistingPrimary: boolean;
}

export interface EvaluatedBarcodeImportPlan {
  preview: BulkBarcodePreviewResult;
  actions: PlannedBarcodeAction[];
  hasPermissionError: boolean;
}

export function computeBulkBarcodePreviewHash(
  csvContent: string,
  clientId?: string,
  mode: BulkBarcodeImportMode = 'add_only',
  columnMapping?: Record<string, string>,
): string {
  const mappingPart = columnMapping
    ? JSON.stringify(Object.entries(columnMapping).sort(([a], [b]) => a.localeCompare(b)))
    : '';
  return createHash('sha256')
    .update(`barcode\n${mode}\n${clientId ?? ''}\n${mappingPart}\n${csvContent}`, 'utf8')
    .digest('hex');
}

function normalizeBarcode(value: string, barcodeType: BarcodeType): string {
  const trimmed = value.trim();
  if (barcodeType === 'CODE128' || barcodeType === 'INTERNAL') {
    return trimmed.toUpperCase();
  }
  return trimmed;
}

export async function evaluateBulkBarcodeImport(
  db: SqlQueryable,
  repo: Wh03Repository,
  params: {
    clientId?: string | undefined;
    mode?: BulkBarcodeImportMode | undefined;
    columnMapping?: Record<string, string> | undefined;
    csvContent: string;
  },
  principal: RequestPrincipal,
): Promise<EvaluatedBarcodeImportPlan> {
  const mode: BulkBarcodeImportMode = params.mode ?? 'add_only';
  if (!principal.hasGlobalWarehouseAccess && principal.warehouseIds.length === 0) {
    throw new AppError({
      statusCode: 403,
      code: 'PERMISSION_DENIED',
      message: 'You do not have warehouse-scoped access to import barcodes.',
    });
  }

  const previewHash = computeBulkBarcodePreviewHash(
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
    const accessible = await repo.isClientAccessible(db, params.clientId, principal);
    if (!accessible) {
      throw new AppError({
        statusCode: 403,
        code: 'PERMISSION_DENIED',
        message: 'You do not have warehouse-scoped access to this client.',
      });
    }
  }

  let matrix: string[][];
  try {
    matrix = parseCsvMatrix(params.csvContent);
  } catch (err) {
    const issue: ProductImportIssue = {
      rowNumber: 1,
      skuCode: null,
      field: null,
      code: 'CSV_SYNTAX_ERROR',
      message: err instanceof Error ? err.message : 'Malformed CSV syntax.',
    };
    return {
      preview: {
        previewHash,
        mode,
        eligibleForCommit: false,
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        warningCount: 0,
        rows: [],
        errors: [issue],
        warnings: [],
      },
      actions: [],
      hasPermissionError: false,
    };
  }

  if (matrix.length < 2) {
    const issue: ProductImportIssue = {
      rowNumber: 1,
      skuCode: null,
      field: null,
      code: 'CSV_HEADER_ERROR',
      message: 'CSV must include a header row and at least one data row.',
    };
    return {
      preview: {
        previewHash,
        mode,
        eligibleForCommit: false,
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        warningCount: 0,
        rows: [],
        errors: [issue],
        warnings: [],
      },
      actions: [],
      hasPermissionError: false,
    };
  }

  const rawHeaders = matrix[0]!.map((h) => h.trim());
  const resolvedHeaders: Array<string | null> = [];
  const seenTargets = new Set<string>();
  const headerErrors: string[] = [];

  for (const h of rawHeaders) {
    let target: string | null = h;
    if (params.columnMapping) {
      const mapped = params.columnMapping[h];
      if (mapped === '__IGNORE__' || mapped === undefined) {
        target = mapped === undefined && ALLOWED_BARCODE_HEADERS.has(h) ? h : null;
      } else {
        target = mapped.trim();
      }
    }
    if (!target) {
      resolvedHeaders.push(null);
      continue;
    }
    if (!ALLOWED_BARCODE_HEADERS.has(target)) {
      headerErrors.push(`Unsupported barcode CSV column: "${target}".`);
      resolvedHeaders.push(null);
      continue;
    }
    if (seenTargets.has(target)) {
      headerErrors.push(`Duplicate mapped barcode column: "${target}".`);
      resolvedHeaders.push(null);
      continue;
    }
    seenTargets.add(target);
    resolvedHeaders.push(target);
  }

  if (!seenTargets.has('skuCode')) headerErrors.push('Required column "skuCode" is missing.');
  if (!seenTargets.has('barcodeValue')) headerErrors.push('Required column "barcodeValue" is missing.');
  if (!explicitClient && !seenTargets.has('clientCode')) {
    headerErrors.push('Column "clientCode" is required when no target client is selected.');
  }
  const dataMatrix = matrix.slice(1);
  if (dataMatrix.length > PRODUCT_IMPORT_MAX_ROWS) {
    throw new AppError({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: `CSV exceeds maximum of ${PRODUCT_IMPORT_MAX_ROWS} rows.`,
    });
  }

  if (headerErrors.length > 0) {
    return {
      preview: {
        previewHash,
        mode,
        eligibleForCommit: false,
        totalRows: 0,
        validRows: 0,
        invalidRows: 0,
        warningCount: 0,
        rows: [],
        errors: headerErrors.map((msg) => ({
          rowNumber: 1,
          skuCode: null,
          field: null,
          code: 'CSV_HEADER_ERROR',
          message: msg,
        })),
        warnings: [],
      },
      actions: [],
      hasPermissionError: false,
    };
  }

  const parsedRows = dataMatrix.map((cells, idx) => {
    const values: Record<string, string> = {};
    for (let c = 0; c < rawHeaders.length; c += 1) {
      const target = resolvedHeaders[c];
      if (!target) continue;
      const val = (cells[c] ?? '').trim();
      if (val.length > 0) values[target] = val;
    }
    return { rowNumber: idx + 1, values };
  });

  const clientCodes = new Set<string>();
  const skuCodes = new Set<string>();
  const barcodeValues = new Set<string>();
  for (const r of parsedRows) {
    if (r.values.clientCode) clientCodes.add(r.values.clientCode.toUpperCase());
    if (r.values.skuCode) skuCodes.add(r.values.skuCode.toUpperCase());
    if (r.values.barcodeValue) {
      const btParsed = r.values.barcodeType
        ? BarcodeTypeSchema.safeParse(r.values.barcodeType.toUpperCase())
        : null;
      const bt = btParsed?.success ? btParsed.data : 'CODE128';
      barcodeValues.add(normalizeBarcode(r.values.barcodeValue, bt));
    }
  }

  const clientMap = await repo.getClientsByCodes(db, [...clientCodes]);
  const clientAccessCache = new Map<string, boolean>();
  if (explicitClient) clientAccessCache.set(explicitClient.id, true);
  const allClientIds = new Set<string>(explicitClient ? [explicitClient.id] : []);
  for (const c of clientMap.values()) {
    allClientIds.add(c.id);
    if (!clientAccessCache.has(c.id)) {
      clientAccessCache.set(c.id, await repo.isClientAccessible(db, c.id, principal));
    }
  }

  const existingProducts = await repo.getExistingProductsForImport(
    db,
    [...allClientIds],
    [...skuCodes],
  );
  const existingDbBarcodes = await repo.findExistingBarcodes(db, [...barcodeValues]);
  const dbBarcodeByClient = new Map<string, { skuCode: string }>();
  for (const eb of existingDbBarcodes) {
    dbBarcodeByClient.set(`${eb.clientId}:${eb.barcodeValue}`, { skuCode: eb.skuCode });
  }

  const rows: BulkBarcodePreviewRow[] = [];
  const allErrors: ProductImportIssue[] = [];
  const allWarnings: ProductImportIssue[] = [];
  const actions: PlannedBarcodeAction[] = [];
  const seenFileBarcodes = new Set<string>();
  const seenFilePrimaries = new Set<string>();
  let hasPermissionError = false;

  for (const r of parsedRows) {
    const v = r.values;
    const rawClientCode = v.clientCode?.toUpperCase() ?? explicitClient?.code ?? null;
    const rawSku = v.skuCode?.toUpperCase() ?? null;
    const rawBc = v.barcodeValue ?? null;
    const rowErrors: ProductImportIssue[] = [];
    const rowWarnings: ProductImportIssue[] = [];

    const addErr = (field: string | null, code: string, message: string) => {
      const iss: ProductImportIssue = {
        rowNumber: r.rowNumber,
        skuCode: rawSku,
        field,
        code,
        message,
      };
      rowErrors.push(iss);
      allErrors.push(iss);
    };

    let resolvedClient = explicitClient;
    if (v.clientCode) {
      const uc = v.clientCode.toUpperCase();
      if (explicitClient && uc !== explicitClient.code) {
        addErr('clientCode', 'CLIENT_MISMATCH', `Row clientCode "${uc}" does not match selected client "${explicitClient.code}".`);
      } else if (!explicitClient) {
        resolvedClient = clientMap.get(uc) ?? null;
        if (!resolvedClient) addErr('clientCode', 'CLIENT_NOT_FOUND', `Client "${uc}" does not exist.`);
      }
    } else if (!resolvedClient) {
      addErr('clientCode', 'REQUIRED_FIELD', 'clientCode is required.');
    }

    if (resolvedClient && !clientAccessCache.get(resolvedClient.id)) {
      hasPermissionError = true;
      addErr('clientCode', 'PERMISSION_DENIED', `No warehouse-scoped access to client "${resolvedClient.code}".`);
    }

    if (!rawSku) addErr('skuCode', 'REQUIRED_FIELD', 'skuCode is required.');
    if (!rawBc) addErr('barcodeValue', 'REQUIRED_FIELD', 'barcodeValue is required.');

    let bcType: BarcodeType = 'CODE128';
    if (v.barcodeType) {
      const parsedType = BarcodeTypeSchema.safeParse(v.barcodeType.toUpperCase());
      if (!parsedType.success) {
        addErr('barcodeType', 'INVALID_BARCODE_TYPE', `Unsupported barcodeType "${v.barcodeType}".`);
      } else {
        bcType = parsedType.data;
      }
    }

    const isPrimaryParsed = parseCsvBoolean(v.isPrimaryBarcode, false);
    if (isPrimaryParsed === null) {
      addErr('isPrimaryBarcode', 'INVALID_BOOLEAN', 'Invalid boolean for isPrimaryBarcode.');
    }
    const isPrimary = isPrimaryParsed ?? false;

    const product =
      resolvedClient && rawSku ? existingProducts.get(`${resolvedClient.id}:${rawSku}`) : undefined;
    if (resolvedClient && rawSku && !product) {
      addErr('skuCode', 'PRODUCT_NOT_FOUND', `SKU "${rawSku}" does not exist for client "${resolvedClient.code}".`);
    }

    let uomCode: ProductUomCode | null = product ? product.baseUom : null;
    if (v.uomCode) {
      const uomParsed = ProductUomCodeSchema.safeParse(v.uomCode.toLowerCase());
      if (!uomParsed.success) {
        addErr('uomCode', 'UNSUPPORTED_UOM', `Unsupported uomCode "${v.uomCode}".`);
      } else {
        uomCode = uomParsed.data;
      }
    }

    if (product && uomCode && !product.uoms.some((u) => u.uomCode === uomCode)) {
      addErr('uomCode', 'UOM_NOT_FOUND_ON_PRODUCT', `Product "${rawSku}" does not have UOM "${uomCode}" configured.`);
    }

    const normBc = rawBc ? normalizeBarcode(rawBc, bcType) : null;
    if (normBc) {
      const fmtErr = validateBarcodeFormat(normBc, bcType);
      if (fmtErr) {
        addErr('barcodeValue', 'INVALID_BARCODE_FORMAT', fmtErr);
      }
    }

    if (resolvedClient && normBc) {
      const fileKey = `${resolvedClient.id}:${normBc}`;
      if (seenFileBarcodes.has(fileKey)) {
        addErr('barcodeValue', 'DUPLICATE_BARCODE_IN_FILE', `Duplicate barcode "${normBc}" in CSV for client "${resolvedClient.code}".`);
      }
      seenFileBarcodes.add(fileKey);
    }

    if (product && uomCode && isPrimary) {
      const pKey = `${product.id}:${uomCode}`;
      if (seenFilePrimaries.has(pKey)) {
        addErr('isPrimaryBarcode', 'DUPLICATE_PRIMARY_IN_FILE', `Multiple primary barcodes specified for SKU "${rawSku}" UOM "${uomCode}".`);
      }
      seenFilePrimaries.add(pKey);
    }

    let action: BulkBarcodePreviewRow['action'] = 'error';
    if (rowErrors.length === 0 && resolvedClient && product && uomCode && normBc) {
      const onThisProduct = product.barcodes.find((b) => b.barcodeValue === normBc);
      const onOtherProduct = dbBarcodeByClient.get(`${resolvedClient.id}:${normBc}`);

      if (onOtherProduct && onOtherProduct.skuCode !== product.skuCode) {
        addErr('barcodeValue', 'EXISTING_BARCODE_CONFLICT', `Barcode "${normBc}" is already assigned to SKU "${onOtherProduct.skuCode}" for client "${resolvedClient.code}".`);
      } else if (onThisProduct) {
        if (onThisProduct.uomCode !== uomCode) {
          addErr('uomCode', 'BARCODE_UOM_MISMATCH', `Barcode "${normBc}" is already assigned to UOM "${onThisProduct.uomCode}" on SKU "${product.skuCode}".`);
        } else if (isPrimary && !onThisProduct.isPrimary && mode === 'upsert_primary') {
          action = 'promote_primary';
          actions.push({
            rowNumber: r.rowNumber,
            productId: product.id,
            clientId: resolvedClient.id,
            clientCode: resolvedClient.code,
            skuCode: product.skuCode,
            uomCode,
            barcodeValue: normBc,
            barcodeType: bcType,
            isPrimary: true,
            action: 'promote_primary',
            existingBarcodeId: onThisProduct.id,
            clearExistingPrimary: product.barcodes.some((b) => b.uomCode === uomCode && b.isPrimary),
          });
        } else {
          action = 'skip';
          actions.push({
            rowNumber: r.rowNumber,
            productId: product.id,
            clientId: resolvedClient.id,
            clientCode: resolvedClient.code,
            skuCode: product.skuCode,
            uomCode,
            barcodeValue: normBc,
            barcodeType: bcType,
            isPrimary,
            action: 'skip',
            clearExistingPrimary: false,
          });
        }
      } else {
        const hasExistingPrimary = product.barcodes.some((b) => b.uomCode === uomCode && b.isPrimary);
        if (isPrimary && hasExistingPrimary && mode === 'add_only') {
          addErr('isPrimaryBarcode', 'PRIMARY_BARCODE_EXISTS', `SKU "${product.skuCode}" already has a primary barcode for UOM "${uomCode}". Use upsert_primary mode to replace it.`);
        } else {
          action = 'add';
          actions.push({
            rowNumber: r.rowNumber,
            productId: product.id,
            clientId: resolvedClient.id,
            clientCode: resolvedClient.code,
            skuCode: product.skuCode,
            uomCode,
            barcodeValue: normBc,
            barcodeType: bcType,
            isPrimary,
            action: 'add',
            clearExistingPrimary: isPrimary && hasExistingPrimary,
          });
        }
      }
    }

    rows.push({
      rowNumber: r.rowNumber,
      clientCode: rawClientCode,
      skuCode: rawSku,
      uomCode,
      barcodeValue: normBc,
      barcodeType: bcType,
      isPrimary,
      status: rowErrors.length === 0 ? 'valid' : 'invalid',
      action: rowErrors.length === 0 ? action : 'error',
      errors: rowErrors,
      warnings: rowWarnings,
    });
  }

  const validRows = rows.filter((r) => r.status === 'valid').length;
  const eligibleForCommit = allErrors.length === 0 && rows.length > 0;

  return {
    preview: {
      previewHash,
      mode,
      eligibleForCommit,
      totalRows: rows.length,
      validRows,
      invalidRows: rows.length - validRows,
      warningCount: allWarnings.length,
      rows,
      errors: allErrors,
      warnings: allWarnings,
    },
    actions: eligibleForCommit ? actions : [],
    hasPermissionError,
  };
}

export async function executeAtomicBulkBarcodeImport(
  tx: SqlQueryable,
  repo: Wh03Repository,
  wh01Repo: Wh01Repository,
  plan: EvaluatedBarcodeImportPlan,
  previewHash: string,
  actor: AuditActorContext,
): Promise<BulkBarcodeCommitResult> {
  let barcodesCreated = 0;
  let primariesUpdated = 0;
  let skippedCount = 0;
  let firstProductId: string | null = null;

  for (const act of plan.actions) {
    if (!firstProductId) firstProductId = act.productId;
    if (act.action === 'skip') {
      skippedCount += 1;
      continue;
    }
    if (act.clearExistingPrimary) {
      await repo.clearPrimaryBarcodeForUom(tx, act.productId, act.uomCode);
    }
    if (act.action === 'promote_primary' && act.existingBarcodeId) {
      await repo.updateProductBarcode(tx, act.existingBarcodeId, {
        isPrimary: true,
        barcodeType: act.barcodeType,
      });
      primariesUpdated += 1;
    } else if (act.action === 'add') {
      await repo.insertProductBarcode(tx, {
        productId: act.productId,
        clientId: act.clientId,
        uomCode: act.uomCode,
        barcodeValue: act.barcodeValue,
        barcodeType: act.barcodeType,
        isPrimary: act.isPrimary,
      });
      barcodesCreated += 1;
    }
  }

  if (firstProductId) {
    await wh01Repo.insertAuditLog(tx, {
      entityType: 'product',
      entityId: firstProductId,
      warehouseId: null,
      action: 'bulk_barcode_import',
      actorId: actor.actorId,
      actorRole: actor.actorRole,
      sourceSystem: 'web_api',
      requestId: actor.requestId,
      previousValue: null,
      newValue: {
        importRef: previewHash,
        mode: plan.preview.mode,
        barcodesCreated,
        primariesUpdated,
        skippedCount,
      },
      reason: null,
    });
  }

  return {
    importRef: previewHash,
    mode: plan.preview.mode,
    barcodesCreated,
    primariesUpdated,
    skippedCount,
    warningCount: plan.preview.warningCount,
  };
}
