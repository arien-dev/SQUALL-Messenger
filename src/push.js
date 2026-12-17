// SQUALL – Web-Push (VAPID + aes128gcm) für Cloudflare Workers

import { base64UrlToUint8Array, uint8ArrayToBase64Url } from "./lib.js";

async function getVapidPrivateKey(privateKeyB64Url, publicKeyB64Url) {
  if (privateKeyB64Url.startsWith("{")) {
    const jwk = JSON.parse(privateKeyB64Url);
    return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  }
  const dBytes = base64UrlToUint8Array(privateKeyB64Url);
  if (dBytes.length === 32) {
    let pubJwk = {};
    if (publicKeyB64Url) {
      const pubBytes = base64UrlToUint8Array(publicKeyB64Url);
      if (pubBytes.length === 65 && pubBytes[0] === 4) {
        pubJwk = {
          x: uint8ArrayToBase64Url(pubBytes.subarray(1, 33)),
          y: uint8ArrayToBase64Url(pubBytes.subarray(33, 65))
        };
      }
    }
    return crypto.subtle.importKey(
      "jwk",
      { kty: "EC", crv: "P-256", d: uint8ArrayToBase64Url(dBytes), ...pubJwk },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"]
    );
  }
  return crypto.subtle.importKey("pkcs8", dBytes.buffer, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

async function createVapidJwt(audience, subject, privateKeyB64Url, publicKeyB64Url) {
  const header = { alg: "ES256", typ: "JWT" };
  const payload = {
    aud: audience,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: subject || "mailto:admin@squall.internal"
  };
  const enc = new TextEncoder();
  const headerB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify(header)));
  const payloadB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify(payload)));
  const unsignedToken = `${headerB64}.${payloadB64}`;
  const cryptoKey = await getVapidPrivateKey(privateKeyB64Url, publicKeyB64Url);
  const signatureBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: { name: "SHA-256" } },
    cryptoKey,
    enc.encode(unsignedToken)
  );
  return `${unsignedToken}.${uint8ArrayToBase64Url(new Uint8Array(signatureBuffer))}`;
}

async function hkdfExtract(salt, ikm) {
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    salt.byteLength > 0 ? salt : new Uint8Array(32),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, ikm));
}

async function hkdfExpand(prk, info, length) {
  const hmacKey = await crypto.subtle.importKey("raw", prk, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const infoWithCounter = new Uint8Array(info.byteLength + 1);
  infoWithCounter.set(info, 0);
  infoWithCounter[info.byteLength] = 1;
  const result = await crypto.subtle.sign("HMAC", hmacKey, infoWithCounter);
  return new Uint8Array(result).subarray(0, length);
}

async function encryptWebPushPayload(subscriptionKeys, payloadText) {
  if (!subscriptionKeys || !subscriptionKeys.p256dh || !subscriptionKeys.auth) return null;
  const userPubKeyBytes = base64UrlToUint8Array(subscriptionKeys.p256dh);
  const userAuthBytes = base64UrlToUint8Array(subscriptionKeys.auth);
  const localKeyPair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const localPubKeyBytes = new Uint8Array(await crypto.subtle.exportKey("raw", localKeyPair.publicKey));
  const userPubKey = await crypto.subtle.importKey("raw", userPubKeyBytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: userPubKey }, localKeyPair.privateKey, 256));
  const prkKey = await hkdfExtract(userAuthBytes, sharedSecret);
  const enc = new TextEncoder();
  const webPushInfoLabel = enc.encode("WebPush: info\0");
  const infoKey = new Uint8Array(webPushInfoLabel.length + userPubKeyBytes.length + localPubKeyBytes.length);
  infoKey.set(webPushInfoLabel, 0);
  infoKey.set(userPubKeyBytes, webPushInfoLabel.length);
  infoKey.set(localPubKeyBytes, webPushInfoLabel.length + userPubKeyBytes.length);
  const ikm = await hkdfExpand(prkKey, infoKey, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, enc.encode("Content-Encoding: nonce\0"), 12);
  const payloadBytes = enc.encode(payloadText);
  const paddedPayload = new Uint8Array(payloadBytes.length + 1);
  paddedPayload.set(payloadBytes, 0);
  paddedPayload[paddedPayload.length] = 2;
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertextBuffer = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, paddedPayload);
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  header[16] = 0;
  header[17] = 0;
  header[18] = 16;
  header[19] = 0;
  header[20] = 65;
  header.set(localPubKeyBytes, 21);
  const encryptedBody = new Uint8Array(header.length + ciphertextBuffer.byteLength);
  encryptedBody.set(header, 0);
  encryptedBody.set(new Uint8Array(ciphertextBuffer), header.length);
  return encryptedBody;
}

// Baut die Push-Nutzlast für eine neue Nachricht. Klartext-Inhalte kennt der Server nicht
// (E2EE), daher enthält die Nutzlast nur Absender-Hinweis, Chat-Ziel und Typ.
export function buildMessagePushPayload({ senderProfile, senderNumber, roomId, messageId, isCall = false }) {
  const sharesProfile = !senderProfile || (senderProfile.share_profile !== 0 && senderProfile.share_profile !== false);
  const senderName = sharesProfile
    ? String((senderProfile && (senderProfile.display_name || senderProfile.username)) || "").trim().slice(0, 60)
    : "";
  const chatNumber = String(senderNumber || "").trim() || null;
  const payload = {
    type: isCall ? "call" : "message",
    chat_number: chatNumber,
    room_id: roomId || null,
    message_id: messageId || null,
    sender_name: senderName || null
  };
  if (isCall) {
    payload.title = "SQUALL Anruf";
    payload.body = senderName ? `Eingehender Anruf von ${senderName}` : "Eingehender Anruf...";
  } else {
    payload.title = senderName || "SQUALL";
    payload.body = "Neue Nachricht";
  }
  return payload;
}

export async function sendPushNotification(env, userId, payloadObj) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !userId || !env.DB) return;
  try {
    const res = await env.DB.prepare("SELECT subscription FROM push_subscriptions WHERE user_id = ?").bind(userId).all();
    const rows = (res && res.results) || [];
    for (const record of rows) {
      let sub;
      try {
        sub = JSON.parse(record.subscription);
      } catch (e) {
        continue;
      }
      if (!sub || !sub.endpoint) continue;
      try {
        const endpointUrl = new URL(sub.endpoint);
        const jwt = await createVapidJwt(endpointUrl.origin, env.VAPID_SUBJECT, env.VAPID_PRIVATE_KEY, env.VAPID_PUBLIC_KEY);
        const pushHeaders = {
          "Authorization": `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
          "TTL": "86400",
          "Urgency": payloadObj.type === "call" ? "high" : "normal"
        };
        let bodyData = null;
        if (sub.keys) {
          bodyData = await encryptWebPushPayload(sub.keys, JSON.stringify(payloadObj));
          if (bodyData) {
            pushHeaders["Content-Type"] = "application/octet-stream";
            pushHeaders["Content-Encoding"] = "aes128gcm";
          }
        }
        const pushRes = await fetch(sub.endpoint, { method: "POST", headers: pushHeaders, body: bodyData });
        if (pushRes.status === 404 || pushRes.status === 410) {
          await env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ? AND subscription = ?").bind(userId, record.subscription).run();
        }
      } catch (err) {
        console.error("Push delivery error:", err);
      }
    }
  } catch (err) {
    console.error("sendPushNotification error:", err);
  }
}
