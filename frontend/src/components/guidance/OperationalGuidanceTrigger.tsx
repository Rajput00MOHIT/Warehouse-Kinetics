import { useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { IconButton } from '@ops/ui';
import { useOperationalGuidance } from '../../hooks/useOperationalGuidance.js';
import { OperationalGuidancePanel } from './OperationalGuidancePanel.js';

export function OperationalGuidanceTrigger() {
  const [open, setOpen] = useState(false);
  const { data, loading, error, refresh, acknowledgeOrientation } = useOperationalGuidance();
  const count = data?.unresolvedCount ?? 0;

  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <div data-guidance-trigger="true" style={{ position: 'relative', display: 'inline-flex' }}>
        <IconButton
          label="Operational Guidance"
          size="sm"
          aria-expanded={open}
          onClick={() => {
            setOpen((prev) => {
              const next = !prev;
              if (next) void refresh();
              return next;
            });
          }}
        >
          <Lightbulb size={15} />
        </IconButton>
        {count > 0 ? (
          <span
            aria-label={`${count} unresolved guidance items`}
            style={{
              position: 'absolute',
              top: -4,
              right: -4,
              minWidth: 16,
              height: 16,
              padding: '0 4px',
              borderRadius: 999,
              backgroundColor: 'var(--color-primary, #2563eb)',
              color: '#ffffff',
              fontSize: 10,
              fontWeight: 700,
              lineHeight: '16px',
              textAlign: 'center',
              pointerEvents: 'none',
            }}
          >
            {count > 99 ? '99+' : count}
          </span>
        ) : null}
      </div>

      <OperationalGuidancePanel
        open={open}
        onClose={() => setOpen(false)}
        data={data}
        loading={loading}
        error={error}
        onRefresh={refresh}
        onAcknowledgeOrientation={acknowledgeOrientation}
      />
    </div>
  );
}
