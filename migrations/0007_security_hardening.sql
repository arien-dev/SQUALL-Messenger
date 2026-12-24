-- SQUALL – P0/P1 Security Hardening (additiv, Datenverlust nur für ausdrücklich deaktivierte Passkeys)
-- 1) Auth/Revocation, Rollen, Profil-Avatar
ALTER TABLE profiles ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN avatar_file_id TEXT;
ALTER TABLE profiles ADD COLUMN crypto_caps TEXT NOT NULL DEFAULT '["v1"]';
ALTER TABLE profiles ADD COLUMN is_service INTEGER NOT NULL DEFAULT 0;

-- 2) Krypto v2 / Nachrichten-Envelope
ALTER TABLE messages ADD COLUMN protocol_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE messages ADD COLUMN sender_key_id TEXT;
ALTER TABLE messages ADD COLUMN epoch INTEGER;
ALTER TABLE messages ADD COLUMN ratchet_header TEXT;

-- 3) Support-Tickets: echte Referenz + E2EE-Felder, keine Nutzernummer mehr im Klartext
ALTER TABLE support_tickets ADD COLUMN ticket_ref TEXT;
ALTER TABLE support_tickets ADD COLUMN ciphertext TEXT;
ALTER TABLE support_tickets ADD COLUMN iv TEXT;
ALTER TABLE support_tickets ADD COLUMN reporter_alias TEXT;
ALTER TABLE support_tickets ADD COLUMN legacy_user_number_hash TEXT;
UPDATE support_tickets SET ticket_ref = 'SQ-' || upper(hex(randomblob(5))) WHERE ticket_ref IS NULL;

-- 4) Rate-Limits, Admin-Audit, Datei-Ownership, Opaque Rooms
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_log(created_at);

CREATE TABLE IF NOT EXISTS file_ownership (
  file_id TEXT PRIMARY KEY,
  room_id TEXT,
  sender_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_file_ownership_sender ON file_ownership(sender_id);

CREATE TABLE IF NOT EXISTS chat_rooms (
  room_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_participants (
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_chat_participants_user ON chat_participants(user_id);

-- 5) Krypto-v2-Schlüsselbund
CREATE TABLE IF NOT EXISTS key_bundles (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  identity_key TEXT NOT NULL,
  signing_key TEXT NOT NULL,
  signed_prekey TEXT NOT NULL,
  signed_prekey_sig TEXT NOT NULL,
  key_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS one_time_prekeys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  key_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  signature TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_otp_user_unused ON one_time_prekeys(user_id, used_at);

CREATE TABLE IF NOT EXISTS ratchet_sessions (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  peer_user_id TEXT NOT NULL,
  state_ciphertext TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (room_id, user_id)
);

-- 6) Passkeys vollständig deaktivieren und gespeicherte Daten entfernen (ausdrücklich angefordert)
DELETE FROM passkeys;
DELETE FROM webauthn_challenges;

CREATE TABLE IF NOT EXISTS ws_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_ws_tickets_user ON ws_tickets(user_id);
