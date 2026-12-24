// SQUALL – Cloudflare Worker (API + WebSocket-Einstieg + Static Assets)
// Nachrichtenfluss: Browser (E2EE) -> Worker -> D1 (Pflicht-Speicherung) -> Durable Object -> Empfänger

import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from "@simplewebauthn/server";

import {
  CORS_HEADERS, jsonResponse, errorResponse, readJsonBody, getBearerToken,
  normalizeProfile, normalizeBooleanFields, validateUsername,
  base64UrlToUint8Array, uint8ArrayToBase64Url, getWebAuthnConfig, parseTransports,
  storeWebAuthnChallenge, consumeWebAuthnChallenge, hashPassword, verifyPassword,
  signToken, verifyToken, verifyAdminToken, getAuthUser, resolveUserIdFromNumber,
  getSettingsMap, ensureSupportTicket
} from "./lib.js";
import { sendPushNotification, buildMessagePushPayload } from "./push.js";
import {
  storeEncryptedMessage, serializeMessage, getOwnedNumbers, getRoomMessages,
  getConversationMessages, getChatsForUser, setChatRetention, deleteChatForUser,
  deleteAllChatsForUser, markMessageViewed, purgeExpiredMessages,
  markMessagesDelivered, markRoomRead, broadcastToUsers
} from "./messages.js";

export { RealtimeHub } from "./realtime-hub.js";

const EMPTY_WEB_PUSH_KEY = "eyJrZXlfb3BzIjpbXSwiZXh0Ijp0cnVlLCJrdHkiOiJFQyIsIngiOiJYc0hhR0pDQUI2MWpkZFV3MTh4Q0MxU2czanpHVmlYcURzeVZwZ0NaYWFnIiwieSI6IjgwMGRzNkNpVU83S0ticC14dEJkRDJESy1ibXFnaDVCMlNMLWs5bDhoc0kiLCJjcnYiOiJQLTI1NiJ9";

// ---------- Link-Vorschau & OpenStreetMap-Geocoding (serverseitiger Proxy) ----------
const LINK_PREVIEW_TIMEOUT_MS = 7000;
const GEO_LOOKUP_TIMEOUT_MS = 7000;
const PREVIEW_MAX_BYTES = 300 * 1024;
const PRIVATE_HOST_RE = /^(localhost|127\.|0\.|10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1?\]?$|\[?::ffff:|\[?fe80:|\[?f[cd][0-9a-f]{2}:|.*\.local$|.*\.internal$|.*\.localhost$)/i;

function isSafePublicHttpUrl(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (!host) return false;
    if (PRIVATE_HOST_RE.test(host)) return false;
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      const parts = host.split(".").map((n) => parseInt(n, 10));
      if (parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return false;
      if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return false;
      if (parts[0] === 192 && parts[1] === 168) return false;
      if (parts[0] === 169 && parts[1] === 254) return false;
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 7000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(value) {
  if (!value) return "";
  return String(value)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function extractMetaContent(html, names) {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re1 = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${escaped}["'][^>]*content=["']([^"']*)["'][^>]*>`, "i");
    const m1 = html.match(re1);
    if (m1 && m1[1]) return decodeHtmlEntities(m1[1]);
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name|itemprop)=["']${escaped}["'][^>]*>`, "i");
    const m2 = html.match(re2);
    if (m2 && m2[1]) return decodeHtmlEntities(m2[1]);
  }
  return "";
}

function safeDecodeURIComponent(value) {
  try { return decodeURIComponent(value); } catch (e) { return value; }
}

async function buildLinkPreview(rawUrl) {
  if (!isSafePublicHttpUrl(rawUrl)) return { error: "Ungültige oder nicht erlaubte URL.", status: 400 };
  const urlObj = new URL(rawUrl);
  const headers = {
    "User-Agent": "Mozilla/5.0 (compatible; SQUALLPreview/1.0)",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.6",
    "Accept-Language": "de-DE,de;q=0.9,en;q=0.6"
  };
  let res = null;
  let finalUrl = urlObj.toString();
  try {
    // Weiterleitungen manuell prüfen, damit keine internen Adressen umgangen werden.
    for (let hop = 0; hop < 5; hop++) {
      if (!isSafePublicHttpUrl(finalUrl)) return { error: "Ungültige oder nicht erlaubte URL.", status: 400 };
      res = await fetchWithTimeout(finalUrl, { redirect: "manual", headers }, LINK_PREVIEW_TIMEOUT_MS);
      if (![301, 302, 303, 307, 308].includes(res.status)) break;
      const location = res.headers.get("location");
      if (!location) return { error: "URL konnte nicht geladen werden.", status: 502 };
      finalUrl = new URL(location, finalUrl).toString();
      res = null;
    }
  } catch (e) {
    return { error: "URL konnte nicht geladen werden.", status: 502 };
  }
  if (!res) return { error: "Zu viele Weiterleitungen.", status: 502 };
  if (!res.ok) return { error: "URL antwortet mit Fehler.", status: 502 };
  const contentType = res.headers.get("content-type") || "";
  const result = {
    url: urlObj.toString(),
    final_url: finalUrl,
    site_name: urlObj.hostname.replace(/^www\./, ""),
    title: "",
    description: "",
    image: "",
    favicon: "",
    type: contentType.includes("image/") ? "image" : "website"
  };
  if (contentType.includes("image/") && isSafePublicHttpUrl(result.final_url)) {
    result.image = result.final_url;
    result.title = safeDecodeURIComponent(urlObj.pathname.split("/").pop() || urlObj.hostname);
    return { preview: result };
  }
  if (!contentType.includes("html") && !contentType.includes("xml") && !contentType.includes("text/plain")) {
    const fileName = safeDecodeURIComponent(urlObj.pathname.split("/").pop() || urlObj.hostname);
    result.title = fileName || urlObj.hostname;
    return { preview: result };
  }
  let html = "";
  try {
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf.slice(0, PREVIEW_MAX_BYTES));
    html = new TextDecoder("utf-8").decode(bytes);
  } catch (e) {
    return { error: "URL-Inhalt konnte nicht gelesen werden.", status: 502 };
  }
  const rawTitleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  result.title = extractMetaContent(html, ["og:title", "twitter:title", "title"]) || decodeHtmlEntities(rawTitleTag ? rawTitleTag[1] : "") || urlObj.hostname;
  result.description = extractMetaContent(html, ["og:description", "twitter:description", "description"]);
  const image = extractMetaContent(html, ["og:image", "og:image:url", "twitter:image", "twitter:image:src"]);
  if (image) {
    try { result.image = new URL(image, result.final_url).toString(); } catch (e) { result.image = ""; }
  }
  result.site_name = extractMetaContent(html, ["og:site_name"]) || result.site_name;
  const faviconMatch = html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["']/i);
  if (faviconMatch && faviconMatch[1]) {
    try { result.favicon = new URL(faviconMatch[1], result.final_url).toString(); } catch (e) { result.favicon = ""; }
  }
  if (result.title.length > 160) result.title = result.title.slice(0, 157) + "...";
  if (result.description.length > 300) result.description = result.description.slice(0, 297) + "...";
  return { preview: result };
}

async function geocodeAddress(query) {
  const q = String(query || "").trim().slice(0, 240);
  if (q.length < 3) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=3&accept-language=de&q=${encodeURIComponent(q)}`;
  const res = await fetchWithTimeout(url, {
    headers: { "User-Agent": "SQUALL/3.0 (OpenStreetMap contact search)", "Accept": "application/json" }
  }, GEO_LOOKUP_TIMEOUT_MS);
  if (!res.ok) return [];
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => ({
    lat: parseFloat(row.lat),
    lon: parseFloat(row.lon),
    display_name: row.display_name || q,
    name: (row.name || (row.display_name || q).split(",")[0] || q),
    boundingbox: Array.isArray(row.boundingbox) ? row.boundingbox : null
  })).filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lon));
}

async function reverseGeocode(lat, lon) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=de&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
  const res = await fetchWithTimeout(url, {
    headers: { "User-Agent": "SQUALL/3.0 (OpenStreetMap contact search)", "Accept": "application/json" }
  }, GEO_LOOKUP_TIMEOUT_MS);
  if (!res.ok) return null;
  const row = await res.json();
  if (!row || !row.display_name) return null;
  return {
    lat: parseFloat(lat),
    lon: parseFloat(lon),
    display_name: row.display_name,
    name: (row.name || row.display_name.split(",")[0] || "Standort")
  };
}


async function handleWebSocket(request, env, url) {
  if ((request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
    return errorResponse("WebSocket-Upgrade erforderlich.", 426);
  }
  if (!env.REALTIME_HUB) {
    return errorResponse("Durable-Object-Bindung REALTIME_HUB fehlt.", 500);
  }
  const token = url.searchParams.get("token") || getBearerToken(request);
  const auth = await verifyToken(env, token);
  if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
  const profile = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(auth.id).first();
  if (!profile) return errorResponse("Profil nicht gefunden.", 404);
  if (profile.is_disabled && profile.main_number !== "11111111" && profile.main_number !== "00000000") {
    return errorResponse("Dein Konto ist derzeit deaktiviert.", 403);
  }
  const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName("user:" + auth.id));
  const doUrl = new URL("https://realtime-hub.internal/ws");
  doUrl.searchParams.set("uid", auth.id);
  doUrl.searchParams.set("uname", profile.username || "");
  const forwarded = new Request(doUrl.toString(), { method: "GET", headers: request.headers });
  return stub.fetch(forwarded);
}

async function handleApi(request, env, ctx, url) {
  const pathname = url.pathname;
  const method = request.method;

  // ---------- Health & öffentliche Einstellungen ----------
  if (pathname === "/api/health" && method === "GET") {
    return jsonResponse({
      status: "ok",
      backend: "cloudflare-d1",
      realtime: "durable-objects",
      e2ee: "client-aes-gcm-256",
      message: "Cloudflare D1/Durable Objects/R2 backend configured properly."
    });
  }

  if (pathname === "/api/settings/public" && method === "GET") {
    const settings = await getSettingsMap(env);
    const require_invite_code = !!(settings.require_invite_code && settings.require_invite_code.enabled);
    const banner_config = settings.banner_config || { enabled: false, text: "", type: "info", location: "global" };
    const maintenance_mode = settings.maintenance_mode || { enabled: false, message: "Plattform befindet sich derzeit im Wartungsmodus." };
    return jsonResponse({
      require_invite_code,
      banner_config,
      maintenance_mode,
      vapidPublicKey: env.VAPID_PUBLIC_KEY || null
    });
  }

  if (pathname === "/api/invite/verify" && method === "POST") {
    const body = await readJsonBody(request);
    const { code } = body;
    if (!code || typeof code !== "string") return errorResponse("Code ist erforderlich.", 400);
    const cleanCode = code.trim().toUpperCase();
    const invite = await env.DB.prepare("SELECT * FROM invite_codes WHERE code = ?").bind(cleanCode).first();
    if (!invite) return jsonResponse({ valid: false, error: "Ungültiger Einladungscode." }, 400);
    if (!invite.is_active || invite.used_count >= invite.max_uses) {
      return jsonResponse({ valid: false, error: "Einladungscode ist abgelaufen oder wurde bereits zu oft verwendet." }, 400);
    }
    return jsonResponse({ valid: true, message: "Einladungscode erfolgreich verifiziert!" });
  }

  // ---------- Web-Push ----------
  if (pathname === "/api/push/subscribe") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    if (method === "POST") {
      const body = await readJsonBody(request);
      const subscription = body.subscription || body;
      if (!subscription || !subscription.endpoint) return errorResponse("Ungültige Subscription-Daten.", 400);
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO push_subscriptions (user_id, subscription, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET subscription = excluded.subscription, updated_at = excluded.updated_at`
      ).bind(auth.user.id, JSON.stringify(subscription), nowIso).run();
      return jsonResponse({ success: true, user_id: auth.user.id, subscription, updated_at: nowIso });
    }
    if (method === "DELETE") {
      await env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").bind(auth.user.id).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }

  // ---------- FCM-Push (Android-App) ----------
  if (pathname === "/api/push/fcm") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    if (method === "POST") {
      const body = await readJsonBody(request);
      const token = typeof body.token === "string" ? body.token.trim() : "";
      const platform = typeof body.platform === "string" && body.platform.trim() ? body.platform.trim().slice(0, 32) : "android";
      if (!token || token.length < 20 || token.length > 4096) return errorResponse("Ungültiger FCM-Token.", 400);
      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO fcm_tokens (token, user_id, platform, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform, updated_at = excluded.updated_at`
      ).bind(token, auth.user.id, platform, nowIso).run();
      // Pro Nutzer höchstens 10 Geräte-Tokens behalten (älteste zuerst entfernen).
      await env.DB.prepare(
        `DELETE FROM fcm_tokens WHERE user_id = ? AND token NOT IN (
           SELECT token FROM fcm_tokens WHERE user_id = ? ORDER BY updated_at DESC LIMIT 10
         )`
      ).bind(auth.user.id, auth.user.id).run();
      return jsonResponse({ success: true, fcmConfigured: !!env.FIREBASE_SERVICE_ACCOUNT, updated_at: nowIso });
    }
    if (method === "DELETE") {
      let token = url.searchParams.get("token") || "";
      if (!token) {
        try {
          const body = await readJsonBody(request);
          token = typeof body.token === "string" ? body.token.trim() : "";
        } catch (e) {}
      }
      if (!token) return errorResponse("token erforderlich.", 400);
      await env.DB.prepare("DELETE FROM fcm_tokens WHERE token = ? AND user_id = ?").bind(token, auth.user.id).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }

  // ---------- Admin ----------
  if (pathname === "/api/admin/settings") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT key, value FROM system_settings").all();
      const data = ((res && res.results) || []).map((item) => {
        let value = item.value;
        try { value = JSON.parse(item.value); } catch (e) {}
        return { key: item.key, value };
      });
      return jsonResponse(data);
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const { key, value } = body;
      if (!key || value === undefined) return errorResponse("key und value erforderlich.", 400);
      await env.DB.prepare(
        `INSERT INTO system_settings (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`
      ).bind(key, JSON.stringify(value)).run();
      return jsonResponse([{ key, value }]);
    }
  }

  if (pathname === "/api/admin/support/tickets") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT * FROM support_tickets ORDER BY updated_at DESC").all();
      return jsonResponse((res && res.results) || []);
    }
    if (method === "PATCH" || method === "POST") {
      const body = await readJsonBody(request);
      const { ticket_id, user_number, status, reply_message } = body;
      let targetUserNumber = user_number;
      let ticketById = null;
      if (!targetUserNumber && ticket_id) {
        ticketById = await env.DB.prepare("SELECT * FROM support_tickets WHERE id = ?").bind(ticket_id).first();
        targetUserNumber = ticketById ? ticketById.user_number : ticket_id;
      }
      if (!targetUserNumber) return errorResponse("user_number oder ticket_id erforderlich.", 400);
      const updateStatus = status || "in_progress";
      let ticket;
      if (ticketById) {
        const nowIso = new Date().toISOString();
        await env.DB.prepare("UPDATE support_tickets SET status = ?, ticket_status = ?, updated_at = ? WHERE id = ?")
          .bind(updateStatus, updateStatus, nowIso, ticketById.id).run();
        ticket = await env.DB.prepare("SELECT * FROM support_tickets WHERE id = ?").bind(ticketById.id).first();
      } else {
        ticket = await ensureSupportTicket(env, { userNumber: targetUserNumber, status: updateStatus });
      }
      if (reply_message && typeof reply_message === "string") {
        // Support-Antworten werden NICHT im Klartext in der Nachrichtentabelle gespeichert.
        const targetUserId = await resolveUserIdFromNumber(env, targetUserNumber);
        if (targetUserId) {
          ctx.waitUntil(sendPushNotification(env, targetUserId, {
            title: "SQUALL Support",
            body: "Neue Support-Antwort erhalten",
            type: "message"
          }));
        }
      }
      return jsonResponse({ success: true, data: ticket });
    }
  }

  if (pathname === "/api/admin/invites") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT * FROM invite_codes ORDER BY created_at DESC").all();
      return jsonResponse(((res && res.results) || []).map((row) => normalizeBooleanFields(row, ["is_active"])));
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const { max_uses, code: customCode } = body;
      const code = customCode ? customCode.trim().toUpperCase() : "SQUALL-" + Math.random().toString(36).substring(2, 8).toUpperCase();
      const maxUsesNum = typeof max_uses === "number" && max_uses > 0 ? max_uses : 1;
      const nowIso = new Date().toISOString();
      try {
        await env.DB.prepare("INSERT INTO invite_codes (code, created_by, max_uses, used_count, is_active, created_at) VALUES (?, ?, ?, 0, 1, ?)")
          .bind(code, adminCtx.user.id, maxUsesNum, nowIso).run();
      } catch (e) {
        return errorResponse("Einladungscode existiert bereits.", 409);
      }
      const created = await env.DB.prepare("SELECT * FROM invite_codes WHERE code = ?").bind(code).first();
      return jsonResponse([normalizeBooleanFields(created, ["is_active"])]);
    }
    if (method === "DELETE") {
      const codeToDelete = url.searchParams.get("code");
      if (!codeToDelete) return errorResponse("code Parameter erforderlich.", 400);
      await env.DB.prepare("DELETE FROM invite_codes WHERE code = ?").bind(codeToDelete).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }

  if (pathname === "/api/admin/stats" && method === "GET") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    const countRows = await env.DB.batch([
      env.DB.prepare("SELECT COUNT(*) AS c FROM profiles"),
      env.DB.prepare("SELECT COUNT(*) AS c FROM disposable_numbers"),
      env.DB.prepare("SELECT COUNT(*) AS c FROM messages")
    ]);
    const getCount = (result) => {
      const row = result && result.results && result.results[0];
      return row ? Number(row.c) || 0 : 0;
    };
    let storageCount = 0;
    let storageSizeBytes = 0;
    if (env.FILES) {
      try {
        let cursor;
        do {
          const listRes = await env.FILES.list({ limit: 1000, cursor });
          const objects = listRes.objects || [];
          storageCount += objects.length;
          for (const obj of objects) storageSizeBytes += obj.size || 0;
          cursor = listRes.truncated ? listRes.cursor : undefined;
        } while (cursor);
      } catch (e) {}
    }
    return jsonResponse({
      activeUsers: getCount(countRows[0]),
      burnerNumbers: getCount(countRows[1]),
      messageCount: getCount(countRows[2]),
      storageCount,
      storageSizeBytes
    });
  }

  if (pathname === "/api/admin/users" && method === "GET") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    const res = await env.DB.prepare("SELECT id, username, main_number, is_disabled, is_admin, created_at FROM profiles ORDER BY created_at DESC").all();
    return jsonResponse(((res && res.results) || []).map((row) => normalizeBooleanFields(row, ["is_disabled", "is_admin"])));
  }

  if (pathname === "/api/admin/users/toggle-freeze" && method === "POST") {
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    if (!adminCtx) return errorResponse("Zugriff verweigert. Admin-Rechte erforderlich.", 403);
    const body = await readJsonBody(request);
    const { user_id, is_disabled } = body;
    if (!user_id || is_disabled === undefined) return errorResponse("user_id und is_disabled erforderlich.", 400);
    const targetDisabledState = is_disabled === true || is_disabled === "true" || is_disabled === 1 ? 1 : 0;
    await env.DB.prepare("UPDATE profiles SET is_disabled = ? WHERE id = ?").bind(targetDisabledState, user_id).run();
    const updated = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(user_id).first();
    return jsonResponse([normalizeProfile(updated)]);
  }

  // ---------- Auth ----------
  if (pathname === "/api/auth/register" && method === "POST") {
    const body = await readJsonBody(request);
    const { username, password, main_number, encrypted_private_key, public_key, invite_code } = body;
    if (!username || !password || !main_number || !encrypted_private_key || !public_key) {
      return errorResponse("Fehlende Felder für Registrierung.", 400);
    }
    if (typeof username !== "string" || typeof password !== "string" || typeof main_number !== "string") {
      return errorResponse("Ungültige Registrierungsdaten.", 400);
    }
    if (username.length < 3 || username.length > 30 || !/^[A-Za-z0-9_.-]+$/.test(username)) {
      return errorResponse("Nutzername muss 3 bis 30 Zeichen lang sein (erlaubt: Buchstaben, Zahlen, _ . -).", 400);
    }
    if (!/^\d{8}$/.test(main_number)) {
      return errorResponse("Die Haupt-ID muss aus genau 8 Ziffern bestehen.", 400);
    }
    const adminCtx = await verifyAdminToken(env, getBearerToken(request));
    const createdByAdmin = !!adminCtx;
    if (!createdByAdmin) {
      const valRes = validateUsername(username);
      if (!valRes.valid) return errorResponse(valRes.error, 400);
    }
    const settings = await getSettingsMap(env);
    const requireInvite = !!(settings.require_invite_code && settings.require_invite_code.enabled);
    const isMaintenance = !!(settings.maintenance_mode && settings.maintenance_mode.enabled);
    if (isMaintenance) {
      return errorResponse("Plattform befindet sich derzeit im Wartungsmodus. Registrierungen sind vorübergehend deaktiviert.", 503);
    }
    let verifiedInviteRecord = null;
    if (requireInvite || invite_code) {
      if (!invite_code) return errorResponse("Einladungscode erforderlich.", 400);
      const cleanCode = String(invite_code).trim().toUpperCase();
      const invite = await env.DB.prepare("SELECT * FROM invite_codes WHERE code = ?").bind(cleanCode).first();
      if (!invite || !invite.is_active || invite.used_count >= invite.max_uses) {
        return errorResponse("Ungültiger oder abgelaufener Einladungscode.", 400);
      }
      verifiedInviteRecord = invite;
    }
    const existingUser = await env.DB.prepare("SELECT id FROM users WHERE lower(username) = lower(?)").bind(username).first();
    if (existingUser) return errorResponse("Nutzername ist bereits vergeben.", 409);
    const existingNumber = await env.DB.prepare("SELECT id FROM profiles WHERE main_number = ?").bind(main_number).first();
    if (existingNumber) return errorResponse("Diese Haupt-ID ist bereits vergeben.", 409);
    const userId = crypto.randomUUID();
    const passwordHash = await hashPassword(password);
    const nowIso = new Date().toISOString();
    const isOwnerArien = String(username).toLowerCase().trim() === "arien";
    const userRole = isOwnerArien ? "admin" : (createdByAdmin && body.role ? body.role : "user");
    const userIsAdmin = userRole === "admin" || isOwnerArien;
    try {
      await env.DB.batch([
        env.DB.prepare("INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)").bind(userId, username, passwordHash, nowIso),
        env.DB.prepare(
          `INSERT INTO profiles (id, username, main_number, encrypted_private_key, public_key, is_disabled, is_admin, role, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)`
        ).bind(userId, username, main_number, encrypted_private_key, public_key, userIsAdmin ? 1 : 0, userRole, nowIso)
      ]);
    } catch (e) {
      return errorResponse("Profil konnte nicht angelegt werden. Nutzername oder ID ist bereits vergeben.", 409);
    }
    if (verifiedInviteRecord) {
      await env.DB.prepare(
        `UPDATE invite_codes
         SET used_count = used_count + 1,
             is_active = CASE WHEN used_count + 1 >= max_uses THEN 0 ELSE 1 END
         WHERE code = ?`
      ).bind(verifiedInviteRecord.code).run();
    }
    const profileRow = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(userId).first();
    const accessToken = await signToken(env, { id: userId, username });
    return jsonResponse({
      user: { id: userId, username, main_number },
      profile: normalizeProfile(profileRow),
      access_token: accessToken
    });
  }

  if (pathname === "/api/auth/login" && method === "POST") {
    const body = await readJsonBody(request);
    const { identifier, password } = body;
    if (!identifier || !password) return errorResponse("Nutzername/ID und Passwort erforderlich.", 400);
    const settings = await getSettingsMap(env);
    const isMaintenance = !!(settings.maintenance_mode && settings.maintenance_mode.enabled);
    if (isMaintenance) {
      let checkProfile = null;
      if (/^\d{8}$/.test(identifier)) {
        checkProfile = await env.DB.prepare("SELECT is_admin FROM profiles WHERE main_number = ?").bind(identifier).first();
      } else {
        checkProfile = await env.DB.prepare("SELECT is_admin FROM profiles WHERE lower(username) = lower(?)").bind(identifier).first();
      }
      if (!checkProfile || !checkProfile.is_admin) {
        return errorResponse("Plattform befindet sich derzeit im Wartungsmodus. Anmeldungen sind nur für Administratoren gestattet.", 503);
      }
    }
    let resolvedUsername = identifier;
    if (/^\d{8}$/.test(identifier)) {
      const profList = await env.DB.prepare("SELECT username, is_disabled FROM profiles WHERE main_number = ?").bind(identifier).first();
      if (!profList) return errorResponse("Kein Profil zu dieser Haupt-ID gefunden.", 404);
      if (profList.is_disabled && identifier !== "11111111" && identifier !== "00000000") {
        return errorResponse("Dein Konto ist derzeit deaktiviert. Bitte kontaktiere den Support oder reaktiviere es.", 403);
      }
      resolvedUsername = profList.username;
    }
    const userRow = await env.DB.prepare("SELECT * FROM users WHERE lower(username) = lower(?)").bind(resolvedUsername).first();
    if (!userRow) return errorResponse("Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.", 400);
    const passwordOk = await verifyPassword(password, userRow.password_hash);
    if (!passwordOk) return errorResponse("Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.", 400);
    const profileRow = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(userRow.id).first();
    if (!profileRow) return errorResponse("Nutzerprofil nicht gefunden.", 404);
    const profile = normalizeProfile(profileRow);
    if (profile.is_disabled && profile.main_number !== "11111111" && profile.main_number !== "00000000") {
      return errorResponse("Dein Konto ist derzeit deaktiviert.", 403);
    }
    const accessToken = await signToken(env, { id: userRow.id, username: profile.username });
    return jsonResponse({
      user: { id: userRow.id, username: profile.username, main_number: profile.main_number },
      profile,
      access_token: accessToken
    });
  }

  if (pathname === "/api/auth/deactivate" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    if (!body.user_id || auth.user.id !== body.user_id) return errorResponse("Keine Berechtigung für diese Aktion.", 403);
    const result = await env.DB.prepare("UPDATE profiles SET is_disabled = 1 WHERE id = ?").bind(body.user_id).run();
    if (!result || !result.success) return errorResponse("Konto konnte nicht deaktiviert werden.", 500);
    return jsonResponse({ success: true, message: "Konto erfolgreich deaktiviert." });
  }

  if (pathname === "/api/auth/delete-account" && (method === "POST" || method === "DELETE")) {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    if (!body.user_id || auth.user.id !== body.user_id) return errorResponse("Keine Berechtigung für diese Aktion.", 403);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM messages WHERE sender_id = ? OR recipient_id = ?").bind(body.user_id, body.user_id),
      env.DB.prepare("DELETE FROM chat_user_state WHERE user_id = ?").bind(body.user_id),
      env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").bind(body.user_id),
      env.DB.prepare("DELETE FROM fcm_tokens WHERE user_id = ?").bind(body.user_id),
      env.DB.prepare("DELETE FROM user_contacts WHERE user_id = ?").bind(body.user_id),
      env.DB.prepare("DELETE FROM disposable_numbers WHERE user_id = ?").bind(body.user_id),
      env.DB.prepare("DELETE FROM support_tickets WHERE user_id = ?").bind(body.user_id),
      env.DB.prepare("DELETE FROM profiles WHERE id = ?").bind(body.user_id),
      env.DB.prepare("DELETE FROM users WHERE id = ?").bind(body.user_id)
    ]);
    return jsonResponse({ success: true, message: "Konto unwiderruflich gelöscht." });
  }

  // ---------- Passkeys (WebAuthn) ----------
  if (pathname === "/api/passkeys/register/options" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const profile = auth.profile;
    const existing = await env.DB.prepare("SELECT * FROM passkeys WHERE user_id = ?").bind(auth.user.id).all();
    const passkeys = (existing && existing.results) || [];
    const { rpID } = getWebAuthnConfig(env, request);
    const options = await generateRegistrationOptions({
      rpName: "SQUALL",
      rpID,
      userName: profile.username,
      userDisplayName: profile.display_name || profile.username,
      userID: new TextEncoder().encode(auth.user.id),
      attestationType: "none",
      excludeCredentials: passkeys.map((p) => ({ id: p.credential_id, transports: parseTransports(p.transports) })),
      authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" }
    });
    const flowId = await storeWebAuthnChallenge(env, { userId: auth.user.id, type: "register", challenge: options.challenge });
    return jsonResponse({ flowId, options });
  }

  if (pathname === "/api/passkeys/register/verify" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const { flowId, response, name } = body;
    if (!flowId || !response) return errorResponse("flowId und response erforderlich.", 400);
    const challengeRow = await consumeWebAuthnChallenge(env, flowId, "register");
    if (!challengeRow || challengeRow.user_id !== auth.user.id) {
      return errorResponse("Passkey-Anfrage ist abgelaufen. Bitte erneut starten.", 400);
    }
    const { rpID, origin } = getWebAuthnConfig(env, request);
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: false
      });
    } catch (e) {
      return errorResponse(e.message || "Passkey konnte nicht verifiziert werden.", 400);
    }
    if (!verification.verified || !verification.registrationInfo) {
      return errorResponse("Passkey konnte nicht verifiziert werden.", 400);
    }
    const info = verification.registrationInfo;
    const credential = info.credential;
    const passkeyId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const passkeyName = (name && String(name).trim().slice(0, 60)) || "Passkey";
    try {
      await env.DB.prepare(
        `INSERT INTO passkeys
          (id, user_id, credential_id, public_key, counter, transports, device_type, backed_up, name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        passkeyId, auth.user.id, credential.id, uint8ArrayToBase64Url(credential.publicKey),
        credential.counter || 0, JSON.stringify(credential.transports || []),
        info.credentialDeviceType || null, info.credentialBackedUp ? 1 : 0, passkeyName, nowIso
      ).run();
    } catch (e) {
      return errorResponse("Dieser Passkey ist bereits registriert.", 409);
    }
    return jsonResponse({
      verified: true,
      passkey: {
        id: passkeyId,
        name: passkeyName,
        device_type: info.credentialDeviceType || null,
        backed_up: !!info.credentialBackedUp,
        created_at: nowIso
      }
    });
  }

  if (pathname === "/api/passkeys") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    if (method === "GET") {
      const res = await env.DB.prepare(
        "SELECT id, name, device_type, backed_up, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at DESC"
      ).bind(auth.user.id).all();
      return jsonResponse(((res && res.results) || []).map((row) => normalizeBooleanFields(row, ["backed_up"])));
    }
    if (method === "DELETE") {
      const passkeyId = url.searchParams.get("id");
      if (!passkeyId) return errorResponse("id erforderlich.", 400);
      await env.DB.prepare("DELETE FROM passkeys WHERE id = ? AND user_id = ?").bind(passkeyId, auth.user.id).run();
      return jsonResponse({ success: true });
    }
  }

  if (pathname === "/api/passkeys/login/options" && method === "POST") {
    const body = await readJsonBody(request);
    const identifier = body.identifier ? String(body.identifier).trim() : "";
    let userId = null;
    let allowCredentials = [];
    if (identifier) {
      let profile = null;
      if (/^\d{8}$/.test(identifier)) {
        profile = await env.DB.prepare("SELECT id FROM profiles WHERE main_number = ?").bind(identifier).first();
      } else {
        profile = await env.DB.prepare("SELECT id FROM profiles WHERE lower(username) = lower(?)").bind(identifier).first();
      }
      if (!profile) return errorResponse("Kein Konto zu dieser ID gefunden.", 404);
      userId = profile.id;
      const res = await env.DB.prepare("SELECT credential_id, transports FROM passkeys WHERE user_id = ?").bind(userId).all();
      const passkeys = (res && res.results) || [];
      if (passkeys.length === 0) {
        return errorResponse("Für dieses Konto ist noch kein Passkey eingerichtet. Lege ihn zuerst in den Einstellungen an.", 404);
      }
      allowCredentials = passkeys.map((p) => ({ id: p.credential_id, transports: parseTransports(p.transports) }));
    }
    const { rpID } = getWebAuthnConfig(env, request);
    const options = await generateAuthenticationOptions({ rpID, allowCredentials, userVerification: "preferred" });
    const flowId = await storeWebAuthnChallenge(env, { userId, type: "login", challenge: options.challenge });
    return jsonResponse({ flowId, options });
  }

  if (pathname === "/api/passkeys/login/verify" && method === "POST") {
    const body = await readJsonBody(request);
    const { flowId, response } = body;
    if (!flowId || !response || !response.id) return errorResponse("flowId und response erforderlich.", 400);
    const challengeRow = await consumeWebAuthnChallenge(env, flowId, "login");
    if (!challengeRow) return errorResponse("Passkey-Anfrage ist abgelaufen. Bitte erneut starten.", 400);
    const passkey = await env.DB.prepare("SELECT * FROM passkeys WHERE credential_id = ?").bind(response.id).first();
    if (!passkey) return errorResponse("Unbekannter Passkey.", 404);
    if (challengeRow.user_id && challengeRow.user_id !== passkey.user_id) {
      return errorResponse("Passkey gehört nicht zu diesem Konto.", 403);
    }
    const { rpID, origin } = getWebAuthnConfig(env, request);
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: passkey.credential_id,
          publicKey: base64UrlToUint8Array(passkey.public_key),
          counter: passkey.counter || 0,
          transports: parseTransports(passkey.transports)
        },
        requireUserVerification: false
      });
    } catch (e) {
      return errorResponse(e.message || "Passkey-Anmeldung fehlgeschlagen.", 400);
    }
    if (!verification.verified) return errorResponse("Passkey-Anmeldung fehlgeschlagen.", 400);
    const nowIso = new Date().toISOString();
    await env.DB.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?")
      .bind(verification.authenticationInfo.newCounter, nowIso, passkey.id).run();
    const userRow = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(passkey.user_id).first();
    const profileRow = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(passkey.user_id).first();
    if (!userRow || !profileRow) return errorResponse("Konto nicht gefunden.", 404);
    const profile = normalizeProfile(profileRow);
    if (profile.is_disabled && profile.main_number !== "11111111" && profile.main_number !== "00000000") {
      return errorResponse("Dein Konto ist derzeit deaktiviert.", 403);
    }
    const settings = await getSettingsMap(env);
    if (settings.maintenance_mode && settings.maintenance_mode.enabled && !profile.is_admin) {
      return errorResponse("Plattform befindet sich derzeit im Wartungsmodus. Anmeldungen sind nur für Administratoren gestattet.", 503);
    }
    const accessToken = await signToken(env, { id: userRow.id, username: profile.username });
    return jsonResponse({
      user: { id: userRow.id, username: profile.username, main_number: profile.main_number },
      profile,
      access_token: accessToken,
      passkey: true
    });
  }

  // ---------- Support-Tickets ----------
  if (pathname === "/api/support-route" && method === "POST") {
    return errorResponse("Support läuft ausschließlich über /api/support/tickets.", 410);
  }

  if (pathname === "/api/support/tickets") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    if (method === "GET") {
      const res = await env.DB.prepare(
        "SELECT * FROM support_tickets WHERE user_id = ? OR user_number = ? ORDER BY updated_at DESC"
      ).bind(auth.user.id, auth.profile.main_number).all();
      return jsonResponse((res && res.results) || []);
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const subject = (body.subject || "").toString().trim().slice(0, 120);
      const category = (body.category || "Allgemein").toString().trim().slice(0, 40);
      const message = (body.message || "").toString().trim();
      if (!subject || !message) return errorResponse("Betreff und Nachricht sind erforderlich.", 400);
      if (message.length > 5000) return errorResponse("Die Nachricht darf maximal 5000 Zeichen lang sein.", 400);
      const ticketId = crypto.randomUUID();
      const nowIso = new Date().toISOString();
      const ticketMessage = `[${category}] ${subject}\n\n${message}`;
      await env.DB.prepare(
        `INSERT INTO support_tickets
          (id, user_id, user_number, message, subject, category, status, ticket_status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'open', 'open', ?, ?)`
      ).bind(ticketId, auth.user.id, auth.profile.main_number, ticketMessage, subject, category, nowIso, nowIso).run();
      const ticket = await env.DB.prepare("SELECT * FROM support_tickets WHERE id = ?").bind(ticketId).first();
      return jsonResponse({ success: true, ticket }, 201);
    }
  }

  // ---------- Profile ----------
  if (pathname === "/api/profiles/resolve" && method === "GET") {
    const rawSearch = url.searchParams.get("number") || url.searchParams.get("username") || url.searchParams.get("id");
    if (!rawSearch) return errorResponse("Nummer oder Nutzername erforderlich.", 400);
    const cleanSearch = rawSearch.trim();
    if (cleanSearch === "111111" || cleanSearch === "11111111" || cleanSearch === "000000" || cleanSearch === "00000000" || cleanSearch.toLowerCase() === "support") {
      const supp = await env.DB.prepare("SELECT public_key, display_name, avatar_url, share_profile, username, bio FROM profiles WHERE main_number = ?").bind("11111111").first();
      if (supp && supp.public_key && supp.public_key.length > 10) {
        return jsonResponse({
          number: "11111111", username: supp.username || "support", public_key: supp.public_key,
          display_name: supp.display_name || "Offizieller Support", avatar_url: supp.avatar_url || null,
          bio: supp.bio || "", share_profile: true, isSupport: true, is_disabled: false, isBurner: false
        });
      }
      return jsonResponse({
        number: "11111111", username: "support", public_key: EMPTY_WEB_PUSH_KEY,
        display_name: "Offizieller Support", avatar_url: null, bio: "", share_profile: true,
        isSupport: true, is_disabled: false, isBurner: false
      });
    }
    let profile = null;
    if (/^\d{8}$/.test(cleanSearch)) {
      profile = await env.DB.prepare("SELECT public_key, display_name, avatar_url, share_profile, is_disabled, username, main_number, bio FROM profiles WHERE main_number = ?").bind(cleanSearch).first();
    } else {
      profile = await env.DB.prepare("SELECT public_key, display_name, avatar_url, share_profile, is_disabled, username, main_number, bio FROM profiles WHERE lower(username) = lower(?)").bind(cleanSearch).first();
    }
    if (profile) {
      const isProfDisabled = !!profile.is_disabled;
      if (isProfDisabled && profile.main_number !== "11111111" && profile.main_number !== "00000000") {
        return errorResponse("Dieses Konto ist deaktiviert.", 403);
      }
      const isShared = profile.share_profile !== 0 && profile.share_profile !== false;
      return jsonResponse({
        number: profile.main_number, username: profile.username, public_key: profile.public_key,
        display_name: isShared ? profile.display_name || null : null,
        avatar_url: isShared ? profile.avatar_url || null : null,
        bio: isShared ? (profile.bio || "") : "",
        share_profile: isShared, isBurner: false
      });
    }
    const burner = await env.DB.prepare(
      `SELECT d.user_id, d.expires_at, p.public_key, p.display_name, p.avatar_url, p.share_profile, p.is_disabled, p.username, p.bio
       FROM disposable_numbers d JOIN profiles p ON p.id = d.user_id
       WHERE d.burner_number = ? AND d.active = 1`
    ).bind(cleanSearch).first();
    if (burner) {
      if (burner.expires_at && new Date(burner.expires_at) <= new Date()) {
        return errorResponse("Diese Einweg-Nummer ist abgelaufen.", 410);
      }
      if (burner.is_disabled) return errorResponse("Inhaber-Konto ist deaktiviert.", 403);
      if (burner.public_key) {
        const isShared = burner.share_profile !== 0 && burner.share_profile !== false;
        return jsonResponse({
          number: cleanSearch, username: burner.username, public_key: burner.public_key,
          display_name: isShared ? burner.display_name || null : null,
          avatar_url: isShared ? burner.avatar_url || null : null,
          bio: isShared ? (burner.bio || "") : "",
          share_profile: isShared, isBurner: true
        });
      }
    }
    return errorResponse("Nummer nicht gefunden oder inaktiv.", 404);
  }

  if (pathname === "/api/profiles/update" && (method === "PATCH" || method === "POST")) {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const sets = [];
    const values = [];
    if (body.display_name !== undefined) { sets.push("display_name = ?"); values.push(String(body.display_name).slice(0, 60)); }
    if (body.avatar_url !== undefined) { sets.push("avatar_url = ?"); values.push(String(body.avatar_url).slice(0, 1000)); }
    if (body.bio !== undefined) { sets.push("bio = ?"); values.push(String(body.bio).slice(0, 160)); }
    if (body.share_profile !== undefined) { sets.push("share_profile = ?"); values.push(body.share_profile ? 1 : 0); }
    if (body.read_receipts_enabled !== undefined) { sets.push("read_receipts_enabled = ?"); values.push(body.read_receipts_enabled ? 1 : 0); }
    if (body.public_key !== undefined) { sets.push("public_key = ?"); values.push(body.public_key); }
    if (body.encrypted_private_key !== undefined) { sets.push("encrypted_private_key = ?"); values.push(body.encrypted_private_key); }
    if (sets.length > 0) {
      values.push(auth.user.id);
      await env.DB.prepare(`UPDATE profiles SET ${sets.join(", ")} WHERE id = ?`).bind(...values).run();
    }
    const updated = await env.DB.prepare("SELECT * FROM profiles WHERE id = ?").bind(auth.user.id).first();
    return jsonResponse([normalizeProfile(updated)]);
  }

  // ---------- Link-Vorschau (OG-Metadaten) ----------
  if (pathname === "/api/link-preview" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const target = url.searchParams.get("url") || "";
    if (!target) return errorResponse("url erforderlich.", 400);
    const result = await buildLinkPreview(target);
    if (result.error) return errorResponse(result.error, result.status || 400);
    return jsonResponse(result.preview);
  }

  // ---------- OpenStreetMap: Adresssuche & Reverse-Geocoding ----------
  if (pathname === "/api/geo/search" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const q = url.searchParams.get("q") || "";
    try {
      const results = await geocodeAddress(q);
      return jsonResponse({ results });
    } catch (e) {
      return errorResponse("Adresssuche fehlgeschlagen.", 502);
    }
  }

  if (pathname === "/api/geo/reverse" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const lat = parseFloat(url.searchParams.get("lat") || "");
    const lon = parseFloat(url.searchParams.get("lon") || "");
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return errorResponse("Gültige Koordinaten erforderlich.", 400);
    }
    try {
      const result = await reverseGeocode(lat, lon);
      return jsonResponse(result || { lat, lon, display_name: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, name: "Standort" });
    } catch (e) {
      return errorResponse("Standortsuche fehlgeschlagen.", 502);
    }
  }

  // ---------- Kontakte ----------
  if (pathname === "/api/contacts") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT * FROM user_contacts WHERE user_id = ?").bind(auth.user.id).all();
      return jsonResponse((res && res.results) || []);
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const contact_number = typeof body.contact_number === "string" ? body.contact_number.trim() : "";
      const nickname = body.nickname ? String(body.nickname).slice(0, 80) : null;
      if (!contact_number) return errorResponse("contact_number erforderlich.", 400);
      const existing = await env.DB.prepare("SELECT id FROM user_contacts WHERE user_id = ? AND contact_number = ?").bind(auth.user.id, contact_number).first();
      let contactId;
      if (existing) {
        contactId = existing.id;
        await env.DB.prepare("UPDATE user_contacts SET nickname = ? WHERE id = ?").bind(nickname, contactId).run();
      } else {
        contactId = crypto.randomUUID();
        await env.DB.prepare("INSERT INTO user_contacts (id, user_id, contact_number, nickname, created_at) VALUES (?, ?, ?, ?, ?)")
          .bind(contactId, auth.user.id, contact_number, nickname, new Date().toISOString()).run();
      }
      const targetUserId = await resolveUserIdFromNumber(env, contact_number);
      if (targetUserId && targetUserId !== auth.user.id) {
        ctx.waitUntil(sendPushNotification(env, targetUserId, { title: "SQUALL", body: "Neuer Kontakt hat sich verbunden", type: "contact" }));
      }
      const row = await env.DB.prepare("SELECT * FROM user_contacts WHERE id = ?").bind(contactId).first();
      return jsonResponse([row]);
    }
    if (method === "DELETE") {
      const contactNumber = url.searchParams.get("contact_number");
      if (!contactNumber) return errorResponse("contact_number erforderlich.", 400);
      await env.DB.prepare("DELETE FROM user_contacts WHERE user_id = ? AND contact_number = ?").bind(auth.user.id, contactNumber).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }

  // ---------- Burner-Nummern ----------
  if (pathname === "/api/burners") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    if (method === "GET") {
      const res = await env.DB.prepare("SELECT * FROM disposable_numbers WHERE user_id = ?").bind(auth.user.id).all();
      return jsonResponse(((res && res.results) || []).map((row) => normalizeBooleanFields(row, ["active"])));
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      const burnerNumber = typeof body.burner_number === "string" ? body.burner_number.trim() : "";
      if (!burnerNumber || !/^\d{8}$/.test(burnerNumber)) return errorResponse("Gültige 8-stellige burner_number erforderlich.", 400);
      const id = body.id || crypto.randomUUID();
      const active = body.active === false || body.active === 0 || body.active === "false" ? 0 : 1;
      try {
        await env.DB.prepare("INSERT INTO disposable_numbers (id, user_id, burner_number, active, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(id, auth.user.id, burnerNumber, active, body.expires_at || null, new Date().toISOString()).run();
      } catch (e) {
        return errorResponse("Einweg-Nummer konnte nicht erstellt werden (bereits vergeben?).", 409);
      }
      const row = await env.DB.prepare("SELECT * FROM disposable_numbers WHERE id = ?").bind(id).first();
      return jsonResponse([normalizeBooleanFields(row, ["active"])]);
    }
    if (method === "DELETE") {
      const burnerId = url.searchParams.get("id");
      if (!burnerId) return errorResponse("id erforderlich.", 400);
      await env.DB.prepare("DELETE FROM disposable_numbers WHERE id = ? AND user_id = ?").bind(burnerId, auth.user.id).run();
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
  }

  // ---------- Nachrichten: Senden (D1 zuerst, dann DO-Broadcast) ----------
  if (pathname === "/api/messages" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    if (!body.recipient_number || !body.encrypted_payload) {
      return errorResponse("recipient_number und encrypted_payload erforderlich.", 400);
    }
    const owned = await getOwnedNumbers(env, auth.user.id);
    let senderNumber = typeof body.sender_number === "string" ? body.sender_number.trim() : "";
    if (!senderNumber || !owned.includes(senderNumber)) senderNumber = owned[0] || auth.profile.main_number;
    // 1) Pflicht: erst in D1 speichern
    const stored = await storeEncryptedMessage(env, {
      senderId: auth.user.id,
      senderNumber,
      recipientNumber: String(body.recipient_number),
      encryptedPayload: body.encrypted_payload
    });
    // 2) Danach Echtzeit-Broadcast über die Durable Objects
    await broadcastToUsers(env, [auth.user.id, stored.recipientId], { type: "message", message: stored.message });
    if (stored.recipientId !== auth.user.id) {
      const messageType = String(body.message_type || body.type || "message");
      const isCallOffer = messageType === "call" || messageType === "call-offer";
      // Übrige Call-Signale (ICE-Kandidaten, Antwort, Auflegen) sollen keine Push-Flut auslösen.
      if (messageType !== "call-signal") {
        const pushPayload = buildMessagePushPayload({
          senderProfile: auth.profile,
          senderNumber: stored.senderNumber,
          roomId: stored.roomId,
          messageId: stored.message.id,
          isCall: isCallOffer
        });
        ctx.waitUntil(sendPushNotification(env, stored.recipientId, pushPayload));
      }
    }
    return jsonResponse(stored.message, 201);
  }

  if (pathname === "/api/messages" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const roomId = url.searchParams.get("room_id");
    if (roomId) {
      return jsonResponse(await getRoomMessages(env, {
        userId: auth.user.id, roomId, limit: url.searchParams.get("limit"), before: url.searchParams.get("before")
      }));
    }
    const recipientNumber = url.searchParams.get("recipient_number");
    if (recipientNumber) {
      const owned = await getOwnedNumbers(env, auth.user.id);
      if (!owned.includes(recipientNumber)) return errorResponse("Kein Zugriff auf diese Nachrichten.", 403);
      const nowIso = new Date().toISOString();
      const res = await env.DB.prepare(
        "SELECT * FROM messages WHERE recipient_id = ? AND (expires_at IS NULL OR expires_at > ?) AND viewed_at IS NULL ORDER BY created_at ASC"
      ).bind(auth.user.id, nowIso).all();
      return jsonResponse(((res && res.results) || []).map(serializeMessage));
    }
    return errorResponse("room_id oder recipient_number erforderlich.", 400);
  }

  // ---------- Ausstehende Call-Signale (z. B. nach Kaltstart oder Benachrichtigung) ----------
  if (pathname === "/api/messages/pending" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const sinceRaw = url.searchParams.get("since");
    const sinceMs = sinceRaw ? Date.parse(sinceRaw) : NaN;
    const nowMs = Date.now();
    const maxAgeMs = 120000;
    const effectiveSinceMs = Number.isFinite(sinceMs) && sinceMs <= nowMs ? Math.max(sinceMs, nowMs - maxAgeMs) : nowMs - 60000;
    const sinceIso = new Date(effectiveSinceMs).toISOString();
    const nowIso = new Date(nowMs).toISOString();
    const res = await env.DB.prepare(
      `SELECT * FROM messages
       WHERE recipient_id = ? AND created_at >= ? AND (expires_at IS NULL OR expires_at > ?)
       ORDER BY created_at ASC LIMIT 50`
    ).bind(auth.user.id, sinceIso, nowIso).all();
    return jsonResponse(((res && res.results) || []).map(serializeMessage));
  }

  if (pathname === "/api/messages" && method === "DELETE") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const msgId = url.searchParams.get("id");
    if (!msgId) return errorResponse("id erforderlich.", 400);
    const row = await env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(msgId).first();
    if (!row) return new Response(null, { status: 204, headers: CORS_HEADERS });
    if (row.sender_id !== auth.user.id && row.recipient_id !== auth.user.id) {
      return errorResponse("Keine Berechtigung für diese Nachricht.", 403);
    }
    await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(msgId).run();
    await broadcastToUsers(env, [row.sender_id, row.recipient_id], {
      type: "message_deleted", id: row.id, room_id: row.room_id, reason: "deleted"
    });
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  // ---------- Zustell- & Lesebestätigungen ----------
  if (pathname === "/api/messages/delivered" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const result = await markMessagesDelivered(env, { userId: auth.user.id, messageIds: body.message_ids });
    for (const group of result.groups || []) {
      await broadcastToUsers(env, [group.sender_id], {
        type: "message_receipt",
        status: "delivered",
        room_id: group.room_id,
        message_ids: group.message_ids,
        delivered_at: group.delivered_at
      });
    }
    const updated = (result.groups || []).reduce((sum, group) => sum + group.message_ids.length, 0);
    return jsonResponse({ success: true, updated, delivered_at: result.delivered_at || null });
  }

  if (pathname === "/api/messages/read" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const result = await markRoomRead(env, { userId: auth.user.id, roomId: body.room_id });
    for (const group of result.groups || []) {
      await broadcastToUsers(env, [group.sender_id], {
        type: "message_receipt",
        status: "read",
        room_id: group.room_id,
        message_ids: group.message_ids,
        read_at: group.read_at,
        delivered_at: group.delivered_at
      });
    }
    const updated = (result.groups || []).reduce((sum, group) => sum + group.message_ids.length, 0);
    return jsonResponse({
      success: true,
      updated,
      read_receipts_enabled: result.read_receipts_enabled !== false,
      read_at: result.read_at || null
    });
  }

  // ---------- Nachricht als angesehen markieren (View-Once -> Löschen) ----------
  const viewedMatch = pathname.match(/^\/api\/messages\/([^/]+)\/viewed$/);
  if (viewedMatch && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const result = await markMessageViewed(env, { userId: auth.user.id, messageId: decodeURIComponent(viewedMatch[1]) });
    if (result.deleted) {
      await broadcastToUsers(env, result.participants, {
        type: "message_deleted", id: result.id, room_id: result.room_id, reason: "viewed"
      });
    }
    return jsonResponse({ success: true, deleted: !!result.deleted, already_deleted: !!result.already_deleted });
  }

  // ---------- Verlauf: Konversation mit Peer (Nummer, Burner oder Nutzername) ----------
  const convMatch = pathname.match(/^\/api\/conversations\/([^/]+)\/messages$/);
  if (convMatch && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const result = await getConversationMessages(env, {
      userId: auth.user.id,
      peerParam: decodeURIComponent(convMatch[1]),
      limit: url.searchParams.get("limit"),
      before: url.searchParams.get("before")
    });
    return jsonResponse(result);
  }

  const roomMsgMatch = pathname.match(/^\/api\/rooms\/([^/]+)\/messages$/);
  if (roomMsgMatch && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    return jsonResponse(await getRoomMessages(env, {
      userId: auth.user.id,
      roomId: decodeURIComponent(roomMsgMatch[1]),
      limit: url.searchParams.get("limit"),
      before: url.searchParams.get("before")
    }));
  }

  // ---------- Chats & Aufbewahrung ----------
  if (pathname === "/api/chats" && method === "GET") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    return jsonResponse(await getChatsForUser(env, auth.user.id));
  }

  if (pathname === "/api/chats" && method === "DELETE") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const result = await deleteAllChatsForUser(env, auth.user.id);
    for (const room of result.rooms) {
      await broadcastToUsers(env, room.participants, { type: "chat_deleted", room_id: room.room_id, cleared_before: new Date().toISOString(), deleted_by: auth.user.id });
    }
    return jsonResponse({ success: true, deleted_rooms: result.deleted_rooms });
  }

  const retentionMatch = pathname.match(/^\/api\/chats\/([^/]+)\/retention$/);
  if (retentionMatch && (method === "PUT" || method === "POST")) {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const result = await setChatRetention(env, {
      userId: auth.user.id,
      roomId: decodeURIComponent(retentionMatch[1]),
      retentionMode: body.retention_mode || body.mode,
      retentionSeconds: body.retention_seconds !== undefined ? body.retention_seconds : body.seconds
    });
    const updatePayload = {
      type: "chat_updated",
      room_id: result.room_id,
      retention_mode: result.retention_mode,
      retention_seconds: result.retention_seconds
    };
    await broadcastToUsers(env, result.participants, updatePayload);
    if (result.purged_ids.length) {
      await broadcastToUsers(env, result.participants, {
        type: "messages_deleted", ids: result.purged_ids, room_id: result.room_id, reason: "expired"
      });
    }
    return jsonResponse({
      success: true,
      room_id: result.room_id,
      retention_mode: result.retention_mode,
      retention_seconds: result.retention_seconds,
      purged_ids: result.purged_ids
    });
  }

  const chatMatch = pathname.match(/^\/api\/chats\/([^/]+)$/);
  if (chatMatch && method === "DELETE") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const result = await deleteChatForUser(env, { userId: auth.user.id, roomId: decodeURIComponent(chatMatch[1]) });
    await broadcastToUsers(env, result.participants, {
      type: "chat_deleted", room_id: result.room_id, cleared_before: result.cleared_before, deleted_by: auth.user.id
    });
    return jsonResponse({ success: true, room_id: result.room_id, cleared_before: result.cleared_before });
  }

  // ---------- Verschlüsselte Dateien/Sprachnachrichten (R2) ----------
  if (pathname === "/api/upload" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    if (!env.FILES) return errorResponse('R2-Bucket-Bindung "FILES" fehlt.', 500);
    const blobBuffer = await request.arrayBuffer();
    if (!blobBuffer || blobBuffer.byteLength === 0) return errorResponse("Keine Datei-Daten empfangen.", 400);
    if (blobBuffer.byteLength > 25 * 1024 * 1024) return errorResponse("Datei ist zu groß (max. 25 MB).", 413);
    const folderParam = url.searchParams.get("folder") || url.searchParams.get("type");
    const folder = folderParam === "audios" || folderParam === "voice" ? "audios" : "files";
    const filePath = `${folder}/${crypto.randomUUID()}.bin`;
    await env.FILES.put(filePath, blobBuffer, { httpMetadata: { contentType: "application/octet-stream" } });
    return jsonResponse({ file_url: `/api/files/${filePath}`, file_id: filePath });
  }

  if (pathname === "/api/files/burn" && method === "POST") {
    const auth = await getAuthUser(env, request);
    if (!auth) return errorResponse("Nicht autorisiert. Gültiges Token erforderlich.", 401);
    const body = await readJsonBody(request);
    const fileId = body.file_id || body.file_path;
    if (!fileId) return errorResponse("file_id oder file_path ist erforderlich.", 400);
    const cleanPath = String(fileId).replace(/^\/+/, "").replace(/^api\/files\//, "");
    if (!/^(files|audios)\/[A-Za-z0-9-]+\.bin$/.test(cleanPath)) {
      return errorResponse("Ungültige Datei-ID.", 400);
    }
    if (env.FILES) await env.FILES.delete(cleanPath);
    return jsonResponse({ success: true, message: "Datei dauerhaft aus Storage gelöscht (burned)." });
  }

  if (pathname.startsWith("/api/files/") && method === "GET") {
    if (!env.FILES) return errorResponse('R2-Bucket-Bindung "FILES" fehlt.', 500);
    const fileId = decodeURIComponent(pathname.replace("/api/files/", ""));
    if (!fileId) return errorResponse("Datei-ID erforderlich.", 400);
    const object = await env.FILES.get(fileId);
    if (!object) return errorResponse("Datei nicht gefunden oder bereits gelöscht (burned).", 404);
    return new Response(object.body, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store, no-cache, must-revalidate, private"
      }
    });
  }

  return errorResponse("Endpoint nicht gefunden.", 404);
}

// ---------- Neueste Client-Releases von GitHub (Download-Seite) ----------
const RELEASE_REPOS = {
  linux: { repo: "arien-dev/squall-linux", isMainAsset: (name) => /\.appimage$/i.test(name) },
  android: { repo: "arien-dev/squall-android", isMainAsset: (name) => /\.apk$/i.test(name) }
};

async function handleLatestReleases(request, env, ctx) {
  const cache = typeof caches !== "undefined" && caches.default ? caches.default : null;
  const cacheKey = new Request("https://squall.internal/api/releases/latest", { method: "GET" });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }
  const headers = {
    "Accept": "application/vnd.github+json",
    "User-Agent": "SQUALL-Website/3.0"
  };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  const result = { fetched_at: new Date().toISOString() };
  for (const [platform, cfg] of Object.entries(RELEASE_REPOS)) {
    try {
      const res = await fetchWithTimeout(`https://api.github.com/repos/${cfg.repo}/releases/latest`, { headers }, 8000);
      if (!res.ok) {
        result[platform] = {
          error: `GitHub-Release konnte nicht geladen werden (Status ${res.status}).`,
          status: res.status,
          repo: cfg.repo
        };
        continue;
      }
      const rel = await res.json();
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const mainAsset = assets.find((a) => a && typeof a.name === "string" && cfg.isMainAsset(a.name));
      const checksumAsset = assets.find((a) => a && /\.sha256$/i.test(a.name || ""));
      result[platform] = {
        repo: cfg.repo,
        tag: rel.tag_name || "",
        name: rel.name || rel.tag_name || "",
        html_url: rel.html_url || `https://github.com/${cfg.repo}/releases`,
        published_at: rel.published_at || null,
        asset: mainAsset ? {
          name: mainAsset.name,
          size: mainAsset.size,
          browser_download_url: mainAsset.browser_download_url
        } : null,
        checksum: checksumAsset ? {
          name: checksumAsset.name,
          browser_download_url: checksumAsset.browser_download_url
        } : null
      };
    } catch (e) {
      result[platform] = { error: "GitHub-Release konnte nicht geladen werden.", repo: cfg.repo };
    }
  }
  const response = jsonResponse(result, 200, { "Cache-Control": "public, max-age=600, s-maxage=900" });
  if (cache) ctx.waitUntil(cache.put(cacheKey, response.clone()));
  return response;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      return handleWebSocket(request, env, url);
    }
    if (url.pathname === "/api/releases/latest") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (request.method !== "GET") {
        return errorResponse("Methode nicht erlaubt.", 405);
      }
      try {
        return await handleLatestReleases(request, env, ctx);
      } catch (err) {
        return errorResponse("Releases konnten nicht geladen werden.", 502);
      }
    }
    const assetAliases = {
      "/impressum": "/public/impressum",
      "/datenschutz": "/public/datenschutz",
      "/agb": "/public/agb",
      "/download": "/public/download",
      "/downloads": "/public/download"
    };
    if (assetAliases[url.pathname] && (request.method === "GET" || request.method === "HEAD")) {
      if (!env.ASSETS) return new Response("Not found", { status: 404 });
      const assetUrl = new URL(request.url);
      assetUrl.pathname = assetAliases[url.pathname];
      return env.ASSETS.fetch(new Request(assetUrl.toString(), { method: request.method, headers: request.headers }));
    }
    if (!url.pathname.startsWith("/api/")) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response("Not found", { status: 404 });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (!env.DB) {
      return errorResponse('D1-Datenbankbindung "DB" fehlt in der Wrangler-Konfiguration.', 500);
    }
    try {
      return await handleApi(request, env, ctx, url);
    } catch (err) {
      const status = err && Number.isInteger(err.status) ? err.status : 500;
      return errorResponse((err && err.message) || "Serverfehler im Cloudflare Worker.", status);
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      purgeExpiredMessages(env).catch((err) => {
        console.error("scheduled purge error:", err);
      })
    );
  }
};
