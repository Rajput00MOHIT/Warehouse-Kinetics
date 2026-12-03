-- WH-03 Product Media Management (WMS-MEDIA01)
-- Additive schema for product images, documents, primary image selection, and display ordering.

CREATE TABLE IF NOT EXISTS product_media (
  id UUID PRIMARY KEY,
  product_id UUID NOT NULL,
  client_id UUID NOT NULL,
  media_type VARCHAR(24) NOT NULL DEFAULT 'image',
  url TEXT NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  file_size_bytes INTEGER,
  display_order INTEGER NOT NULL DEFAULT 0,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  caption VARCHAR(255),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_product_media_product FOREIGN KEY (product_id, client_id)
    REFERENCES products(id, client_id) ON DELETE CASCADE,
  CONSTRAINT chk_product_media_type CHECK (
    media_type IN ('image', 'document')
  ),
  CONSTRAINT chk_product_media_file_size CHECK (
    file_size_bytes IS NULL OR file_size_bytes > 0
  ),
  CONSTRAINT chk_product_media_display_order CHECK (
    display_order >= 0
  )
);

CREATE INDEX IF NOT EXISTS idx_product_media_product ON product_media(product_id);
CREATE INDEX IF NOT EXISTS idx_product_media_client ON product_media(client_id);
CREATE INDEX IF NOT EXISTS idx_product_media_order ON product_media(product_id, display_order ASC, created_at ASC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_product_media_primary_image
  ON product_media(product_id)
  WHERE is_primary = true AND media_type = 'image';
