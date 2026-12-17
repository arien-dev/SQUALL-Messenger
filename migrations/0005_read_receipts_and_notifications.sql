-- Lesebestätigungen (pro Nutzer abschaltbar) und Zustellzeitpunkte für Nachrichten

ALTER TABLE profiles ADD COLUMN read_receipts_enabled INTEGER NOT NULL DEFAULT 1;
ALTER TABLE messages ADD COLUMN delivered_at TEXT;
ALTER TABLE messages ADD COLUMN read_at TEXT;

CREATE INDEX IF NOT EXISTS idx_messages_room_read ON messages(room_id, read_at);
