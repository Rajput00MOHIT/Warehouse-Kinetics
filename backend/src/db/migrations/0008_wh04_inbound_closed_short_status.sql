-- WH-04: Additive status update for distinct closed_short outcome
-- Target: PostgreSQL 16+

ALTER TABLE inbound_orders
  DROP CONSTRAINT IF EXISTS chk_inbound_orders_status;

ALTER TABLE inbound_orders
  ADD CONSTRAINT chk_inbound_orders_status CHECK (
    status IN (
      'draft',
      'expected',
      'arrived',
      'receiving',
      'partially_received',
      'closed_short',
      'completed',
      'cancelled'
    )
  );
