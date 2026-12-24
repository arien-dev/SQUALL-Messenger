# SQUALL – Security- & DSGVO-Audit (Stand: 2026-12-24)

Auditierte Komponenten: Cloudflare Worker (`src/worker.js`), D1 (`migrations/*`), R2 (`FILES`), Durable Object `RealtimeHub` (`src/realtime-hub.js`), Web-Client (`index.html`, `app.js`, `sw.js`), Android-Client (`android/`), Rechtstexte (`public/*.html`).

Legende Prioritäten: **P0** = sofort (kritisch/ausnutzbar), **P1** = mittelfristig (30–90 Tage), **P2** = langfristig (Roadmap). Jede Maßnahme enthält ein Verifikationskriterium (VK).

---

## 0. Executive Summary – kritische Sofortbefunde (P0)

| # | Befund | Fundstelle | Risiko | Maßnahme | VK |
|---|---|---|---|---|---|
| P0-1 | **Admin-Backdoor über Nutzername `arien`**: Jede Registrierung mit freiem Namen `arien` erhält `is_admin=1` (`isOwnerArien`). Nach Kontolöschung/Umbenennung ist der Name frei. | `src/worker.js:523-528` | Vollständige Kompromittierung | Hardcodierte Namensprüfung entfernen; Adminrolle nur via DB-Migration/Admin-Token vergeben. | Test: Registrierung `arien` erzeugt `is_admin=0`. |
| P0-2 | **Statische ECDH-Schlüssel, kein Forward Secrecy / PCS**: Ein einmal kompromittierter privater Schlüssel entschlüsselt alle vergangenen und zukünftigen Nachrichten. Kein AAD, keine Key-Version, kein Ratchet. | `app.js:1821-1861`, `src/messages.js:42-68` | Entschlüsselung der gesamten Historie bei Key-Leak (inkl. Server-Dump) | Protokoll v2 mit X3DH-artigem Handshake (ephemere P-256-Prekeys + HKDF) und Double Ratchet; v1 lesend beibehalten. | Interop-Test v1/v2, Ratchet-Test: alte Message-Keys nicht rekonstruierbar. |
| P0-3 | **Passkey-Private-Key im Klartext in `localStorage`**: `savePasskeyLocalKey` legt den JWK der ECDH-Private-Keys unverschlüsselt unter `aegis_passkey_key_<userId>` ab. Widerspruch zur Datenschutzerklärung. | `app.js:5966-5986` | XSS/Diebstahl = dauerhafte Entschlüsselung; auch nach Logout per Backup lesbar | Sofort: Funktion deaktivieren, Legacy-Keys löschen; Ziel: Vault-Key per WebAuthn-PRF oder Passwort-KDF ableiten, nie roh persistieren. | `grep` findet keinen `privKeyJwkB64` in `localStorage`; Login ohne gespeicherten Klartextschlüssel. |
| P0-4 | **Ungeprüfter Datei-Abruf & Löschung ohne Ownership**: `GET /api/files/*` ist ohne Auth erreichbar (UUID-Pfad = Bearer-Ersatz); `POST /api/files/burn` prüft keine Eigentümerschaft. | `src/worker.js:1286-1311` | Jeder mit geleaktem Pfad liest/löscht Medien; R2-Enumeration über Logs/Referer | Dateien an `room_id`/`owner_id` binden, Auth + Teilnehmerprüfung, signierte kurzlebige URLs, Burn nur durch Sender/Empfänger. | Test: unauthentifizierter Abruf = 401, Fremd-Burn = 403. |
| P0-5 | **JWT nicht widerrufbar, 30 Tage Gültigkeit, im WebSocket-Query-String**: Deaktivierte/gesperrte Konten behalten gültige Tokens teils in Query-Logs/Referrern; Passwort-/Passkey-Reset sperrt nichts. | `src/lib.js:176,236-267`, `src/worker.js:214`, `src/realtime-hub.js:37-55` | Session-Fixation/Replay nach Sperre; Token-Leak über Logs | `token_version` + `sessions`-Tabelle, `jti`, 15-Min-Access-Token + Refresh (HttpOnly-Cookie oder rotierender Token), WS-Auth per Subprotocol/Header oder kurzlebigem Ticket; bei Freeze/Delete/Passwortwechsel `token_version++`. | Test: nach Freeze liefert altes Token 401; WS lehnt abgelaufenes Ticket ab. |
| P0-6 | **Öffentliches CORS `*`** auf allen API-Antworten inkl. Dateien und Auth-Endpunkten. | `src/lib.js:5-9`, `src/worker.js:1307` | Cross-Origin-Datenabfluss mit gestohlenem Token, CSRF-ähnliche Angriffe | Origin-Allowlist (`env.ALLOWED_ORIGINS`, inkl. Capacitor-Origins), kein Wildcard; `Vary: Origin`. | Test: `Origin: https://evil.example` erhält keinen ACAO-Header. |
| P0-7 | **Externe Skripte ohne Integrität**: `cdnjs` (qrcodejs) und `unpkg` (html5-qrcode) laden beliebigen Code Dritten in den Krypto-Kontext; keine CSP. | `index.html:22-23`, `public/_headers` | Supply-Chain-RCE im Client, Schlüssel-Exfiltration | Libs vendorn + bündeln, SRI/Version pinnen, strikte CSP, `require-trusted-types-for` stufenweise. | `grep -R "cdnjs\|unpkg" index.html` = leer; CSP-Header vorhanden; SRI-Hashes gültig. |
| P0-8 | **Google-STUN im Produktivcode** (IP-Leak an Google, kein eigener TURN-Fallback). | `app.js:145-151` | Metadaten-/IP-Leak an Dritten, Verbindungsausfälle hinter NAT | Eigene coturn-Instanz, `/api/turn-credentials` mit kurzlebigen HMAC-Credentials, Relay-only als Option/Default für Calls. | Test: WebRTC-Konfiguration enthält keine `google.com`-URLs; ICE-Server-Liste kommt vom eigenen Endpoint. |
| P0-9 | **Avatar-URL-Leak**: Beliebige externe `avatar_url` wird gespeichert und per `<img src>` geladen. | `src/worker.js:909`, `app.js:1745-1760`, `index.html:820` | Empfänger-IP/User-Agent an Profilbild-Host; Tracking-Pixel | Nur verschlüsselte Avatar-Objekte in R2 (`/api/avatar`), Auslieferung über authentifizierten Proxy; externe URLs ablehnen/migrieren. | Test: `PATCH /api/profiles/update` mit `https://tracker...` wird 400; UI lädt nur `/api/files/avatars/...` mit Auth. |
| P0-10 | **Support-Tickets im Klartext + Platzhalter-Identität `11111111`**: `user_number`, Betreff/Nachricht, Nutzer-ID im Klartext; Admin liest alles; `11111111` ist Magic-ID mit Sonderrechten in `getAuthUser`/Disabled-Checks; Support-Public-Key ist faktisch der VAPID-Public-Key (`EMPTY_WEB_PUSH_KEY`). | `src/worker.js:24,844-856,823-833`, `src/lib.js:293,326-342`, `migrations/0003` | Support-Mitarbeiter/DB-Dump liest Supportinhalte; Magic-ID umgeht Deaktivierung; Support kann nicht entschlüsseln | Echte zufällige Ticket-ID (`ticket_ref`), `user_number` entfernen/hashen, Support-Nachricht E2EE mit echtem Support-Schlüsselpaar (nicht VAPID), Magic-IDs aus Auth-Checks entfernen, Sonderkonto anders behandeln. | Test: DB-Ticket enthält keine 8-stellige Nutzernummer; Deaktivierungscheck gilt auch für `11111111`/`00000000` (außer internem Service-Account mit eigenem Flag). |
| P0-11 | **`arian` keine echte Admin-Trennung**: Ein einziges `is_admin`-Flag gewährt Settings, User-Freeze, Tickets, Invites, Stats. Keine Audit-Logs, kein Least-Privilege. | `src/lib.js:274-284`, `src/worker.js:329-478` | Insider-Missbrauch, keine Nachvollziehbarkeit | Rollen (`support`, `admin`, `owner`) + Route-Rechte, Admin-Audit-Tabelle, Admin-Session separat (kurze TTL, Reauth/Passkey). | Test: Support-Rolle kann `/api/admin/users/toggle-freeze` nicht aufrufen (403), Audit-Eintrag entsteht. |
| P0-12 | **Namespace `arien` 8-stellige IDs enumerierbar**: `/api/profiles/resolve` und Login unterscheiden 404/403/400; kein Rate-Limit. | `src/worker.js:570-584,839-901` | Account-Enumeration, Credential-Stuffing | Einheitliche Fehlermeldung, Rate-Limit (Durable Object/KV/Cloudflare Rate Limiting), CAPTCHA/Turnstile optional, generisches 400 bei Login. | Test: 100 Requests auf unbekannte ID → 429; identische Antwort für unbekannt/falsches Passwort. |

---

## 1. Kryptografie & Key-Management

### 1.1 Ist-Bewertung

- **Transport-/Nachrichtenverschlüsselung**: Statisches ECDH P-256 (`generateEcdhKeyPair`, `deriveSharedAesKey`), daraus direkt AES-GCM-256; IV 12 Byte zufällig; Payload `{ivB64, ciphertextB64}`. **Kein AAD**, **keine Schlüsselrotation**, **kein Ratchet**, **keine Post-Compromise Security**. Kompromittierung des privaten Schlüssels (z. B. Passkey-`localStorage`, XSS, Backup) bricht *alle* Nachrichten.
- **Private-Key-Speicherung**: verschlüsselter JWK in D1 (`encrypted_private_key`), Passwort-KDF clientseitig PBKDF2-SHA-256 100.000 Iterationen, Salz 16 B, AES-GCM. Server-Passworthash PBKDF2-SHA-256 100.000 (unter OWASP-Empfehlung, kein Argon2id). Session hält entschlüsselten JWK in `sessionStorage` (XSS-exponiert). Passkeys speichern denselben JWK zusätzlich **unverschlüsselt in `localStorage`**.
- **Hashing**: Panic-Passwort nur SHA-256 ohne Salz (`app.js:3468-3472`).
- **Safety Number**: `computeSecurityNumber` = SHA-256 über sortierte Base64-Pubkeys, 12×5 Ziffern; `getContactSecurityState` erkennt Key-Wechsel nur passiv, kein Alert, kein QR-Verifikationsfluss mit Signatur/Key-Transparency.
- **Support-Key**: `EMPTY_WEB_PUSH_KEY` ist der VAPID-ECDSA-P-256-Public-Key und wird als Support-ECDH-Public-Key verwendet – besitzt keinen zugehörigen ECDH-Private-Key; außerdem leakt der VAPID-Key in die Support-Identität.

### 1.2 Zielarchitektur (P0/P1)

**Envelope v2 (abwärtskompatibel neben v1):**

```json
{
  "v": 2,
  "room_id": "r_<opaque>",
  "sender_key_id": "ik_<fingerprint>",
  "epoch": 7,
  "ratchet_header": { "dh": "<b64>", "pn": 12, "n": 3 },
  "ivB64": "<12 Byte>",
  "ciphertextB64": "<AES-256-GCM>",
  "aad": "v2|r_...|ik_...|epoch|msg_id"
}
```

- **Identity Key**: langlebiges ECDH P-256 (WebCrypto-kompatibel; X25519 nur mit Polyfill/WASM). Signatur der Prekeys mit langlebigem ECDSA-P-256-Identity-Signing-Key.
- **X3DH-artiger Handshake** (P-256): `IK_A`, `EK_A`, `IK_B`, `OPK_B` → `HKDF-SHA-256(ECDH(IK_A, SPK_B) || ECDH(EK_A, IK_B) || ECDH(EK_A, SPK_B) || ECDH(EK_A, OPK_B), salt, "squall-x3dh")` → Root Key.
- **Double Ratchet**: symmetrischer Ratchet via HKDF (`ck`, `mk`), DH-Ratchet pro Antwort, Message-Keys einmalig, Header-AAD. Skipped-Message-Keys max. 1000, TTL 30 Tage.
- **Gruppen**: Sender Keys (1:1-Ratchet pro Mitglied) als P1-Zwischenschritt; MLS (RFC 9420) als P2 (WASM-Library, z. B. OpenMLS).
- **Schlüsselrotation/Recovery**: Identity-Key-Rotation nur mit signiertem `key_update`-Record + Safety-Number-Bestätigung; Prekey-Nachschub (`GET /api/keys/prekeys`, `POST /api/keys/prekeys`) mit Einmalverbrauch und Low-Watermark.

**Migrationspfad ohne Datenverlust:**

1. Migration `0007_crypto_v2.sql` (siehe unten) legt `key_bundles`, `ratchet_sessions`, `room_keys`, `key_audit` an; `messages` erhält `protocol_version INTEGER NOT NULL DEFAULT 1`, `sender_key_id`, `epoch`, `ratchet_header`. Alte Zeilen bleiben `protocol_version=1`.
2. Client sendet weiterhin v1 an Empfänger ohne v2-Fähigkeit (`profiles.crypto_caps`), zeigt Upgrade-Hinweis; neuer Chatverkehr nutzt v2, sobald beide `caps` enthalten.
3. Alte Nachrichten bleiben mit v1 lesbar (Identity-Key bleibt), neue Nachrichten v2. Nach 90 Tagen kann v1-Senden deaktiviert werden (Feature-Flag `settings.crypto_v2_only`).
4. Rollback: v1-Pfad bleibt hinter Flag; v2-Nachrichten werden bei Rollback nicht gelöscht, nur nicht zugestellt (Queue in D1).

```sql
-- migrations/0007_crypto_v2.sql (nur additiv, keine Datenlöschung)
ALTER TABLE messages ADD COLUMN protocol_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE messages ADD COLUMN sender_key_id TEXT;
ALTER TABLE messages ADD COLUMN epoch INTEGER;
ALTER TABLE messages ADD COLUMN ratchet_header TEXT;
ALTER TABLE profiles ADD COLUMN crypto_caps TEXT NOT NULL DEFAULT '["v1"]';
ALTER TABLE profiles ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE profiles ADD COLUMN avatar_file_id TEXT;
ALTER TABLE profiles ADD COLUMN support_key_id TEXT;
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
CREATE TABLE IF NOT EXISTS admin_audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  metadata TEXT,
  created_at TEXT NOT NULL
);
```

### 1.3 Passwort-Auth, Passkeys, Vault-Entschlüsselung trennen (P0/P1)

- **P0 (sofort)**: Passkey-Klartextschlüssel entfernen (siehe P0-3). Bis zur PRF-Migration: nach Passkey-Login Passwort abfragen und Vault-Schlüssel daraus ableiten; kein Key in `localStorage`.
- **P1 Argon2id**:
  - Server: `hash-wasm` (WASM, Cloudflare-Worker-kompatibel) mit Argon2id `m=19456 KiB, t=2, p=1` (OWASP-Minimum). Bestehende PBKDF2-Hashes werden beim nächsten Login transparent re-hasht (`password_algo`-Spalte). Neue Registrierungen nur Argon2id. Cloudflare-Worker-CPU-Limit beachten: Argon2id-Parameter ggf. `m=16384,t=2,p=1` und Client-seitige Vorhashing (`SHA-256(password)` als Input) nur mit dokumentierter Entscheidung; besser: Argon2id im Client-WASM für Vault, Server-Argon2id mit moderaten Parametern + Rate-Limit.
  - Client-Vault: Argon2id (WASM) statt PBKDF2, Format `vault$argon2id$m=65536,t=3,p=1$salt$ct`. Alte Vaults beim Login entschlüsseln und mit neuer KDF re-verschlüsseln (`POST /api/auth/reauth-vault` mit neuem `encrypted_private_key`).
- **WebAuthn (P1)**:
  - Registrierung mit `residentKey: "required"`, `userVerification: "required"`, `attestation: "none"`.
  - Login: `requireUserVerification: true`; Counter-Prüfung: bei `newCounter <= storedCounter && newCounter !== 0` ablehnen (Clon-Erkennung); `backed_up` (Synced Passkeys) separat kennzeichnen und Risiko dokumentieren.
  - **Vault-Key via WebAuthn PRF**: Bei Registrierung `extensions: { prf: { eval: { first: <32-Byte-Salt> } } }`; Ergebnis `prf.results.first` mit HKDF → KEK, die den Identity-Key entschlüsselt. KEK nur im RAM; Server erhält ausschließlich den verschlüsselten `encrypted_private_key` (bereits vorhanden). Fallback ohne PRF: Passwort-Vault.
  - Entfernen: `savePasskeyLocalKey`, `loadPasskeyLocalKey`, `PASSKEY_KEY_PREFIX`, `completePasskeyLogin`-Pfad über `keyData`; `localStorage.removeItem('aegis_passkey_key_*')` in Migration.
- **Passkey ≠ Vault**: Passkey authentifiziert nur; Entschlüsselung erfordert separaten Vault-Unlock (Passwort/PRF/Biometrie). Damit ist ein gestohlener Passkey allein wertlos für Nachrichteninhalte.

### 1.4 Safety Numbers, QR, Key-Change-Alerts (P1)

- **Fingerprint**: Statt einmaligem SHA-256 über sortierte Pubkeys: iteratives Hash-Verfahren (Signal-Stil) über `IK_A || IK_B` (jeweils Rohbytes) mit 5200 Iterationen SHA-256 (Client ~100 ms), Ausgabe 60 Ziffern in 12 Gruppen; Version im Prefix `SQUALL-SN-v2:`. QR enthält `squall://verify?v=2&a=<IK_A_b64url>&b=<IK_B_b64url>&sn=<checksum>` und wird **out-of-band** gescannt; Verifikation speichert `pubKey`-Hash + Signatur-Bundle des Peers in `localStorage` (nur Verifikationsstatus, kein Private Key).
- **Key-Change-Alert**: Beim Auflösen eines Kontakts/beim Empfang einer Nachricht mit unbekannter `sender_key_id` zeigt der Client eine nicht wegklickbare Warnung („Sicherheitsnummer geändert“), blockiert automatisches Senden bis Bestätigung und sendet `key_change_alert` an den Peer. Server führt `key_audit` (alte/neue `key_id`, Zeit, Grund) und zeigt Änderungen im Profil an.
- **Server-seitige TOFU-Erkennung**: `profiles.public_key`/`key_bundles.key_id`-Wechsel nur über authentifizierte `key_update`-Route mit Signatur der alten Identity; ansonsten 409 und Alert an beide Parteien.

**Code-Skizze (Client, Double-Ratchet-Kern, WebCrypto):**

```js
// src/crypto/ratchet.js – deterministischer HKDF + symmetrischer Ratchet
const enc = new TextEncoder();
async function hkdf(ikm, salt, info, bytes = 32) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info: enc.encode(info) }, key, bytes * 8));
}
export async function kdfRatchet(rootKey, dhOut, info) {
  const material = await hkdf(dhOut, rootKey, info, 64);
  return { rootKey: material.slice(0, 32), chainKey: material.slice(32, 64) };
}
export async function nextChainKey(chainKey) {
  const mk = await hkdf(chainKey, new Uint8Array(32), "squall-msg-key", 32);
  const next = await hkdf(chainKey, new Uint8Array(32), "squall-chain-key", 32);
  return { messageKey: mk, nextChainKey: next };
}
export async function sealV2(messageKey, plaintextBytes, aadString) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", messageKey, "AES-GCM", false, ["encrypt"]);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(aadString) }, key, plaintextBytes);
  return { ivB64: b64(iv), ciphertextB64: b64(new Uint8Array(ct)) };
}
// Entschlüsselung lehnt v1/v2-Mischung über AAD und version ab.
```

---

## 2. Lieferkette, Web-Hardening & externe Dienste

### 2.1 Externe CDNs ersetzen + Bundling + SRI + CSP

- `index.html:22-23`: beide `<script src="https://...">` entfernen. Stattdessen:
  - `qrcodejs` (1.0.0, MIT) und `html5-qrcode` (Version pinnen, z. B. 2.3.8) als npm-Dev-Dependencies installieren und mit `esbuild` in `vendor/` bündeln:
    ```bash
    npm i -D esbuild qrcodejs html5-qrcode
    node scripts/build-vendor.mjs
    ```
  - `scripts/build-vendor.mjs` erzeugt `vendor/qrcode.min.js`, `vendor/html5-qrcode.min.js`, berechnet SHA-384-SRI und schreibt `vendor/manifest.json`; ein kleines Script injiziert `integrity="sha384-..." crossorigin="anonymous"` in `index.html` bzw. lädt die Dateien selbst (self-hosted → SRI optional, aber Defense-in-Depth). Da self-hosted same-origin, ist SRI vor allem für Build-Integrität; CSP `script-src 'self'` verhindert Fremdskripte.
  - `scripts/verify-supply-chain.mjs`: prüft, dass `index.html` keine `http(s)://`-Skript-/Stylesheet-Referenzen enthält und `package-lock.json` `integrity`-Hashes hat; `npm ci` im CI.
  - `vendor/simplewebauthn-browser.js` bleibt self-hosted (bereits vorhanden), Version in `package.json` pinnen und aus `node_modules/@simplewebauthn/browser` reproduzierbar bauen.

**CSP + Header (`public/_headers` ersetzen):**

```
/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload
  Permissions-Policy: camera=(self), microphone=(self), geolocation=(self), payment=(), usb=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-origin
  Content-Security-Policy: default-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' wss://squall.arien-dev.de https://squall.arien-dev.de; media-src 'self' blob:; worker-src 'self'; manifest-src 'self'; require-trusted-types-for 'script'; trusted-types default squall-ui; upgrade-insecure-requests
  Cache-Control: no-store, no-cache, must-revalidate, private
```

Hinweise:
- `style-src 'unsafe-inline'` ist nötig, weil `app.js` `style="..."`/`style.width` nutzt; `style-src-attr 'unsafe-inline'` wäre strenger, erfordert aber Refactoring aller JS-generierten Styles (P2).
- `script-src-attr 'none'` verbietet Inline-Handler; die drei `onsubmit="return false;"` in `index.html:126,166,1455` müssen in `app.js` per `addEventListener('submit', e => e.preventDefault())` gebunden werden (P0, kleine Änderung).
- **Trusted Types**: `require-trusted-types-for 'script'` bricht `innerHTML`-Zuweisungen (u. a. `renderAvatarInto`, Template-Strings mit `escapeHtml`). Vorgehen: zuerst Report-Only (`Content-Security-Policy-Report-Only` mit `require-trusted-types-for 'script'; trusted-types default squall-ui`), dann schrittweise `innerHTML` durch `textContent`/DOM-Builder ersetzen und eine `trustedTypes.createPolicy('squall-ui', {...})` nur für validierte HTML-Snippets einführen. P2, aber Report-Only sofort.
- `connect-src` enthält nur eigene Origin; Push-/FCM-Aufrufe laufen serverseitig, OSM/Link-Preview serverseitig → keine externen Client-Verbindungen nötig.
- `img-src` ohne `https:` verhindert Avatar-Tracking vollständig; Avatare müssen über `/api/files/avatars/...` (same-origin) kommen.

### 2.2 Eigene STUN/TURN-Infrastruktur (P0/P1)

- **Infrastruktur**: coturn (Docker/VM) mit `turnserver.conf`: TLS 5349 (`cert`/`pkey`), `fingerprint`, `lt-cred-mech`, `use-auth-secret`, `static-auth-secret=${TURN_SECRET}`, `realm=squall.arien-dev.de`, `no-multicast-peers`, `denied-peer-ip=10.0.0.0-10.255.255.255` usw. (private Netze blockieren), `min-port=49160`, `max-port=49200`, `no-cli`, `no-tlsv1`, `no-tlsv1_1`.
- **Kurzlebige Credentials** über Worker:

```js
// src/worker.js – GET /api/turn-credentials (authentifiziert)
if (pathname === "/api/turn-credentials" && method === "GET") {
  const auth = await getAuthUser(env, request);
  if (!auth) return errorResponse("Nicht autorisiert.", 401);
  const ttl = 600; // 10 Minuten
  const username = `${Math.floor(Date.now() / 1000) + ttl}:${auth.user.id}`;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(env.TURN_SECRET), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(username));
  const credential = btoa(String.fromCharCode(...new Uint8Array(sig)));
  return jsonResponse({
    iceServers: [
      { urls: ["stun:turn.squall.arien-dev.de:3478", "turns:turn.squall.arien-dev.de:5349?transport=tcp"], username, credential },
      { urls: ["turn:turn.squall.arien-dev.de:3478?transport=udp", "turns:turn.squall.arien-dev.de:5349?transport=tcp"], username, credential }
    ],
    ttl
  });
}
```

- **Client**: `rtcConfig` nicht statisch; beim Anrufstart `await fetch('/api/turn-credentials')` und `new RTCPeerConnection({ iceServers, iceTransportPolicy: settings.forceRelay ? 'relay' : 'all', bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require', iceCandidatePoolSize: 0 })`. In den Einstellungen „Immer Relay verwenden (IP-Schutz)“ anbieten; für hohe Privatsphäre als Default bei Video-/Audioanrufen über Mobilfunk empfehlen.
- **IP-Leak-Schutz**:
  - Host-Kandidaten werden bei `relay` nicht erzeugt → Gegenüber sieht nur TURN-Relay-IP; TURN-Server sieht Nutzer-IP (eigene Infrastruktur, kein Google).
  - Optional `iceTransportPolicy: 'relay'` erzwingen und ICE-Fehler klar anzeigen.
  - Kein `getDisplayMedia`-Audio ohne Nutzerinteraktion; Berechtigungen nur bei aktivem Call anfordern.
  - SIGNALING: SDP/ICE nur E2EE über bestehende Nachrichten route (bereits `call-offer`/`call-signal`), aber SDP enthält IP-Kandidaten → bei `relay` nur Relay-Kandidaten; `a=candidate`-Filter im Client auf `typ relay`, wenn `relay` aktiv, plus Server validiert Nachrichtengröße.
- **Verifikation**: Netzwerktest mit `chrome://webrtc-internals`: keine `stun.l.google.com`-Requests; bei Relay-Only keine Host-/srflx-Kandidaten; externer Portscan zeigt nur coturn-IP.

### 2.3 Avatar-URL-Leaks schließen (P0/P1)

- **P0 (sofort)**: `PATCH /api/profiles/update` lehnt `avatar_url` mit `http(s)://` ab (400 „Avatare müssen als verschlüsselte Datei hochgeladen werden“). Client blendet URL-Eingabe aus; Legacy-URLs werden nicht mehr gerendert (`renderAvatarInto` akzeptiert nur `/api/avatars/<id>` oder `data:` mit Größenlimit – besser nur same-origin Proxy).
- **P1 Upload/Proxy**:
  - Client verschlüsselt Bild (AES-GCM, Größenlimit 512 KB, quadratisch resized) und lädt es als `POST /api/avatar` (authentifiziert) in R2 unter `avatars/<userId>/<uuid>.bin`.
  - D1 speichert `avatar_file_id` (nicht URL). Auflösen liefert `/api/avatars/<userId>?v=<hash>`.
  - `GET /api/avatars/:userId` erfordert Auth und prüft, ob der Anfragende den Nutzer auflösen darf (Kontakt/Profil `share_profile`); liefert verschlüsselte Bytes mit `Content-Type: application/octet-stream`, `Cache-Control: private, max-age=300`, kein öffentlicher R2-Zugriff.
  - Alte `avatar_url`-Werte: Migration kopiert nichts automatisch (Server kann fremde Bilder nicht laden); UI zeigt Platzhalter, Nutzer können neu hochladen; nach 30 Tagen `avatar_url` leeren.
  - R2-Bucket darf **nicht** öffentlich sein; keine `r2.dev`-Domain, kein Custom Domain Public Access; Zugriff nur über Worker-Binding.

```js
// GET /api/avatars/:userId
const avMatch = pathname.match(/^\/api\/avatars\/([^/]+)$/);
if (avMatch && method === "GET") {
  const auth = await getAuthUser(env, request);
  if (!auth) return errorResponse("Nicht autorisiert.", 401);
  const targetId = decodeURIComponent(avMatch[1]);
  const row = await env.DB.prepare("SELECT avatar_file_id, share_profile, is_disabled FROM profiles WHERE id = ?").bind(targetId).first();
  if (!row || !row.avatar_file_id || row.is_disabled) return errorResponse("Avatar nicht gefunden.", 404);
  if (!row.share_profile && auth.user.id !== targetId) return errorResponse("Avatar nicht freigegeben.", 403);
  const obj = await env.FILES.get(row.avatar_file_id);
  if (!obj) return errorResponse("Avatar nicht gefunden.", 404);
  return new Response(obj.body, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "private, max-age=300", "Vary": "Authorization" } });
}
```

---

## 3. Metadaten- & Traffic-Reduktion

### 3.1 Raum-IDs entkoppeln (P1)

- **Ist**: `roomIdForUsers(a, b) = "u:" + sort(a,b).join(":")` (`src/messages.js:9-17`). Raum-ID enthält beide Nutzer-UUIDs; in D1, API-Antworten, Push-Payloads (`room_id`), WebSocket-Broadcasts und Logs sichtbar. Server kann Beziehungsgraph und Aktivität trivial auswerten.
- **Ziel (Blinded Routing)**:
  - `chat_rooms(room_id PK, created_at)` + `chat_participants(room_id, user_id, joined_at)`; `room_id = "r_" + base64url(HMAC-SHA-256(env.ROOM_ID_SECRET, sort(userA,userB)) || random_salt)` – serverseitig nicht rückrechenbar ohne Secret, aber deterministisch pro Paar (verhindert Duplikate). Besser: zufällige ID bei erstem Kontakt, in `chat_rooms` gespeichert.
  - API gibt nur `room_id` zurück, nie `sender_id`/`recipient_id` an Dritte; `serializeMessage` entfernt `sender_id`/`recipient_id`/`sender_number`/`recipient_number` aus normalen Antworten (oder pseudonymisiert). **Breaking Change** für Clients, die diese Felder nutzen (app.js nutzt sie intern – Migration nötig).
  - Push-Payloads: `room_id` durch `chat_ref` (zufällige Push-Referenz, pro Gerät rotierend) ersetzen; Push enthält keine Nutzer-ID und keine 8-stellige Nummer.
  - Migration: `0008_opaque_rooms.sql` legt Tabellen an, Backfill erzeugt für jede bestehende `u:`-Room-ID eine neue `r_`-ID und eine Mapping-Tabelle `legacy_room_map`; `messages.room_id` wird per Batch umgeschrieben (oder neue Spalte `room_id_new`, danach Swap in Transaktion). Clients erhalten beim Login `room_map` nicht; stattdessen API akzeptiert weiterhin alte `u:`-IDs und mappt transparent (Kompatibilität), neue Antworten nutzen `r_`.
  - Verifikation: D1-Dump enthält keine `u:<uuid>`-Strings; `GET /api/chats` liefert `r_`-IDs; Push-Payload-Test ohne `user_id`/`from_number`.

### 3.2 Padding, Timing, Korrelationsschutz (P1/P2)

- **Ist**: Padding optional über `localStorage`-Flag `aegis_padding_enabled`, füllt Klartext-JSON auf 2048+1024er-Grenzen; ohne Flag keine Größenverschleierung. Dateien werden roh AES-GCM ohne Padding gespeichert; Upload-Größe/-Zeit korreliert mit Nachricht. Server antwortet sofort (Timing-Korrelation von Sendezeit/Online-Status), `typing`-Events und Read-Receipts erzeugen Metadaten.
- **Ziel**:
  - Padding **immer** (nicht opt-in): AEAD-Payload auf Bucket-Größen `max(512, ceil(len/512)*512)` + 1–511 Byte Zufall; Padding *innerhalb* der verschlüsselten Struktur (`{t: text, p: random}`), nie Länge über Klartext preisgeben.
  - Dateien vor Verschlüsselung auf 4 KiB-Buckets padden; Verschlüsselung mit Streaming-Chunking (je 64 KiB eigenes AES-GCM + Sequenznummer als AAD) für große Dateien (R2-Objekte). R2-Objektgröße damit bucket-aligned.
  - **Timing**: Server-Seite keine sofortige Push-Zustellung bei „online“, sondern optional 1–5 s Jitter (Privacy-Modus); Client sendet keine Read-Receipts/Typing standardmäßig in Privacy-Modus. `GET /api/messages/pending` nur bei Bedarf.
  - **Korrelationsschutz**: keine Nutzer-IDs/Nummern in Push/Payload; optionale Cover-Traffic-Erzeugung (nur mit Kostenkontrolle, P2) und fester Request-Takt bei aktiviertem „Anti-Traffic-Analysis“-Modus; kein `typing`-Broadcast an Hub des Peers ohne Notwendigkeit.
  - Grenzen ehrlich dokumentieren: Größen-Buckets und Jitter sind probabilistisch, kein vollständiger Schutz gegen global passive Beobachter; IP-Metadaten bleiben beim Cloudflare-Edge sichtbar.
- **Verifikation**: Property-Test: für Klartextlängen 1..4096 sind Ciphertext-Längen nur in 512er-Buckets; Datei-Upload 100 B und 1 KB haben gleiche R2-Objektgröße (4 KiB-Bucket); keine Read-Receipt-Requests im Privacy-Modus.

### 3.3 Support-Tickets entkoppeln (P1)

- **Ist**: `support_tickets(id, user_id, user_number, message, subject, category, ...)`; `user_number` = Klartext-Haupt-ID; `11111111` als Support-Platzhalter; Admin sieht alles im Klartext; `POST /api/support/tickets` speichert Nachricht direkt; `ticket_id` wird als `user_number`-Fallback missbraucht (`worker.js:366-367`).
- **Ziel (E2EE-Support, echte Ticket-IDs)**:
  - Ticket-ID = `crypto.randomUUID()` (bereits), zusätzlich öffentliche `ticket_ref = "SQ-" + random 10 chars` (kein `11111111`-Schema).
  - Kein `user_number` mehr in Tickets: `reporter_id` (FK) bleibt für Zuordnung, nach Kontolöschung `ON DELETE SET NULL` + `reporter_alias` (rotierender Hash). **Breaking Change**: bestehende Tickets mit `user_number` werden in neue Spalte `legacy_user_number_hash` (HMAC mit Server-Secret) migriert, Klartextspalte geleert.
  - Nachrichtentext E2EE: Client verschlüsselt `subject+message` mit dem echten Support-Public-Key (aus `/api/profiles/resolve?number=<support-id>`), Upload als Envelope; Wrapper speichert nur `ciphertext` + `iv` + `ticket_meta_json` (Kategorie als Enum, keine Freitext-Metadaten). Support-Antworten ebenfalls E2EE (Support-Client entschlüsselt mit eigenem Private Key im Vault). Admin-UI zeigt Ciphertext nicht als Klartext; Support-Client ist separater, gehärteter Build.
  - Platzhalter entfernen: Support-Konto mit festem UUID (`00000000-0000-4000-8000-000000000001`), eigener `key_bundle` (Identity Key + Signing Key), nicht `EMPTY_WEB_PUSH_KEY`; `11111111`/`00000000` aus Sonderrechten in `getAuthUser`/`handleWebSocket`/Login entfernen (Service-Account erhält `is_service=1` und darf nur Support-Endpunkte).
  - Migration `0009_support_e2ee.sql`:

```sql
ALTER TABLE support_tickets ADD COLUMN ticket_ref TEXT;
ALTER TABLE support_tickets ADD COLUMN ciphertext TEXT;
ALTER TABLE support_tickets ADD COLUMN iv TEXT;
ALTER TABLE support_tickets ADD COLUMN reporter_alias TEXT;
ALTER TABLE support_tickets ADD COLUMN legacy_user_number_hash TEXT;
UPDATE support_tickets SET ticket_ref = 'SQ-' || upper(hex(randomblob(5))) WHERE ticket_ref IS NULL;
UPDATE support_tickets SET legacy_user_number_hash = NULL, user_number = '' WHERE user_number GLOB '[0-9]*';
-- Alt-Klartext nicht löschen, bis Support-Client migriert hat; danach:
-- UPDATE support_tickets SET message = NULL, subject = NULL WHERE ciphertext IS NOT NULL;
```

  - **Kompatibilität**: `GET /api/admin/support/tickets` liefert weiterhin Alt-Tickets (nur lesbar, mit Warnhinweis), neue Tickets nur als `ciphertext`. Verifikation: neue Ticket-Zeile enthält weder 8-stellige Nummer noch Klartext; Admin-Antwort ohne `user_number`.

---

## 4. Cloudflare- & Client-Härtung (D1, R2, Durable Objects, Android)

### 4.1 Cloudflare Least-Privilege & Admin-Trennung (P0/P1)

- **Deploy-/API-Token**: getrennte Cloudflare-API-Tokens pro Umgebung und Zweck: CI-Token nur `Workers Scripts:Edit`, `D1:Edit` (nur `aegis-db`), `R2:Edit` (nur Bucket), keine Account-weiten Rechte; Produktions-Deploy nur aus geschütztem Branch mit manueller Freigabe; `wrangler` Secrets über `wrangler secret put` (nie in `wrangler.toml`), `AUTH_SECRET` min. 32 Byte zufällig, `ROOM_ID_SECRET`, `TURN_SECRET`.
- **Admin-Rollen**: `role`-Feld (`user`, `support`, `admin`, `owner`); `verifyAdminToken` durch `requireRole(env, request, ["admin","owner"])` ersetzen; Support-Endpunkte nur `support/admin/owner`, User-Freeze nur `admin/owner`; Owner nur einer (DB-Migration). Alle Admin-Mutationen schreiben `admin_audit_log`. Admin-Login mit Passkey-Pflicht (P1) und kurzer TTL (`admin_session` 15 min).
- **D1-Migrationen**: versioniert, additiv; vor jeder Migration `wrangler d1 export aegis-db --output=backup-$(date).sql`; D1 Time Travel (30 Tage) aktiviert lassen; keine `DROP TABLE` in Produktion ohne Export; `PRAGMA foreign_keys = ON` in Migrationen (D1 erzwingt FK je nach Version nicht überall – Löschkaskaden zusätzlich in Code, siehe `delete-account`).
- **`delete-account` vollständig machen** (P0): heute fehlen `passkeys`, `webauthn_challenges`, `chats`/`chat_user_state` (Room-IDs bleiben), `support_tickets` nur per user_id, R2-Objekte (files/audios/avatars) und `admin_audit_log`-Revisionspflicht prüfen. Konkret:

```js
// Löschpfad: erst R2-Objekte entfernen, dann D1-Batch inkl. aller Tabellen
const owned = await getOwnedNumbers(env, userId);
// R2: Dateien aus Nachrichten ermitteln (URLs in messages → file_id), Avatare, dann löschen
for (const fileId of fileIds) { try { await env.FILES.delete(fileId); } catch {} }
await env.DB.batch([
  env.DB.prepare("DELETE FROM messages WHERE sender_id = ? OR recipient_id = ?").bind(userId, userId),
  env.DB.prepare("DELETE FROM webauthn_challenges WHERE user_id = ?").bind(userId),
  env.DB.prepare("DELETE FROM passkeys WHERE user_id = ?").bind(userId),
  env.DB.prepare("DELETE FROM chat_user_state WHERE user_id = ?").bind(userId),
  env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").bind(userId),
  env.DB.prepare("DELETE FROM fcm_tokens WHERE user_id = ?").bind(userId),
  env.DB.prepare("DELETE FROM user_contacts WHERE user_id = ?").bind(userId),
  env.DB.prepare("DELETE FROM disposable_numbers WHERE user_id = ?").bind(userId),
  env.DB.prepare("DELETE FROM support_tickets WHERE user_id = ?").bind(userId),
  env.DB.prepare("DELETE FROM profiles WHERE id = ?").bind(userId),
  env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId)
]);
```

- **Retention & 15-Minuten-Cleanup erweitern** (P1): Cron `purgeExpiredMessages` löscht zusätzlich (a) abgelaufene Burner-Nummern (`UPDATE disposable_numbers SET active=0 WHERE expires_at <= now`), (b) `ratchet_sessions`/`one_time_prekeys` älter als TTL, (c) verwaiste R2-Objekte ohne Referenz in `messages` (Liste + Join/Prüfung; vorsichtig batchweise), (d) alte `webauthn_challenges` (bereits), (e) alte `admin_audit_log`-Einträge nach Aufbewahrungsfrist (z. B. 180 Tage, nur wenn keine Rechtspflicht entgegensteht), (f) `messages` mit `expires_at` (bereits). Cron-Zeitplan bleibt `*/15 * * * *`; Logging der Löschmengen; Verifikation per Integrationstest mit Zeitreise (`expires_at` in Vergangenheit).

### 4.2 R2-Härtung (P0/P1)

- Bucket privat (kein Public Access/r2.dev), CORS deaktivieren; Zugriff nur über Worker.
- Uploads: Content-Type immer `application/octet-stream` (bereits), Größenlimit 25 MB (bereits), **Rate-Limit pro Nutzer** (z. B. 50 Uploads/Tag, 250 MB/Tag), Dateipfad `files/<room_id>/<uuid>.bin` (statt globalem `files/`), Ownership-Tabelle `file_ownership(file_id PK, room_id, sender_id, created_at)`; `GET /api/files/:id` prüft Login + Teilnehmer am Raum (oder signiertes Token mit TTL 5 min, das Zugriff auf genau eine Datei erlaubt); `burn` nur für Sender/Empfänger oder abgelaufene Nachricht.
- R2-Lebenszyklus/Backups: Objekte mit `expires_at` verknüpfen; Cleanup wie oben; keine R2-Versionierung oder ggf. Versionierung mit Lifecycle 30 Tage (DSGVO-Löschung beachten: Versionen müssen mitgelöscht werden).
- Edge-Caches: alle API-Antworten `Cache-Control: no-store`; keine Worker-Cache-API für Nutzerdaten; `Vary: Authorization, Origin`.

### 4.3 WebSocket-/Replay-Schutz & Token-Revocation (P0/P1)

- **Token-Revocation**: `profiles.token_version INTEGER DEFAULT 0`; JWT enthält `tv` und `jti`/`sid`; `verifyToken` lädt `token_version` (oder Session-Cache) und lehnt bei Abweichung ab. Bei `is_disabled=1` (Admin-Freeze oder Self-Deactivate), Passwortwechsel, Passkey-Entfernung, Logout-all: `token_version = token_version + 1`. Kurze Access-TTL (15 min) + Refresh-Token als `HttpOnly; Secure; SameSite=Strict`-Cookie (Client nutzt kein `localStorage`-Token mehr; Übergang: 24 h TTL statt 30 Tage). **Breaking Change** für Clients: Refresh-Endpoint `/api/auth/refresh`; Android WebView kompatibel, da Cookies im WebView funktionieren.
- **WebSocket**:
  - Kein JWT in Query (`/ws?token=`) → `Sec-WebSocket-Protocol: squall.v1, <ticket>` oder einmaliges, 60 s gültiges `ws_ticket` (`POST /api/ws-ticket`, in D1/KV mit `used_at`). Origin-Header prüfen (Allowlist), `Set-Cookie`-Auth alternativ.
  - Nachrichtenlimit (z. B. 64 KB JSON, Rate-Limit 20 msg/s pro Verbindung), `send`-Pfad nur mit Replay-Schutz: `client_id` + `jti`-Deduplizierung in DO-Storage (TTL 5 min), Größen-/Envelope-Validierung wie REST (`parseEncryptedPayload`).
  - Durable Object `/notify`: mit HMAC-Signatur (`env.DO_INTERNAL_SECRET`) absichern, da `notifyUser` sie mitschickt; `fetch` prüft Signatur + Zeitfenster, sonst 403. Zusätzlich `uid`/`uname` nicht aus URL vertrauen (bereits Attachment aus Worker; `uname` nur Anzeige).
  - Hibernation-API bleibt; bei Deaktivierung/Token-Revocation können bestehende Sockets nicht sofort global geschlossen werden → Worker broadcastet `session_revoked` an Hub und Hub schließt Sockets mit passender `userId`/`sid`.
- **Doors/Input**: `readJsonBody` mit Größenlimit (z. B. 1 MB) und Content-Type-Prüfung; Admin-Endpunkte validieren Typen/Längen (aktuell `key` beliebig, `value` beliebig); `resolve`/`login` Rate-Limit; einheitliche Fehlermeldungen gegen Enumeration.

### 4.4 Android-Härtung (P1/P2)

- **Ist**: Capacitor WebView lädt Remote-URL `https://squall.arien-dev.de`; `usesCleartextTraffic=false`, `allowBackup=false` (gut), `debuggable` nicht explizit (Release-Build default false), keine Certificate Pinning, kein Keystore, `MainActivity` exported mit LAUNCHER (Standard), FCM-Token an Server gebunden.
- **Maßnahmen**:
  - `android/app/src/main/res/xml/network_security_config.xml` mit `cleartextTrafficPermitted="false"` und `<pin-set expiration="2027-12-31">` für Leaf- oder Intermediate-CA von `squall.arien-dev.de` (SPKI-SHA-256; Backup-Pin setzen). Im Manifest `android:networkSecurityConfig="@xml/network_security_config"`.
  - WebView-Settings (`MainActivity`/Capacitor-Config): `allowFileAccess=false`, `allowContentAccess=false`, `setMixedContentMode(MIXED_CONTENT_NEVER_ALLOW)`, `setAllowFileAccessFromFileURLs(false)`, `setAllowUniversalAccessFromFileURLs(false)`, `setSafeBrowsingEnabled(true)`, `WebView.setWebContentsDebuggingEnabled(false)` im Release, `onReceivedSslError` → `cancel()` (nie `proceed()`), nur erlaubte Hosts laden (`shouldOverrideUrlLoading` Allowlist).
  - **Keystore**: Private Vault-/Identity-Keys nie in WebView-`localStorage`/`sessionStorage`. Native Plugin `AegisNative.secureStore/unwrap` mit Android Keystore (`AES/GCM/NoPadding`, StrongBox wenn verfügbar, `setUserAuthenticationRequired(true)` mit BiometricPrompt optional); WebView bekommt nur bei Unlock entschlüsselten JWK im RAM; bei App-Hintergrund `FLAG_SECURE` optional für Call/Notification-Inhalte.
  - Release-Build: `minifyEnabled true` (vorhanden), `shrinkResources true`, ProGuard-Regeln für Capacitor, Signierung mit Upload-Key in CI-Secrets, `versionCode` hochzählen, FCM-Server-Schlüssel nur serverseitig (bereits), `google-services.json` nicht im Repo (prüfen).
  - Push-Inhalte: keine Namen/Nummern im FCM-Payload (`sender_name`/`chat_number` entfernen, nur `type` + generischer Text), Notification-Preview standardmäßig aus.
  - Verifikation: `apktool`/`apkanalyzer` zeigt `networkSecurityConfig`, kein `debuggable=true`, keine Klartext-URLs; Test-Proxy (mitmproxy) schlägt wegen Pinning fehl; `localStorage` enthält keinen JWK.

---

## 5. Threat Model, Tests & Audit-Vorbereitung

### 5.1 Bedrohungsmatrix (Auszug)

| Angreifer | Ziel | Vektor | Aktuelle Kontrolle | Restrisiko | Maßnahme |
|---|---|---|---|---|---|
| Externer Angreifer | Nachrichteninhalte | Server-/DB-Dump, Cloudflare-Kompromittierung | E2EE v1 | **Hoch**: statischer Schlüssel entschlüsselt Historie; Klartext im RAM | Ratchet v2, Vault-KDF, Key-Rotation |
| Externer Angreifer | Session/Account | Token-Leak aus Query-Logs, XSS | JWT 30 d, `sessionStorage` | Hoch (diebstahlbar, nicht widerrufbar) | HttpOnly-Cookie, kurze TTL, `token_version`, CSP/TT |
| XSS/Supply-Chain | Private Keys, Token | CDN-Skript, `innerHTML` | `escapeHtml`, aber externe Skripte | Sehr hoch (CDN + localStorage-Passkey-Key) | Vendor + CSP + SRI + TT, PRF-Keystore |
| Netzwerkbeobachter | Metadaten/Beziehungen | Raum-IDs, Push, Größen, Timing | Retention, E2EE | Hoch | Opaque Rooms, Padding, Jitter |
| Cloudflare/Admin-Insider | Nutzergraph, Supportinhalte | D1, Admin-UI | Rollen nur `is_admin` | Hoch | Least-Privilege, Audit-Log, E2EE-Support, kein Klartext |
| Support-Mitarbeiter | Support-Tickets | `admin/support/tickets` | Auth als Admin | Hoch (Klartext) | E2EE-Tickets, Ticket-Ref |
| Peer/Gegenüber | IP-Adresse | WebRTC ICE (Google STUN, host candidates) | Google STUN | Hoch | Eigenes TURN, Relay-Only |
| Externer Webseiten-Betreiber | Empfänger-IP | Avatar-URL, Link-Preview | Client lädt Avatar direkt | Hoch | R2-Proxy, keine externen Avatare |
| Phishing/MITM | Key-Substitution | Gefälschter Public Key | Manuelle Fingerprints ohne Alert | Mittel | Safety Numbers v2, Key-Change-Alert, QR |
| Insider/Diebstahl Gerät | Lokale Daten | localStorage/sessionStorage, WebView-Backup | `allowBackup=false`, Panic | Mittel | Keystore, `FLAG_SECURE`, Dead-Man-Wipe, Session-Lock |
| DoS/Enumeration | Accounts/Verfügbarkeit | Login/resolve, Upload | Keine Limits | Hoch | Rate-Limit, Turnstile optional |
| Recht/Compliance | Bußgeld | Fehlende AVV/Transparenz, Google Transfer | Keine AVV-Erwähnung | Mittel | Datenschutz-Update, AVV, SCC/DPF |

### 5.2 Testdefinitionen

**Test-Stack**: `vitest` + `@cloudflare/vitest-pool-workers` (Miniflare, D1/R2/DO lokal), `node:test` für reine Krypto-Helfer, Playwright für Client-CSP/WebRTC (nur CI, kein Default-Lauf).

1. **Krypto-Migration** (`tests/crypto-v2.test.js`)
   - v1-Envelope weiterhin entschlüsselbar (`decryptPayload` mit Legacy-Key).
   - v2-Ratchet: Sender/Empfänger leiten identischen Message-Key ab; zweite Nachricht mit anderer `n` nutzt anderen Key; Replay einer alten `n` wird abgelehnt (Skipped-Key-Limit/TTL).
   - PCS-Test: Nach Kompromittierung des aktuellen Session-States ist eine *vergangene* Nachricht nicht mehr entschlüsselbar, neue Nachricht nach DH-Ratchet schon.
   - AAD-Manipulation (Room-ID/Epoch/Message-ID geändert) → AES-GCM-Decrypt wirft.
   - Safety Number v2 deterministisch, symmetrisch (A,B == B,A), 60 Ziffern; Key-Change erzeugt Alert-Flag.
2. **Auth/Revocation** (`tests/auth.test.js`)
   - `arien`-Registrierung erhält keine Adminrechte.
   - Nach `/api/admin/users/toggle-freeze` (disable) liefert altes Token 401, WS-Ticket 401.
   - Login unbekannter Nutzer und falsches Passwort liefern identischen Status/Body; 101. Versuch → 429.
   - Passkey: `requireUserVerification` aktiv; Counter-Regression (neuer Counter <= alter, != 0) → 400.
3. **WebRTC-Leaks** (`tests/webrtc-config.test.js` + Browser-E2E optional)
   - `/api/turn-credentials` ohne Auth 401; mit Auth enthält `turn:`/`turns:` eigene Hosts und TTL <= 600.
   - Client-Konfiguration enthält keinen `google.com`-Host; bei `forceRelay` enthält SDP nur `typ relay`-Kandidaten (SDP-Parser-Test).
   - `Permissions-Policy`/CSP blockieren Kamera/Mikro vor Nutzeraktion (Playwright-Permission-Query).
4. **CSP/Headers/Supply-Chain** (`tests/headers.test.js`)
   - `_headers` enthält CSP mit `default-src 'none'`, `frame-ancestors 'none'`, `script-src 'self'`, `connect-src` ohne Fremdhosts, `img-src` ohne `https:`.
   - `index.html` enthält keine `http(s)://`-Skript-/Link-Referenzen, keine `on*=`-Attribute.
   - `_headers`-Test gegen laufenden Worker: `GET /` enthält alle Header; `OPTIONS`-Antwort mit fremdem Origin hat kein `Access-Control-Allow-Origin: *`.
5. **Löschpfade/Retention** (`tests/retention.test.js`)
   - `DELETE /api/auth/delete-account`: danach 0 Zeilen in users/profiles/passkeys/messages/push/fcm/contacts/disposable/support_tickets/chat_user_state, 0 R2-Objekte des Nutzers.
   - Cron `scheduled()` entfernt abgelaufene Nachrichten, Challenges, abgelaufene Burner, verwaiste R2-Objekte; nicht abgelaufene bleiben.
   - View-once: `POST /api/messages/:id/viewed` löscht Zeile, Broadcast `message_deleted`.
   - Support-Ticket enthält keine 8-stellige Nummer und keinen Klartext nach E2EE-Umstellung.
6. **DSGVO/Rechtstexte** (`tests/legal.test.js`, einfacher String-Check)
   - `public/datenschutz.html` enthält Verantwortlicher, Rechtsgrundlagen, Empfänger (Cloudflare, Google FCM, OpenStreetMap/Nominatim), Drittland-Transfer, Rechte, Passkey-Speicherort, Kontakt; keine Aussage „Private Schlüssel verlassen nie das Gerät“ ohne Präzisierung (verschlüsselt in D1).
   - Impressum/Support-Kontakt konsistent (echte E-Mail statt `admin@squall.internal`).

**Audit-Vorbereitung**: Datenflussdiagramm (Client→CF Edge→Worker→D1/R2/DO; Server→FCM/Web-Push; Server→Nominatim/Ziel-URL), AVV Cloudflare + Google (Firebase) + Hoster der TURN-VM, Löschkonzept-Tabelle pro Tabelle/Objekt (Retention, Backup), Subunternehmerliste, Incident-Response-Runbook (Key-Rotation, Token-Revocation, „alle Sitzungen beenden“), SBOM (`npm sbom` / lockfile + Android Gradle dependency verification), Reproduzierbarer Build.

---

## 6. DSGVO- & Text-Konsistenz

### 6.1 Widersprüche im Bestand

1. **„Private Schlüssel verbleiben verschlüsselt in Ihrer Browser-Sitzung und verlassen zu keinem Zeitpunkt Ihr Gerät“** – falsch: `encrypted_private_key` wird in D1 gespeichert und vom Server ausgeliefert (verschlüsselt, aber Server kann Ciphertext speichern/backupen); Passkey-Key liegt sogar unverschlüsselt in `localStorage`. Korrekte Formulierung: „Der Server speichert ausschließlich den mit Ihrem Passwort/Passkey-Schlüssel verschlüsselten privaten Schlüssel; er kann ihn ohne Ihr Passwort nicht entschlüsseln.“
2. **Passkey-Speicherort** nicht benannt; muss offengelegt werden (Plattform-Authenticator, Private Key im Secure Enclave/TPM; Vault-Schlüssel lokal/PRF).
3. **„Anonymer Web-Push-Token“** – tatsächlich sind Push-Endpoint, Schlüssel und FCM-Token mit `user_id` verknüpft; FCM verarbeitet Metadaten bei Google (Drittland USA). Transparent benennen.
4. **Support-Kontakt** fehlt komplett; `wrangler.toml` `VAPID_SUBJECT = mailto:admin@squall.internal` ist keine erreichbare Adresse. Impressum prüfen und echte Kontaktadresse + Datenschutzbeauftragten/Vertreter aufnehmen.
5. **AVV mit Cloudflare** nicht erwähnt; Art. 28 DSGVO und Drittlandtransfer (Cloudflare USA, SCC/DPF) müssen benannt werden. Google Firebase (FCM) ebenfalls Auftragsverarbeiter/Drittland.
6. **Datenübertragbarkeit** fehlt; Key-Backup-Export existiert (`handleExportKeysBackup`), aber kein vollständiger Datenexport (Profile, Kontakte, Chats).
7. **OpenStreetMap/Nominatim** (Adresssuche/Geocoding), Link-Preview-Proxy und externe Avatar-URLs werden nicht als Empfänger genannt; Geolokationsdaten und Suchanfragen werden an Nominatim (OSM) übermittelt.
8. **Retention**: „Standardmäßig dauerhaft“ ist korrekt, aber Backups (D1 Time Travel 30 Tage), Log-Aufbewahrung und R2-Lebenszyklus fehlen; „sofortige Entfernung bei Nach-an-anschen-löschen“ muss den Broadcast/Backup-Vorbehalt enthalten.
9. **Tomaten**: `public/datenschutz.html` ist nur 4 Abschnitte; Impressum/AGB-Konsistenz (Supportadresse, Verantwortlicher) ebenfalls prüfen.

### 6.2 Überarbeitete Datenschutzerklärung (Entwurf, in `public/datenschutz.html` übernommen)

Siehe `public/datenschutz.html` – vollständiger Entwurfsstand mit Verantwortlichem, Zwecken/Rechtsgrundlagen, Empfängern, Drittlandgarantien, Retention, Rechten, Passkey-/Schlüsselspeicherung, Support und Kontakt. **Hinweis für den Betreiber**: Platzhalter für Firmenanschrift/DSB/USt-IdNr. sind mit den echten Impressumsdaten zu füllen; vor Veröffentlichung Rechtsprüfung (insb. Art. 6/Art. 28/Art. 44 DSGVO, TOMs, Löschkonzept) durchführen.

---

## 7. Priorisierte Umsetzungsreihenfolge

| Phase | Maßnahmen | Erledigungskriterium |
|---|---|---|
| **P0 (sofort, 0–14 Tage)** | P0-1..P0-12: Admin-Backdoor, Passkey-Key entfernen, Datei-Auth/Ownership, CORS-Allowlist, Token-Revocation + WS-Ticket, CDN raus + CSP (ohne TT-Enforce), Google-STUN raus, Avatar-URL sperren, Support-Magic-IDs/Plaintext stoppen, Delete-Pfad vervollständigen, Rate-Limit/Enumeration | Alle Tests aus 5.2 (Gruppen 2–5) grün; Security-Header-Check; DB-Dump ohne `u:`-IDs, ohne Support-Klartext, ohne `arien`-Admin |
| **P1 (30–90 Tage)** | Ratchet v2 + X3DH, Argon2id + Vault-Migration, WebAuthn-PRF, Safety Numbers v2 + QR + Alerts, R2-Avatar-Proxy + opacity Rooms, Padding/Relay-Default, E2EE-Support, Android Pinning/Keystore, Retention/Cleanup, Admin-Rollen + Audit-Log | Krypto- und Retention-Tests grün; E2E-Interop v1/v2; Android-Netzwerktest mit Pinning; Datenschutz-Review beauftragt |
| **P2 (langfristig)** | MLS-Gruppen, Trusted-Types-Enforce + `innerHTML`-Refactor, optionale Cover-Traffic/Timing-Jitter, Key-Transparency-Log, vollständiger Datenexport (DSGVO-Portabilität), externe TURN-Autoscaling/Geo-Redundanz, SBOM/Reproducible Builds | Pen-Test/Review ohne kritische Findings; TT-Report-Only leer; Export-API getestet |
