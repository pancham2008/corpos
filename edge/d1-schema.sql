-- CorpOS v4.0.0-stage4c Cloudflare D1 Free Edge Ingress Schema
-- Strict zero-cost footprint: Cloudflare Workers Free (100K req/day) + D1 Free (5 GB).
-- Apply with: wrangler d1 execute corpos-edge-db --file=./edge/d1-schema.sql

CREATE TABLE IF NOT EXISTS edge_events (
  event_id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  received_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_edge_events_status_received
  ON edge_events (status, received_at DESC);

CREATE INDEX IF NOT EXISTS idx_edge_events_source_type
  ON edge_events (source, event_type);
