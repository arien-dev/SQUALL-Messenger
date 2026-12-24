// SQUALL – gemeinsame Helfer für den Cloudflare Worker
// (HTTP-Helfer, Auth/JWT, WebAuthn-Challenges, Argon2id, Settings, Support-Tickets, Rate-Limits)

import { argon2id } from "@noble/hashes/argon2.js";

export const CORS_HEADERS = {
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};

export function corsHeadersForRequest(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return {};
  const allowedRaw = env.ALLOWED_ORIGINS || "";
  const defaults = [new URL(request.url).origin, "https://squall.arien-dev.de", "https://localhost", "capacitor://localhost", "http://localhost"];
  const allowed = new Set([...defaults, ...String(allowedRaw).split(",").map((s) => s.trim()).filter(Boolean)]);
  if (!allowed.has(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    Vary: "Origin"
  };
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...CORS_HEADERS,
      ...extraHeaders
    }
  });
}

export function errorResponse(error, status = 400, extra = {}) {
  return jsonResponse({ error, ...extra }, status);
}

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export async function readJsonBody(request, maxBytes = 1024 * 1024) {
  try {
    const cl = request.headers.get("content-length");
    if (cl && Number(cl) > maxBytes) throw httpError(413, "Anfrage ist zu groß.");
    const text = await request.text();
    if (text.length > maxBytes) throw httpError(413, "Anfrage ist zu groß.");
    if (!text) return {};
    const data = JSON.parse(text);
    return data && typeof data === "object" ? data : {};
  } catch (e) {
    if (e && e.status === 413) throw e;
    return {};
  }
}

export function getBearerToken(request) {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader) return null;
  return authHeader.replace(/^Bearer\s+/i, "").trim() || null;
}

export function normalizeProfile(row) {
  if (!row) return null;
  return {
    ...row,
    share_profile: !!row.share_profile,
    is_disabled: !!row.is_disabled,
    is_admin: !!row.is_admin,
    read_receipts_enabled: row.read_receipts_enabled !== 0 && row.read_receipts_enabled !== false
  };
}

export function normalizeBooleanFields(row, fields) {
  if (!row) return row;
  const out = { ...row };
  for (const field of fields) {
    if (field in out) out[field] = !!out[field];
  }
  return out;
}

export function validateUsername(rawUsername) {
  if (!rawUsername || typeof rawUsername !== "string" || rawUsername.trim().length === 0) {
    return { valid: false, error: "Dieser Profilname ist reserviert oder enthält ungültige Zeichen." };
  }
  const trimmed = rawUsername.trim();
  const normalized = trimmed.normalize("NFKD");
  const homoglyphs = {
    "\u0430": "a", "\u03B1": "a", "\u0432": "b", "\u03B2": "b", "\u0441": "c", "\u03F2": "c",
    "\u0501": "d", "\u0435": "e", "\u03B5": "e", "\u0454": "e", "\u0192": "f", "\u0261": "g",
    "\u043D": "h", "\u0456": "i", "\u03B9": "i", "\u00EF": "i", "\u0458": "j", "\u043A": "k",
    "\u03BA": "k", "\u043C": "m", "\u03BC": "m", "\u043F": "n", "\u03BD": "n", "\u043E": "o",
    "\u03BF": "o", "\u00F8": "o", "\u0440": "p", "\u03C1": "p", "\u0433": "r", "\u0455": "s",
    "\u0442": "t", "\u03C4": "t", "\u03C5": "u", "\u03C9": "w", "\u0445": "x", "\u03C7": "x",
    "\u0443": "y", "\u03B6": "z"
  };
  let mapped = "";
  for (const char of normalized.toLowerCase()) {
    mapped += homoglyphs[char] || char;
  }
  const cleaned = mapped
    .replace(/[\u200B-\u200D\uFEFF\u00A0]/g, "")
    .replace(/4/g, "a").replace(/@/g, "a").replace(/3/g, "e").replace(/1/g, "i")
    .replace(/!/g, "i").replace(/\|/g, "i").replace(/0/g, "o").replace(/5/g, "s")
    .replace(/\$/g, "s").replace(/7/g, "t").replace(/\+/g, "t").replace(/[^a-z0-9]/g, "");
  const blacklist = [
    "admin", "administrator", "support", "aegis", "squall", "system", "ceo", "chef", "boss", "official",
    "moderator", "mod", "root", "founder", "service", "help", "dev", "developer", "security",
    "staff", "owner"
  ];
  for (const term of blacklist) {
    if (cleaned.includes(term)) {
      return { valid: false, error: "Dieser Profilname ist reserviert oder enthält ungültige Zeichen." };
    }
  }
  return { valid: true };
}

export function base64UrlToUint8Array(base64UrlString) {
  const padding = "=".repeat((4 - (base64UrlString.length % 4)) % 4);
  const base64 = (base64UrlString + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function uint8ArrayToBase64Url(uint8Array) {
  let binary = "";
  for (let i = 0; i < uint8Array.length; i++) {
    binary += String.fromCharCode(uint8Array[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function uint8ArrayToBase64(uint8Array) {
  let binary = "";
  for (let i = 0; i < uint8Array.length; i++) {
    binary += String.fromCharCode(uint8Array[i]);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64) {
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getWebAuthnConfig(env, request) {
  const url = new URL(request.url);
  return {
    rpID: env.WEBAUTHN_RP_ID || url.hostname,
    origin: env.WEBAUTHN_ORIGIN || url.origin
  };
}

export function parseTransports(value) {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

// WebAuthn ist deaktiviert (P0); Funktionen bleiben für spätere PRF-Migration erhalten.
export async function storeWebAuthnChallenge(env, { userId = null, type, challenge }) {
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO webauthn_challenges (id, challenge, user_id, type, expires_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(id, challenge, userId, type, expiresAt).run();
  return id;
}

export async function consumeWebAuthnChallenge(env, id, type) {
  if (!id) return null;
  const row = await env.DB.prepare("SELECT * FROM webauthn_challenges WHERE id = ? AND type = ?").bind(id, type).first();
  if (!row) return null;
  await env.DB.prepare("DELETE FROM webauthn_challenges WHERE id = ?").bind(id).run();
  if (new Date(row.expires_at) <= new Date()) return null;
  return row;
}

const ARGON2_PARAMS = { m: 19456, t: 2, p: 1, hashLength: 32 };
const SESSION_TTL_SECONDS = 24 * 3600;
const LEGACY_PBKDF2_MIN_ITERATIONS = 100000;

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Pure-JS-Argon2id (@noble/hashes): Workers verbietet WebAssembly.compile zur Laufzeit,
// hash-wasm würde daher bei jedem Hash-Aufruf mit CompileError fehlschlagen.
function runArgon2id(password, salt, m, t, p, hashLength) {
  return argon2id(password, salt, { t, m, p, dkLen: hashLength, maxmem: Math.max(64 * 1024 * 1024, m * 2048) });
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await runArgon2id(password, salt, ARGON2_PARAMS.m, ARGON2_PARAMS.t, ARGON2_PARAMS.p, ARGON2_PARAMS.hashLength);
  return `argon2id$m=${ARGON2_PARAMS.m},t=${ARGON2_PARAMS.t},p=${ARGON2_PARAMS.p}$${uint8ArrayToBase64(salt)}$${uint8ArrayToBase64(hash)}`;
}

export function isLegacyPasswordHash(storedHash) {
  return typeof storedHash === "string" && storedHash.startsWith("pbkdf2$");
}

export async function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== "string") return false;

  if (storedHash.startsWith("argon2id$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 4) return false;
    const params = {};
    for (const kv of parts[1].split(",")) {
      const [k, v] = kv.split("=");
      params[k] = parseInt(v, 10);
    }
    if (!params.m || !params.t || !params.p || params.m < 8192 || params.t < 1 || params.p < 1) return false;
    let salt;
    let expected;
    try {
      salt = base64ToUint8Array(parts[2]);
      expected = base64ToUint8Array(parts[3]);
    } catch (e) {
      return false;
    }
    try {
      const actual = await runArgon2id(password, salt, params.m, params.t, params.p, expected.length);
      return timingSafeEqual(uint8ArrayToBase64(actual), uint8ArrayToBase64(expected));
    } catch (e) {
      return false;
    }
  }

  // Legacy-Fallback: PBKDF2-SHA-256 (wird beim nächsten Login transparent auf Argon2id re-hasht)
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = parseInt(parts[1], 10);
  if (!iterations || iterations < 1000) return false;
  let salt;
  let expected;
  try {
    salt = base64ToUint8Array(parts[2]);
    expected = base64ToUint8Array(parts[3]);
  } catch (e) {
    return false;
  }
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    expected.length * 8
  );
  return timingSafeEqual(uint8ArrayToBase64(new Uint8Array(bits)), parts[3]);
}

function getAuthSecret(env) {
  const secret = env.AUTH_SECRET;
  if (!secret || typeof secret !== "string" || secret.length < 16) {
    throw new Error("AUTH_SECRET ist nicht konfiguriert oder zu kurz (mindestens 16 Zeichen).");
  }
  return secret;
}

async function getJwtKey(env) {
  const enc = new TextEncoder();
  return crypto.subtle.importKey("raw", enc.encode(getAuthSecret(env)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signToken(env, user) {
  const enc = new TextEncoder();
  const header = { alg: "HS256", typ: "JWT" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: user.id,
    username: user.username,
    tv: Number.isInteger(user.token_version) ? user.token_version : 0,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + SESSION_TTL_SECONDS
  };
  const headerB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify(header)));
  const payloadB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify(payload)));
  const unsigned = `${headerB64}.${payloadB64}`;
  const key = await getJwtKey(env);
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(unsigned));
  return `${unsigned}.${uint8ArrayToBase64Url(new Uint8Array(signature))}`;
}

export async function verifyToken(env, token) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const enc = new TextEncoder();
    const unsigned = `${parts[0]}.${parts[1]}`;
    const key = await getJwtKey(env);
    const signature = base64UrlToUint8Array(parts[2]);
    const valid = await crypto.subtle.verify("HMAC", key, signature, enc.encode(unsigned));
    if (!valid) return null;
    const payloadStr = new TextDecoder().decode(base64UrlToUint8Array(parts[1]));
    const payload = JSON.parse(payloadStr);
    if (!payload || !payload.sub) return null;
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return { id: payload.sub, username: payload.username || null, tv: Number.isInteger(payload.tv) ? payload.tv : 0, jti: payload.jti || null };
  } catch (e) {
    return null;
  }
}

export async function verifyUserToken(env, token) {
  return verifyToken(env, token);
}

function profileRoles(profile) {
  const roles = new Set();
  if (profile && profile.role) roles.add(String(profile.role).toLowerCase());
  if (profile && profile.is_admin) roles.add("admin");
  return roles;
}

export async function verifyRoleToken(env, token, allowedRoles) {
  const authUser = await verifyToken(env, token);
  if (!authUser) return null;
  const prof = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(authUser.id).first();
  if (!prof) return null;
  const profile = normalizeProfile(prof);
  if (profile.is_disabled) return null;
  if (Number(profile.token_version || 0) !== authUser.tv) return null;
  const roles = profileRoles(profile);
  const ok = allowedRoles.some((r) => roles.has(r));
  if (!ok) return null;
  return { user: { id: authUser.id, username: profile.username, main_number: profile.main_number }, profile, role: [...roles][0] || "user" };
}

export async function verifyAdminToken(env, token) {
  return verifyRoleToken(env, token, ["admin", "owner"]);
}

// Prüft Token + Profil (inkl. Deaktivierung & Token-Version) für alle geschützten API-Routen.
export async function getAuthUser(env, request) {
  const auth = await verifyToken(env, getBearerToken(request));
  if (!auth) return null;
  const row = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(auth.id).first();
  if (!row) return null;
  const profile = normalizeProfile(row);
  if (profile.is_disabled) return null;
  if (Number(profile.token_version || 0) !== auth.tv) return null;
  return { user: { id: profile.id, username: profile.username, main_number: profile.main_number }, profile, auth };
}

export async function resolveUserIdFromNumber(env, number) {
  if (!number) return null;
  try {
    const prof = await env.DB.prepare("SELECT id FROM profiles WHERE main_number = ?").bind(number).first();
    if (prof && prof.id) return prof.id;
    const burner = await env.DB.prepare("SELECT user_id FROM disposable_numbers WHERE burner_number = ?").bind(number).first();
    if (burner && burner.user_id) return burner.user_id;
  } catch (e) {}
  return null;
}

export async function getSettingsMap(env) {
  const map = {};
  const res = await env.DB.prepare("SELECT key, value FROM system_settings").all();
  const rows = (res && res.results) || [];
  for (const row of rows) {
    try {
      map[row.key] = JSON.parse(row.value);
    } catch (e) {
      map[row.key] = row.value;
    }
  }
  return map;
}

export function getClientIp(request) {
  return request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
}

// Einfaches D1-Rate-Limit (fixed window). Gibt { allowed, retryAfter } zurück.
export async function checkRateLimit(env, key, limit, windowSeconds) {
  const now = Date.now();
  const windowMs = windowSeconds * 1000;
  try {
    const row = await env.DB.prepare(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END
       RETURNING count, reset_at`
    ).bind(key, now + windowMs, now, now, now + windowMs).first();
    const count = row ? Number(row.count) || 0 : 1;
    const resetAt = row ? Number(row.reset_at) || now + windowMs : now + windowMs;
    if (count > limit) {
      return { allowed: false, retryAfter: Math.max(1, Math.ceil((resetAt - now) / 1000)) };
    }
    return { allowed: true, retryAfter: 0 };
  } catch (e) {
    return { allowed: true, retryAfter: 0 };
  }
}

export async function auditLog(env, actorId, action, target = null, metadata = null) {
  try {
    await env.DB.prepare(
      "INSERT INTO admin_audit_log (id, actor_id, action, target, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), actorId, action, target, metadata ? JSON.stringify(metadata) : null, new Date().toISOString()).run();
  } catch (e) {}
}

export function generateTicketRef() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return "SQ-" + uint8ArrayToBase64Url(bytes).replace(/[^A-Za-z0-9]/g, "").slice(0, 10).toUpperCase();
}

export async function ensureSupportTicket(env, { userId = null, userNumber, message = null, status = null, updateMessage = false }) {
  if (!userNumber) return null;
  const existing = await env.DB.prepare("SELECT * FROM support_tickets WHERE user_number = ? ORDER BY updated_at DESC LIMIT 1").bind(userNumber).first();
  const nowIso = new Date().toISOString();
  if (existing) {
    const nextStatus = status || existing.status || "open";
    const nextTicketStatus = status || existing.ticket_status || nextStatus;
    const nextMessage = updateMessage && message !== null ? message : existing.message;
    await env.DB.prepare(
      "UPDATE support_tickets SET user_id = COALESCE(?, user_id), message = ?, status = ?, ticket_status = ?, updated_at = ? WHERE id = ?"
    ).bind(userId, nextMessage, nextStatus, nextTicketStatus, nowIso, existing.id).run();
    return await env.DB.prepare("SELECT * FROM support_tickets WHERE id = ?").bind(existing.id).first();
  }
  const id = crypto.randomUUID();
  const nextStatus = status || "open";
  const ticketRef = generateTicketRef();
  await env.DB.prepare(
    "INSERT INTO support_tickets (id, user_id, user_number, message, status, ticket_status, ticket_ref, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, userId, userNumber, message, nextStatus, nextStatus, ticketRef, nowIso, nowIso).run();
  return await env.DB.prepare("SELECT * FROM support_tickets WHERE id = ?").bind(id).first();
}
