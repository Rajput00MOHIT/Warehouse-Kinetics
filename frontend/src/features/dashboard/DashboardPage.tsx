import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { StatusBadge } from '@ops/ui';
import { useAuth } from '../../app/AuthContext.js';
import { AppShell, OPERATIONAL_NAV_GROUPS } from '../../layouts/AppShell.js';

export function DashboardPage() {
  const { user, hasAnyRole } = useAuth();

  const visibleGroups = OPERATIONAL_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => hasAnyRole(item.allowedRoles)),
  })).filter((group) => group.items.length > 0);

  return (
    <AppShell
      title="Operations Dashboard"
      subtitle="Select an authorized warehouse module to manage daily operations."
      workspaceContext="Operations Hub"
      breadcrumbs={[{ label: 'Operations Dashboard' }]}
    >
      <div className="dashboard-sections">
        {visibleGroups.map((group) => (
          <section key={group.id} aria-labelledby={`dash-group-${group.id}`}>
            <div className="dashboard-group-header">
              <h2 id={`dash-group-${group.id}`} className="dashboard-group-title">
                {group.label}
              </h2>
              <span className="dashboard-group-count">
                {group.items.length} module{group.items.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="dashboard-grid">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <Link key={item.to} to={item.to} className="dashboard-card">
                    <div className="dashboard-card-top">
                      <span className="dashboard-card-icon" aria-hidden="true">
                        <Icon size={18} />
                      </span>
                      <StatusBadge tone="neutral" withDot={false}>
                        {item.moduleCode}
                      </StatusBadge>
                    </div>
                    <div className="dashboard-card-title">{item.label}</div>
                    <p className="dashboard-card-desc">{item.description}</p>
                    <div className="dashboard-card-footer">
                      <span>Open workspace</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}

        {visibleGroups.length === 0 && user ? (
          <p style={{ color: 'var(--color-text-secondary)', fontSize: 'var(--text-sm)' }}>
            No operational modules are assigned to your current role.
          </p>
        ) : null}
      </div>
    </AppShell>
  );
}
