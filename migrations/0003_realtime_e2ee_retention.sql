-- E2EE-Nachrichtenspeicher (nur Ciphertext + IV), Chat-Retention & Nutzer-Chat-Status
-- Bestehende unverschlüsselte Alt-Nachrichten werden entfernt, damit in D1
-- ausschließlich Ende-zu-Ende-verschlüsselte Nachrichten verbleiben.

ALTER TABLE messages ADD COLUMN room_id TEXT;
ALTER TABLE messages ADD COLUMN sender_id TEXT;
ALTER TABLE messages ADD COLUMN recipient_id TEXT;
ALTER TABLE messages ADD COLUMN ciphertext TEXT;
ALTER TABLE messages ADD COLUMN iv TEXT;
ALTER TABLE messages ADD COLUMN expires_at TEXT;
ALTER TABLE messages ADD COLUMN view_once INTEGER NOT NULL DEFAULT 0;
ALTER TABLE messages ADD COLUMN viewed_at TEXT;

-- Alt-Nachrichten (vor E2EE-Umstellung) hatten weder IV noch Ciphertext.
-- Sie werden aus der Nachrichtentabelle entfernt (Support-Tickets bleiben erhalten).
DELETE FROM messages WHERE iv IS NULL OR ciphertext IS NULL OR iv = '' OR ciphertext = '';

CREATE INDEX IF NOT EXISTS idx_messages_room_created ON messages(room_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_expires_at ON messages(expires_at);

-- Chat-Einstellungen pro Raum (Aufbewahrungsdauer / nach Ansehen löschen)
CREATE TABLE IF NOT EXISTS chats (
  room_id TEXT PRIMARY KEY,
  retention_mode TEXT NOT NULL DEFAULT 'forever',
  retention_seconds INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_by TEXT
);

-- Pro Nutzer: bis wann wurde ein Chat für diesen Nutzer gelöscht?
CREATE TABLE IF NOT EXISTS chat_user_state (
  user_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  cleared_before TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (user_id, room_id)
);

CREATE INDEX IF NOT EXISTS idx_chat_user_state_user ON chat_user_state(user_id);

-- Support-Systemkonto sicherstellen (für Auflösung von ID 11111111)
INSERT OR IGNORE INTO users (id, username, password_hash, created_at)
VALUES ('11111111-1111-1111-1111-111111111111', 'support', 'disabled', '2026-01-01T00:00:00.000Z');

INSERT OR IGNORE INTO profiles
  (id, username, main_number, encrypted_private_key, public_key, display_name, share_profile, is_disabled, is_admin, role, created_at)
VALUES (
  '11111111-1111-1111-1111-111111111111',
  'support',
  '11111111',
  'eyJzYWx0QjY0IjoiIiwiZW5jcnlwdGVkSndrQjY0IjoiIiwiaXZCNjQiOiIifQ==',
  'eyJrZXlfb3BzIjpbXSwiZXh0Ijp0cnVlLCJrdHkiOiJFQyIsIngiOiJYc0hhR0pDQUI2MWpkZFV3MTh4Q0MxU2czanpHVmlYcURzeVZwZ0NaYWFnIiwieSI6IjgwMGRzNkNpVU83S0ticC14dEJkRDJESy1ibXFnaDVCMlNMLWs5bDhoc0kiLCJjcnYiOiJQLTI1NiJ9',
  'Offizieller Support',
  1, 0, 0, 'support', '2026-01-01T00:00:00.000Z'
);
