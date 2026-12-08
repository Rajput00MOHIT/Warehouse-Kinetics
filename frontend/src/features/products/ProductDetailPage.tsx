import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  MoreHorizontal,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import {
  CreateProductBarcodeSchema,
  CreateProductMediaSchema,
  CreateProductUomSchema,
  UpdateProductSchema,
  WH03_STATUS_ROLES,
  WH03_WRITE_ROLES,
  type AuditLog,
  type BarcodeType,
  type EnvironmentType,
  type HazardClass,
  type PickingRule,
  type ProductBarcode,
  type ProductDetail,
  type ProductMedia,
  type ProductMediaType,
  type ProductStatus,
  type ProductUom,
  type ProductUomCode,
} from '@ops/contracts';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmationDialog,
  DataTable,
  Drawer,
  DropdownMenu,
  ErrorState,
  FormField,
  IconButton,
  Input,
  LoadingState,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
  useToast,
  type ColumnDef,
  type StatusTone,
} from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell } from '../../layouts/AppShell.js';
import { ApiClientError } from '../../services/apiClient.js';
import {
  addProductBarcode,
  addProductMedia,
  addProductUom,
  changeProductStatus,
  deleteProductBarcode,
  deleteProductMedia,
  deleteProductUom,
  generateInternalBarcode,
  getBarcodeLabel,
  getProductDetail,
  listProductAuditLogs,
  reorderProductMedia,
  setPrimaryProductImage,
  updateProduct,
  updateProductBarcode,
} from '../../services/wh03Client.js';
import { ProductIntelligenceTabs } from './ProductIntelligenceTabs.js';

const STATUS_TONE: Record<ProductStatus, StatusTone> = {
  draft: 'neutral',
  active: 'success',
  discontinued: 'danger',
};

export function ProductDetailPage() {
  const { productId = '' } = useParams();
  const { pushToast } = useToast();
  const { hasAnyRole } = useAuth();
  const canWrite = hasAnyRole(WH03_WRITE_ROLES);
  const canChangeStatus = hasAnyRole(WH03_STATUS_ROLES);

  const [product, setProduct] = useState<ProductDetail | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit Product Drawer
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editClientSku, setEditClientSku] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editEnv, setEditEnv] = useState<EnvironmentType>('ambient');
  const [editHazard, setEditHazard] = useState<HazardClass>('non_hazardous');
  const [editPicking, setEditPicking] = useState<PickingRule>('FIFO');
  const [editTrackBatch, setEditTrackBatch] = useState(false);
  const [editTrackSerial, setEditTrackSerial] = useState(false);
  const [editTrackExpiry, setEditTrackExpiry] = useState(false);
  const [editShelfLife, setEditShelfLife] = useState('');
  const [editMinShelf, setEditMinShelf] = useState('');
  const [editWeight, setEditWeight] = useState('');
  const [editLen, setEditLen] = useState('');
  const [editWid, setEditWid] = useState('');
  const [editHei, setEditHei] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Add UOM Drawer
  const [uomOpen, setUomOpen] = useState(false);
  const [uomCode, setUomCode] = useState<'inner_pack' | 'carton' | 'pallet'>('carton');
  const [uomMultiplier, setUomMultiplier] = useState('');
  const [uomWeight, setUomWeight] = useState('');
  const [uomLen, setUomLen] = useState('');
  const [uomWid, setUomWid] = useState('');
  const [uomHei, setUomHei] = useState('');
  const [uomError, setUomError] = useState<string | null>(null);
  const [uomSubmitting, setUomSubmitting] = useState(false);
  const [deleteUomTarget, setDeleteUomTarget] = useState<ProductUom | null>(null);

  // Add Barcode Drawer
  const [bcOpen, setBcOpen] = useState(false);
  const [imgLoadError, setImgLoadError] = useState(false);
  const [generatedSvg, setGeneratedSvg] = useState<{ value: string; svg: string; type?: string; uom?: string } | null>(null);
  const [internalLabelUom, setInternalLabelUom] = useState<string>('');
  const [generatingBc, setGeneratingBc] = useState(false);
  const [bcUom, setBcUom] = useState<ProductUomCode>('unit');
  const [bcValue, setBcValue] = useState('');
  const [bcType, setBcType] = useState<BarcodeType>('EAN13');
  const [bcPrimary, setBcPrimary] = useState(false);
  const [bcError, setBcError] = useState<string | null>(null);
  const [bcSubmitting, setBcSubmitting] = useState(false);
  const [deleteBcTarget, setDeleteBcTarget] = useState<ProductBarcode | null>(null);

  // Status Transition Drawer
  const [statusTarget, setStatusTarget] = useState<ProductStatus | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSubmitting, setStatusSubmitting] = useState(false);

  // Media Drawer & Targets
  const [mediaDrawerOpen, setMediaDrawerOpen] = useState(false);
  const [mediaType, setMediaType] = useState<ProductMediaType>('image');
  const [mediaUploadMode, setMediaUploadMode] = useState<'file' | 'url'>('file');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaFileName, setMediaFileName] = useState('');
  const [mediaMimeType, setMediaMimeType] = useState('image/png');
  const [mediaFileSizeBytes, setMediaFileSizeBytes] = useState<number | null>(null);
  const [mediaCaption, setMediaCaption] = useState('');
  const [mediaIsPrimary, setMediaIsPrimary] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaSubmitting, setMediaSubmitting] = useState(false);
  const [previewMedia, setPreviewMedia] = useState<ProductMedia | null>(null);
  const [deleteMediaTarget, setDeleteMediaTarget] = useState<ProductMedia | null>(null);

  const loadAll = useCallback(async () => {
    if (!productId) return;
    setLoading(true);
    setError(null);
    try {
      const [detail, audits] = await Promise.all([
        getProductDetail(productId),
        listProductAuditLogs(productId, 1, 25),
      ]);
      setProduct(detail);
      setAuditLogs(audits.items);
      setBcUom(detail.baseUom);
    } catch (err: unknown) {
      setError(
        err instanceof ApiClientError || err instanceof Error
          ? err.message
          : 'Failed to load product details.',
      );
    } finally {
      setLoading(false);
    }
  }, [productId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openEditDrawer = () => {
    if (!product) return;
    setEditName(product.name);
    setEditClientSku(product.clientSku ?? '');
    setEditCategory(product.category ?? '');
    setEditDesc(product.description ?? '');
    setEditEnv(product.environmentType);
    setEditHazard(product.hazardClass);
    setEditPicking(product.pickingRule);
    setEditTrackBatch(product.trackBatch);
    setEditTrackSerial(product.trackSerial);
    setEditTrackExpiry(product.trackExpiry);
    setEditShelfLife(product.shelfLifeDays != null ? String(product.shelfLifeDays) : '');
    setEditMinShelf(
      product.minRemainingShelfLifeDays != null ? String(product.minRemainingShelfLifeDays) : '',
    );
    setEditWeight(product.weightKg != null ? String(product.weightKg) : '');
    setEditLen(product.lengthCm != null ? String(product.lengthCm) : '');
    setEditWid(product.widthCm != null ? String(product.widthCm) : '');
    setEditHei(product.heightCm != null ? String(product.heightCm) : '');
    setEditError(null);
    setEditOpen(true);
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setEditError(null);

    const parsed = UpdateProductSchema.safeParse({
      name: editName,
      clientSku: editClientSku.trim() ? editClientSku.trim() : null,
      category: editCategory.trim() ? editCategory.trim() : null,
      description: editDesc.trim() ? editDesc.trim() : null,
      environmentType: editEnv,
      hazardClass: editHazard,
      pickingRule: editPicking,
      trackBatch: editTrackBatch,
      trackSerial: editTrackSerial,
      trackExpiry: editTrackExpiry,
      shelfLifeDays: editShelfLife.trim() ? Number(editShelfLife) : null,
      minRemainingShelfLifeDays: editMinShelf.trim() ? Number(editMinShelf) : null,
      weightKg: editWeight.trim() ? Number(editWeight) : null,
      lengthCm: editLen.trim() ? Number(editLen) : null,
      widthCm: editWid.trim() ? Number(editWid) : null,
      heightCm: editHei.trim() ? Number(editHei) : null,
    });
    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? 'Invalid product fields.');
      return;
    }

    setEditSubmitting(true);
    try {
      await updateProduct(product.id, parsed.data);
      pushToast({
        tone: 'success',
        title: 'Product updated',
        description: `${product.skuCode} master data saved.`,
      });
      setEditOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setEditError(err instanceof Error ? err.message : 'Unable to update product.');
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleAddUom = async (e: FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setUomError(null);

    const parsed = CreateProductUomSchema.safeParse({
      uomCode,
      baseQuantityMultiplier: Number(uomMultiplier),
      weightKg: uomWeight.trim() ? Number(uomWeight) : null,
      lengthCm: uomLen.trim() ? Number(uomLen) : null,
      widthCm: uomWid.trim() ? Number(uomWid) : null,
      heightCm: uomHei.trim() ? Number(uomHei) : null,
    });
    if (!parsed.success) {
      setUomError(parsed.error.issues[0]?.message ?? 'Invalid UOM configuration.');
      return;
    }

    setUomSubmitting(true);
    try {
      await addProductUom(product.id, parsed.data);
      pushToast({
        tone: 'success',
        title: 'Packaging UOM added',
        description: `${uomCode} (${uomMultiplier} × ${product.baseUom}) added.`,
      });
      setUomOpen(false);
      setUomMultiplier('');
      setUomWeight('');
      setUomLen('');
      setUomWid('');
      setUomHei('');
      await loadAll();
    } catch (err: unknown) {
      setUomError(err instanceof Error ? err.message : 'Unable to add UOM.');
    } finally {
      setUomSubmitting(false);
    }
  };

  const handleDeleteUom = async () => {
    if (!product || !deleteUomTarget) return;
    try {
      await deleteProductUom(product.id, deleteUomTarget.id);
      pushToast({
        tone: 'success',
        title: 'UOM removed',
        description: `Removed packaging UOM ${deleteUomTarget.uomCode}.`,
      });
      setDeleteUomTarget(null);
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Cannot remove UOM',
        description: err instanceof Error ? err.message : 'Unable to delete UOM.',
      });
      setDeleteUomTarget(null);
    }
  };

  const handleAddBarcode = async (e: FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setBcError(null);

    const parsed = CreateProductBarcodeSchema.safeParse({
      uomCode: bcUom,
      barcodeValue: bcValue,
      barcodeType: bcType,
      isPrimary: bcPrimary,
    });
    if (!parsed.success) {
      setBcError(parsed.error.issues[0]?.message ?? 'Invalid barcode.');
      return;
    }

    setBcSubmitting(true);
    try {
      await addProductBarcode(product.id, parsed.data);
      pushToast({
        tone: 'success',
        title: 'Barcode added',
        description: `${bcValue} linked to ${bcUom}.`,
      });
      setBcOpen(false);
      setBcValue('');
      setBcPrimary(false);
      await loadAll();
    } catch (err: unknown) {
      setBcError(err instanceof Error ? err.message : 'Unable to add barcode.');
    } finally {
      setBcSubmitting(false);
    }
  };

  const handleSetPrimaryBarcode = async (bc: ProductBarcode) => {
    if (!product) return;
    try {
      await updateProductBarcode(product.id, bc.id, { isPrimary: true });
      pushToast({
        tone: 'success',
        title: 'Primary barcode updated',
        description: `${bc.barcodeValue} is now primary for ${bc.uomCode}.`,
      });
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Failed to update barcode',
        description: err instanceof Error ? err.message : 'Unable to update barcode.',
      });
    }
  };

  const handleDeleteBarcode = async () => {
    if (!product || !deleteBcTarget) return;
    try {
      await deleteProductBarcode(product.id, deleteBcTarget.id);
      pushToast({
        tone: 'success',
        title: 'Barcode removed',
        description: `Removed barcode ${deleteBcTarget.barcodeValue}.`,
      });
      setDeleteBcTarget(null);
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Failed to remove barcode',
        description: err instanceof Error ? err.message : 'Unable to remove barcode.',
      });
      setDeleteBcTarget(null);
    }
  };

  const handleStatusSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!product || !statusTarget) return;
    if (statusReason.trim().length < 5) {
      setStatusError('Reason must be at least 5 characters.');
      return;
    }
    setStatusSubmitting(true);
    setStatusError(null);
    try {
      await changeProductStatus(product.id, {
        status: statusTarget,
        reason: statusReason.trim(),
      });
      pushToast({
        tone: 'success',
        title: 'Product status updated',
        description: `${product.skuCode} is now ${statusTarget}.`,
      });
      setStatusTarget(null);
      setStatusReason('');
      await loadAll();
    } catch (err: unknown) {
      setStatusError(err instanceof Error ? err.message : 'Unable to update product status.');
    } finally {
      setStatusSubmitting(false);
    }
  };

  const resetMediaForm = () => {
    setMediaType('image');
    setMediaUploadMode('file');
    setMediaUrl('');
    setMediaFileName('');
    setMediaMimeType('image/png');
    setMediaFileSizeBytes(null);
    setMediaCaption('');
    setMediaIsPrimary(false);
    setMediaError(null);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setMediaError('File size exceeds the 5MB limit.');
      return;
    }
    setMediaError(null);
    setMediaFileName(file.name);
    setMediaMimeType(
      file.type || (file.name.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    );
    setMediaFileSizeBytes(file.size);
    const isImg = file.type.startsWith('image/');
    setMediaType(isImg ? 'image' : 'document');
    if (!isImg) setMediaIsPrimary(false);

    const reader = new FileReader();
    reader.onload = () => {
      setMediaUrl(reader.result as string);
    };
    reader.onerror = () => {
      setMediaError('Failed to read file.');
    };
    reader.readAsDataURL(file);
  };

  const handleAddMediaSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!product) return;
    setMediaError(null);

    const parsed = CreateProductMediaSchema.safeParse({
      mediaType,
      url: mediaUrl.trim(),
      fileName: mediaFileName.trim(),
      mimeType: mediaMimeType.trim(),
      fileSizeBytes: mediaFileSizeBytes,
      caption: mediaCaption.trim() ? mediaCaption.trim() : null,
      isPrimary: mediaType === 'image' ? mediaIsPrimary : false,
    });

    if (!parsed.success) {
      setMediaError(parsed.error.issues[0]?.message ?? 'Invalid media asset.');
      return;
    }

    setMediaSubmitting(true);
    try {
      await addProductMedia(product.id, parsed.data);
      pushToast({
        tone: 'success',
        title: 'Media asset added',
        description: `${mediaFileName} attached to ${product.skuCode}.`,
      });
      setMediaDrawerOpen(false);
      resetMediaForm();
      await loadAll();
    } catch (err: unknown) {
      setMediaError(err instanceof Error ? err.message : 'Unable to add media asset.');
    } finally {
      setMediaSubmitting(false);
    }
  };

  const handleSetPrimaryMedia = async (m: ProductMedia) => {
    if (!product) return;
    try {
      await setPrimaryProductImage(product.id, m.id);
      pushToast({
        tone: 'success',
        title: 'Primary image updated',
        description: `${m.fileName} is now the primary image.`,
      });
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Failed to set primary image',
        description: err instanceof Error ? err.message : 'Unable to set primary image.',
      });
    }
  };

  const handleDeleteMedia = async () => {
    if (!product || !deleteMediaTarget) return;
    try {
      await deleteProductMedia(product.id, deleteMediaTarget.id);
      pushToast({
        tone: 'success',
        title: 'Media removed',
        description: `Removed ${deleteMediaTarget.fileName}.`,
      });
      setDeleteMediaTarget(null);
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Failed to remove media',
        description: err instanceof Error ? err.message : 'Unable to remove media.',
      });
      setDeleteMediaTarget(null);
    }
  };

  const handleMoveMedia = async (mediaId: string, direction: 'up' | 'down') => {
    if (!product || !product.media) return;
    const mediaList = [...product.media];
    const index = mediaList.findIndex((m) => m.id === mediaId);
    if (index < 0) return;
    if (direction === 'up' && index === 0) return;
    if (direction === 'down' && index === mediaList.length - 1) return;

    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const currentItem = mediaList[index];
    const targetItem = mediaList[targetIndex];
    if (!currentItem || !targetItem) return;
    mediaList[index] = targetItem;
    mediaList[targetIndex] = currentItem;

    const mediaIds = mediaList.map((m) => m.id);
    try {
      await reorderProductMedia(product.id, { mediaIds });
      pushToast({
        tone: 'success',
        title: 'Media reordered',
        description: 'Updated display order.',
      });
      await loadAll();
    } catch (err: unknown) {
      pushToast({
        tone: 'danger',
        title: 'Failed to reorder media',
        description: err instanceof Error ? err.message : 'Unable to reorder media.',
      });
    }
  };

  if (loading) {
    return (
      <AppShell
        title="Product Details"
        breadcrumbs={[
          { label: 'Operations' },
          { label: 'Products & SKUs', href: '/products' },
          { label: 'Loading...' },
        ]}
        workspaceContext="Product & Master Data"
      >
        <LoadingState message="Loading product details..." />
      </AppShell>
    );
  }

  if (error || !product) {
    return (
      <AppShell
        title="Product Details"
        breadcrumbs={[
          { label: 'Operations' },
          { label: 'Products & SKUs', href: '/products' },
          { label: 'Error' },
        ]}
        workspaceContext="Product & Master Data"
      >
        <ErrorState
          title="Unable to load product"
          description={error ?? 'Product not found.'}
          onAction={() => void loadAll()}
        />
      </AppShell>
    );
  }

  const uomColumns: ColumnDef<ProductUom>[] = [
    { key: 'uomCode', header: 'UOM Code', render: (r) => <strong>{r.uomCode}</strong> },
    {
      key: 'multiplier',
      header: `Conversion (${product.baseUom})`,
      numeric: true,
      render: (r) => `${r.baseQuantityMultiplier} ${product.baseUom}`,
    },
    {
      key: 'base',
      header: 'Role',
      render: (r) =>
        r.isBase ? (
          <StatusBadge tone="info" withDot={false}>
            Base UOM
          </StatusBadge>
        ) : (
          'Packaging'
        ),
    },
    {
      key: 'weight',
      header: 'Weight (kg)',
      numeric: true,
      render: (r) => (r.weightKg != null ? r.weightKg : '—'),
    },
    {
      key: 'dims',
      header: 'Dimensions (L×W×H cm)',
      render: (r) =>
        r.lengthCm != null ? `${r.lengthCm} × ${r.widthCm} × ${r.heightCm}` : '—',
    },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: '',
            render: (r: ProductUom) =>
              r.isBase ? null : (
                <Button variant="ghost" size="sm" onClick={() => setDeleteUomTarget(r)}>
                  Remove
                </Button>
              ),
          },
        ]
      : []),
  ];

  const handlePrintBarcodeLabel = async (barcode: ProductBarcode) => {
    try {
      const res = await getBarcodeLabel(product.id, barcode.id);
      setGeneratedSvg({
        value: barcode.barcodeValue,
        svg: res.svgMarkup,
        type: barcode.barcodeType,
        uom: barcode.uomCode,
      });
    } catch (e) {
      pushToast({
        tone: 'danger',
        title: 'Label render failed',
        description: e instanceof Error ? e.message : 'Unable to render barcode label.',
      });
    }
  };

  const barcodeColumns: ColumnDef<ProductBarcode>[] = [
    {
      key: 'value',
      header: 'Barcode Value',
      render: (r) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <code>{r.barcodeValue}</code>
          {r.validationStatus === 'needs_review' ? (
            <StatusBadge tone="warning" withDot={false}>
              Needs Review
            </StatusBadge>
          ) : null}
        </div>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (r) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span>{r.barcodeType}</span>
          {r.dataSource ? (
            <StatusBadge tone="neutral" withDot={false}>
              {r.dataSource === 'internal_generated' ? 'Warehouse Label' : r.dataSource}
            </StatusBadge>
          ) : null}
        </div>
      ),
    },
    { key: 'uom', header: 'UOM Level', render: (r) => r.uomCode },
    {
      key: 'primary',
      header: 'Primary',
      render: (r) =>
        r.isPrimary ? (
          <StatusBadge tone="success" withDot={false}>
            Primary
          </StatusBadge>
        ) : (
          'Alternate'
        ),
    },
    {
      key: 'actions',
      header: '',
      render: (r: ProductBarcode) => (
        <DropdownMenu
          trigger={
            <IconButton label={`Actions for ${r.barcodeValue}`} size="sm">
              <MoreHorizontal size={16} />
            </IconButton>
          }
          items={[
            {
              id: 'print-label',
              label: 'Print Label',
              onSelect: () => void handlePrintBarcodeLabel(r),
            },
            ...(canWrite
              ? [
                  {
                    id: 'set-primary',
                    label: 'Set as Primary',
                    disabled: r.isPrimary,
                    onSelect: () => void handleSetPrimaryBarcode(r),
                  },
                  {
                    id: 'remove',
                    label: 'Remove Barcode',
                    destructive: true,
                    onSelect: () => setDeleteBcTarget(r),
                  },
                ]
              : []),
          ]}
        />
      ),
    },
  ];

  const auditColumns: ColumnDef<AuditLog>[] = [
    { key: 'time', header: 'Timestamp', render: (r) => new Date(r.createdAt).toLocaleString() },
    { key: 'action', header: 'Action', render: (r) => <code>{r.action}</code> },
    { key: 'actor', header: 'Actor', render: (r) => `${r.actorId} (${r.actorRole})` },
    { key: 'reason', header: 'Reason', render: (r) => r.reason ?? '—' },
  ];

  const mediaList = product.media ?? [];
  const imageMedia = mediaList.filter((m) => m.mediaType === 'image');
  const documentMedia = mediaList.filter((m) => m.mediaType === 'document');

  const documentColumns: ColumnDef<ProductMedia>[] = [
    {
      key: 'name',
      header: 'Document Name',
      render: (r) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <FileText size={18} style={{ color: 'var(--color-primary)' }} />
          <div>
            <strong>{r.fileName}</strong>
            {r.caption ? (
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)' }}>
                {r.caption}
              </div>
            ) : null}
          </div>
        </div>
      ),
    },
    { key: 'mime', header: 'MIME Type', render: (r) => <code>{r.mimeType}</code> },
    {
      key: 'size',
      header: 'Size',
      numeric: true,
      render: (r) =>
        r.fileSizeBytes != null
          ? r.fileSizeBytes > 1024 * 1024
            ? `${(r.fileSizeBytes / (1024 * 1024)).toFixed(2)} MB`
            : `${(r.fileSizeBytes / 1024).toFixed(1)} KB`
          : '—',
    },
    { key: 'date', header: 'Uploaded', render: (r) => new Date(r.createdAt).toLocaleDateString() },
    {
      key: 'actions',
      header: '',
      render: (r: ProductMedia) => (
        <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end' }}>
          <a
            href={r.url}
            target="_blank"
            rel="noopener noreferrer"
            download={r.fileName}
            style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}
          >
            <Button variant="ghost" size="sm" leftIcon={<ExternalLink size={14} />}>
              Open
            </Button>
          </a>
          {canWrite ? (
            <IconButton
              label="Delete document"
              size="sm"
              variant="ghost"
              onClick={() => setDeleteMediaTarget(r)}
            >
              <Trash2 size={16} />
            </IconButton>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <AppShell
      title={`${product.skuCode} — ${product.name}`}
      subtitle={`Client: ${product.clientCode ?? product.clientId} · Base UOM: ${product.baseUom} · Picking: ${product.pickingRule}`}
      breadcrumbs={[
        { label: 'Operations' },
        { label: 'Products & SKUs', href: '/products' },
        { label: product.skuCode },
      ]}
      workspaceContext="Product & Master Data"
      headerActions={
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
          <StatusBadge tone={STATUS_TONE[product.status]}>{product.status}</StatusBadge>
          {canWrite ? (
            <Button variant="secondary" size="sm" onClick={openEditDrawer}>
              Edit Product
            </Button>
          ) : null}
          {canChangeStatus && product.status !== 'active' ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setStatusReason('');
                setStatusError(null);
                setStatusTarget('active');
              }}
            >
              {product.status === 'discontinued' ? 'Reactivate' : 'Activate'}
            </Button>
          ) : null}
          {canChangeStatus && product.status === 'active' ? (
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setStatusReason('');
                setStatusError(null);
                setStatusTarget('discontinued');
              }}
            >
              Discontinue
            </Button>
          ) : null}
        </div>
      }
    >
      <Tabs
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          { id: 'overview', label: 'Overview & Rules' },
          { id: 'intelligence', label: 'Handling & Storage' },
          { id: 'packaging-hierarchy', label: 'Packaging Hierarchy' },
          { id: 'quality', label: 'Data Quality' },
          { id: 'media', label: `Media & Documents (${product.media?.length ?? 0})` },
          { id: 'uoms', label: `Packaging & UOMs (${product.uoms.length})` },
          { id: 'barcodes', label: `Barcodes (${product.barcodes.length})` },
          { id: 'audit', label: `Audit History (${auditLogs.length})` },
        ]}
      />

      {activeTab === 'overview' ? (
        <div style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div className="grid-2">
            <Card>
              <CardHeader title="Identity & Storage Profile" />
              <CardBody>
                <dl style={{ display: 'grid', gridTemplateColumns: '140px 1fr', gap: '8px 12px', margin: 0, fontSize: 'var(--text-sm)' }}>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Client</dt>
                  <dd style={{ margin: 0 }}>{product.clientCode} — {product.clientName}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>SKU Code</dt>
                  <dd style={{ margin: 0 }}><strong>{product.skuCode}</strong></dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Client ERP SKU</dt>
                  <dd style={{ margin: 0 }}>{product.clientSku ?? '—'}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Category</dt>
                  <dd style={{ margin: 0 }}>{product.category ?? '—'}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Environment</dt>
                  <dd style={{ margin: 0 }}>{product.environmentType}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Hazard Class</dt>
                  <dd style={{ margin: 0 }}>{product.hazardClass}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Description</dt>
                  <dd style={{ margin: 0 }}>{product.description ?? '—'}</dd>
                </dl>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Tracking & Dimensions" />
              <CardBody>
                <dl style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: '8px 12px', margin: 0, fontSize: 'var(--text-sm)' }}>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Base UOM</dt>
                  <dd style={{ margin: 0 }}>{product.baseUom}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Picking Rule</dt>
                  <dd style={{ margin: 0 }}>{product.pickingRule}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Batch Tracked</dt>
                  <dd style={{ margin: 0 }}>{product.trackBatch ? 'Yes' : 'No'}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Serial Tracked</dt>
                  <dd style={{ margin: 0 }}>{product.trackSerial ? 'Yes' : 'No'}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Expiry Tracked</dt>
                  <dd style={{ margin: 0 }}>{product.trackExpiry ? 'Yes' : 'No'}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Shelf Life</dt>
                  <dd style={{ margin: 0 }}>
                    {product.shelfLifeDays != null ? `${product.shelfLifeDays} days` : '—'}
                    {product.minRemainingShelfLifeDays != null
                      ? ` (Min inbound: ${product.minRemainingShelfLifeDays} days)`
                      : ''}
                  </dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Weight</dt>
                  <dd style={{ margin: 0 }}>{product.weightKg != null ? `${product.weightKg} kg` : '—'}</dd>
                  <dt style={{ color: 'var(--color-text-secondary)' }}>Dimensions (L×W×H)</dt>
                  <dd style={{ margin: 0 }}>
                    {product.lengthCm != null
                      ? `${product.lengthCm} × ${product.widthCm} × ${product.heightCm} cm`
                      : '—'}
                  </dd>
                  {product.discontinuationReason ? (
                    <>
                      <dt style={{ color: 'var(--color-text-secondary)' }}>Discontinued Reason</dt>
                      <dd style={{ margin: 0 }}>{product.discontinuationReason}</dd>
                    </>
                  ) : null}
                </dl>
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader title="Product Visual & Primary Image" />
            <CardBody>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-6)', flexWrap: 'wrap' }}>
                <div
                  style={{
                    width: 140,
                    height: 140,
                    borderRadius: 8,
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    flexShrink: 0,
                  }}
                >
                  {product.primaryImageUrl && !imgLoadError ? (
                    <img
                      src={product.primaryImageUrl}
                      alt={product.name}
                      onError={() => setImgLoadError(true)}
                      style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                    />
                  ) : (
                    <div style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}>
                      <ImageIcon size={32} style={{ margin: '0 auto 4px' }} />
                      <div style={{ fontSize: '11px' }}>No Primary Image</div>
                    </div>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  <div>
                    <h4 style={{ margin: '0 0 4px 0', fontSize: 'var(--text-md)', fontWeight: 600 }}>
                      {product.primaryImageUrl ? 'Primary Product Image Configured' : 'No Primary Visual Set'}
                    </h4>
                    <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                      {product.primaryImageUrl
                        ? 'This image is featured on warehouse pick slips, scan terminals, and catalog cards.'
                        : 'Upload product imagery or documents to enhance operator accuracy during receiving and picking.'}
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-1)' }}>
                    <Button variant="secondary" size="sm" onClick={() => setActiveTab('media')}>
                      View Media Assets ({product.media?.length ?? 0})
                    </Button>
                    {canWrite ? (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<Plus size={14} />}
                        onClick={() => {
                          resetMediaForm();
                          setMediaDrawerOpen(true);
                        }}
                      >
                        Add Media Asset
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {activeTab === 'media' ? (
        <div style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 'var(--text-lg)', fontWeight: 600 }}>Media & Document Assets</h3>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                Product imagery, spec sheets, compliance documentation, and handling instructions.
              </p>
            </div>
            {canWrite ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus size={14} />}
                onClick={() => {
                  resetMediaForm();
                  setMediaDrawerOpen(true);
                }}
              >
                Add Media Asset
              </Button>
            ) : null}
          </div>

          {/* Images Section */}
          <Card>
            <CardHeader
              title={`Product Imagery (${imageMedia.length})`}
              description="Sequence determines gallery order. Primary image is featured on pick lists, scan devices, and catalog cards."
            />
            <CardBody>
              {imageMedia.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 'var(--space-6)', color: 'var(--color-text-secondary)' }}>
                  <ImageIcon size={40} style={{ opacity: 0.4, margin: '0 auto var(--space-2)' }} />
                  <p style={{ margin: 0 }}>No product images uploaded yet.</p>
                  {canWrite ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      style={{ marginTop: 'var(--space-3)' }}
                      onClick={() => {
                        resetMediaForm();
                        setMediaType('image');
                        setMediaDrawerOpen(true);
                      }}
                    >
                      Upload First Image
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                    gap: 'var(--space-4)',
                  }}
                >
                  {imageMedia.map((m, idx) => (
                    <div
                      key={m.id}
                      style={{
                        border: m.isPrimary
                          ? '2px solid var(--color-primary)'
                          : '1px solid var(--color-border)',
                        borderRadius: 8,
                        overflow: 'hidden',
                        display: 'flex',
                        flexDirection: 'column',
                        backgroundColor: 'var(--color-surface)',
                        position: 'relative',
                        boxShadow: m.isPrimary ? '0 0 0 1px var(--color-primary)' : 'none',
                      }}
                    >
                      {/* Thumbnail Container */}
                      <div
                        style={{
                          height: 160,
                          backgroundColor: 'var(--color-surface-subtle)',
                          position: 'relative',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                        onClick={() => setPreviewMedia(m)}
                      >
                        <img
                          src={m.url}
                          alt={m.caption || m.fileName}
                          style={{
                            maxWidth: '100%',
                            maxHeight: '100%',
                            objectFit: 'contain',
                          }}
                        />
                        {m.isPrimary ? (
                          <div
                            style={{
                              position: 'absolute',
                              top: 8,
                              left: 8,
                            }}
                          >
                            <StatusBadge tone="success" withDot={false}>
                              Primary Image
                            </StatusBadge>
                          </div>
                        ) : null}
                        <div
                          style={{
                            position: 'absolute',
                            bottom: 8,
                            right: 8,
                            backgroundColor: 'rgba(0,0,0,0.6)',
                            color: '#fff',
                            borderRadius: 4,
                            padding: '2px 6px',
                            fontSize: '11px',
                          }}
                        >
                          #{idx + 1}
                        </div>
                      </div>

                      {/* Content Details */}
                      <div style={{ padding: 'var(--space-3)', flex: 1, display: 'flex', flexDirection: 'column' }}>
                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: 'var(--text-sm)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title={m.fileName}
                        >
                          {m.fileName}
                        </div>
                        {m.caption ? (
                          <div
                            style={{
                              fontSize: 'var(--text-xs)',
                              color: 'var(--color-text-secondary)',
                              marginTop: 2,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                            title={m.caption}
                          >
                            {m.caption}
                          </div>
                        ) : null}
                        <div
                          style={{
                            fontSize: '11px',
                            color: 'var(--color-text-muted)',
                            marginTop: 4,
                          }}
                        >
                          {m.mimeType} {m.fileSizeBytes ? `· ${(m.fileSizeBytes / 1024).toFixed(0)} KB` : ''}
                        </div>

                        {/* Card Actions */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginTop: 'auto',
                            paddingTop: 'var(--space-2)',
                            borderTop: '1px solid var(--color-border)',
                          }}
                        >
                          <div style={{ display: 'flex', gap: 4 }}>
                            <IconButton
                              label="Preview full size"
                              size="sm"
                              variant="ghost"
                              onClick={() => setPreviewMedia(m)}
                            >
                              <Eye size={15} />
                            </IconButton>
                            {canWrite && !m.isPrimary ? (
                              <IconButton
                                label="Set as Primary"
                                size="sm"
                                variant="ghost"
                                onClick={() => void handleSetPrimaryMedia(m)}
                              >
                                <Star size={15} />
                              </IconButton>
                            ) : null}
                          </div>

                          {canWrite ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                              <IconButton
                                label="Move Up"
                                size="sm"
                                variant="ghost"
                                disabled={idx === 0}
                                onClick={() => void handleMoveMedia(m.id, 'up')}
                              >
                                <ArrowUp size={14} />
                              </IconButton>
                              <IconButton
                                label="Move Down"
                                size="sm"
                                variant="ghost"
                                disabled={idx === imageMedia.length - 1}
                                onClick={() => void handleMoveMedia(m.id, 'down')}
                              >
                                <ArrowDown size={14} />
                              </IconButton>
                              <IconButton
                                label="Delete"
                                size="sm"
                                variant="ghost"
                                onClick={() => setDeleteMediaTarget(m)}
                              >
                                <Trash2 size={15} />
                              </IconButton>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>

          {/* Documents Section */}
          <Card>
            <CardHeader
              title={`Specification & Compliance Documents (${documentMedia.length})`}
              description="PDFs, safety data sheets (SDS), technical manuals, and handling guides."
            />
            <CardBody>
              <DataTable
                columns={documentColumns}
                rows={documentMedia}
                getRowKey={(r) => r.id}
                emptyTitle="No documents attached"
                emptyDescription="Add SDS, specification sheets, or handling guides."
              />
            </CardBody>
          </Card>
        </div>
      ) : null}

      {activeTab === 'uoms' ? (
        <div style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {canWrite ? (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button variant="primary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setUomOpen(true)}>
                Add Packaging UOM
              </Button>
            </div>
          ) : null}
          <DataTable
            columns={uomColumns}
            rows={product.uoms}
            getRowKey={(r) => r.id}
            emptyTitle="No packaging UOMs"
            emptyDescription="Add carton, inner pack, or pallet conversions."
          />
        </div>
      ) : null}

      {activeTab === 'barcodes' ? (
        <div style={{ marginTop: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {canWrite ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                Internal warehouse labels are warehouse-owned identifiers (Code 128), not manufacturer GTINs.
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
                <Select
                  aria-label="Internal Label UOM"
                  value={internalLabelUom || product.baseUom}
                  onChange={(e) => setInternalLabelUom(e.target.value)}
                  options={product.uoms.map((u) => ({
                    value: u.uomCode,
                    label: `${u.uomCode} (${u.baseQuantityMultiplier}×)`,
                  }))}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  loading={generatingBc}
                  onClick={async () => {
                    const targetUom = (internalLabelUom || product.baseUom) as ProductUom['uomCode'];
                    setGeneratingBc(true);
                    try {
                      const res = await generateInternalBarcode(product.id, {
                        uomCode: targetUom,
                        isPrimary: product.barcodes.filter((b) => b.uomCode === targetUom).length === 0,
                        forceRegenerate: false,
                        labelFormat: 'svg',
                      });
                      setGeneratedSvg({
                        value: res.barcode.barcodeValue,
                        svg: res.svgMarkup,
                        type: res.barcode.barcodeType,
                        uom: res.barcode.uomCode,
                      });
                      pushToast({
                        tone: 'success',
                        title: res.reusedExisting
                          ? 'Existing internal warehouse label loaded'
                          : 'Internal warehouse label generated',
                        description: res.barcode.barcodeValue,
                      });
                      await loadAll();
                    } catch (e) {
                      pushToast({
                        tone: 'danger',
                        title: 'Generation failed',
                        description: e instanceof Error ? e.message : 'Unable to generate internal warehouse label.',
                      });
                    } finally {
                      setGeneratingBc(false);
                    }
                  }}
                >
                  Generate Internal Warehouse Label
                </Button>
                <Button variant="primary" size="sm" leftIcon={<Plus size={14} />} onClick={() => setBcOpen(true)}>
                  Add Barcode
                </Button>
              </div>
            </div>
          ) : null}
          {generatedSvg ? (
            <Alert
              tone="info"
              title={`Printable Label: ${generatedSvg.value}${generatedSvg.type ? ` (${generatedSvg.type} · ${generatedSvg.uom ?? product.baseUom})` : ''}`}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap', marginTop: '6px' }}>
                <div
                  style={{ background: '#fff', padding: '8px', border: '1px solid var(--color-border)', borderRadius: '4px' }}
                  dangerouslySetInnerHTML={{ __html: generatedSvg.svg }}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    const blob = new Blob([generatedSvg.svg], { type: 'image/svg+xml' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `${generatedSvg.value}.svg`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  Download SVG Label
                </Button>
              </div>
            </Alert>
          ) : null}
          <DataTable
            columns={barcodeColumns}
            rows={product.barcodes}
            getRowKey={(r) => r.id}
            emptyTitle="No barcodes registered"
            emptyDescription="Add primary or alternate barcodes for dock receiving and picking scans."
          />
        </div>
      ) : null}

      {activeTab === 'intelligence' || activeTab === 'packaging-hierarchy' || activeTab === 'quality' ? (
        <ProductIntelligenceTabs
          productId={product.id}
          canWrite={canWrite}
          activeTab={activeTab}
        />
      ) : null}

      {activeTab === 'audit' ? (
        <div style={{ marginTop: 'var(--space-4)' }}>
          <DataTable
            columns={auditColumns}
            rows={auditLogs}
            getRowKey={(r) => r.id}
            emptyTitle="No audit history"
            emptyDescription="Changes to this product will appear here."
          />
        </div>
      ) : null}

      {/* Edit Product Drawer */}
      <Drawer open={editOpen} title={`Edit ${product.skuCode}`} onClose={() => setEditOpen(false)}>
        <form onSubmit={(e) => void handleEditSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {editError ? <Alert tone="danger" title="Update failed">{editError}</Alert> : null}
          <FormField id="ep-name" label="Product Name" required>
            <Input id="ep-name" required value={editName} onChange={(e) => setEditName(e.target.value)} />
          </FormField>
          <div className="grid-2">
            <FormField id="ep-csku" label="Client ERP SKU">
              <Input id="ep-csku" value={editClientSku} onChange={(e) => setEditClientSku(e.target.value)} />
            </FormField>
            <FormField id="ep-cat" label="Category">
              <Input id="ep-cat" value={editCategory} onChange={(e) => setEditCategory(e.target.value)} />
            </FormField>
          </div>
          <FormField id="ep-desc" label="Description">
            <Textarea id="ep-desc" value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
          </FormField>
          <div className="grid-2">
            <FormField id="ep-env" label="Environment Type" required>
              <Select
                id="ep-env"
                value={editEnv}
                onChange={(e) => setEditEnv(e.target.value as EnvironmentType)}
                options={[
                  { value: 'ambient', label: 'Ambient' },
                  { value: 'chilled', label: 'Chilled' },
                  { value: 'frozen', label: 'Frozen' },
                  { value: 'climate_controlled', label: 'Climate Controlled' },
                ]}
              />
            </FormField>
            <FormField id="ep-haz" label="Hazard Class" required>
              <Select
                id="ep-haz"
                value={editHazard}
                onChange={(e) => setEditHazard(e.target.value as HazardClass)}
                options={[
                  { value: 'non_hazardous', label: 'Non-Hazardous' },
                  { value: 'fragile', label: 'Fragile' },
                  { value: 'flammable', label: 'Flammable' },
                  { value: 'corrosive', label: 'Corrosive' },
                  { value: 'high_value', label: 'High Value' },
                ]}
              />
            </FormField>
          </div>
          <FormField id="ep-pick" label="Picking Rule" required>
            <Select
              id="ep-pick"
              value={editPicking}
              onChange={(e) => {
                const next = e.target.value as PickingRule;
                setEditPicking(next);
                if (next === 'FEFO') setEditTrackExpiry(true);
              }}
              options={[
                { value: 'FIFO', label: 'FIFO' },
                { value: 'FEFO', label: 'FEFO' },
                { value: 'LIFO', label: 'LIFO' },
              ]}
            />
          </FormField>
          <div className="ops-field">
            <span className="ops-label">Tracking Flags</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
              <Checkbox label="Batch" checked={editTrackBatch} onChange={(e) => setEditTrackBatch(e.target.checked)} />
              <Checkbox label="Serial" checked={editTrackSerial} disabled={product.baseUom !== 'unit'} onChange={(e) => setEditTrackSerial(e.target.checked)} />
              <Checkbox
                label="Expiry"
                checked={editTrackExpiry}
                onChange={(e) => {
                  setEditTrackExpiry(e.target.checked);
                  if (!e.target.checked && editPicking === 'FEFO') setEditPicking('FIFO');
                }}
              />
            </div>
          </div>
          {editTrackExpiry ? (
            <div className="grid-2">
              <FormField id="ep-sl" label="Shelf Life (Days)">
                <Input id="ep-sl" type="number" min={1} value={editShelfLife} onChange={(e) => setEditShelfLife(e.target.value)} />
              </FormField>
              <FormField id="ep-msl" label="Min Remaining Shelf Life">
                <Input id="ep-msl" type="number" min={0} value={editMinShelf} onChange={(e) => setEditMinShelf(e.target.value)} />
              </FormField>
            </div>
          ) : null}
          <div className="grid-2">
            <FormField id="ep-wt" label="Weight (kg)">
              <Input id="ep-wt" type="number" step="0.0001" value={editWeight} onChange={(e) => setEditWeight(e.target.value)} />
            </FormField>
            <FormField id="ep-len" label="Length (cm)">
              <Input id="ep-len" type="number" step="0.01" value={editLen} onChange={(e) => setEditLen(e.target.value)} />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField id="ep-wid" label="Width (cm)">
              <Input id="ep-wid" type="number" step="0.01" value={editWid} onChange={(e) => setEditWid(e.target.value)} />
            </FormField>
            <FormField id="ep-hei" label="Height (cm)">
              <Input id="ep-hei" type="number" step="0.01" value={editHei} onChange={(e) => setEditHei(e.target.value)} />
            </FormField>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={editSubmitting}>Save Changes</Button>
          </div>
        </form>
      </Drawer>

      {/* Add UOM Drawer */}
      <Drawer open={uomOpen} title="Add Packaging UOM" onClose={() => setUomOpen(false)}>
        <form onSubmit={(e) => void handleAddUom(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {uomError ? <Alert tone="danger" title="Invalid UOM">{uomError}</Alert> : null}
          <FormField id="uom-code" label="Packaging Level" required>
            <Select
              id="uom-code"
              value={uomCode}
              onChange={(e) => setUomCode(e.target.value as 'inner_pack' | 'carton' | 'pallet')}
              options={[
                { value: 'inner_pack', label: 'Inner Pack' },
                { value: 'carton', label: 'Carton' },
                { value: 'pallet', label: 'Pallet' },
              ]}
            />
          </FormField>
          <FormField id="uom-mult" label={`Quantity per Package (${product.baseUom})`} required>
            <Input
              id="uom-mult"
              type="number"
              step={product.trackSerial ? '1' : '0.0001'}
              required
              value={uomMultiplier}
              onChange={(e) => setUomMultiplier(e.target.value)}
            />
          </FormField>
          <div className="grid-2">
            <FormField id="uom-wt" label="Package Weight (kg)">
              <Input id="uom-wt" type="number" step="0.0001" value={uomWeight} onChange={(e) => setUomWeight(e.target.value)} />
            </FormField>
            <FormField id="uom-len" label="Length (cm)">
              <Input id="uom-len" type="number" step="0.01" value={uomLen} onChange={(e) => setUomLen(e.target.value)} />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField id="uom-wid" label="Width (cm)">
              <Input id="uom-wid" type="number" step="0.01" value={uomWid} onChange={(e) => setUomWid(e.target.value)} />
            </FormField>
            <FormField id="uom-hei" label="Height (cm)">
              <Input id="uom-hei" type="number" step="0.01" value={uomHei} onChange={(e) => setUomHei(e.target.value)} />
            </FormField>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setUomOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={uomSubmitting}>Add UOM</Button>
          </div>
        </form>
      </Drawer>

      {/* Add Barcode Drawer */}
      <Drawer open={bcOpen} title="Add Barcode" onClose={() => setBcOpen(false)}>
        <form onSubmit={(e) => void handleAddBarcode(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {bcError ? <Alert tone="danger" title="Barcode error">{bcError}</Alert> : null}
          <FormField id="bc-val" label="Barcode Value" required>
            <Input id="bc-val" required value={bcValue} onChange={(e) => setBcValue(e.target.value)} />
          </FormField>
          <div className="grid-2">
            <FormField id="bc-type" label="Barcode Type" required>
              <Select
                id="bc-type"
                value={bcType}
                onChange={(e) => setBcType(e.target.value as BarcodeType)}
                options={[
                  { value: 'EAN13', label: 'EAN13' },
                  { value: 'UPC', label: 'UPC' },
                  { value: 'GTIN14', label: 'GTIN14' },
                  { value: 'CODE128', label: 'CODE128' },
                  { value: 'INTERNAL', label: 'INTERNAL' },
                ]}
              />
            </FormField>
            <FormField id="bc-uom" label="UOM Level" required>
              <Select
                id="bc-uom"
                value={bcUom}
                onChange={(e) => setBcUom(e.target.value as ProductUomCode)}
                options={product.uoms.map((u) => ({ value: u.uomCode, label: u.uomCode }))}
              />
            </FormField>
          </div>
          <Checkbox label="Set as primary barcode for this UOM" checked={bcPrimary} onChange={(e) => setBcPrimary(e.target.checked)} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setBcOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" loading={bcSubmitting}>Add Barcode</Button>
          </div>
        </form>
      </Drawer>

      {/* Status Transition Drawer */}
      <Drawer
        open={Boolean(statusTarget)}
        title={statusTarget === 'discontinued' ? `Discontinue ${product.skuCode}` : `Activate ${product.skuCode}`}
        onClose={() => setStatusTarget(null)}
      >
        <form onSubmit={(e) => void handleStatusSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {statusError ? <Alert tone="danger" title="Status update failed">{statusError}</Alert> : null}
          <FormField id="pd-reason" label="Reason" required helperText="Minimum 5 characters.">
            <Textarea id="pd-reason" required value={statusReason} onChange={(e) => setStatusReason(e.target.value)} />
          </FormField>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
            <Button variant="secondary" onClick={() => setStatusTarget(null)}>Cancel</Button>
            <Button type="submit" variant={statusTarget === 'discontinued' ? 'danger' : 'primary'} loading={statusSubmitting}>
              Confirm Transition
            </Button>
          </div>
        </form>
      </Drawer>

      <ConfirmationDialog
        open={Boolean(deleteUomTarget)}
        title="Remove Packaging UOM"
        description={`Remove packaging UOM "${deleteUomTarget?.uomCode ?? ''}" from ${product.skuCode}?`}
        confirmLabel="Remove"
        destructive
        onConfirm={() => void handleDeleteUom()}
        onCancel={() => setDeleteUomTarget(null)}
      />

      <ConfirmationDialog
        open={Boolean(deleteBcTarget)}
        title="Remove Barcode"
        description={`Remove barcode "${deleteBcTarget?.barcodeValue ?? ''}" from ${product.skuCode}?`}
        confirmLabel="Remove"
        destructive
        onConfirm={() => void handleDeleteBarcode()}
        onCancel={() => setDeleteBcTarget(null)}
      />

      {/* Add Media Drawer */}
      <Drawer
        open={mediaDrawerOpen}
        title="Add Media Asset"
        onClose={() => {
          setMediaDrawerOpen(false);
          resetMediaForm();
        }}
      >
        <form
          onSubmit={(e) => void handleAddMediaSubmit(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}
        >
          {mediaError ? <Alert tone="danger" title="Media upload error">{mediaError}</Alert> : null}

          <div className="ops-field">
            <span className="ops-label">Input Mode</span>
            <div style={{ display: 'flex', gap: 'var(--space-4)', marginTop: 4 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 'var(--text-sm)' }}>
                <input
                  type="radio"
                  name="media-mode"
                  checked={mediaUploadMode === 'file'}
                  onChange={() => setMediaUploadMode('file')}
                />
                Upload File (Image/PDF up to 5MB)
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 'var(--text-sm)' }}>
                <input
                  type="radio"
                  name="media-mode"
                  checked={mediaUploadMode === 'url'}
                  onChange={() => setMediaUploadMode('url')}
                />
                Direct URL / CDN Link
              </label>
            </div>
          </div>

          {mediaUploadMode === 'file' ? (
            <FormField id="media-file-input" label="Select File" required helperText="Supported: JPEG, PNG, WebP, SVG, GIF, PDF. Max 5MB.">
              <input
                id="media-file-input"
                type="file"
                accept="image/*,.pdf,application/pdf"
                onChange={handleFileSelect}
                style={{
                  display: 'block',
                  width: '100%',
                  padding: '8px',
                  border: '1px solid var(--color-border)',
                  borderRadius: 4,
                  fontSize: 'var(--text-sm)',
                }}
              />
            </FormField>
          ) : (
            <FormField id="media-url" label="Asset URL" required helperText="Full HTTPS or CDN link to asset">
              <Input
                id="media-url"
                required
                value={mediaUrl}
                placeholder="https://cdn.example.com/products/sku-123.jpg"
                onChange={(e) => setMediaUrl(e.target.value)}
              />
            </FormField>
          )}

          <div className="grid-2">
            <FormField id="media-type" label="Media Type" required>
              <Select
                id="media-type"
                value={mediaType}
                onChange={(e) => {
                  const val = e.target.value as ProductMediaType;
                  setMediaType(val);
                  if (val !== 'image') setMediaIsPrimary(false);
                }}
                options={[
                  { value: 'image', label: 'Image' },
                  { value: 'document', label: 'Document' },
                ]}
              />
            </FormField>
            <FormField id="media-name" label="File Name" required>
              <Input
                id="media-name"
                required
                value={mediaFileName}
                placeholder="product-front.png"
                onChange={(e) => setMediaFileName(e.target.value)}
              />
            </FormField>
          </div>

          <div className="grid-2">
            <FormField id="media-mime" label="MIME Type" required>
              <Input
                id="media-mime"
                required
                value={mediaMimeType}
                placeholder="image/png"
                onChange={(e) => setMediaMimeType(e.target.value)}
              />
            </FormField>
            <FormField id="media-size" label="Size (Bytes, optional)">
              <Input
                id="media-size"
                type="number"
                value={mediaFileSizeBytes != null ? String(mediaFileSizeBytes) : ''}
                placeholder="102400"
                onChange={(e) => setMediaFileSizeBytes(e.target.value ? Number(e.target.value) : null)}
              />
            </FormField>
          </div>

          <FormField id="media-caption" label="Caption / Description" helperText="Brief label or accessibility description">
            <Input
              id="media-caption"
              value={mediaCaption}
              placeholder="Front packaging view"
              onChange={(e) => setMediaCaption(e.target.value)}
            />
          </FormField>

          {mediaType === 'image' ? (
            <Checkbox
              label="Set as Primary Image for this product"
              checked={mediaIsPrimary}
              onChange={(e) => setMediaIsPrimary(e.target.checked)}
            />
          ) : null}

          {mediaUrl && mediaType === 'image' ? (
            <div style={{ marginTop: 'var(--space-2)', textAlign: 'center' }}>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', display: 'block', marginBottom: 4 }}>
                Preview:
              </span>
              <img
                src={mediaUrl}
                alt="Preview"
                style={{ maxHeight: 140, maxWidth: '100%', objectFit: 'contain', borderRadius: 4, border: '1px solid var(--color-border)' }}
              />
            </div>
          ) : null}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)', marginTop: 'var(--space-2)' }}>
            <Button
              variant="secondary"
              onClick={() => {
                setMediaDrawerOpen(false);
                resetMediaForm();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={mediaSubmitting} disabled={!mediaUrl || !mediaFileName}>
              Save Asset
            </Button>
          </div>
        </form>
      </Drawer>

      {/* Media Preview Drawer */}
      <Drawer
        open={Boolean(previewMedia)}
        title={previewMedia?.fileName ?? 'Media Preview'}
        onClose={() => setPreviewMedia(null)}
      >
        {previewMedia ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            {previewMedia.mediaType === 'image' ? (
              <div
                style={{
                  backgroundColor: '#f8fafc',
                  borderRadius: 8,
                  padding: 'var(--space-4)',
                  display: 'flex',
                  justifyContent: 'center',
                  alignItems: 'center',
                  maxHeight: 400,
                  overflow: 'hidden',
                }}
              >
                <img
                  src={previewMedia.url}
                  alt={previewMedia.caption || previewMedia.fileName}
                  style={{
                    maxWidth: '100%',
                    maxHeight: 380,
                    objectFit: 'contain',
                    borderRadius: 4,
                  }}
                />
              </div>
            ) : null}

            <dl style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '8px 12px', margin: 0, fontSize: 'var(--text-sm)' }}>
              <dt style={{ color: 'var(--color-text-secondary)' }}>File Name</dt>
              <dd style={{ margin: 0 }}><strong>{previewMedia.fileName}</strong></dd>
              <dt style={{ color: 'var(--color-text-secondary)' }}>Type</dt>
              <dd style={{ margin: 0 }}>{previewMedia.mediaType} ({previewMedia.mimeType})</dd>
              <dt style={{ color: 'var(--color-text-secondary)' }}>Size</dt>
              <dd style={{ margin: 0 }}>
                {previewMedia.fileSizeBytes != null ? `${(previewMedia.fileSizeBytes / 1024).toFixed(1)} KB` : '—'}
              </dd>
              <dt style={{ color: 'var(--color-text-secondary)' }}>Primary</dt>
              <dd style={{ margin: 0 }}>{previewMedia.isPrimary ? 'Yes' : 'No'}</dd>
              <dt style={{ color: 'var(--color-text-secondary)' }}>Caption</dt>
              <dd style={{ margin: 0 }}>{previewMedia.caption || '—'}</dd>
              <dt style={{ color: 'var(--color-text-secondary)' }}>Uploaded</dt>
              <dd style={{ margin: 0 }}>{new Date(previewMedia.createdAt).toLocaleString()}</dd>
            </dl>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-2)' }}>
              <a
                href={previewMedia.url}
                target="_blank"
                rel="noopener noreferrer"
                download={previewMedia.fileName}
                style={{ textDecoration: 'none' }}
              >
                <Button variant="secondary" size="sm" leftIcon={<ExternalLink size={14} />}>
                  Open Full / Download
                </Button>
              </a>
              <Button variant="primary" size="sm" onClick={() => setPreviewMedia(null)}>
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Delete Media Confirmation Dialog */}
      <ConfirmationDialog
        open={Boolean(deleteMediaTarget)}
        title="Remove Media Asset"
        description={`Remove media "${deleteMediaTarget?.fileName ?? ''}" from ${product.skuCode}?`}
        confirmLabel="Remove"
        destructive
        onConfirm={() => void handleDeleteMedia()}
        onCancel={() => setDeleteMediaTarget(null)}
      />
    </AppShell>
  );
}
