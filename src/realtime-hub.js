// SQUALL – Durable Object "RealtimeHub"
// Ein Hub pro Nutzer (idFromName("user:" + userId)). Hält die aktiven WebSocket-Verbindungen
// (Hibernation API) und verteilt Live-Broadcasts, die der Worker nach dem D1-Insert auslöst.

import { resolveUserIdFromNumber } from "./lib.js";
import { storeEncryptedMessage, roomIdForUsers, notifyUser, getOwnedNumbers } from "./messages.js";
import { sendPushNotification, buildMessagePushPayload } from "./push.js";

const MAX_WS_MESSAGE_CHARS = 64 * 1024;
const WS_RATE_LIMIT = 20; // Nachrichten pro 10 Sekunden
const WS_RATE_WINDOW_MS = 10 * 1000;
const reduceProcessed = new Map();

export class RealtimeHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  broadcast(payload) {
    const text = JSON.stringify(payload);
    let delivered = 0;
    for (const ws of this.ctx.getWebSockets()) {
      try {
        if (ws.readyState === 1) {
          ws.send(text);
          delivered++;
        }
      } catch (e) {}
    }
    return delivered;
  }

  async verifyInternalNotify(request, rawBody) {
    const secret = this.env.DO_INTERNAL_SECRET || this.env.AUTH_SECRET || "";
    if (!secret) return true;
    const ts = request.headers.get("X-SQUALL-TS") || "";
    const sigB64 = request.headers.get("X-SQUALL-SIG") || "";
    if (!ts || !sigB64) return false;
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() - tsNum) > 60 * 1000) return false;
    try {
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
      const raw = atob(sigB64);
      const sig = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) sig[i] = raw.charCodeAt(i);
      return await crypto.subtle.verify("HMAC", key, sig, new TextEncoder().encode(ts + "." + rawBody));
    } catch (e) {
      return false;
    }
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/notify" && request.method === "POST") {
      const rawBody = await request.text();
      if (!(await this.verifyInternalNotify(request, rawBody))) {
        return new Response(JSON.stringify({ ok: false, error: "Forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } });
      }
      let body = {};
      try {
        body = JSON.parse(rawBody);
      } catch (e) {}
      const payload = body && body.payload ? body.payload : body;
      let delivered = 0;
      if (payload && typeof payload === "object") {
        delivered = this.broadcast(payload);
      }
      return new Response(JSON.stringify({ ok: true, delivered }), {
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.pathname === "/ws") {
      const upgrade = (request.headers.get("Upgrade") || "").toLowerCase();
      if (upgrade !== "websocket") {
        return new Response("WebSocket-Upgrade erforderlich.", { status: 426 });
      }
      const userId = url.searchParams.get("uid") || request.headers.get("x-aegis-user-id");
      if (!userId) return new Response("Unauthorized", { status: 401 });
      const username = url.searchParams.get("uname") || request.headers.get("x-aegis-username") || "";

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      try {
        server.serializeAttachment({ userId, username });
      } catch (e) {}
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(ws, rawMessage) {
    if (typeof rawMessage === "string" && rawMessage.length > MAX_WS_MESSAGE_CHARS) {
      try { ws.close(1009, "Message too big"); } catch (e) {}
      return;
    }
    if (rawMessage && rawMessage.byteLength > MAX_WS_MESSAGE_CHARS) {
      try { ws.close(1009, "Message too big"); } catch (e) {}
      return;
    }
    let data = null;
    try {
      const text = typeof rawMessage === "string" ? rawMessage : new TextDecoder().decode(rawMessage);
      data = JSON.parse(text);
    } catch (e) {
      return;
    }
    if (!data || typeof data !== "object") return;

    let attachment = {};
    try {
      attachment = ws.deserializeAttachment() || {};
    } catch (e) {}
    const userId = attachment.userId;
    if (!userId) {
      try { ws.close(4001, "Unauthorized"); } catch (e) {}
      return;
    }

    const now = Date.now();
    const bucket = Math.floor(now / WS_RATE_WINDOW_MS);
    if (!attachment.rateBucket || attachment.rateBucket !== bucket) {
      attachment.rateBucket = bucket;
      attachment.rateCount = 0;
    }
    attachment.rateCount = (attachment.rateCount || 0) + 1;
    if (attachment.rateCount > WS_RATE_LIMIT) {
      try { ws.send(JSON.stringify({ type: "error", error: "Rate-Limit erreicht." })); } catch (e) {}
      return;
    }
    try { ws.serializeAttachment(attachment); } catch (e) {}

    if (data.type === "ping") {
      try { ws.send(JSON.stringify({ type: "pong", ts: Date.now() })); } catch (e) {}
      return;
    }

    if (data.type === "typing") {
      try {
        const peerNumber = String(data.recipient_number || "").trim();
        if (!peerNumber) return;
        const peerId = await resolveUserIdFromNumber(this.env, peerNumber);
        if (!peerId || peerId === userId) return;
        const senderRow = await this.env.DB.prepare("SELECT main_number FROM profiles WHERE id = ?").bind(userId).first();
        const roomId = await roomIdForUsers(this.env, userId, peerId);
        await notifyUser(this.env, peerId, {
          type: "typing",
          from_user_id: userId,
          from_number: senderRow ? senderRow.main_number : null,
          room_id: roomId
        });
      } catch (e) {}
      return;
    }

    if (data.type === "send") {
      const clientId = data.client_id || null;
      try {
        const clientKey = clientId ? `${userId}:${String(clientId).slice(0, 128)}` : null;
        if (clientKey) {
          const seen = reduceProcessed.get(clientKey);
          if (seen && seen > now - 5 * 60 * 1000) {
            try { ws.send(JSON.stringify({ type: "error", client_id: clientId, error: "Doppelte Nachricht." })); } catch (e) {}
            return;
          }
          reduceProcessed.set(clientKey, now);
          if (reduceProcessed.size > 5000) {
            for (const [k, v] of reduceProcessed) {
              if (v < now - 5 * 60 * 1000) reduceProcessed.delete(k);
            }
          }
        }
        const recipientNumber = String(data.recipient_number || "").trim();
        if (!recipientNumber) throw new Error("recipient_number erforderlich.");
        const owned = await getOwnedNumbers(this.env, userId);
        const senderNumber = owned.includes(data.sender_number)
          ? data.sender_number
          : (owned[0] || "");
        // 1) Zuerst in D1 speichern
        const stored = await storeEncryptedMessage(this.env, {
          senderId: userId,
          senderNumber,
          recipientNumber,
          encryptedPayload: data.encrypted_payload
        });
        // 2) Danach in Echtzeit an Sender- und Empfänger-Hub broadcasten
        const broadcastPayload = { type: "message", message: stored.message };
        await Promise.all([
          notifyUser(this.env, userId, broadcastPayload),
          notifyUser(this.env, stored.recipientId, broadcastPayload)
        ]);
        if (stored.recipientId !== userId) {
          const senderProfile = await this.env.DB.prepare(
            "SELECT display_name, username, share_profile FROM profiles WHERE id = ?"
          ).bind(userId).first();
          const isCall = data.message_type === "call" || data.type === "call";
          this.ctx.waitUntil(sendPushNotification(this.env, stored.recipientId, buildMessagePushPayload({
            senderProfile,
            senderNumber: stored.senderNumber,
            roomId: stored.roomId,
            messageId: stored.message.id,
            isCall
          })));
        }
        try {
          ws.send(JSON.stringify({ type: "sent", client_id: clientId, message: stored.message }));
        } catch (e) {}
      } catch (err) {
        try {
          ws.send(JSON.stringify({ type: "error", client_id: clientId, error: err.message || "Senden fehlgeschlagen." }));
        } catch (e) {}
      }
      return;
    }
  }

  async webSocketClose(ws, code, reason, wasClean) {
    try {
      ws.close(code && code !== 1006 ? code : 1000, reason || "closed");
    } catch (e) {}
  }

  async webSocketError(ws, error) {
    try { ws.close(1011, "error"); } catch (e) {}
  }
}
