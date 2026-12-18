// SQUALL – Durable Object "RealtimeHub"
// Ein Hub pro Nutzer (idFromName("user:" + userId)). Hält die aktiven WebSocket-Verbindungen
// (Hibernation API) und verteilt Live-Broadcasts, die der Worker nach dem D1-Insert auslöst.

import { resolveUserIdFromNumber } from "./lib.js";
import { storeEncryptedMessage, roomIdForUsers, notifyUser, getOwnedNumbers } from "./messages.js";
import { sendPushNotification, buildMessagePushPayload } from "./push.js";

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

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/notify" && request.method === "POST") {
      let body = {};
      try {
        body = await request.json();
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

    if (data.type === "ping") {
      try { ws.send(JSON.stringify({ type: "pong", ts: Date.now() })); } catch (e) {}
      return;
    }

    if (data.type === "typing") {
      try {
        // Empfänger ausschließlich über die Nummer auflösen; Absender nie aus Client-Daten übernehmen.
        const peerNumber = String(data.recipient_number || "").trim();
        if (!peerNumber) return;
        const peerId = await resolveUserIdFromNumber(this.env, peerNumber);
        if (!peerId || peerId === userId) return;
        const senderRow = await this.env.DB.prepare("SELECT main_number FROM profiles WHERE id = ?").bind(userId).first();
        const roomId = roomIdForUsers(userId, peerId);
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
