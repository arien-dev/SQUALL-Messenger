-- AegisChat – Cloudflare D1 initiales Schema
-- Benutzer, Profile, Burner-Nummern, Kontakte, verschlüsselte Nachrichten,
-- Support-Tickets, Systemeinstellungen, Invite-Codes und Push-Subscriptions.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  main_number TEXT NOT NULL UNIQUE,
  encrypted_private_key TEXT NOT NULL,
  public_key TEXT NOT NULL,
  panic_password_hash TEXT,
  display_name TEXT,
  avatar_url TEXT,
  share_profile INTEGER NOT NULL DEFAULT 1,
  is_disabled INTEGER NOT NULL DEFAULT 0,
  is_admin INTEGER NOT NULL DEFAULT 0,
  role TEXT NOT NULL DEFAULT 'user',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_profiles_main_number ON profiles(main_number);
CREATE INDEX IF NOT EXISTS idx_profiles_username ON profiles(username);

CREATE TABLE IF NOT EXISTS disposable_numbers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  burner_number TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_disposable_burner_number ON disposable_numbers(burner_number);
CREATE INDEX IF NOT EXISTS idx_disposable_user_id ON disposable_numbers(user_id);

CREATE TABLE IF NOT EXISTS user_contacts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  contact_number TEXT NOT NULL,
  nickname TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (user_id, contact_number)
);

CREATE INDEX IF NOT EXISTS idx_user_contacts_user_id ON user_contacts(user_id);

-- Nachrichten (Basisschema; E2EE-Spalten room_id/ciphertext/iv/expires_at usw. folgen in 0003)
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  sender_number TEXT NOT NULL,
  recipient_number TEXT NOT NULL,
  encrypted_payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);
CREATE INDEX IF NOT EXISTS idx_messages_recipient_number ON messages(recipient_number);
CREATE INDEX IF NOT EXISTS idx_messages_sender_number ON messages(sender_number);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES profiles(id) ON DELETE CASCADE,
  user_number TEXT NOT NULL,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  ticket_status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user_number ON support_tickets(user_number);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets(user_id);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invite_codes (
  code TEXT PRIMARY KEY,
  created_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  user_id TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  subscription TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Standard-Systemeinstellungen
INSERT OR IGNORE INTO system_settings (key, value) VALUES ('require_invite_code', '{"enabled":false}');
INSERT OR IGNORE INTO system_settings (key, value) VALUES ('banner_config', '{"enabled":false,"text":"","type":"info","location":"global"}');
INSERT OR IGNORE INTO system_settings (key, value) VALUES ('maintenance_mode', '{"enabled":false,"message":"Plattform befindet sich derzeit im Wartungsmodus."}');
