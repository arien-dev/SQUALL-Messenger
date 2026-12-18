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
| `GET /api/messages/pending?since=` | Kürzlich eingegangene Nachrichten (max. 2 min, für ausstehende Call-Signale) |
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
| `POST /api/push/subscribe` | Web-Push-Subscription speichern |
| `POST /api/push/fcm` | FCM-Token der Android-App speichern (max. 10 pro Nutzer) |
| `DELETE /api/push/fcm` | FCM-Token entfernen (Abmelden/Deaktivieren) |
| `GET /ws?token=` | WebSocket zum Durable Object `RealtimeHub` |

Bestehende Endpunkte für Auth, Passkeys (WebAuthn), Profile, Kontakte, Burner, Support-Tickets, Admin, Push und R2-Dateien bleiben erhalten (mit verschärften Besitzprüfungen).

## Projektstruktur

```
src/worker.js       Worker: Assets, /ws, REST-API, Cron
src/lib.js          Auth/JWT, Passwort-Hashing, WebAuthn-Helfer, Settings
src/messages.js     D1-Nachrichtenspeicher, Retention, Löschen, Broadcast-Helfer
src/realtime-hub.js Durable Object RealtimeHub (WebSockets, /notify)
src/push.js         Web-Push (VAPID, aes128gcm) + FCM HTTP v1 (Android-App)
migrations/         0001 Basis, 0002 Passkeys/Tickets, 0003 E2EE/Retention, 0004 Profil-Bio, 0005 Lesebestätigungen, 0006 FCM-Tokens
app.js, index.html, style.css, public/, vendor/, sw.js  Frontend
android/, android-web/, capacitor.config.json         Android-App (Capacitor 9, WebView-Hülle)
wrangler.toml       D1-, R2- und Durable-Object-Bindings, Cron
```

## Android-App (Capacitor)

Die Android-App ist eine WebView-Hülle (Capacitor 9) um die gehostete Weboberfläche `https://squall.arien-dev.de`. App-ID: `com.aegischat.app`, minSdk 26. Die App nutzt dieselbe API und denselben WebSocket; ergänzt wurden `/api/push/fcm`, `GET /api/messages/pending` und die Tabelle `fcm_tokens`. Für Benachrichtigungen im Hintergrund nutzt sie Firebase Cloud Messaging (FCM), weil Web-Push im Android-WebView nicht verfügbar ist.

### Aufbau

- `capacitor.config.json` – App-ID, `server.url` (gehostete Oberfläche), Plugins.
- `android/` – natives Android-Projekt (Gradle, Manifest, `MainActivity`, Notification-Kanäle, App-Icon).
- `android-web/` – lokale Offline-Seite (Fallback, falls der Server nicht erreichbar ist).
- `AndroidManifest.xml` – Rechte für Internet, Kamera, Mikrofon, Benachrichtigungen, Audio und Vordergrunddienst (`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, `FOREGROUND_SERVICE_CAMERA`).
- `MainActivity.java` – legt die Notification-Kanäle `aegis_messages` (Nachrichten) und `aegis_calls` (Anrufe, hohe Priorität mit Klingelton) an.
- `CallForegroundService.java` – hält einen aktiven Anruf im Hintergrund am Leben und zeigt eine leise, dauerhafte Benachrichtigung („Anruf läuft“) mit Rücksprung in die App.
- `AegisNativePlugin.java` – meldet der Weboberfläche, ob Firebase konfiguriert ist (`pushAvailable`), und startet/stoppt den Anrufdienst.
- Push-Endpunkte im Worker: `POST /api/push/fcm` speichert den FCM-Token pro Nutzer (Tabelle `fcm_tokens`), `DELETE /api/push/fcm` entfernt ihn (z. B. beim Abmelden, Deaktivieren oder Löschen des Kontos).
- Push-Versand (`src/push.js`): Web-Push wie bisher; zusätzlich FCM HTTP v1, sobald `FIREBASE_SERVICE_ACCOUNT` gesetzt ist (mit OAuth-Token-Cache und Bereinigung ungültiger Tokens).
- Nur echte Nachrichten und das `call-offer` lösen Push aus. Die übrigen Call-Signale (ICE-Kandidaten, Antwort, Auflegen) werden als `message_type: "call-signal"` gesendet und lösen keinen Push aus.
- Ein in den Einstellungen deaktivierter Push-Schalter bleibt dauerhaft aus (Opt-out in `localStorage`) und registriert sich nicht beim nächsten Start neu.
- Ausstehende Call-Signale werden nach Login, Resume oder Benachrichtigungs-Tipp über `GET /api/messages/pending` aus D1 nachgeholt, damit ein eingehender Anruf auch nach einem Kaltstart erscheint.

### Bauen

Voraussetzungen: JDK 21, Android SDK 37 (Platform + Build-Tools), Node.js.

```bash
npm install
npx cap sync android                 # Weboberfläche + Plugins ins Android-Projekt kopieren
npm run android:build                # Debug-APK bauen
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

Alternativ `npm run android:open` für Android Studio. Für ein Release-APK muss in Android Studio oder per Gradle ein Signing-Key hinterlegt werden.

### Firebase Console – was du machen musst

1. **Projekt anlegen:** In der [Firebase Console](https://console.firebase.google.com/) ein Projekt erstellen (z. B. „AegisChat“).
2. **Android-App hinzufügen:** Projekt-Einstellungen → „App hinzufügen“ → Android. **Package name:** `com.aegischat.app` (muss exakt passen). Nickname und SHA-1 sind für FCM nicht nötig.
3. **`google-services.json` herunterladen** und nach `android/app/google-services.json` legen. Die Datei ist in `.gitignore` und wird nicht committet. Danach die App neu bauen (`npm run android:build`).
4. **Cloud Messaging:** Ist bei neuen Firebase-Projekten automatisch aktiv. Falls nicht: In den Firebase-Projekt-Einstellungen unter „Cloud Messaging“ die Firebase Cloud Messaging API (V1) aktivieren.
5. **Service Account für den Worker:** Firebase Console → Projekt-Einstellungen → „Service accounts“ → „Generate new private key“ → JSON-Datei herunterladen. Diese JSON-Datei als Worker-Secret `FIREBASE_SERVICE_ACCOUNT` setzen:

   ```bash
   npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
   ```

   Der Inhalt der JSON-Datei wird als Secret eingefügt. Das Secret niemals ins Repo legen.
6. **Datenbank-Migration und Deploy:**

   ```bash
   npx wrangler d1 migrations apply aegis-db --remote
   npx wrangler deploy
   ```

Ohne `google-services.json` baut und läuft die App trotzdem; der Push-Schalter in den Einstellungen meldet dann, dass Push noch nicht eingerichtet ist. Ohne `FIREBASE_SERVICE_ACCOUNT` nimmt der Worker Tokens zwar an (`fcmConfigured: false`), versendet aber keine FCM-Pushes.

### Grenzen dieser WebView-App

- **Eingehende Anrufe im Hintergrund:** Sie erscheinen als FCM-Benachrichtigung mit Klingelton. Zum Annehmen tippt man die Benachrichtigung an; die App öffnet sich, verbindet den WebSocket neu und zeigt den eingehenden Anruf. Ein noch gültiges Call-Offer (Klingel-Timeout 45 s) wird dabei aus D1 nachgeholt. Nach einem Kaltstart des App-Prozesses ist eventuell zuerst eine Anmeldung nötig. Eine native Vollbild-Anrufoberfläche mit eigenem Klingeln und Annehmen/Ablehnen direkt auf dem Sperrbildschirm ist nicht enthalten.
- **Laufende Anrufe:** Sobald ein Anruf verbunden ist, startet die App den Vordergrunddienst `CallForegroundService`, damit der Anruf beim Wechsel in den Hintergrund bzw. bei ausgeschaltetem Bildschirm weiterläuft. Der Dienst wird beim Auflegen beendet.
- **Passkeys/WebAuthn:** Werden im Android-WebView nicht unterstützt. Anmeldung per Passwort funktioniert.
- **Domain-Wechsel:** Ändert sich die Worker-Domain, muss `server.url` in `capacitor.config.json` (und die Retry-URL in `android-web/index.html`) angepasst und die App neu gebaut werden.
- **Web-Push-Schalter:** In der Android-App wird der Schalter automatisch auf native FCM-Registrierung umgeleitet; im Browser bleibt Web-Push unverändert.

## Setup & Deployment

```bash
npm install
npx wrangler d1 migrations apply aegis-db --local     # lokale D1
npx wrangler dev                                     # http://localhost:8787
npx wrangler d1 migrations apply aegis-db --remote    # Produktion
npx wrangler deploy
```

Benötigte Worker-Secrets (nicht im Repo): `AUTH_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (optional `VAPID_SUBJECT`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`). Für FCM-Push an die Android-App zusätzlich `FIREBASE_SERVICE_ACCOUNT` (Service-Account-JSON aus der Firebase Console). Wrangler liest `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID`.
