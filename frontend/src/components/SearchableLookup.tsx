import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import { Button } from '@ops/ui';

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
 * Unified single-input searchable combobox with floating server-paginated suggestions.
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
  const [open, setOpen] = useState(false);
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
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSearchInput('');
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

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

  useEffect(() => {
    if (!value) {
      setResolvedItem(null);
      return;
    }
    if (items.some((item) => item.value === value)) {
      setResolvedItem(null);
      return;
    }
    if (!resolveById) return;
    let active = true;
    resolveById(value)
      .then((opt) => {
        if (active && opt) setResolvedItem(opt);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [value, items, resolveById]);

  const options = useMemo(() => {
    const list: LookupOption[] = [];
    if (resolvedItem && !items.some((i) => i.value === resolvedItem.value)) {
      list.push(resolvedItem);
    }
    list.push(...items);
    return list;
  }, [items, resolvedItem]);

  const selectedLabel = useMemo(() => {
    if (!value) return '';
    return options.find((o) => o.value === value)?.label ?? resolvedItem?.label ?? '';
  }, [value, options, resolvedItem]);

  const hasMore = page < totalPages;
  const displayValue = open ? searchInput : selectedLabel;

  function handleSelect(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setSearchInput('');
  }

  return (
    <div ref={containerRef} className="wk-combobox">
      <div className="wk-combobox__control">
        <Search size={15} className="wk-combobox__lead-icon" aria-hidden="true" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label={ariaLabel}
          className="ops-input wk-combobox__input"
          value={displayValue}
          placeholder={selectedLabel || emptyOptionLabel || searchPlaceholder}
          required={required && !value}
          disabled={disabled}
          onFocus={() => {
            if (!disabled) setOpen(true);
          }}
          onChange={(e) => {
            setSearchInput(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              setSearchInput('');
            }
          }}
        />
        {value && !disabled ? (
          <button
            type="button"
            className="wk-combobox__clear"
            aria-label={`Clear ${ariaLabel ?? 'selection'}`}
            onClick={() => handleSelect('')}
          >
            <X size={14} />
          </button>
        ) : null}
        <button
          type="button"
          className="wk-combobox__toggle"
          aria-label={`Toggle ${ariaLabel ?? 'options'}`}
          disabled={disabled}
          onClick={() => {
            if (open) {
              setOpen(false);
              setSearchInput('');
            } else {
              setOpen(true);
            }
          }}
        >
          {loading ? <Loader2 size={14} className="ops-spin" /> : <ChevronDown size={15} />}
        </button>
      </div>

      {open && !disabled ? (
        <div className="wk-combobox__menu" role="listbox" aria-label={ariaLabel}>
          {!required ? (
            <button
              type="button"
              role="option"
              aria-selected={!value}
              className={`wk-combobox__option ${!value ? 'wk-combobox__option--selected' : ''}`}
              onClick={() => handleSelect('')}
            >
              <span>{emptyOptionLabel}</span>
              {!value ? <Check size={14} className="wk-combobox__check" /> : null}
            </button>
          ) : null}

          {error ? (
            <div className="wk-combobox__empty wk-combobox__empty--error">
              <span>{error}</span>
              <Button type="button" size="sm" variant="ghost" onClick={() => void loadPage(1, debouncedSearch, false)}>
                Retry
              </Button>
            </div>
          ) : options.length === 0 ? (
            <div className="wk-combobox__empty">
              {loading ? 'Searching...' : debouncedSearch ? 'No matches found' : 'No records available'}
            </div>
          ) : (
            options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`wk-combobox__option ${isSelected ? 'wk-combobox__option--selected' : ''}`}
                  onClick={() => handleSelect(opt.value)}
                >
                  <span className="wk-combobox__option-label">{opt.label}</span>
                  {isSelected ? <Check size={14} className="wk-combobox__check" /> : null}
                </button>
              );
            })
          )}

          <div className="wk-combobox__footer">
            <span>
              {options.length > 0 ? `Showing ${options.length} of ${totalItems}` : '0 results'}
            </span>
            {hasMore ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={loadingMore}
                onClick={() => void loadPage(page + 1, debouncedSearch, true)}
              >
                {loadingMore ? 'Loading...' : 'Load more'}
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
