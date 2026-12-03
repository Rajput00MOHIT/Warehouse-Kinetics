import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type {
  PaginationMeta,
  ReverseArrivalStatus,
  ReversePickupStatus,
  ReverseShipment,
} from '@ops/contracts';
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  FormField,
  Input,
  LoadingState,
  Pagination,
  Select,
  StatusBadge,
  useToast,
  type ColumnDef,
} from '@ops/ui';
import { ApiClientError } from '../../services/apiClient.js';
import {
  listReverseShipments,
  syncReverseShipmentTracking,
} from '../../services/reverseClient.js';

export interface ReverseShipmentsTabProps {
  warehouseId: string;
}

export function ReverseShipmentsTab({ warehouseId }: ReverseShipmentsTabProps) {
  const { pushToast } = useToast();
  const [items, setItems] = useState<ReverseShipment[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pickupFilter, setPickupFilter] = useState('');
  const [arrivalFilter, setArrivalFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listReverseShipments({
        page,
        pageSize: 20,
        ...(warehouseId ? { warehouseId } : {}),
        ...(pickupFilter ? { pickupStatus: pickupFilter as ReversePickupStatus } : {}),
        ...(arrivalFilter ? { arrivalStatus: arrivalFilter as ReverseArrivalStatus } : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      setItems(res.items);
      setPagination(res.pagination);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load reverse shipments',
      );
    } finally {
      setLoading(false);
    }
  }, [warehouseId, page, pickupFilter, arrivalFilter, search]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const handleSync = async (id: string) => {
    try {
      const updated = await syncReverseShipmentTracking(id);
      pushToast({
        tone: 'success',
        title: `Synced (${updated.pickupStatus.replace(/_/g, ' ')})`,
      });
      await loadList();
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: err instanceof ApiClientError ? err.message : 'Sync failed',
      });
    }
  };

  const columns: ColumnDef<ReverseShipment>[] = [
    {
      key: 'rma',
      header: 'RMA / Reverse Ref',
      render: (r) => (
        <div>
          <Link to={`/returns/${r.rmaId}`} className="font-medium text-blue-600 hover:underline">
            {r.rmaNumber ?? r.rmaId}
          </Link>
          <div className="text-xs text-slate-500">{r.reverseShipmentNumber}</div>
        </div>
      ),
    },
    {
      key: 'wh',
      header: 'Warehouse / Client',
      render: (r) => (
        <span className="text-xs">
          {r.warehouseCode ?? r.warehouseId} • {r.clientCode ?? r.clientId}
        </span>
      ),
    },
    {
      key: 'carrier',
      header: 'Carrier / AWB',
      render: (r) => (
        <div>
          <div className="font-mono text-xs">{r.awbTrackingNumber ?? '—'}</div>
          <div className="text-xs text-slate-500">
            {r.providerCode.toUpperCase()} • {r.serviceCode}
          </div>
        </div>
      ),
    },
    {
      key: 'pickup',
      header: 'Pickup & Transit',
      render: (r) => (
        <StatusBadge
          tone={
            r.pickupStatus === 'delivered_to_warehouse'
              ? 'success'
              : r.pickupStatus === 'pickup_failed' || r.pickupStatus === 'delivery_failed'
                ? 'danger'
                : 'info'
          }
        >
          {r.pickupStatus.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'arrival',
      header: 'Warehouse Arrival',
      render: (r) => (
        <StatusBadge
          tone={
            r.warehouseArrivalStatus === 'received'
              ? 'success'
              : r.warehouseArrivalStatus === 'carrier_delivered'
                ? 'warning'
                : 'neutral'
          }
        >
          {r.warehouseArrivalStatus.replace(/_/g, ' ')}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        r.bookingStatus !== 'cancelled' ? (
          <Button size="sm" variant="secondary" onClick={() => void handleSync(r.id)}>
            Sync
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="w-48">
          <FormField id="rev-tab-pickup" label="Pickup Status">
            <Select
              value={pickupFilter}
              onChange={(e) => {
                setPickupFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All' },
                { value: 'pickup_requested', label: 'Pickup Requested' },
                { value: 'pickup_scheduled', label: 'Pickup Scheduled' },
                { value: 'picked_up', label: 'Picked Up' },
                { value: 'in_transit', label: 'In Transit' },
                { value: 'delivered_to_warehouse', label: 'Delivered to Warehouse' },
                { value: 'pickup_failed', label: 'Pickup Failed' },
                { value: 'cancelled', label: 'Cancelled' },
              ]}
            />
          </FormField>
        </div>
        <div className="w-48">
          <FormField id="rev-tab-arrival" label="Arrival Status">
            <Select
              value={arrivalFilter}
              onChange={(e) => {
                setArrivalFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All' },
                { value: 'not_arrived', label: 'Not Arrived' },
                { value: 'carrier_delivered', label: 'Carrier Delivered' },
                { value: 'gate_checked_in', label: 'Gate Checked In' },
                { value: 'receiving_started', label: 'Receiving Started' },
                { value: 'received', label: 'Physically Received' },
              ]}
            />
          </FormField>
        </div>
        <div className="w-56">
          <FormField id="rev-tab-search" label="Search RMA / AWB">
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="RMA-, RSHP-, or AWB..."
            />
          </FormField>
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading reverse shipments..." />
      ) : error ? (
        <ErrorState
          title="Failed to load reverse shipments"
          description={error}
          actionLabel="Retry"
          onAction={() => void loadList()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No reverse shipments"
          description="Open an expected RMA to book a carrier reverse pickup."
        />
      ) : (
        <>
          <DataTable columns={columns} rows={items} getRowKey={(r) => r.id} />
          {pagination && (
            <Pagination
              page={pagination.page}
              totalPages={pagination.totalPages}
              totalItems={pagination.totalItems}
              onPageChange={setPage}
            />
          )}
        </>
      )}
    </div>
  );
}
