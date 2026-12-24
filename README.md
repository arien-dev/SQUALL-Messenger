# SQUALL – E2EE Messenger 

<img src="logo-full.png" alt="SQUALL Chat" width="220">

Ende-zu-Ende-verschlüsselter Messenger auf Basis von **Cloudflare Workers**, **Durable Objects**, **D1** und **R2**. Nachrichten werden im Browser mit der Web Crypto API verschlüsselt, **zwingend zuerst in D1 gespeichert** und anschließend per Durable Object in Echtzeit zugestellt.

- **Live-Web-App:** [squall.arien-dev.de](https://squall.arien-dev.de)
- **Android-Repo:** [arien-dev/squall-android](https://github.com/arien-dev/squall-android)
- **Linux-Client**  [arien-dev/squall-linux](https://github.com/arien-dev/squall-linux)

## Architektur

| Baustein | Cloudflare-Ressource | Aufgabe |
| --- | --- | --- |
| Frontend | Static Assets (`ASSETS`) | UI, Web Crypto E2EE, WebSocket-Client, Historie |
| API | Worker (`src/worker.js`) | Auth, Passkeys, Profile, Kontakte, Chats, Nachrichten |
| Datenbank | D1 (`DB`, `aegis-db`) | Nutzer, verschlüsselte Nachrichten, Retention, Tickets |
| Echtzeit | Durable Object `RealtimeHub` (`REALTIME_HUB`) | Ein WebSocket-Hub pro Nutzer, Live-Broadcast |
| Dateien | R2 (`FILES`, `aegis-chat-attachments`) | Bereits im Browser verschlüsselte Medien & Sprachnachrichten |
| Cron | `*/15 * * * *` | Entfernt abgelaufene Nachrichten und WebAuthn-Challenges |

### Nachrichtenfluss

1. **Browser (Sender):** Verschlüsselt Klartext mit **AES-GCM-256** und frischem 12-Byte-IV über ein ECDH-P-256-Shared-Secret (`{ ivB64, ciphertextB64 }`).
2. **Browser → Worker:** `POST /api/messages` mit JWT, `recipient_number` und Envelope (kein Klartext akzeptiert).
3. **Worker → D1:** Speichert zuerst in `messages` (`room_id`, `sender_id`, `recipient_id`, Nummern, `encrypted_payload`, `ciphertext`, `iv`, `created_at`, `expires_at`, `view_once`) und gibt die Zeile zurück.
4. **Worker → Durable Object:** Ruft nach erfolgreichem D1-Insert die Nutzer-Hubs (`user:<id>`) über `/notify` auf.
5. **Durable Object → Clients:** Sendet `{ type: "message", message }` an aktive WebSockets (Empfänger + Sender-Echo).
6. **Browser (Empfänger):** Entschlüsselt lokal; fehlende/falsche Schlüssel führen zu einer Fehlerblase statt Absturz.

**Verlauf, WebSocket & Sync:**
- Verlauf: `GET /api/conversations/:peer/messages?limit=30&before=…` (Cursor-Pagination aus D1).
- WebSocket (`/ws?token=<jwt>`): Unterstützt `ping`, `typing` und optional `send` (ebenfalls D1 zuerst, dann Broadcast). Reconnect mit exponentiellem Backoff (1 s – 30 s) sowie sofortigem Reconnect bei `online`.
- Abgleich: Chatliste wird periodisch mit D1 synchronisiert (5 s ohne WS, 15 s mit WS sowie bei Tab-Fokus); explizit gelöschte Kontakte bleiben ausgeblendet.

## Aufbewahrung & Löschen

- **Standard:** `forever` (kein täglicher Komplett-Wipe).
- **Modi pro Chat** (Chat-Optionen oder *Einstellungen → Chats & Aufbewahrung*):
  - `forever` – dauerhaft speichern
  - `view_once` – nach dem Ansehen gelöscht (`POST /api/messages/:id/viewed`, Broadcast `message_deleted`)
  - `duration` – 1 h, 24 h, 7 d oder 30 d (`expires_at`, Cron alle 15 min + sofortige Filterung)
- **Live-Update:** Änderungen wirken auf bestehende Nachrichten und werden per `chat_updated` verteilt.
- **Löschen:** `DELETE /api/chats/:roomId` setzt `cleared_before` pro Nutzer (physische Löschung in D1 erst, wenn beide gelöscht haben); `DELETE /api/chats` löscht alle Chats des Nutzers.
- **Raum-IDs:** Nutzerpaar-basiert (`u:<userIdA>:<userIdB>`), damit Haupt- und Burner-Nummern denselben Chat teilen.

## Lesebestätigungen & Push

- **Status-Ticks (1:1, eigene Nachrichten):** `✓` gesendet, grau `✓✓` zugestellt, blau `✓✓` gelesen.
- **Opt-out:** `profiles.read_receipts_enabled` (Standard: an). Bei deaktivierter Option kein `read_at` am Server; Zustellbestätigungen bleiben aktiv.
- **Endpunkte:** `POST /api/messages/delivered`, `POST /api/messages/read` (Broadcast `message_receipt`), `PATCH /api/profiles/update`.
- **Web Push:** Nur Metadaten im Payload (kein Klartext). Der Service Worker unterdrückt sichtbare Fenster; lokale Vorschau ist standardmäßig aus. Beim Logout/Emergency-Lock wird abbestellt; App-Badges zeigen ungelesene Chats.

## PWA-Ausbau

- **Shortcuts:** `/?action=new-chat|settings|support`
- **Share Target (GET):** `/?share_title=&share_text=&share_url=` mit Vorschau im Composer
- **Deep Links:** `/?chat=<nummer>` und `/?id=<nummer>`, inkl. `launch_handler` / `launchQueue`
- **Service Worker (`squall-shell-v4`):** Cached nur die App-Shell (`/index.html`) ohne Query-Duplikate und steuert Notification-Routing.

## E2EE & Datensparsamkeit

- In D1 liegen **nie** Klartext oder Schlüssel (`encrypted_payload`, `iv`, `ciphertext`, IDs, Timestamps).
- Support läuft über `support_tickets` (keine Klartext-Inserts in `messages`).
- Migration `0003` bereinigt Alt-Nachrichten ohne IV/Ciphertext.

## API-Überblick

| Methode & Pfad | Zweck |
| --- | --- |
| `POST /api/messages` | E2EE-Nachricht in D1 speichern & broadcasten |
| `GET /api/messages/pending?since=` | Aktuelle Nachrichten (max. 2 min, u. a. Call-Signale) |
| `GET /api/conversations/:peer/messages?limit=&before=` | Verlauf, Retention & Pagination |
| `GET /api/rooms/:roomId/messages` | Verlauf per Raum-ID |
| `POST /api/messages/:id/viewed` | View-Once-Nachricht nach Ansicht löschen |
| `POST /api/messages/delivered` | Zustellung markieren (`message_receipt`) |
| `POST /api/messages/read` | Chat als gelesen markieren (`message_receipt`) |
| `DELETE /api/messages?id=` | Einzelne Nachricht löschen |
| `GET /api/chats` | Chat-Übersicht inkl. Retention |
| `PUT /api/chats/:roomId/retention` | Retention pro Chat setzen |
| `DELETE /api/chats/:roomId` | Chat für aktuellen Nutzer löschen |
| `DELETE /api/chats` | Alle Chats für aktuellen Nutzer löschen |
| `POST /api/push/subscribe` | Web-Push-Subscription speichern |
| `POST /api/push/fcm` | FCM-Token speichern (max. 10/Nutzer) |
| `DELETE /api/push/fcm` | FCM-Token entfernen |
| `GET /ws?token=` | WebSocket zum Durable Object `RealtimeHub` |

