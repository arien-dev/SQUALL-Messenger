// SQUALL – Push-Versand: Web-Push (VAPID + aes128gcm) und FCM HTTP v1 für die Android-App

import { base64UrlToUint8Array, uint8ArrayToBase64Url } from "./lib.js";

// ---------- Web-Push (VAPID) ----------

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

async function sendWebPush(env, userId, payloadObj) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return;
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
    console.error("sendWebPush error:", err);
  }
}

// ---------- FCM (Android-App, HTTP v1) ----------

const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
let fcmTokenCache = { accessToken: null, expiresAt: 0, cacheKey: null };

function parseFirebaseServiceAccount(raw) {
  if (!raw) return null;
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || !parsed.client_email || !parsed.private_key || !parsed.project_id) {
      console.error("FIREBASE_SERVICE_ACCOUNT unvollständig (project_id, client_email, private_key nötig).");
      return null;
    }
    return parsed;
  } catch (e) {
    console.error("FIREBASE_SERVICE_ACCOUNT ist kein gültiges JSON.");
    return null;
  }
}

function pemPrivateKeyToBuffer(pem) {
  const normalized = String(pem || "").replace(/\\n/g, "\n");
  const b64 = normalized
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function getFcmAccessToken(serviceAccount) {
  const now = Math.floor(Date.now() / 1000);
  const cacheKey = `${serviceAccount.project_id}:${serviceAccount.client_email}`;
  if (fcmTokenCache.accessToken && fcmTokenCache.cacheKey === cacheKey && fcmTokenCache.expiresAt > now + 60) {
    return fcmTokenCache.accessToken;
  }
  const enc = new TextEncoder();
  const headerB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const payloadB64 = uint8ArrayToBase64Url(enc.encode(JSON.stringify({
    iss: serviceAccount.client_email,
    scope: FCM_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600
  })));
  const unsignedToken = `${headerB64}.${payloadB64}`;
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    pemPrivateKeyToBuffer(serviceAccount.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, enc.encode(unsignedToken));
  const assertion = `${unsignedToken}.${uint8ArrayToBase64Url(new Uint8Array(signature))}`;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${encodeURIComponent(assertion)}`
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`OAuth ${res.status}: ${text.slice(0, 200)}`);
  }
  const data = await res.json();
  if (!data || !data.access_token) throw new Error("OAuth-Antwort ohne access_token");
  const expiresIn = Number(data.expires_in) || 3600;
  fcmTokenCache = { accessToken: data.access_token, expiresAt: now + expiresIn, cacheKey };
  return data.access_token;
}

function buildFcmMessage(token, payloadObj) {
  const type = payloadObj.type || "message";
  const isCall = type === "call";
  const title = payloadObj.title || "SQUALL";
  const body = payloadObj.body || (isCall ? "Eingehender Anruf..." : "Neue Nachricht");
  return {
    message: {
      token,
      notification: { title, body },
      data: {
        type: String(type),
        ...(payloadObj.chat_number ? { chat_number: String(payloadObj.chat_number) } : {}),
        ...(payloadObj.room_id ? { room_id: String(payloadObj.room_id) } : {}),
        ...(payloadObj.message_id ? { message_id: String(payloadObj.message_id) } : {})
      },
      android: {
        priority: "high",
        ttl: isCall ? "60s" : "86400s",
        notification: {
          channel_id: isCall ? "aegis_calls" : "aegis_messages",
          tag: isCall ? "aegis-call" : "aegis-message",
          notification_priority: isCall ? "PRIORITY_MAX" : "PRIORITY_DEFAULT",
          visibility: "PUBLIC"
        }
      }
    }
  };
}

async function sendFcmPush(env, userId, payloadObj) {
  const serviceAccount = parseFirebaseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  if (!serviceAccount) return;
  try {
    const res = await env.DB.prepare("SELECT token FROM fcm_tokens WHERE user_id = ?").bind(userId).all();
    const rows = (res && res.results) || [];
    if (!rows.length) return;
    let accessToken;
    try {
      accessToken = await getFcmAccessToken(serviceAccount);
    } catch (err) {
      console.error("FCM OAuth error:", err);
      return;
    }
    const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.project_id)}/messages:send`;
    const postFcm = (fcmToken) => fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(buildFcmMessage(fcmToken, payloadObj))
    });
    for (const row of rows) {
      if (!row.token) continue;
      try {
        let fcmRes = await postFcm(row.token);
        if (fcmRes.status === 401) {
          // Abgelaufenes oder entzogenes OAuth-Token verwerfen und einmal neu holen.
          fcmTokenCache = { accessToken: null, expiresAt: 0, cacheKey: null };
          try {
            accessToken = await getFcmAccessToken(serviceAccount);
            fcmRes = await postFcm(row.token);
          } catch (retryErr) {
            console.error("FCM OAuth retry error:", retryErr);
            continue;
          }
        }
        if (fcmRes.ok) continue;
        const raw = await fcmRes.text().catch(() => "");
        let errorCode = "";
        let errorMessage = "";
        try {
          const errJson = JSON.parse(raw);
          const err = (errJson && errJson.error) || {};
          errorMessage = String(err.message || "");
          const details = Array.isArray(err.details) ? err.details : [];
          const detail = details.find((d) => d && d.errorCode);
          errorCode = detail ? String(detail.errorCode) : String(err.status || "");
        } catch (e) {}
        const invalidToken = fcmRes.status === 404 ||
          errorCode === "UNREGISTERED" ||
          /registration token|requested entity was not found/i.test(errorMessage);
        if (invalidToken) {
          await env.DB.prepare("DELETE FROM fcm_tokens WHERE token = ?").bind(row.token).run();
        } else {
          console.error("FCM push error:", fcmRes.status, errorCode, errorMessage.slice(0, 200));
        }
      } catch (err) {
        console.error("FCM delivery error:", err);
      }
    }
  } catch (err) {
    console.error("sendFcmPush error:", err);
  }
}

export async function sendPushNotification(env, userId, payloadObj) {
  if (!userId || !env.DB) return;
  const jobs = [];
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) jobs.push(sendWebPush(env, userId, payloadObj));
  if (env.FIREBASE_SERVICE_ACCOUNT) jobs.push(sendFcmPush(env, userId, payloadObj));
  if (jobs.length) await Promise.allSettled(jobs);
}
