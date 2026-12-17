# SQUALL – E2EE Messenger auf Cloudflare

<img src="logo-full.png" alt="SQUALL Chat" width="220">

SQUALL ist ein Ende-zu-Ende-verschlüsselter Messenger. Nachrichten werden im Browser mit der Web Crypto API verschlüsselt, **zwingend in Cloudflare D1 gespeichert** und danach in Echtzeit über Durable Objects an den Empfänger zugestellt. Alle Echtzeit- und Datenbankzugriffe laufen vollständig über Cloudflare Workers, Durable Objects und D1.

## Architektur

| Baustein | Cloudflare-Ressource | Aufgabe |
| --- | --- | --- |
| Frontend | Static Assets (Worker `ASSETS`) | UI, Web Crypto E2EE, WebSocket-Client, Historie |
| API | Worker (`src/worker.js`) | Auth, Passkeys, Profile, Kontakte, Chats, Nachrichten |
| Datenbank | D1 (`DB`, `aegis-db`) | Nutzer, verschlüsselte Nachrichten, Retention, Tickets |
| Echtzeit | Durable Object `RealtimeHub` (`REALTIME_HUB`) | Ein WebSocket-Hub pro Nutzer, Live-Broadcast |
| Dateien | R2 (`FILES`, `aegis-chat-attachments`) | Bereits im Browser verschlüsselte Medien/Sprachnachrichten |
| Cron | `*/15 * * * *` | Entfernt abgelaufene Nachrichten und WebAuthn-Challenges |

### Ablauf einer Nachricht

1. **Browser (Sender):** Klartext wird mit AES-GCM-256 und einem frischen 12-Byte-IV verschlüsselt (Schlüssel: ECDH P-256 Shared Secret je Kontakt, Key-Management im Client). Ergebnis: `{ ivB64, ciphertextB64 }`.
2. **Browser → Worker:** `POST /api/messages` mit JWT, `recipient_number` und dem verschlüsselten Envelope. Der Worker akzeptiert ausschließlich diesen Envelope (kein Klartext).
3. **Worker → D1:** Die Nachricht wird **zuerst** in `messages` gespeichert – nur `room_id`, `sender_id`, `recipient_id`, Nummern, `encrypted_payload`, `ciphertext`, `iv`, `created_at`, `expires_at`, `view_once`. Danach wird die gespeicherte Zeile an den Sender zurückgegeben.
4. **Worker → Durable Object:** Erst nach erfolgreichem D1-Insert ruft der Worker die Nutzer-Hubs (`user:<id>`) per `/notify` auf.
5. **Durable Object → Empfänger (und Sender-Echo):** Der Hub sendet `{ type: "message", message }` an alle aktiven WebSockets des Empfängers.
6. **Browser (Empfänger):** Entschlüsselt mit dem Shared Secret. Bei falschem/fehlendem Schlüssel erscheint eine Fehlerblase – die App stürzt nicht ab.

Beim Öffnen eines Chats lädt `GET /api/conversations/:peer/messages?limit=30&before=…` den Verlauf aus D1 (Cursor-Pagination, „Ältere Nachrichten laden“).

Der WebSocket (`/ws?token=<jwt>`) unterstützt außerdem `ping`, `typing` und optional `send` (dort gilt dieselbe Reihenfolge: D1 zuerst, dann Broadcast). Reconnect läuft mit exponentiellem Backoff (1 s … 30 s) und sofortigem Neuverbinden bei `online`.

Zusätzlich gleicht der Client die Chatliste regelmäßig mit D1 ab (alle 5 s, wenn kein WebSocket verbunden ist, sonst alle 15 s und beim Zurückkehren in den Tab). Fehlgeschlagene Abgleiche werden beim nächsten Durchlauf wiederholt; Chats mit Nachrichten erscheinen auch ohne gespeicherten Kontakt in der Seitenleiste, explizit gelöschte Kontakte bleiben ausgeblendet.

## Aufbewahrung & Löschen

- Standard pro Chat: **`forever`** – Chats bleiben dauerhaft erhalten. Es gibt keinen täglichen Komplett-Wipe mehr.
- Pro Chat (Chat-Optionen oben rechts oder Einstellungen → „Chats & Aufbewahrung“):
  - `forever` – dauerhaft speichern
  - `view_once` – Nachrichten werden nach dem Ansehen beim Empfänger gelöscht (`POST /api/messages/:id/viewed`, Broadcast `message_deleted`)
  - `duration` – 1 Stunde, 24 Stunden, 7 Tage oder 30 Tage (`expires_at`, Cron-Bereinigung alle 15 Minuten + sofortige Entfernung bereits abgelaufener Nachrichten)
  - Eine Änderung wird auf bestehende Nachrichten des Chats angewandt und per `chat_updated` live an beide Teilnehmer gemeldet.
- **Chat löschen (pro Nutzer):** `DELETE /api/chats/:roomId` setzt `chat_user_state.cleared_before`; der Verlauf ist für diesen Nutzer ausgeblendet. Erst wenn beide Teilnehmer gelöscht haben, werden die Nachrichten physisch aus D1 entfernt.
- **Alle Chats löschen:** `DELETE /api/chats` in den Einstellungen.
- Räume sind nutzerpaar-basiert (`u:<userIdA>:<userIdB>`), damit Haupt- und Burner-Nummern desselben Paares denselben Chat bilden.

## Lesebestätigungen & Benachrichtigungen

- **Status-Ticks** (nur eigene 1:1-Nachrichten): `✓` gesendet, graue `✓✓` zugestellt, blaue `✓✓` gelesen.
- **Lesebestätigungen pro Nutzer schaltbar** (`profiles.read_receipts_enabled`, Standard: an; Umschalter in den Einstellungen). Ist der Schalter aus, sendet und sieht der Nutzer keine Lesebestätigungen; der Server setzt kein `read_at` und liefert `read_at` nicht aus. Zustellbestätigungen bleiben aktiv.
- **Endpunkte:** `POST /api/messages/delivered` (Zustellung durch Empfänger) und `POST /api/messages/read` (Chat gelesen) broadcasten `message_receipt` per WebSocket an den Sender. `PATCH /api/profiles/update` speichert `read_receipts_enabled`.
- **Web Push:** Der Push-Payload enthält nur Metadaten (Sender-Name nur bei `share_profile`, Chat-Nummer, Raum- und Nachrichten-ID) – keinen Klartext, da E2EE. Der Service Worker unterdrückt Pushs für sichtbare Fenster und leitet sie an die Seite weiter; die Seite zeigt lokale Benachrichtigungen mit optionaler, entschlüsselter Vorschau (Standard: aus) und Test-Button.
- Push wird beim Abmelden und beim Emergency-Lock abbestellt; ein App-Badge zeigt ungelesene Chats.

## PWA-Ausbau

- **Manifest-Shortcuts:** Neuer Chat, Einstellungen und Support (`/?action=new-chat|settings|support`).
- **Share Target (GET):** Geteilte Texte/Links landen über `/?share_title=&share_text=&share_url=` in der App, zeigen eine Vorschau und werden im Chatverlauf-Komponisten vorbefüllt.
- **App-Intents / Deep Links:** `/?chat=<nummer>` öffnet einen Chat direkt (auch aus Benachrichtigungen), `/?id=<nummer>` legt einen Kontakt an; `launch_handler` mit `launchQueue` nutzt bei installierten Apps das bestehende Fenster.
- Service Worker `squall-shell-v4` cached nur die App-Shell unter `/index.html` (keine Query-Duplikate; Rechtsseiten überschreiben die Offline-Shell nicht) und stellt Benachrichtigungs-Klicks samt Chat-Routing bereit.

## E2EE & Datensparsamkeit in D1

- Verschlüsselung: Web Crypto API (`window.crypto.subtle`), AES-GCM-256, frischer 12-Byte-IV pro Nachricht.
- In D1 stehen **nie** Klartext oder Schlüssel: `encrypted_payload` enthält nur `{ ivB64, ciphertextB64 }`, dazu `iv`/`ciphertext` als Spalten, Timestamp, Sender-/Empfänger-/Raum-ID.
- Support läuft über `support_tickets` (kein Klartext-Insert in `messages`); Admin-Antworten erzeugen nur eine Push-Benachrichtigung.
- Die Alt-Nachrichten ohne IV/Ciphertext werden in Migration `0003` entfernt.

## API-Überblick

| Methode & Pfad | Zweck |
| --- | --- |
| `POST /api/messages` | E2EE-Nachricht speichern (D1) und broadcasten |
| `GET /api/conversations/:peer/messages?limit=&before=` | Verlauf + Retention + Pagination aus D1 |
| `GET /api/rooms/:roomId/messages` | Verlauf über Raum-ID |
| `POST /api/messages/:id/viewed` | View-Once-Nachricht nach Ansehen löschen |
| `POST /api/messages/delivered` | Nachrichten als zugestellt markieren (Broadcast `message_receipt`) |
| `POST /api/messages/read` | Chat als gelesen markieren (nur bei aktivierten Lesebestätigungen, Broadcast `message_receipt`) |
| `DELETE /api/messages?id=` | Einzelne Nachricht löschen (nur Teilnehmer) |
| `GET /api/chats` | Chat-Übersicht mit Aufbewahrung |
| `PUT /api/chats/:roomId/retention` | Aufbewahrung pro Chat setzen |
| `DELETE /api/chats/:roomId` | Chat für sich löschen |
| `DELETE /api/chats` | Alle Chats für sich löschen |
| `GET /ws?token=` | WebSocket zum Durable Object `RealtimeHub` |

Bestehende Endpunkte für Auth, Passkeys (WebAuthn), Profile, Kontakte, Burner, Support-Tickets, Admin, Push und R2-Dateien bleiben erhalten (mit verschärften Besitzprüfungen).

## Projektstruktur

```
src/worker.js       Worker: Assets, /ws, REST-API, Cron
src/lib.js          Auth/JWT, Passwort-Hashing, WebAuthn-Helfer, Settings
src/messages.js     D1-Nachrichtenspeicher, Retention, Löschen, Broadcast-Helfer
src/realtime-hub.js Durable Object RealtimeHub (WebSockets, /notify)
src/push.js         Web-Push (VAPID, aes128gcm)
migrations/         0001 Basis, 0002 Passkeys/Tickets, 0003 E2EE/Retention, 0005 Lesebestätigungen
app.js, index.html, style.css, public/, vendor/, sw.js  Frontend
wrangler.toml       D1-, R2- und Durable-Object-Bindings, Cron
```

## Setup & Deployment

```bash
npm install
npx wrangler d1 migrations apply aegis-db --local     # lokale D1
npx wrangler dev                                     # http://localhost:8787
npx wrangler d1 migrations apply aegis-db --remote    # Produktion
npx wrangler deploy
```

Benötigte Worker-Secrets (nicht im Repo): `AUTH_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (optional `VAPID_SUBJECT`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`). Wrangler liest `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID`.
