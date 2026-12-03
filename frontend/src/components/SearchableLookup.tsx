import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Select } from '@ops/ui';

export interface LookupOption {
  value: string;
  label: string;
}

export interface LookupPageResult {
  items: LookupOption[];
  page: number;
  totalPages: number;
  totalItems: number;
}

export interface SearchableLookupProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  fetchPage: (params: {
    page: number;
    pageSize: number;
    search: string;
  }) => Promise<LookupPageResult>;
  resolveById?: (id: string) => Promise<LookupOption | null>;
  emptyOptionLabel?: string;
  searchPlaceholder?: string;
  pageSize?: number;
  required?: boolean;
  disabled?: boolean;
}

/**
 * Reusable server-driven searchable lookup control.
 * Preserves a standard <Select id={id}> for accessibility, form submission, and
 * test compatibility while querying paginated server results beyond page 1.
 */
export function SearchableLookup({
  id,
  ariaLabel,
  value,
  onChange,
  fetchPage,
  resolveById,
  emptyOptionLabel = 'Select...',
  searchPlaceholder = 'Search by code or name...',
  pageSize = 25,
  required = false,
  disabled = false,
}: SearchableLookupProps) {
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [items, setItems] = useState<LookupOption[]>([]);
  const [resolvedItem, setResolvedItem] = useState<LookupOption | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqSeqRef = useRef(0);

  // Debounce search input to prevent request storms while typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const loadPage = useCallback(
    async (targetPage: number, searchTerm: string, append: boolean) => {
      const seq = ++reqSeqRef.current;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await fetchPage({
          page: targetPage,
          pageSize,
          search: searchTerm,
        });
        if (seq !== reqSeqRef.current) return;
        setPage(res.page);
        setTotalPages(Math.max(1, res.totalPages));
        setTotalItems(res.totalItems);
        setItems((prev) => {
          if (!append) return res.items;
          const seen = new Set(prev.map((i) => i.value));
          const merged = [...prev];
          for (const item of res.items) {
            if (!seen.has(item.value)) {
              seen.add(item.value);
              merged.push(item);
            }
          }
          return merged;
        });
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        setError(err instanceof Error ? err.message : 'Unable to load options.');
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [fetchPage, pageSize],
  );

  useEffect(() => {
    void loadPage(1, debouncedSearch, false);
  }, [debouncedSearch, loadPage]);

  // Hydrate currently selected value if not present in the loaded page
  useEffect(() => {
    if (!value || !resolveById) {
      setResolvedItem(null);
      return;
    }
    if (items.some((i) => i.value === value)) {
      setResolvedItem(null);
      return;
    }
    let active = true;
    void resolveById(value)
      .then((found) => {
        if (active) setResolvedItem(found);
      })
      .catch(() => {
        if (active) setResolvedItem(null);
      });
    return () => {
      active = false;
    };
  }, [value, items, resolveById]);

  const options = useMemo(() => {
    const list: LookupOption[] = [{ value: '', label: emptyOptionLabel }];
    const seen = new Set<string>(['']);
    if (resolvedItem && !items.some((i) => i.value === resolvedItem.value)) {
      list.push(resolvedItem);
      seen.add(resolvedItem.value);
    }
    for (const item of items) {
      if (!seen.has(item.value)) {
        seen.add(item.value);
        list.push(item);
      }
    }
    return list;
  }, [emptyOptionLabel, items, resolvedItem]);

  const hasMore = page < totalPages;

  return (
    <div className="ops-searchable-lookup">
      <Input
        id={id ? `${id}-search` : undefined}
        type="search"
        value={searchInput}
        onChange={(e) => setSearchInput(e.target.value)}
        placeholder={searchPlaceholder}
        aria-label={ariaLabel ? `Search ${ariaLabel}` : 'Search options'}
        disabled={disabled}
      />
      <Select
        id={id}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        options={options}
        required={required}
        disabled={disabled}
      />
      <div className="ops-searchable-lookup__meta">
        <span>
          {error ? (
            <span style={{ color: 'var(--color-danger)' }}>{error}</span>
          ) : loading ? (
            'Searching...'
          ) : items.length === 0 ? (
            debouncedSearch ? (
              'No matches found'
            ) : (
              'No records available'
            )
          ) : (
            `Showing ${items.length} of ${totalItems}`
          )}
        </span>
        <span style={{ display: 'flex', gap: 'var(--space-2)' }}>
          {error ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => void loadPage(1, debouncedSearch, false)}
            >
              Retry
            </Button>
          ) : null}
          {!error && hasMore ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={loadingMore || disabled}
              onClick={() => void loadPage(page + 1, debouncedSearch, true)}
            >
              {loadingMore ? 'Loading...' : 'Load more'}
            </Button>
          ) : null}
        </span>
      </div>
    </div>
  );
}
