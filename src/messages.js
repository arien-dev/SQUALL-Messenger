// SQUALL – E2EE-Nachrichtenspeicher (D1), Chat-Retention, Löschen & Realtime-Broadcast

import { httpError, resolveUserIdFromNumber } from "./lib.js";

const RETENTION_DURATION_VALUES = [3600, 86400, 604800, 2592000];
const MAX_MESSAGE_BYTES = 512 * 1024;

let cachedHmacKey = { secret: null, key: null };

async function getRoomHmacKey(env) {
  const secret = env.ROOM_ID_SECRET || env.AUTH_SECRET || "squall-dev-room-secret-change-me";
  if (cachedHmacKey.secret === secret && cachedHmacKey.key) return cachedHmacKey.key;
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  cachedHmacKey = { secret, key };
  return key;
}

function base64UrlFromBytes(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Opake Raum-ID: HMAC-SHA-256 über das sortierte Nutzerpaar. Ohne Server-Secret nicht rückrechenbar.
export async function getRoomIdForUsers(env, a, b) {
  const sorted = [String(a), String(b)].sort().join("|");
  const key = await getRoomHmacKey(env);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("squall-room-v1|" + sorted));
  return "r_" + base64UrlFromBytes(new Uint8Array(sig)).slice(0, 32);
}

// Abwärtskompatibler Export (Aufrufer müssen await beachten).
export async function roomIdForUsers(env, a, b) {
  return getRoomIdForUsers(env, a, b);
}

export function parseRoomId(roomId) {
  // Legacy-Format u:<userIdA>:<userIdB> (nur noch für Migration/Altbestand)
  if (typeof roomId !== "string" || !roomId.startsWith("u:")) return null;
  const parts = roomId.slice(2).split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { userIds: parts };
}

async function ensureRoomParticipants(env, roomId, userIds) {
  const nowIso = new Date().toISOString();
  const unique = [...new Set((userIds || []).filter(Boolean))];
  const stmts = [
    env.DB.prepare("INSERT OR IGNORE INTO chat_rooms (room_id, created_at) VALUES (?, ?)").bind(roomId, nowIso)
  ];
  for (const uid of unique) {
    stmts.push(env.DB.prepare(
      "INSERT OR IGNORE INTO chat_participants (room_id, user_id, joined_at) VALUES (?, ?, ?)"
    ).bind(roomId, uid, nowIso));
  }
  await env.DB.batch(stmts);
}

export async function getRoomParticipants(env, roomId) {
  const res = await env.DB.prepare("SELECT user_id FROM chat_participants WHERE room_id = ?").bind(roomId).all();
  let ids = ((res && res.results) || []).map((r) => r.user_id);
  if (!ids.length) {
    const legacy = parseRoomId(roomId);
    if (legacy) ids = legacy.userIds;
  }
  return [...new Set(ids)];
}

// Einmalige Migration bestehender u:-Räume auf opake r_-IDs (kein Datenverlust).
export async function ensureLegacyRoomsMigrated(env) {
  try {
    const flag = await env.DB.prepare("SELECT value FROM system_settings WHERE key = 'legacy_rooms_migrated_v1'").first();
    if (flag) return { migrated: 0 };
    const rowsRes = await env.DB.prepare(
      `SELECT DISTINCT room_id FROM messages WHERE room_id LIKE 'u:%'
       UNION SELECT DISTINCT room_id FROM chats WHERE room_id LIKE 'u:%'
       UNION SELECT DISTINCT room_id FROM chat_user_state WHERE room_id LIKE 'u:%'`
    ).all();
    let migrated = 0;
    for (const row of ((rowsRes && rowsRes.results) || [])) {
      const oldId = row.room_id;
      const parsed = parseRoomId(oldId);
      if (!parsed) continue;
      const newId = await getRoomIdForUsers(env, parsed.userIds[0], parsed.userIds[1]);
      const nowIso = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare("UPDATE messages SET room_id = ? WHERE room_id = ?").bind(newId, oldId),
        env.DB.prepare("UPDATE chat_user_state SET room_id = ? WHERE room_id = ?").bind(newId, oldId),
        env.DB.prepare("INSERT OR IGNORE INTO chat_rooms (room_id, created_at) VALUES (?, ?)").bind(newId, nowIso),
        ...parsed.userIds.map((uid) =>
          env.DB.prepare("INSERT OR IGNORE INTO chat_participants (room_id, user_id, joined_at) VALUES (?, ?, ?)").bind(newId, uid, nowIso)
        )
      ]);
      const oldChat = await env.DB.prepare("SELECT * FROM chats WHERE room_id = ?").bind(oldId).first();
      if (oldChat) {
        await env.DB.prepare(
          `INSERT OR IGNORE INTO chats (room_id, retention_mode, retention_seconds, created_at, updated_at, updated_by)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(newId, oldChat.retention_mode, oldChat.retention_seconds, oldChat.created_at, oldChat.updated_at, oldChat.updated_by).run();
        await env.DB.prepare("DELETE FROM chats WHERE room_id = ?").bind(oldId).run();
      }
      migrated++;
    }
    await env.DB.prepare(
      "INSERT INTO system_settings (key, value) VALUES ('legacy_rooms_migrated_v1', '{\"done\":true}') ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run();
    return { migrated };
  } catch (e) {
    return { migrated: 0, error: e.message };
  }
}

function base64ByteLength(value) {
  if (typeof value !== "string") return -1;
  const clean = value.trim().replace(/-/g, "+").replace(/_/g, "/");
  if (!clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return -1;
  if (clean.length % 4 === 1) return -1;
  let padding = 0;
  if (clean.endsWith("==")) padding = 2;
  else if (clean.endsWith("=")) padding = 1;
  return Math.floor((clean.length * 3) / 4) - padding;
}

// Akzeptiert nur E2EE-Envelopes { ivB64 (12 Byte), ciphertextB64 } (v1) sowie v2-Zusatzfelder.
// Klartext wird abgelehnt.
export function parseEncryptedPayload(input) {
  let obj = input;
  if (typeof input === "string") {
    try {
      obj = JSON.parse(input);
    } catch (e) {
      throw httpError(400, "encrypted_payload muss ein gültiges E2EE-JSON-Objekt sein.");
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw httpError(400, "encrypted_payload muss ein E2EE-Objekt mit ivB64 und ciphertextB64 sein.");
  }
  const ivB64 = obj.ivB64;
  const ciphertextB64 = obj.ciphertextB64;
  if (typeof ivB64 !== "string" || typeof ciphertextB64 !== "string") {
    throw httpError(400, "Verschlüsselte Nachricht benötigt ivB64 und ciphertextB64.");
  }
  const ivBytes = base64ByteLength(ivB64);
  const ctBytes = base64ByteLength(ciphertextB64);
  if (ivBytes !== 12) throw httpError(400, "IV/Nonce muss exakt 12 Byte lang sein.");
  if (ctBytes <= 0) throw httpError(413, "Ciphertext fehlt.");
  if (ctBytes > MAX_MESSAGE_BYTES) throw httpError(413, "Nachricht ist zu groß.");

  const protocolVersion = obj.v === 2 ? 2 : 1;
  const envelope = { ivB64, ciphertextB64 };
  if (protocolVersion === 2) {
    if (obj.ephemeral_key !== undefined) envelope.ephemeral_key = String(obj.ephemeral_key).slice(0, 512);
    if (obj.sender_key_id !== undefined) envelope.sender_key_id = String(obj.sender_key_id).slice(0, 128);
    if (obj.epoch !== undefined) envelope.epoch = Number.isInteger(obj.epoch) ? obj.epoch : parseInt(obj.epoch, 10) || 0;
    if (obj.ratchet_header !== undefined) envelope.ratchet_header = obj.ratchet_header;
    envelope.v = 2;
  }
  return {
    encryptedPayload: JSON.stringify(envelope),
    ciphertext: ciphertextB64,
    iv: ivB64,
    protocolVersion,
    senderKeyId: protocolVersion === 2 && typeof obj.sender_key_id === "string" ? obj.sender_key_id.slice(0, 128) : null,
    epoch: protocolVersion === 2 && obj.epoch !== undefined ? (Number.isInteger(obj.epoch) ? obj.epoch : parseInt(obj.epoch, 10) || 0) : null,
    ratchetHeader: protocolVersion === 2 && obj.ratchet_header !== undefined ? JSON.stringify(obj.ratchet_header) : null
  };
}

export function serializeMessage(row, options = {}) {
  if (!row) return null;
  const includeDelivered = options.includeDelivered !== false;
  const includeRead = options.includeRead === true;
  return {
    id: row.id,
    room_id: row.room_id,
    sender_id: row.sender_id,
    recipient_id: row.recipient_id,
    sender_number: row.sender_number,
    recipient_number: row.recipient_number,
    encrypted_payload: row.encrypted_payload,
    ciphertext: row.ciphertext || null,
    iv: row.iv || null,
    protocol_version: row.protocol_version || 1,
    sender_key_id: row.sender_key_id || null,
    epoch: row.epoch || null,
    ratchet_header: row.ratchet_header || null,
    created_at: row.created_at,
    expires_at: row.expires_at || null,
    view_once: !!row.view_once,
    viewed_at: row.viewed_at || null,
    delivered_at: includeDelivered ? (row.delivered_at || null) : null,
    read_at: includeRead ? (row.read_at || null) : null
  };
}

function readReceiptsEnabledFromRow(row) {
  if (!row) return true;
  return row.read_receipts_enabled !== 0 && row.read_receipts_enabled !== false;
}

async function getParticipantReadReceiptPrefs(env, userIds) {
  const unique = [...new Set((userIds || []).filter(Boolean))];
  const prefs = {};
  if (!unique.length) return prefs;
  unique.forEach((id) => { prefs[id] = true; });
  const placeholders = unique.map(() => "?").join(", ");
  const rows = await env.DB.prepare(
    `SELECT id, read_receipts_enabled FROM profiles WHERE id IN (${placeholders})`
  ).bind(...unique).all();
  for (const row of (rows && rows.results) || []) {
    prefs[row.id] = readReceiptsEnabledFromRow(row);
  }
  return prefs;
}

export async function getOwnedNumbers(env, userId) {
  const numbers = [];
  const prof = await env.DB.prepare("SELECT main_number FROM profiles WHERE id = ?").bind(userId).first();
  if (prof && prof.main_number) numbers.push(prof.main_number);
  const burners = await env.DB.prepare("SELECT burner_number FROM disposable_numbers WHERE user_id = ?").bind(userId).all();
  for (const row of (burners && burners.results) || []) numbers.push(row.burner_number);
  return numbers;
}

export async function getChatSettings(env, roomId) {
  const row = await env.DB.prepare("SELECT retention_mode, retention_seconds FROM chats WHERE room_id = ?").bind(roomId).first();
  let mode = row && row.retention_mode;
  if (mode !== "view_once" && mode !== "duration") mode = "forever";
  return {
    retention_mode: mode,
    retention_seconds: mode === "duration" ? (row.retention_seconds || null) : null
  };
}

// Speichert eine verschlüsselte Nachricht ZUERST in D1. Broadcast erfolgt danach durch den Aufrufer.
export async function storeEncryptedMessage(env, { senderId, senderNumber, recipientNumber, encryptedPayload }) {
  if (!senderId) throw httpError(401, "Nicht autorisiert.");
  if (!recipientNumber || typeof recipientNumber !== "string") throw httpError(400, "recipient_number erforderlich.");
  const parsed = parseEncryptedPayload(encryptedPayload);
  const recipientId = await resolveUserIdFromNumber(env, recipientNumber.trim());
  if (!recipientId) throw httpError(404, "Empfänger nicht gefunden oder inaktiv.");
  const roomId = await getRoomIdForUsers(env, senderId, recipientId);
  await ensureRoomParticipants(env, roomId, [senderId, recipientId]);
  const settings = await getChatSettings(env, roomId);
  const now = new Date();
  const nowIso = now.toISOString();
  let expiresAt = null;
  if (settings.retention_mode === "duration" && settings.retention_seconds) {
    expiresAt = new Date(now.getTime() + Number(settings.retention_seconds) * 1000).toISOString();
  }
  const viewOnce = settings.retention_mode === "view_once" ? 1 : 0;
  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO messages
        (id, room_id, sender_id, recipient_id, sender_number, recipient_number, encrypted_payload, ciphertext, iv,
         protocol_version, sender_key_id, epoch, ratchet_header, created_at, expires_at, view_once, viewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
    ).bind(
      id, roomId, senderId, recipientId, senderNumber || "", recipientNumber.trim(),
      parsed.encryptedPayload, parsed.ciphertext, parsed.iv,
      parsed.protocolVersion, parsed.senderKeyId, parsed.epoch, parsed.ratchetHeader,
      nowIso, expiresAt, viewOnce
    ).run();
  } catch (e) {
    throw httpError(500, e.message || "Nachricht konnte nicht in D1 gespeichert werden.");
  }
  const row = await env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(id).first();
  return {
    message: serializeMessage(row),
    roomId,
    recipientId,
    senderNumber: senderNumber || "",
    recipientNumber: recipientNumber.trim()
  };
}

export async function getRoomMessages(env, { userId, roomId, limit = 30, before = null }) {
  if (typeof roomId !== "string" || !(roomId.startsWith("r_") || roomId.startsWith("u:"))) {
    throw httpError(400, "Ungültige Raum-ID.");
  }
  const participants = await getRoomParticipants(env, roomId);
  if (!participants.length) throw httpError(404, "Raum nicht gefunden.");
  if (!participants.includes(userId)) throw httpError(403, "Kein Zugriff auf diesen Chat.");
  let cap = parseInt(limit, 10);
  if (!cap || cap < 1) cap = 30;
  if (cap > 100) cap = 100;
  const nowIso = new Date().toISOString();
  const state = await env.DB.prepare("SELECT cleared_before FROM chat_user_state WHERE user_id = ? AND room_id = ?").bind(userId, roomId).first();
  const clearedBefore = state && state.cleared_before ? state.cleared_before : null;
  const settings = await getChatSettings(env, roomId);
  const participantPrefs = await getParticipantReadReceiptPrefs(env, participants);
  const viewerReadEnabled = participantPrefs[userId] !== false;
  const peerId = participants.find((id) => id !== userId) || userId;
  const peerReadEnabled = participantPrefs[peerId] !== false;
  const canSeeReadReceipts = viewerReadEnabled && peerReadEnabled;

  let cursorCreated = null;
  let cursorId = null;
  if (before) {
    const raw = String(before);
    const idx = raw.lastIndexOf("|");
    if (idx > 0) {
      cursorCreated = raw.slice(0, idx);
      cursorId = raw.slice(idx + 1);
    } else {
      cursorCreated = raw;
    }
  }

  let sql = "SELECT * FROM messages WHERE room_id = ? AND (expires_at IS NULL OR expires_at > ?) AND viewed_at IS NULL";
  const binds = [roomId, nowIso];
  if (clearedBefore) {
    sql += " AND created_at > ?";
    binds.push(clearedBefore);
  }
  if (cursorCreated) {
    if (cursorId) {
      sql += " AND (created_at < ? OR (created_at = ? AND id < ?))";
      binds.push(cursorCreated, cursorCreated, cursorId);
    } else {
      sql += " AND created_at < ?";
      binds.push(cursorCreated);
    }
  }
  sql += " ORDER BY created_at DESC, id DESC LIMIT ?";
  binds.push(cap + 1);
  const res = await env.DB.prepare(sql).bind(...binds).all();
  let rows = (res && res.results) || [];
  const hasMore = rows.length > cap;
  if (hasMore) rows = rows.slice(0, cap);
  const oldest = rows.length ? rows[rows.length - 1] : null;
  const messages = rows.reverse().map((row) => {
    const own = row.sender_id === userId;
    return serializeMessage(row, {
      includeDelivered: own,
      includeRead: own && canSeeReadReceipts
    });
  });
  return {
    room_id: roomId,
    messages,
    has_more: hasMore,
    next_before: hasMore && oldest ? `${oldest.created_at}|${oldest.id}` : null,
    retention_mode: settings.retention_mode,
    retention_seconds: settings.retention_seconds,
    read_receipts_enabled: viewerReadEnabled
  };
}

export async function resolvePeerUser(env, userId, peerParam) {
  const raw = String(peerParam || "").trim();
  if (!raw) throw httpError(400, "Peer erforderlich.");
  const normalized = raw === "111111" || raw === "000000" ? "11111111" : raw;
  let peer = null;
  if (/^\d{6,8}$/.test(normalized)) {
    peer = await env.DB.prepare("SELECT id, username, display_name, main_number FROM profiles WHERE main_number = ?").bind(normalized).first();
    if (!peer) {
      peer = await env.DB.prepare(
        `SELECT p.id, p.username, p.display_name, p.main_number
         FROM disposable_numbers d JOIN profiles p ON p.id = d.user_id
         WHERE d.burner_number = ? AND d.active = 1`
      ).bind(normalized).first();
    }
  } else {
    peer = await env.DB.prepare("SELECT id, username, display_name, main_number FROM profiles WHERE lower(username) = lower(?)").bind(raw).first();
  }
  if (!peer) {
    peer = await env.DB.prepare("SELECT id, username, display_name, main_number FROM profiles WHERE id = ?").bind(raw).first();
  }
  if (!peer) throw httpError(404, "Peer nicht gefunden.");
  return {
    id: peer.id,
    username: peer.username,
    display_name: peer.display_name || null,
    main_number: peer.main_number,
    room_id: await getRoomIdForUsers(env, userId, peer.id)
  };
}

export async function getConversationMessages(env, { userId, peerParam, limit, before }) {
  await ensureLegacyRoomsMigrated(env);
  const peer = await resolvePeerUser(env, userId, peerParam);
  const room = await getRoomMessages(env, { userId, roomId: peer.room_id, limit, before });
  return { ...room, peer };
}

export async function getChatsForUser(env, userId) {
  await ensureLegacyRoomsMigrated(env);
  const nowIso = new Date().toISOString();
  const res = await env.DB.prepare(
    `SELECT m.room_id, MAX(m.created_at) AS last_message_at, COUNT(*) AS message_count
     FROM messages m
     LEFT JOIN chat_user_state s ON s.user_id = ? AND s.room_id = m.room_id
     WHERE (m.sender_id = ? OR m.recipient_id = ?)
       AND (m.expires_at IS NULL OR m.expires_at > ?)
       AND m.viewed_at IS NULL
       AND (s.cleared_before IS NULL OR m.created_at > s.cleared_before)
     GROUP BY m.room_id
     ORDER BY last_message_at DESC`
  ).bind(userId, userId, userId, nowIso).all();
  const rows = (res && res.results) || [];
  const chats = [];
  for (const row of rows) {
    const participants = await getRoomParticipants(env, row.room_id);
    if (!participants.length) continue;
    const peerId = participants.find((id) => id !== userId) || userId;
    const peer = await env.DB.prepare("SELECT id, username, display_name, main_number FROM profiles WHERE id = ?").bind(peerId).first();
    const settings = await getChatSettings(env, row.room_id);
    chats.push({
      room_id: row.room_id,
      peer: peer ? { id: peer.id, username: peer.username, display_name: peer.display_name || null, main_number: peer.main_number } : null,
      last_message_at: row.last_message_at,
      message_count: Number(row.message_count) || 0,
      retention_mode: settings.retention_mode,
      retention_seconds: settings.retention_seconds
    });
  }
  return { chats };
}

export async function setChatRetention(env, { userId, roomId, retentionMode, retentionSeconds }) {
  const participants = await getRoomParticipants(env, roomId);
  if (!participants.length) throw httpError(400, "Ungültige Raum-ID.");
  if (!participants.includes(userId)) throw httpError(403, "Kein Zugriff auf diesen Chat.");
  const mode = String(retentionMode || "forever");
  if (mode !== "forever" && mode !== "view_once" && mode !== "duration") {
    throw httpError(400, "Ungültiger Aufbewahrungsmodus.");
  }
  let seconds = null;
  if (mode === "duration") {
    const parsedSeconds = parseInt(retentionSeconds, 10);
    if (!RETENTION_DURATION_VALUES.includes(parsedSeconds)) {
      throw httpError(400, "Ungültige Aufbewahrungsdauer.");
    }
    seconds = parsedSeconds;
  }
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO chats (room_id, retention_mode, retention_seconds, created_at, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(room_id) DO UPDATE SET
       retention_mode = excluded.retention_mode,
       retention_seconds = excluded.retention_seconds,
       updated_at = excluded.updated_at,
       updated_by = excluded.updated_by`
  ).bind(roomId, mode, seconds, nowIso, nowIso, userId).run();

  if (mode === "forever") {
    await env.DB.prepare("UPDATE messages SET expires_at = NULL, view_once = 0 WHERE room_id = ? AND viewed_at IS NULL").bind(roomId).run();
  } else if (mode === "view_once") {
    await env.DB.prepare("UPDATE messages SET expires_at = NULL, view_once = 1 WHERE room_id = ? AND viewed_at IS NULL").bind(roomId).run();
  } else {
    await env.DB.prepare(
      `UPDATE messages
       SET view_once = 0,
           expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', julianday(created_at) + (? / 86400.0))
       WHERE room_id = ? AND viewed_at IS NULL`
    ).bind(seconds, roomId).run();
  }
  const expired = await env.DB.prepare("SELECT id FROM messages WHERE room_id = ? AND expires_at IS NOT NULL AND expires_at <= ?").bind(roomId, nowIso).all();
  const purgedIds = ((expired && expired.results) || []).map((r) => r.id);
  if (purgedIds.length) {
    await env.DB.prepare("DELETE FROM messages WHERE room_id = ? AND expires_at IS NOT NULL AND expires_at <= ?").bind(roomId, nowIso).run();
  }
  return {
    success: true,
    room_id: roomId,
    retention_mode: mode,
    retention_seconds: seconds,
    purged_ids: purgedIds,
    participants
  };
}

export async function deleteChatForUser(env, { userId, roomId }) {
  const participants = await getRoomParticipants(env, roomId);
  if (!participants.length) throw httpError(400, "Ungültige Raum-ID.");
  if (!participants.includes(userId)) throw httpError(403, "Kein Zugriff auf diesen Chat.");
  const nowIso = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO chat_user_state (user_id, room_id, cleared_before, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(user_id, room_id) DO UPDATE SET cleared_before = excluded.cleared_before, updated_at = excluded.updated_at`
  ).bind(userId, roomId, nowIso, nowIso).run();

  // Physisches Löschen aus D1, sobald alle Teilnehmer den Chat gelöscht haben.
  const states = await env.DB.prepare("SELECT user_id, cleared_before FROM chat_user_state WHERE room_id = ?").bind(roomId).all();
  const stateRows = (states && states.results) || [];
  const allCleared = participants.every((pid) => stateRows.some((s) => s.user_id === pid && s.cleared_before));
  if (allCleared) {
    const cutoff = participants
      .map((pid) => stateRows.find((s) => s.user_id === pid).cleared_before)
      .sort()[0];
    await env.DB.prepare("DELETE FROM messages WHERE room_id = ? AND created_at <= ?").bind(roomId, cutoff).run();
  }
  return { success: true, room_id: roomId, cleared_before: nowIso, participants };
}

export async function deleteAllChatsForUser(env, userId) {
  const res = await env.DB.prepare(
    `SELECT DISTINCT room_id FROM (
       SELECT room_id FROM messages WHERE sender_id = ? OR recipient_id = ?
       UNION
       SELECT room_id FROM chat_user_state WHERE user_id = ?
       UNION
       SELECT room_id FROM chats WHERE updated_by = ?
     ) ORDER BY room_id`
  ).bind(userId, userId, userId, userId).all();
  const rows = (res && res.results) || [];
  const deleted = [];
  for (const row of rows) {
    const participants = await getRoomParticipants(env, row.room_id);
    if (!participants.length) continue;
    const result = await deleteChatForUser(env, { userId, roomId: row.room_id });
    deleted.push({ room_id: result.room_id, participants: result.participants });
  }
  return { success: true, deleted_rooms: deleted.length, rooms: deleted };
}

// Bestätigt dem Absender, dass Nachrichten beim Empfänger angekommen sind (graue Doppel-Haken).
export async function markMessagesDelivered(env, { userId, messageIds }) {
  if (!userId) throw httpError(401, "Nicht autorisiert.");
  const ids = [...new Set((Array.isArray(messageIds) ? messageIds : []).map((id) => String(id || "").trim()).filter(Boolean))].slice(0, 100);
  if (!ids.length) return { success: true, delivered_at: null, groups: [] };
  const placeholders = ids.map(() => "?").join(", ");
  const res = await env.DB.prepare(
    `SELECT id, room_id, sender_id, recipient_id, delivered_at FROM messages
     WHERE id IN (${placeholders}) AND recipient_id = ?`
  ).bind(...ids, userId).all();
  const rows = ((res && res.results) || []).filter((row) => row.sender_id !== userId && !row.delivered_at);
  if (!rows.length) return { success: true, delivered_at: null, groups: [] };

  const nowIso = new Date().toISOString();
  const rowPlaceholders = rows.map(() => "?").join(", ");
  await env.DB.prepare(
    `UPDATE messages SET delivered_at = ?
     WHERE id IN (${rowPlaceholders}) AND recipient_id = ? AND delivered_at IS NULL`
  ).bind(nowIso, ...rows.map((row) => row.id), userId).run();

  const groupsByKey = new Map();
  for (const row of rows) {
    const key = `${row.room_id}|${row.sender_id}`;
    if (!groupsByKey.has(key)) {
      groupsByKey.set(key, {
        room_id: row.room_id,
        sender_id: row.sender_id,
        recipient_id: userId,
        message_ids: [],
        delivered_at: nowIso,
        read_at: null
      });
    }
    groupsByKey.get(key).message_ids.push(row.id);
  }
  return { success: true, delivered_at: nowIso, groups: [...groupsByKey.values()] };
}

// Markiert alle eingehenden Nachrichten eines Chats als gelesen (Lesebestätigung).
export async function markRoomRead(env, { userId, roomId }) {
  if (!userId) throw httpError(401, "Nicht autorisiert.");
  const participants = await getRoomParticipants(env, roomId);
  if (!participants.length) throw httpError(400, "Ungültige Raum-ID.");
  if (!participants.includes(userId)) throw httpError(403, "Kein Zugriff auf diesen Chat.");
  const participantPrefs = await getParticipantReadReceiptPrefs(env, participants);
  const recipientReadEnabled = participantPrefs[userId] !== false;

  const nowIso = new Date().toISOString();
  const state = await env.DB.prepare(
    "SELECT cleared_before FROM chat_user_state WHERE user_id = ? AND room_id = ?"
  ).bind(userId, roomId).first();
  const clearedBefore = state && state.cleared_before ? state.cleared_before : null;
  let sql = `SELECT id, sender_id FROM messages
             WHERE room_id = ? AND recipient_id = ? AND read_at IS NULL
               AND (expires_at IS NULL OR expires_at > ?)`;
  const binds = [roomId, userId, nowIso];
  if (clearedBefore) {
    sql += " AND created_at > ?";
    binds.push(clearedBefore);
  }
  const pendingRes = await env.DB.prepare(sql).bind(...binds).all();
  const pendingRows = ((pendingRes && pendingRes.results) || []).filter((row) => row.sender_id !== userId);
  if (!pendingRows.length) {
    return { success: true, read_receipts_enabled: recipientReadEnabled, read_at: null, groups: [] };
  }

  const allIds = pendingRows.map((row) => row.id);
  const allPlaceholders = allIds.map(() => "?").join(", ");
  await env.DB.prepare(
    `UPDATE messages SET delivered_at = COALESCE(delivered_at, ?)
     WHERE id IN (${allPlaceholders}) AND recipient_id = ? AND delivered_at IS NULL`
  ).bind(nowIso, ...allIds, userId).run();

  if (!recipientReadEnabled) {
    return { success: true, read_receipts_enabled: false, read_at: null, groups: [] };
  }

  const readableRows = pendingRows.filter((row) => participantPrefs[row.sender_id] !== false);
  if (!readableRows.length) {
    return { success: true, read_receipts_enabled: true, read_at: null, groups: [] };
  }
  const ids = readableRows.map((row) => row.id);
  const placeholders = ids.map(() => "?").join(", ");
  await env.DB.prepare(
    `UPDATE messages SET read_at = ?
     WHERE id IN (${placeholders}) AND recipient_id = ? AND read_at IS NULL`
  ).bind(nowIso, ...ids, userId).run();

  const groups = [];
  const groupsBySender = new Map();
  for (const row of readableRows) {
    if (!groupsBySender.has(row.sender_id)) {
      const group = {
        room_id: roomId,
        sender_id: row.sender_id,
        recipient_id: userId,
        message_ids: [],
        read_at: nowIso,
        delivered_at: nowIso
      };
      groupsBySender.set(row.sender_id, group);
      groups.push(group);
    }
    groupsBySender.get(row.sender_id).message_ids.push(row.id);
  }
  return { success: true, read_receipts_enabled: true, read_at: nowIso, groups };
}

export async function markMessageViewed(env, { userId, messageId }) {
  const row = await env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(messageId).first();
  if (!row) return { success: true, already_deleted: true };
  if (row.recipient_id !== userId) throw httpError(403, "Nur der Empfänger kann diese Nachricht als angesehen markieren.");
  if (!row.view_once) throw httpError(400, "Nachricht ist nicht zum einmaligen Ansehen markiert.");
  await env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(messageId).run();
  const participants = await getRoomParticipants(env, row.room_id);
  return {
    success: true,
    deleted: true,
    id: row.id,
    room_id: row.room_id,
    sender_id: row.sender_id,
    recipient_id: row.recipient_id,
    participants: participants.length ? participants : [row.sender_id, row.recipient_id].filter(Boolean)
  };
}

export async function purgeExpiredMessages(env) {
  const now = new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const oldIso = new Date(nowMs - 30 * 24 * 3600 * 1000).toISOString();
  const expired = await env.DB.prepare("DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?").bind(nowIso).run();
  const challenges = await env.DB.prepare("DELETE FROM webauthn_challenges WHERE expires_at <= ?").bind(nowIso).run();
  let burners = { meta: { changes: 0 } };
  let rateLimits = { meta: { changes: 0 } };
  let prekeys = { meta: { changes: 0 } };
  let orphanFiles = 0;
  try {
    burners = await env.DB.prepare("UPDATE disposable_numbers SET active = 0 WHERE active = 1 AND expires_at IS NOT NULL AND expires_at <= ?").bind(nowIso).run();
  } catch (e) {}
  try {
    rateLimits = await env.DB.prepare("DELETE FROM rate_limits WHERE reset_at < ?").bind(nowMs - 3600 * 1000).run();
  } catch (e) {}
  try {
    prekeys = await env.DB.prepare("DELETE FROM one_time_prekeys WHERE used_at IS NOT NULL AND used_at < ?").bind(oldIso).run();
  } catch (e) {}
  // Verwaiste R2-Objekte mit alter Ownership entfernen (nur sicher zuordenbare Einträge).
  if (env.FILES && env.DB) {
    try {
      const stale = await env.DB.prepare("SELECT file_id FROM file_ownership WHERE created_at < ? LIMIT 100").bind(oldIso).all();
      for (const row of ((stale && stale.results) || [])) {
        try { await env.FILES.delete(row.file_id); } catch (e) {}
        await env.DB.prepare("DELETE FROM file_ownership WHERE file_id = ?").bind(row.file_id).run();
        orphanFiles++;
      }
    } catch (e) {}
  }
  return {
    messages_deleted: (expired && expired.meta && expired.meta.changes) || 0,
    challenges_deleted: (challenges && challenges.meta && challenges.meta.changes) || 0,
    burners_expired: (burners && burners.meta && burners.meta.changes) || 0,
    rate_limits_deleted: (rateLimits && rateLimits.meta && rateLimits.meta.changes) || 0,
    prekeys_deleted: (prekeys && prekeys.meta && prekeys.meta.changes) || 0,
    orphan_files_deleted: orphanFiles
  };
}

// Broadcast an einen Nutzer-Hub (Durable Object). Wird erst NACH dem D1-Speichern aufgerufen.
export async function notifyUser(env, userId, payload) {
  if (!userId || !env.REALTIME_HUB) return false;
  if (!payload || typeof payload !== "object") return false;
  try {
    const stub = env.REALTIME_HUB.get(env.REALTIME_HUB.idFromName("user:" + userId));
    const body = JSON.stringify({ payload });
    const headers = { "Content-Type": "application/json" };
    const secret = env.DO_INTERNAL_SECRET || env.AUTH_SECRET || "";
    if (secret) {
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const ts = String(Date.now());
      const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ts + "." + body));
      let bin = "";
      for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b);
      headers["X-SQUALL-TS"] = ts;
      headers["X-SQUALL-SIG"] = btoa(bin);
    }
    const res = await stub.fetch("https://realtime-hub.internal/notify", {
      method: "POST",
      headers,
      body
    });
    return res.ok;
  } catch (err) {
    console.error("notifyUser error:", err);
    return false;
  }
}

export async function broadcastToUsers(env, userIds, payload) {
  const unique = [...new Set((userIds || []).filter(Boolean))];
  const results = await Promise.all(unique.map((id) => notifyUser(env, id, payload)));
  return results.some(Boolean);
}
