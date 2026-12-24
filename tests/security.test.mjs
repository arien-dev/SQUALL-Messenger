import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  hashPassword,
  verifyPassword,
  isLegacyPasswordHash,
  signToken,
  verifyToken,
  corsHeadersForRequest
} from "../src/lib.js";
import { getRoomIdForUsers, parseEncryptedPayload } from "../src/messages.js";
import { buildMessagePushPayload } from "../src/push.js";

test("Argon2id-Hashing und Verifikation", async () => {
  const hash = await hashPassword("Sicheres-Passwort-123!");
  assert.match(hash, /^argon2id\$m=19456|^argon2id\$m=\d+,t=\d+,p=\d+\$/);
  assert.equal(isLegacyPasswordHash(hash), false);
  assert.equal(await verifyPassword("Sicheres-Passwort-123!", hash), true);
  assert.equal(await verifyPassword("falsch", hash), false);
  assert.equal(await verifyPassword("x", "kaputt"), false);
});

test("Legacy-PBKDF2 bleibt prüfbar und wird erkannt", async () => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const km = await crypto.subtle.importKey("raw", enc.encode("legacy-pass"), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 1000, hash: "SHA-256" }, km, 256));
  const b64 = (u8) => Buffer.from(u8).toString("base64");
  const legacy = `pbkdf2$1000$${b64(salt)}$${b64(bits)}`;
  assert.equal(isLegacyPasswordHash(legacy), true);
  assert.equal(await verifyPassword("legacy-pass", legacy), true);
  assert.equal(await verifyPassword("falsch", legacy), false);
});

test("Token signieren/verifizieren mit Token-Version und Ablauf", async () => {
  const env = { AUTH_SECRET: "test-secret-with-enough-length-123456" };
  const token = await signToken(env, { id: "user-1", username: "tester", token_version: 3 });
  const decoded = await verifyToken(env, token);
  assert.equal(decoded.id, "user-1");
  assert.equal(decoded.tv, 3);
  assert.ok(decoded.jti);
  assert.equal(await verifyToken(env, token + "x"), null);
  assert.equal(await verifyToken({ AUTH_SECRET: "anderes-secret-123456789" }, token), null);
  await assert.rejects(() => signToken({}, { id: "x" }), /AUTH_SECRET/);
});

test("CORS erlaubt nur Allowlist-Origins", () => {
  const req = new Request("https://squall.arien-dev.de/api/x", { headers: { Origin: "https://evil.example" } });
  const env = { ALLOWED_ORIGINS: "" };
  assert.deepEqual(corsHeadersForRequest(req, env), {});
  const okReq = new Request("https://squall.arien-dev.de/api/x", { headers: { Origin: "https://squall.arien-dev.de" } });
  const h = corsHeadersForRequest(okReq, env);
  assert.equal(h["Access-Control-Allow-Origin"], "https://squall.arien-dev.de");
});

test("E2EE-Envelope-Validierung (v1/v2, Klartext abgelehnt)", () => {
  const v1 = parseEncryptedPayload({ ivB64: Buffer.alloc(12).toString("base64"), ciphertextB64: Buffer.from("abc").toString("base64") });
  assert.equal(v1.protocolVersion, 1);
  const v2 = parseEncryptedPayload({
    v: 2,
    ivB64: Buffer.alloc(12).toString("base64"),
    ciphertextB64: Buffer.from("abc").toString("base64"),
    ephemeral_key: "epk",
    sender_key_id: "kid",
    epoch: 1,
    ratchet_header: { n: 1 }
  });
  assert.equal(v2.protocolVersion, 2);
  assert.equal(v2.senderKeyId, "kid");
  assert.equal(v2.epoch, 1);
  assert.throws(() => parseEncryptedPayload({ ivB64: "AA==", ciphertextB64: "AAAA" }), /12 Byte/);
  assert.throws(() => parseEncryptedPayload("kein json"), /gültiges E2EE-JSON/);
});

test("Opake Raum-IDs sind deterministisch und secret-gebunden", async () => {
  const env = { ROOM_ID_SECRET: "room-secret-1234567890" };
  const a = await getRoomIdForUsers(env, "user-b", "user-a");
  const b = await getRoomIdForUsers(env, "user-a", "user-b");
  assert.equal(a, b);
  assert.match(a, /^r_[A-Za-z0-9_-]{32}$/);
  assert.ok(!a.includes("user-a"));
  const c = await getRoomIdForUsers({ ROOM_ID_SECRET: "anderes-room-secret-999" }, "user-a", "user-b");
  assert.notEqual(a, c);
});

test("Push-Payload enthält keine Namen, Nummern oder Texte", () => {
  const payload = buildMessagePushPayload({
    senderProfile: { display_name: "Alice", username: "alice", share_profile: true },
    senderNumber: "12345678",
    roomId: "r_abc",
    messageId: "m1"
  });
  assert.equal(payload.title, "SQUALL");
  assert.equal(payload.body, "Neue Nachricht");
  assert.equal(payload.sender_name, undefined);
  assert.equal(payload.chat_number, undefined);
  assert.equal(JSON.stringify(payload).includes("12345678"), false);
  const call = buildMessagePushPayload({ roomId: "r_abc", isCall: true });
  assert.equal(call.body, "Eingehender Anruf");
});

test("v2-Capability-Aushandlung schützt ältere Clients vor unlesbaren Nachrichten", () => {
  const worker = readFileSync(new URL("../src/worker.js", import.meta.url), "utf8");
  assert.match(worker, /crypto_caps: profile\.crypto_caps/);
  assert.match(worker, /crypto_caps = \?/);
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.match(app, /peerSupportsV2\(sharedKey\)/);
  assert.match(app, /async function ensureCryptoCapabilitiesAdvertised/);
  assert.match(app, /crypto_caps: 'v1,v2'/);
});

test("P0-Härtung: Passkey-Routen deaktiviert, keine simplewebauthn-Referenzen", () => {
  const worker = readFileSync(new URL("../src/worker.js", import.meta.url), "utf8");
  assert.equal(/simplewebauthn/i.test(worker), false);
  assert.match(worker, /410/);
  const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
  assert.equal(/pendingPasskeyLogin|SimpleWebAuthn/.test(app), false);
  const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.equal(/cdn\.jsdelivr|unpkg\.com|googleapis|gstatic/.test(index), false);
});
