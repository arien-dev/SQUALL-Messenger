// SQUALL Client Application Logic
// Zero-Knowledge Architecture & WebCrypto E2EE with Admin Dashboard & Invite System

// Storage Keys
const SESSION_KEY = 'aegis_session';
const SESSION_CHAT_PREFIX = 'aegis_chat_';
const LOCAL_ONBOARDED_KEY = 'aegis_onboarded_v1';
const SAVED_LOGIN_KEY = 'aegis_saved_login';
const PASSKEY_KEY_PREFIX = 'aegis_passkey_key_';
const TAB_LOCK_DELAY_MS = 30000;
const PENDING_APP_INTENT_KEY = 'aegis_pending_app_intent';
const NOTIFICATION_PREVIEW_KEY = 'aegis_notification_preview';
const PUSH_NOTIFICATION_DEDUPE_MS = 15000;

// App State
let currentUser = null; // { id, username, main_number }
let userProfile = null; // { is_admin, is_disabled, ... }
let accessToken = null;
let localKeyPair = null; // { publicKey, privateKey }
let localPubKeyB64 = null;
let contacts = []; // Array of { number, nickname, isBurner, pubKeyB64, sharedKey }
let myBurnerNumbers = []; // Array of { id, burner_number, active, expires_at }
let groups = []; // Array of { id, name, members: [number1, number2, ...] }
let activeContact = null;
let activeGroup = null;

// P2P WebRTC Full-Mesh Call State
let meshPeerConnections = new Map(); // peerNumber -> RTCPeerConnection
let meshRemoteStreams = new Map(); // peerNumber -> MediaStream
let realtimeSocket = null;
let heartbeatTimer = null;
let html5QrScanner = null;
let audioContext = null;
let realtimeReconnectTimer = null;
let realtimeReconnectAttempts = 0;
let realtimePingTimer = null;
let realtimeManualClose = false;
let realtimeOnlineListenerBound = false;
let chatMetaCache = {}; // room_id -> { retention_mode, retention_seconds }
let contactMetaCache = {}; // Kontaktnummer -> { room_id, retention_mode, retention_seconds }
let chatOverviewCache = [];
let activeRoomId = null;
let historyState = { contactNumber: null, hasMore: false, nextBefore: null, loading: false, loaded: false };
let lastTypingSentAt = 0;
let viewOnceAckTimers = new Map();
let chatSyncTimer = null;
let chatSyncInFlight = false;
let chatSyncReady = false;
let chatSyncBaseline = {}; // room_id -> { lastAt, count } (Server-Zeitstempel aus D1)
let chatSyncVisibilityBound = false;
let chatSyncGeneration = 0;
let contactHydrationInFlight = false;
let lastChatListSignature = null;
let deletedContactNumbers = new Set();
let unreadCounts = {}; // Kontaktnummer -> Anzahl ungelesener Nachrichten (lokal)
let deliveredAckQueue = new Set();
let deliveredAckTimer = null;
let deliveredAckRetryTimer = null;
let readAckInFlight = false;
let readAckQueued = false;
let processingAppIntent = false;
let pushSubscriptionActive = false;

// Track processed message IDs to prevent duplicate handling from WebSocket & REST
const processedMsgIds = new Set();
// Vom Service Worker per Push weitergemeldete Nachrichten (Deduplizierung gegen WebSocket)
const pushNotifiedMessageIds = new Map();

// Public System Settings & Invite State
let publicRequireInviteCode = false;
let verifiedInviteCode = null;
let simpleWebAuthnBrowserPromise = null;
let tabLockTimer = null;

// FOUNDER & LEAD DEV VIP BADGE HELPER ("ARIEN")
function isFounder(username, number = '') {
  if (username && String(username).toLowerCase().trim() === 'arien') return true;
  return false;
}

function getFounderBadgeHtml(username, extraClass = '') {
  if (isFounder(username)) {
    return `<span class="badge-founder ${extraClass}" title="Founder & Lead Dev"><svg viewBox="0 0 24 24"><path d="M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-1 6h2v2h-2V7zm0 4h2v6h-2v-6z"/></svg> Founder & Lead Dev</span>`;
  }
  return '';
}
let publicBannerConfig = null;
let vapidPublicKey = null;
let swRegistration = null;
let nativePushToken = null;
let nativePushListenersBound = false;
let nativeAppListenersBound = false;
let pendingCallScanInFlight = false;
const NATIVE_PUSH_ASKED_KEY = 'aegis_native_push_asked';
const NATIVE_PUSH_DISABLED_KEY = 'aegis_native_push_disabled';

function isNativePushDisabledByUser() {
  return localStorage.getItem(NATIVE_PUSH_DISABLED_KEY) === '1';
}

let deferredPwaInstallPrompt = null;
let pwaAppInstalled = false;

// Privacy & Chat Settings State (Aufbewahrung pro Chat wird in D1 gespeichert)
let typingTimeout = null;
let currentStealthMode = 'off'; // 'off', 'calculator', 'notes'

let onboardingCurrentStep = 1;
let selectedFile = null;

// Voice Recording & Media State
let mediaRecorder = null;
let audioChunks = [];
let voiceTimerInterval = null;
let recordingSeconds = 0;
let activeAudioObjectURLs = new Set();

// View Once State
let isViewOnceActive = false;

// WebRTC E2EE Audio & Video Call State
let peerConnection = null;
let localMediaStream = null;
let remoteMediaStream = null;
let currentCallType = null; // 'audio' or 'video'
let activeCallPeerNumber = null;
let isCallInitiator = false;
let callTimerInterval = null;
let callSeconds = 0;
let callWasActive = false;
let ringtoneTimer = null;
let activeCallId = null;
let callPhase = 'idle'; // 'idle' | 'outgoing' | 'incoming' | 'active'
let callTimeoutTimer = null;
let pendingIceCandidates = [];
let earlyIceCandidates = new Map();

// Voice Masking State & Web Audio API Processing Nodes
let isVoiceMaskActive = false;
let voiceMaskAudioCtx = null;
let voiceMaskSourceNode = null;
let voiceMaskDestinationNode = null;
let maskedAudioTrack = null;

let rtcConfig = { iceServers: [], iceTransportPolicy: 'all', bundlePolicy: 'max-bundle', rtcpMuxPolicy: 'require', iceCandidatePoolSize: 0 };
let rtcConfigLoadedAt = 0;

async function refreshRtcConfig(force = false) {
  if (!force && Date.now() - rtcConfigLoadedAt < 5 * 60 * 1000) return rtcConfig;
  try {
    const res = await fetch('/api/turn-credentials', {
      headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
    });
    if (res.ok) {
      const data = await res.json();
      const iceServers = Array.isArray(data.iceServers) ? data.iceServers : [];
      rtcConfig = {
        iceServers,
        iceTransportPolicy: data.relayRecommended ? 'relay' : 'all',
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
        iceCandidatePoolSize: 0
      };
      rtcConfigLoadedAt = Date.now();
    }
  } catch (e) {
    // Keine externen Fallback-STUN-Server: ohne eigene Infrastruktur nur direkte Verbindungen.
  }
  return rtcConfig;
}

const CALL_RING_TIMEOUT_MS = 45000;

function formatFileSize(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

async function encryptFile(file, sharedKey, onProgress) {
  const arrayBuffer = await file.arrayBuffer();
  // Datei-Padding: 4-Byte-Magic + Länge, auf 4-KiB-Buckets aufgefüllt.
  const rawBytes = new Uint8Array(arrayBuffer);
  let target = 4096;
  while (target < rawBytes.length + 8) target += 4096;
  const padded = new Uint8Array(target);
  padded.set([0x53, 0x51, 0x46, 0x31], 0); // SQF1
  new DataView(padded.buffer).setUint32(4, rawBytes.length, false);
  padded.set(rawBytes, 8);
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const ciphertextBuffer = await window.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    sharedKey,
    padded
  );

  const combinedBuffer = new Uint8Array(iv.byteLength + ciphertextBuffer.byteLength);
  combinedBuffer.set(iv, 0);
  combinedBuffer.set(new Uint8Array(ciphertextBuffer), iv.byteLength);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload?folder=files', true);
    if (accessToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    }
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const res = JSON.parse(xhr.responseText);
          resolve(res);
        } catch (e) {
          reject(new Error('Ungültige Antwort vom Server beim Upload.'));
        }
      } else {
        reject(new Error(`Upload-Fehler (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Netzwerkfehler beim Upload.'));
    xhr.send(combinedBuffer);
  });
}

async function fetchAndDecryptFileBlob(fileUrl, sharedKey, mimeType) {
  const res = await fetch(fileUrl);
  if (!res.ok) throw new Error('Datei konnte nicht geladen werden.');
  const encryptedBuffer = await res.arrayBuffer();

  if (encryptedBuffer.byteLength < 12) {
    throw new Error('Ungültige verschlüsselte Datei.');
  }

  const iv = new Uint8Array(encryptedBuffer, 0, 12);
  const ciphertext = new Uint8Array(encryptedBuffer, 12);

  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv },
    sharedKey,
    ciphertext
  );
  let plain = new Uint8Array(decryptedBuffer);
  if (plain.length >= 8 && plain[0] === 0x53 && plain[1] === 0x51 && plain[2] === 0x46 && plain[3] === 0x31) {
    const len = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint32(4, false);
    if (len <= plain.length - 8) plain = plain.slice(8, 8 + len);
  }
  const blob = new Blob([plain], { type: mimeType || 'application/octet-stream' });
  return URL.createObjectURL(blob);
}

let watermarkTimerInterval = null;

function isWatermarkEnabled() {
  return localStorage.getItem('aegis_watermark_enabled') === 'true';
}

function generateWatermarkText() {
  if (!currentUser) return 'SQUALL • GESCHÜTZT';
  const now = new Date();
  const dateStr = now.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const timeStr = now.toLocaleTimeString('de-DE');
  const number = currentUser.main_number || '--------';
  return `SQUALL • ${currentUser.username || ''} (ID: ${number}) • ${dateStr} ${timeStr} • VERTRAULICH`;
}

function clearWatermarkOverlays() {
  document.querySelectorAll('.forensic-watermark-overlay').forEach(el => el.remove());
  if (watermarkTimerInterval) {
    clearInterval(watermarkTimerInterval);
    watermarkTimerInterval = null;
  }
}

function renderWatermarkOverlay(overlay, text) {
  if (!overlay) return;
  const rows = 12;
  let html = '';
  for (let i = 0; i < rows; i++) {
    html += `<span class="watermark-pattern-text" style="grid-row:${Math.floor(i / 3) + 1};grid-column:${(i % 3) + 1};">${escapeHtml(text)}</span>`;
  }
  overlay.innerHTML = `<div class="watermark-grid">${html}</div>`;
}

// Zeigt das Wasserzeichen NUR an, wenn es in den Einstellungen aktiviert wurde.
function updateForensicWatermarks() {
  if (!isWatermarkEnabled() || !currentUser) {
    clearWatermarkOverlays();
    return;
  }
  const text = generateWatermarkText();
  let chatOverlay = document.getElementById('chat-watermark-overlay');
  const wrapper = document.querySelector('.messages-viewport-wrapper');
  if (wrapper) {
    if (!chatOverlay) {
      chatOverlay = document.createElement('div');
      chatOverlay.id = 'chat-watermark-overlay';
      chatOverlay.className = 'chat-watermark-overlay forensic-watermark-overlay';
      wrapper.appendChild(chatOverlay);
    }
    renderWatermarkOverlay(chatOverlay, text);
  }
  const lightbox = document.getElementById('lightbox-modal');
  const lightboxOpen = !!(lightbox && !lightbox.classList.contains('hidden'));
  let lbOverlay = document.getElementById('lightbox-watermark-overlay');
  if (lightboxOpen) {
    const lbBody = lightbox.querySelector('.lightbox-body');
    if (lbBody && !lbOverlay) {
      lbOverlay = document.createElement('div');
      lbOverlay.id = 'lightbox-watermark-overlay';
      lbOverlay.className = 'forensic-watermark-overlay';
      lbBody.appendChild(lbOverlay);
    }
    if (lbOverlay) renderWatermarkOverlay(lbOverlay, text);
  } else if (lbOverlay) {
    lbOverlay.remove();
  }
  if (!watermarkTimerInterval) {
    watermarkTimerInterval = setInterval(() => {
      if (!isWatermarkEnabled() || !currentUser) {
        clearWatermarkOverlays();
        return;
      }
      updateForensicWatermarks();
    }, 15000);
  }
}

function openLightbox(imgSrc, fileName) {
  const modal = document.getElementById('lightbox-modal');
  const img = document.getElementById('lightbox-img');
  const nameEl = document.getElementById('lightbox-filename');
  const dlBtn = document.getElementById('lightbox-download-btn');

  if (!modal || !img) return;
  img.src = imgSrc;
  if (nameEl) nameEl.textContent = fileName || 'Foto';
  if (dlBtn) {
    dlBtn.href = imgSrc;
    dlBtn.download = fileName || 'photo.png';
  }
  modal.classList.remove('hidden');
  updateForensicWatermarks();
}

function clearSelectedFile() {
  selectedFile = null;
  const fileInput = document.getElementById('file-input');
  if (fileInput) fileInput.value = '';
  const previewBar = document.getElementById('file-preview-bar');
  if (previewBar) previewBar.classList.add('hidden');
  const progressContainer = document.getElementById('upload-progress-container');
  if (progressContainer) progressContainer.classList.add('hidden');
  const progressBar = document.getElementById('upload-progress-bar');
  if (progressBar) progressBar.style.width = '0%';
}

async function startVoiceRecording() {
  if (!activeContact) {
    showToast("Bitte zuerst einen Kontakt auswählen.", true);
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    audioChunks = [];
    recordingSeconds = 0;

    let options = {};
    if (typeof MediaRecorder !== 'undefined') {
      if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
        options = { mimeType: 'audio/webm;codecs=opus' };
      } else if (MediaRecorder.isTypeSupported('audio/webm')) {
        options = { mimeType: 'audio/webm' };
      } else if (MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')) {
        options = { mimeType: 'audio/ogg;codecs=opus' };
      }
    }

    mediaRecorder = new MediaRecorder(stream, options);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        audioChunks.push(e.data);
      }
    };

    mediaRecorder.start();

    const micBtn = document.getElementById('mic-btn');
    if (micBtn) micBtn.classList.add('recording');

    const recBar = document.getElementById('voice-recording-bar');
    if (recBar) recBar.classList.remove('hidden');

    const timerEl = document.getElementById('recording-timer');
    if (timerEl) timerEl.textContent = '00:00';

    if (voiceTimerInterval) clearInterval(voiceTimerInterval);
    voiceTimerInterval = setInterval(() => {
      recordingSeconds++;
      const mins = String(Math.floor(recordingSeconds / 60)).padStart(2, '0');
      const secs = String(recordingSeconds % 60).padStart(2, '0');
      if (timerEl) timerEl.textContent = `${mins}:${secs}`;
    }, 1000);

  } catch (err) {
    showToast("Zugriff auf Mikrofon verweigert oder nicht unterstützt.", true);
  }
}

async function stopAndSendVoiceRecording() {
  if (!mediaRecorder || mediaRecorder.state === 'inactive') return;

  mediaRecorder.onstop = async () => {
    if (voiceTimerInterval) clearInterval(voiceTimerInterval);
    const micBtn = document.getElementById('mic-btn');
    if (micBtn) micBtn.classList.remove('recording');
    const recBar = document.getElementById('voice-recording-bar');
    if (recBar) recBar.classList.add('hidden');

    if (audioChunks.length === 0 || recordingSeconds === 0) {
      showToast("Aufnahme zu kurz.", true);
      return;
    }

    const mimeType = mediaRecorder.mimeType || 'audio/webm';
    const audioBlob = new Blob(audioChunks, { type: mimeType });
    audioChunks = [];

    if (!activeContact) return;

    try {
      showToast("Verschlüssele und sende Sprachnachricht...");
      const arrayBuffer = await audioBlob.arrayBuffer();

      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const ciphertextBuffer = await window.crypto.subtle.encrypt(
        { name: "AES-GCM", iv: iv },
        activeContact.sharedKey,
        arrayBuffer
      );

      const combinedBuffer = new Uint8Array(iv.byteLength + ciphertextBuffer.byteLength);
      combinedBuffer.set(iv, 0);
      combinedBuffer.set(new Uint8Array(ciphertextBuffer), iv.byteLength);

      const uploadRes = await fetch('/api/upload?folder=audios', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
        },
        body: combinedBuffer
      });

      if (!uploadRes.ok) {
        throw new Error('Upload der Sprachnachricht fehlgeschlagen.');
      }

      const uploadData = await uploadRes.json();
      const senderNumber = document.getElementById('send-as-select').value || currentUser.main_number;

      const voicePayloadText = JSON.stringify({
        type: 'voice',
        file_url: uploadData.file_url,
        file_id: uploadData.file_id,
        duration: recordingSeconds,
        mime_type: mimeType,
        view_once: isViewOnceActive
      });

      if (isViewOnceActive) {
        isViewOnceActive = false;
        const viewOnceBtn = document.getElementById('view-once-toggle-btn');
        if (viewOnceBtn) viewOnceBtn.classList.remove('active');
      }

      const encryptedPayloadStr = await encryptPayload(voicePayloadText, activeContact.sharedKey);

      const msgRes = await fetch('/api/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
        },
        body: JSON.stringify({
          sender_id: currentUser ? currentUser.id : null,
          sender_number: senderNumber,
          recipient_number: activeContact.number,
          encrypted_payload: encryptedPayloadStr
        })
      });

      if (!msgRes.ok) {
        const errText = await msgRes.text().catch(() => '');
        let errJson = {};
        if (errText) {
          try { errJson = JSON.parse(errText); } catch (e) {}
        }
        const concreteError = errJson.error || errJson.message || errJson.msg || errJson.details || `Fehler beim Senden der Sprachnachricht (${msgRes.status}).`;
        throw new Error(concreteError);
      }

      const savedMsg = await msgRes.json();
      registerOwnSavedMessage(savedMsg, voicePayloadText, activeContact.number, senderNumber);
      playSoundFeedback('send');
    } catch (err) {
      showToast(err.message, true);
    }
  };

  mediaRecorder.stop();
  if (mediaRecorder.stream) {
    mediaRecorder.stream.getTracks().forEach(track => track.stop());
  }
}

function cancelVoiceRecording() {
  if (voiceTimerInterval) clearInterval(voiceTimerInterval);
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    mediaRecorder.onstop = null;
    mediaRecorder.stop();
    if (mediaRecorder.stream) {
      mediaRecorder.stream.getTracks().forEach(track => track.stop());
    }
  }
  audioChunks = [];
  const micBtn = document.getElementById('mic-btn');
  if (micBtn) micBtn.classList.remove('recording');
  const recBar = document.getElementById('voice-recording-bar');
  if (recBar) recBar.classList.add('hidden');
}


// --- UTILITY & NOTIFICATION FUNCTIONS ---

async function fetchWithAuth(url, options = {}) {
  const headers = {
    ...(options.headers || {})
  };
  if (accessToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
  return fetch(url, { ...options, headers });
}

function showNotification(message, type = 'info') {
  const isError = type === 'error' || type === 'danger' || type === 'warning';
  showToast(message, isError);
}

function closeModal(modalId) {
  const modal = (modalId && document.getElementById(modalId)) || document.getElementById('admin-dashboard-modal');
  if (modal) {
    modal.classList.add('hidden');
  }
}

async function openDirectChat(number) {
  closeAdminDashboard();
  if (!number) return;
  try {
    const contact = await addOrResolveContact(number);
    if (contact) {
      selectContact(contact);
    }
  } catch (err) {
    showToast(`Chat konnte nicht geöffnet werden: ${err.message}`, true);
  }
}

function showToast(message, isError = false) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = 'toast';
  if (isError) {
    toast.style.borderLeftColor = 'var(--danger)';
  }
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    if (toast.parentNode) toast.parentNode.removeChild(toast);
  }, 4000);
}

function playSoundFeedback(type) {
  try {
    if (!audioContext) {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume();
    }
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.connect(gain);
    gain.connect(audioContext.destination);

    const now = audioContext.currentTime;
    if (type === 'send') {
      osc.frequency.setValueAtTime(440, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.1);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (type === 'receive') {
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.15);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
      osc.start(now);
      osc.stop(now + 0.15);
    }
  } catch (e) {}
}

// --- CALL OVERLAY & WEBRTC SIGNALING LOGIC ---

function playRingtoneBurst(isIncoming = false) {
  try {
    if (!audioContext) {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioContext.state === 'suspended') {
      audioContext.resume();
    }
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.connect(gain);
    gain.connect(audioContext.destination);

    const now = audioContext.currentTime;
    osc.type = 'sine';
    if (isIncoming) {
      osc.frequency.setValueAtTime(659.25, now);
      osc.frequency.setValueAtTime(783.99, now + 0.22);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.16, now + 0.03);
      gain.gain.setValueAtTime(0.16, now + 0.55);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
      osc.start(now);
      osc.stop(now + 0.85);
    } else {
      osc.frequency.setValueAtTime(425, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.1, now + 0.04);
      gain.gain.setValueAtTime(0.1, now + 0.7);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
      osc.start(now);
      osc.stop(now + 1.05);
    }
  } catch (e) {}
}

function playRingtoneSound(isIncoming = false) {
  stopRingtoneSound();
  playRingtoneBurst(isIncoming);
  ringtoneTimer = setInterval(() => {
    if (callPhase === 'outgoing' || callPhase === 'incoming') playRingtoneBurst(isIncoming);
  }, 2800);
}

function stopRingtoneSound() {
  if (ringtoneTimer) {
    clearInterval(ringtoneTimer);
    ringtoneTimer = null;
  }
}

function applyCallTypeClasses() {
  const modal = document.getElementById('call-modal');
  if (!modal) return;
  const isVideo = currentCallType === 'video';
  modal.classList.toggle('call-type-video', isVideo);
  modal.classList.toggle('call-type-audio', !isVideo);
}

function showCallModal(state) {
  const modal = document.getElementById('call-modal');
  const boxOutgoing = document.getElementById('call-state-outgoing');
  const boxIncoming = document.getElementById('call-state-incoming');
  const boxActive = document.getElementById('call-state-active');

  if (!modal) return;
  applyCallTypeClasses();
  modal.classList.remove('hidden');
  if (boxOutgoing) boxOutgoing.classList.add('hidden');
  if (boxIncoming) boxIncoming.classList.add('hidden');
  if (boxActive) boxActive.classList.add('hidden');

  if (state === 'outgoing' && boxOutgoing) boxOutgoing.classList.remove('hidden');
  else if (state === 'incoming' && boxIncoming) boxIncoming.classList.remove('hidden');
  else if (state === 'active' && boxActive) boxActive.classList.remove('hidden');
}

function hideCallModal() {
  stopRingtoneSound();
  if (callTimerInterval) {
    clearInterval(callTimerInterval);
    callTimerInterval = null;
  }
  callSeconds = 0;
  ['call-state-outgoing', 'call-state-incoming', 'call-state-active'].forEach(id => {
    const box = document.getElementById(id);
    if (box) box.classList.add('hidden');
  });
  const modal = document.getElementById('call-modal');
  if (modal) modal.classList.add('hidden');
}

function isCallModalOpen() {
  const modal = document.getElementById('call-modal');
  return !!(modal && !modal.classList.contains('hidden'));
}

function getCallPeerDisplayName(number) {
  const contact = contacts.find(c => c.number === number);
  return contact ? (contact.nickname || contact.display_name || contact.username || contact.number) : (number || 'Kontakt');
}

function generateCallId() {
  try {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
  } catch (e) {}
  return `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function clearCallTimeout() {
  if (callTimeoutTimer) {
    clearTimeout(callTimeoutTimer);
    callTimeoutTimer = null;
  }
}

function startCallTimeout(phase) {
  clearCallTimeout();
  callTimeoutTimer = setTimeout(() => {
    callTimeoutTimer = null;
    if (callPhase !== phase) return;
    if (phase === 'outgoing' && activeCallPeerNumber) {
      showToast('Keine Antwort – Anruf wird beendet.');
      hangUpCall();
    } else if (phase === 'incoming' && activeCallPeerNumber) {
      showToast('Verpasster Anruf.');
      hangUpCall();
    }
  }, CALL_RING_TIMEOUT_MS);
}

async function startE2eeCall(type) {
  if (!activeContact && !activeGroup) {
    showToast("Bitte zuerst einen Kontakt oder Gruppenraum auswählen.", true);
    return;
  }

  if (activeContact && (activeContact.number === '11111111' || activeContact.number === '00000000' || activeContact.isSupport)) {
    showToast("Support ist nicht anrufbar. Bitte erstelle ein Ticket.", true);
    return;
  }

  if (callPhase !== 'idle' || isCallModalOpen()) {
    showToast("Es läuft bereits ein Anruf.", true);
    return;
  }

  if (activeGroup) {
    await startMeshGroupCall(type);
    return;
  }

  await refreshRtcConfig(true);
  currentCallType = type === 'video' ? 'video' : 'audio';
  activeCallPeerNumber = activeContact.number;
  activeCallId = generateCallId();
  const callId = activeCallId;
  isCallInitiator = true;
  callPhase = 'outgoing';
  callWasActive = false;
  pendingIceCandidates = [];

  const peerDisplayName = activeContact.nickname || activeContact.number;
  document.getElementById('call-outgoing-name').textContent = peerDisplayName;
  document.getElementById('call-outgoing-subtitle').textContent = `${currentCallType === 'video' ? 'Videoanruf' : 'Sprachanruf'} · Klingelt…`;
  document.getElementById('call-outgoing-avatar').textContent = peerDisplayName.slice(0, 2).toUpperCase();

  showCallModal('outgoing');
  playRingtoneSound(false);
  startCallTimeout('outgoing');

  try {
    const constraints = {
      audio: true,
      video: currentCallType === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    // Wurde der Anruf während der Berechtigungsabfrage abgebrochen?
    if (callId !== activeCallId || callPhase !== 'outgoing' || activeCallPeerNumber !== activeContact.number) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    localMediaStream = stream;
    setupRTCPeerConnection();

    const offer = await peerConnection.createOffer();
    const offerInit = normalizeSdpInit(offer, 'offer');
    if (!offerInit) throw new Error('Ungültige SDP-Beschreibung erzeugt.');
    await peerConnection.setLocalDescription(offerInit);
    if (callId !== activeCallId || callPhase !== 'outgoing') return;

    const offerSent = await sendCallSignal('call-offer', {
      callType: currentCallType,
      sdp: offerInit
    });
    if (!offerSent && callId === activeCallId && callPhase === 'outgoing') {
      showToast('Anruf konnte nicht gesendet werden. Ist der Kontakt erreichbar?', true);
      hangUpCall({ recordEvent: false });
    }
  } catch (err) {
    if (callId === activeCallId && callPhase === 'outgoing') {
      showToast(`Zugriff auf Mikrofon/Kamera fehlgeschlagen: ${err.message}`, true);
      hangUpCall({ recordEvent: false });
    }
  }
}

async function startMeshGroupCall(type) {
  if (!activeGroup) return;
  await refreshRtcConfig(true);
  if (callPhase !== 'idle' || isCallModalOpen()) {
    showToast("Es läuft bereits ein Anruf.", true);
    return;
  }
  currentCallType = type === 'video' ? 'video' : 'audio';
  activeCallPeerNumber = null;
  activeCallId = generateCallId();
  const callId = activeCallId;
  isCallInitiator = true;
  callPhase = 'outgoing';
  callWasActive = false;
  pendingIceCandidates = [];

  document.getElementById('call-outgoing-name').textContent = activeGroup.name;
  document.getElementById('call-outgoing-subtitle').textContent = `Gruppenanruf · ${activeGroup.members.length + 1} Teilnehmer`;
  document.getElementById('call-outgoing-avatar').textContent = 'GR';

  showCallModal('outgoing');
  playRingtoneSound(false);

  try {
    const constraints = {
      audio: true,
      video: currentCallType === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (callId !== activeCallId || callPhase !== 'outgoing' || !activeGroup) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    localMediaStream = stream;

    for (const memberNumber of activeGroup.members) {
      if (callId !== activeCallId || !activeGroup) return;
      const pc = setupMeshPeerConnection(memberNumber);
      const offer = await pc.createOffer();
      const offerInit = normalizeSdpInit(offer, 'offer');
      if (!offerInit) throw new Error('Ungültige SDP-Beschreibung erzeugt.');
      await pc.setLocalDescription(offerInit);

      await sendDirectCallSignal('call-offer', memberNumber, {
        callType: currentCallType,
        groupId: activeGroup ? activeGroup.id : null,
        groupName: activeGroup ? activeGroup.name : null,
        sdp: offerInit
      });
    }
    if (callId !== activeCallId) return;

    callPhase = 'active';
    startActiveCallUI();
    updateMeshVideoGridUI();
  } catch (err) {
    if (callId === activeCallId) {
      showToast(`Fehler beim Starten des Gruppenanrufs: ${err.message}`, true);
      hangUpCall({ recordEvent: false });
    }
  }
}

function setupMeshPeerConnection(memberNumber) {
  if (meshPeerConnections.has(memberNumber)) {
    try { meshPeerConnections.get(memberNumber).close(); } catch(e) {}
  }

  const pc = new RTCPeerConnection(rtcConfig);
  meshPeerConnections.set(memberNumber, pc);

  const remoteStream = new MediaStream();
  meshRemoteStreams.set(memberNumber, remoteStream);

  if (localMediaStream) {
    const audioTrack = (isVoiceMaskActive && maskedAudioTrack) ? maskedAudioTrack : localMediaStream.getAudioTracks()[0];
    if (audioTrack) pc.addTrack(audioTrack, localMediaStream);
    localMediaStream.getVideoTracks().forEach(track => pc.addTrack(track, localMediaStream));
  }

  pc.ontrack = (event) => {
    event.streams[0].getTracks().forEach(track => remoteStream.addTrack(track));
    updateMeshVideoGridUI();
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      sendDirectCallSignal('call-ice-candidate', memberNumber, { candidate: event.candidate });
    }
  };

  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') {
      meshPeerConnections.delete(memberNumber);
      meshRemoteStreams.delete(memberNumber);
      updateMeshVideoGridUI();
    }
  };

  return pc;
}

async function sendDirectCallSignal(event, recipientNumber, payloadData) {
  return sendCallSignalTo(recipientNumber, activeCallId, event, payloadData);
}

function updateMeshVideoGridUI() {
  const container = document.querySelector('.video-viewport-container');
  if (!container) return;

  if (meshRemoteStreams.size === 0 && !activeGroup) return;

  let grid = container.querySelector('.mesh-video-grid');
  if (!grid) {
    grid = document.createElement('div');
    grid.className = 'mesh-video-grid';
    container.appendChild(grid);
  } else {
    grid.innerHTML = '';
  }

  // Hide single call elements if group call grid is active
  const remoteVideo = document.getElementById('remote-video');
  const localVideo = document.getElementById('local-video');
  const fallbackAvatar = document.getElementById('audio-call-fallback-avatar');
  if (remoteVideo) remoteVideo.classList.add('hidden');
  if (localVideo) localVideo.classList.add('hidden');
  if (fallbackAvatar) fallbackAvatar.classList.add('hidden');

  // Add local video tile
  if (localMediaStream) {
    const tile = document.createElement('div');
    tile.className = 'mesh-video-tile';
    const v = document.createElement('video');
    v.autoplay = true;
    v.playsinline = true;
    v.muted = true;
    v.srcObject = localMediaStream;
    const label = document.createElement('span');
    label.className = 'mesh-video-label';
    label.textContent = `Du (${currentUser.username})`;
    tile.appendChild(v);
    tile.appendChild(label);
    grid.appendChild(tile);
  }

  // Add remote video tiles for mesh peers
  meshRemoteStreams.forEach((stream, memberNumber) => {
    const contact = contacts.find(c => c.number === memberNumber);
    const displayName = contact ? (contact.nickname || contact.number) : memberNumber;

    const tile = document.createElement('div');
    tile.className = 'mesh-video-tile';
    const v = document.createElement('video');
    v.autoplay = true;
    v.playsinline = true;
    v.srcObject = stream;
    const label = document.createElement('span');
    label.className = 'mesh-video-label';
    label.textContent = displayName;
    tile.appendChild(v);
    tile.appendChild(label);
    grid.appendChild(tile);
  });
}

// Normalisiert SDP je nach Browser/Alt-Client (Objekt, RTCSessionDescription-Instanz oder String)
// auf einen reinen RTCSessionDescriptionInit mit gültigem type und sdp.
function normalizeSdpInit(raw, fallbackType) {
  let value = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('{')) {
      try {
        value = JSON.parse(trimmed);
      } catch (e) {
        value = { type: fallbackType, sdp: value };
      }
    } else {
      value = { type: fallbackType, sdp: value };
    }
  }
  if (!value || typeof value !== 'object') return null;
  const validTypes = ['offer', 'answer', 'pranswer', 'rollback'];
  const type = validTypes.includes(value.type) ? value.type : fallbackType;
  if (!validTypes.includes(type)) return null;
  const sdp = typeof value.sdp === 'string' ? value.sdp : '';
  if (!sdp.trim()) return null;
  return { type, sdp };
}

function setupRTCPeerConnection() {
  if (peerConnection) {
    try { peerConnection.close(); } catch(e) {}
  }

  const pc = new RTCPeerConnection(rtcConfig);
  peerConnection = pc;
  remoteMediaStream = new MediaStream();

  const remoteVideo = document.getElementById('remote-video');
  const localVideo = document.getElementById('local-video');
  const fallbackAvatar = document.getElementById('audio-call-fallback-avatar');

  if (remoteVideo) remoteVideo.srcObject = remoteMediaStream;

  if (localMediaStream) {
    if (localVideo) {
      if (currentCallType === 'video') {
        localVideo.srcObject = localMediaStream;
        localVideo.classList.remove('hidden');
      } else {
        localVideo.classList.add('hidden');
      }
    }

    const audioTrack = (isVoiceMaskActive && maskedAudioTrack) ? maskedAudioTrack : localMediaStream.getAudioTracks()[0];
    if (audioTrack) {
      pc.addTrack(audioTrack, localMediaStream);
    }
    localMediaStream.getVideoTracks().forEach(track => {
      pc.addTrack(track, localMediaStream);
    });
  }

  if (currentCallType === 'audio') {
    if (fallbackAvatar) fallbackAvatar.classList.remove('hidden');
  } else {
    if (fallbackAvatar) fallbackAvatar.classList.add('hidden');
  }

  pc.ontrack = (event) => {
    if (event.streams && event.streams[0]) {
      event.streams[0].getTracks().forEach(track => {
        remoteMediaStream.addTrack(track);
      });
    } else if (event.track) {
      remoteMediaStream.addTrack(event.track);
    }
  };

  pc.onicecandidate = (event) => {
    if (event.candidate && activeCallPeerNumber) {
      sendCallSignal('call-ice-candidate', { candidate: event.candidate });
    }
  };

  pc.oniceconnectionstatechange = () => {
    if (peerConnection !== pc) return;
    if (pc.iceConnectionState === 'failed' && callPhase === 'active') {
      showToast('Verbindung verloren – Anruf wird beendet.', true);
      hangUpCall({ reason: 'connection_failed' });
    }
  };
}

async function sendCallSignalTo(peerNumber, callId, event, payloadData) {
  if (!peerNumber || !currentUser) return false;
  // Token früh sichern: Beim Logout wird die Session geleert, während das Signal noch verschlüsselt wird.
  const authToken = accessToken;
  const senderSelect = document.getElementById('send-as-select');
  const myNumber = (senderSelect && senderSelect.value) || currentUser.main_number;

  let contact = contacts.find(c => c.number === peerNumber);
  if (!contact || !contact.sharedKey) {
    try {
      contact = await addOrResolveContact(peerNumber, { silent: true });
    } catch (e) {
      contact = null;
    }
  }
  if (!contact || !contact.sharedKey) {
    console.warn('Call-Signal: Kein Verschlüsselungsschlüssel für', peerNumber);
    return false;
  }

  const data = { ...(payloadData || {}) };
  if (callId) data.callId = callId;
  const signalPayload = JSON.stringify({
    type: 'call-signal',
    event,
    sender: myNumber,
    recipient: peerNumber,
    data
  });

  try {
    const encryptedPayload = await encryptPayload(signalPayload, contact.sharedKey);
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
      },
      body: JSON.stringify({
        sender_number: myNumber,
        recipient_number: peerNumber,
        encrypted_payload: encryptedPayload,
        // Nur das Offer löst eine Anruf-Benachrichtigung aus; ICE/Antwort/Auflegen bleiben still.
        message_type: event === 'call-offer' ? 'call-offer' : 'call-signal'
      }),
      // Signal auch bei schnellem Tab-Wechsel / Schließen noch abschicken.
      keepalive: true
    });
    return !!res.ok;
  } catch (err) {
    console.warn('Call-Signal konnte nicht gesendet werden:', err);
    return false;
  }
}

async function sendCallSignal(event, payloadData) {
  if (!activeCallPeerNumber) return false;
  return sendCallSignalTo(activeCallPeerNumber, activeCallId, event, payloadData);
}

async function flushPendingIceCandidates() {
  if (!peerConnection) return;
  while (pendingIceCandidates.length) {
    const candidate = pendingIceCandidates.shift();
    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (e) {
      console.warn('ICE-Kandidat konnte nicht übernommen werden.');
    }
  }
}

function isSignalForCurrentCall(senderNumber, signalCallId) {
  // Primär über die eindeutige Call-ID zuordnen (funktioniert auch, wenn Absender
  // und Empfänger über unterschiedliche Haupt-/Burner-Nummern senden).
  if (signalCallId || activeCallId) {
    return !!(signalCallId && activeCallId && signalCallId === activeCallId);
  }
  return activeCallPeerNumber === senderNumber;
}

async function handleIncomingCallSignal(signal) {
  if (!signal || typeof signal !== 'object') return;
  const { event, sender } = signal;
  const signalData = (signal.data && typeof signal.data === 'object') ? signal.data : {};
  const signalCallId = signalData.callId || null;
  const senderNumber = String(sender || '');
  if (!event || !senderNumber) return;

  if (event === 'call-offer') {
    if (!signalData.sdp) return;
    // Doppelt zugestelltes Offer desselben Anrufs ignorieren.
    if (activeCallPeerNumber === senderNumber && signalCallId && activeCallId === signalCallId) return;
    if (callPhase !== 'idle' || isCallModalOpen() || (peerConnection && peerConnection.signalingState !== 'closed')) {
      // Gegenüber ist bereits in einem Gespräch → automatisch "besetzt" melden.
      sendCallSignalTo(senderNumber, signalCallId, 'call-end', { reason: 'busy' });
      return;
    }

    currentCallType = signalData.callType === 'video' ? 'video' : 'audio';
    activeCallPeerNumber = senderNumber;
    activeCallId = signalCallId || generateCallId();
    isCallInitiator = false;
    callPhase = 'incoming';
    callWasActive = false;
    pendingIceCandidates = [];
    // ICE-Kandidaten, die vor dem Offer eingetroffen sind, für diesen Anruf übernehmen.
    const earlyIce = earlyIceCandidates.get(activeCallId);
    if (earlyIce) {
      pendingIceCandidates.push(...earlyIce.items);
      earlyIceCandidates.delete(activeCallId);
    }

    const displayName = getCallPeerDisplayName(senderNumber);
    const nameEl = document.getElementById('call-incoming-name');
    const subtitleEl = document.getElementById('call-incoming-subtitle');
    const avatarEl = document.getElementById('call-incoming-avatar');
    if (nameEl) nameEl.textContent = displayName;
    if (subtitleEl) subtitleEl.textContent = `Eingehender ${currentCallType === 'video' ? 'Videoanruf' : 'Sprachanruf'}…`;
    if (avatarEl) avatarEl.textContent = displayName.slice(0, 2).toUpperCase();

    window._pendingCallOffer = signalData.sdp;
    showCallModal('incoming');
    playRingtoneSound(true);
    startCallTimeout('incoming');
  } else if (event === 'call-answer') {
    if (!isCallInitiator || !peerConnection) return;
    if (!isSignalForCurrentCall(senderNumber, signalCallId)) return;
    if (!signalData.sdp) return;
    clearCallTimeout();
    stopRingtoneSound();
    try {
      if (!peerConnection.currentRemoteDescription) {
        const answerInit = normalizeSdpInit(signalData.sdp, 'answer');
        if (!answerInit) throw new Error('Ungültige SDP-Antwort empfangen.');
        await peerConnection.setRemoteDescription(answerInit);
      }
      await flushPendingIceCandidates();
      callPhase = 'active';
      startActiveCallUI();
    } catch (err) {
      showToast(`Anruf konnte nicht verbunden werden: ${err.message}`, true);
      hangUpCall({ reason: 'answer_failed' });
    }
  } else if (event === 'call-ice-candidate') {
    if (!signalData.candidate) return;
    if (!activeCallId) {
      // Kandidat kam vor dem Offer an: pro Call-ID zwischenspeichern (begrenzt).
      if (signalCallId) {
        let entry = earlyIceCandidates.get(signalCallId);
        if (!entry) {
          if (earlyIceCandidates.size >= 10) {
            const oldestKey = earlyIceCandidates.keys().next().value;
            earlyIceCandidates.delete(oldestKey);
          }
          entry = { ts: Date.now(), items: [] };
          earlyIceCandidates.set(signalCallId, entry);
        }
        if (entry.items.length < 100) entry.items.push(signalData.candidate);
      }
      return;
    }
    if (!isSignalForCurrentCall(senderNumber, signalCallId)) return;
    if (!peerConnection) {
      // Klingelt noch: Kandidat aufheben und nach dem Annehmen anwenden.
      if (pendingIceCandidates.length < 100) pendingIceCandidates.push(signalData.candidate);
      return;
    }
    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(signalData.candidate));
    } catch (e) {
      // Kandidat kam vor der Remote-Beschreibung an → nach dem Setzen nachziehen.
      if (pendingIceCandidates.length < 100) pendingIceCandidates.push(signalData.candidate);
    }
  } else if (event === 'call-end') {
    // Nur ein Auflege-Signal zum aktuellen Anruf beendet unseren Anruf (keine Alt-Signale).
    if (!activeCallId && !activeCallPeerNumber) return;
    if (!isSignalForCurrentCall(senderNumber, signalCallId)) return;
    // Gruppenanruf: Wenn ein Teilnehmer auflegt, nur ihn aus dem Mesh entfernen.
    if (activeGroup && !activeCallPeerNumber) {
      const memberPc = meshPeerConnections.get(senderNumber);
      if (memberPc) {
        try { memberPc.close(); } catch (e) {}
        meshPeerConnections.delete(senderNumber);
      }
      const memberStream = meshRemoteStreams.get(senderNumber);
      if (memberStream) {
        memberStream.getTracks().forEach(track => track.stop());
        meshRemoteStreams.delete(senderNumber);
      }
      updateMeshVideoGridUI();
      return;
    }
    const reason = signalData.reason;
    if (reason === 'busy') {
      showToast(`${getCallPeerDisplayName(senderNumber)} ist gerade in einem anderen Gespräch.`, true);
    } else if (reason === 'declined') {
      showToast('Anruf abgelehnt.');
    } else {
      showToast('Anruf beendet.');
    }
    cleanupCallState();
  }
}

async function acceptIncomingCall() {
  stopRingtoneSound();
  if (!activeCallPeerNumber || !window._pendingCallOffer) {
    cleanupCallState({ recordEvent: false });
    return;
  }
  const peerNumber = activeCallPeerNumber;
  const callId = activeCallId;

  try {
    const constraints = {
      audio: true,
      video: currentCallType === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" } : false
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    if (peerNumber !== activeCallPeerNumber || callId !== activeCallId || callPhase !== 'incoming') {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    localMediaStream = stream;
    setupRTCPeerConnection();

    const offerInit = normalizeSdpInit(window._pendingCallOffer, 'offer');
    if (!offerInit) throw new Error('Ungültige SDP-Beschreibung empfangen.');
    await peerConnection.setRemoteDescription(offerInit);
    window._pendingCallOffer = null;
    if (peerNumber !== activeCallPeerNumber || callId !== activeCallId || !peerConnection) return;
    await flushPendingIceCandidates();

    const answer = await peerConnection.createAnswer();
    const answerInit = normalizeSdpInit(answer, 'answer');
    if (!answerInit) throw new Error('Ungültige SDP-Antwort erzeugt.');
    await peerConnection.setLocalDescription(answerInit);
    if (peerNumber !== activeCallPeerNumber || callId !== activeCallId || !peerConnection) return;

    const answerSent = await sendCallSignal('call-answer', { sdp: answerInit });
    if (peerNumber !== activeCallPeerNumber || callId !== activeCallId) return;
    if (!answerSent) {
      showToast('Anruf konnte nicht verbunden werden.', true);
      hangUpCall({ reason: 'answer_failed' });
      return;
    }
    callPhase = 'active';
    clearCallTimeout();
    startActiveCallUI();
  } catch (err) {
    if (peerNumber === activeCallPeerNumber && callId === activeCallId) {
      showToast(`Fehler beim Annehmen des Anrufs: ${err.message}`, true);
      hangUpCall();
    }
  }
}

// Beendet den aktuellen Anruf lokal und informiert das Gegenüber über "call-end".
function hangUpCall(options = {}) {
  const peerNumber = activeCallPeerNumber;
  const callId = activeCallId;
  const phase = callPhase;
  const reason = options.reason || (phase === 'incoming' ? 'declined' : (phase === 'active' ? 'hangup' : 'cancelled'));

  if (peerNumber) {
    // Wichtig: explizite Nummer + Call-ID übergeben, da cleanupCallState den Zustand sofort leert.
    sendCallSignalTo(peerNumber, callId, 'call-end', { reason });
  } else if (activeGroup && (phase === 'outgoing' || phase === 'active')) {
    // Gruppenanruf: alle Mesh-Teilnehmer über das Ende informieren.
    const notified = new Set();
    meshPeerConnections.forEach((pc, memberNumber) => {
      notified.add(memberNumber);
      sendCallSignalTo(memberNumber, callId, 'call-end', { reason });
    });
    (activeGroup.members || []).forEach(memberNumber => {
      if (!notified.has(memberNumber)) {
        sendCallSignalTo(memberNumber, callId, 'call-end', { reason });
      }
    });
  }
  cleanupCallState(options);
}

// Kompatibilitäts-Alias für die bestehenden Button-Listener.
function rejectIncomingCall() {
  hangUpCall({ skipMissedUnread: true });
}

function resetCallControlIndicators() {
  const muteBtn = document.getElementById('toggle-mute-mic-btn');
  if (muteBtn) {
    muteBtn.classList.remove('off');
    const iconOn = muteBtn.querySelector('.icon-mic-on');
    const iconOff = muteBtn.querySelector('.icon-mic-off');
    if (iconOn) iconOn.classList.remove('hidden');
    if (iconOff) iconOff.classList.add('hidden');
  }
  const muteLabel = document.getElementById('toggle-mute-mic-label');
  if (muteLabel) muteLabel.textContent = 'Stumm';
  const camBtn = document.getElementById('toggle-camera-btn');
  if (camBtn) {
    camBtn.classList.remove('off');
    const camOn = camBtn.querySelector('.icon-cam-on');
    const camOff = camBtn.querySelector('.icon-cam-off');
    if (camOn) camOn.classList.remove('hidden');
    if (camOff) camOff.classList.add('hidden');
  }
}

function startActiveCallUI() {
  clearCallTimeout();
  stopRingtoneSound();
  callWasActive = true;
  showCallModal('active');
  resetCallControlIndicators();

  const isGroupCall = !activeCallPeerNumber && !!activeGroup;
  let peerDisplayName = 'Anrufpartner';
  let avatarInitials = 'AN';
  if (isGroupCall) {
    peerDisplayName = activeGroup.name || 'Gruppe';
    avatarInitials = 'GR';
  } else if (activeCallPeerNumber) {
    peerDisplayName = getCallPeerDisplayName(activeCallPeerNumber);
    avatarInitials = peerDisplayName.slice(0, 2).toUpperCase();
  }

  const activePeerNameEl = document.getElementById('active-call-peer-name');
  const activeAvatarEl = document.getElementById('active-call-avatar');
  const typeLabelEl = document.getElementById('active-call-type-label');
  const statusTextEl = document.getElementById('active-call-status-text');
  const timerEl = document.getElementById('active-call-timer');

  if (activePeerNameEl) activePeerNameEl.textContent = peerDisplayName;
  if (activeAvatarEl) activeAvatarEl.textContent = avatarInitials;
  if (typeLabelEl) typeLabelEl.textContent = isGroupCall ? 'Gruppenanruf' : (currentCallType === 'video' ? 'Videoanruf' : 'Sprachanruf');
  if (statusTextEl) statusTextEl.textContent = 'Verbunden';
  if (timerEl) timerEl.textContent = '00:00';

  const fallbackAvatar = document.getElementById('audio-call-fallback-avatar');
  if (fallbackAvatar) fallbackAvatar.classList.toggle('hidden', currentCallType === 'video');
  const localVideo = document.getElementById('local-video');
  if (localVideo && currentCallType !== 'video') localVideo.classList.add('hidden');

  callSeconds = 0;
  if (callTimerInterval) clearInterval(callTimerInterval);
  callTimerInterval = setInterval(() => {
    callSeconds++;
    const m = String(Math.floor(callSeconds / 60)).padStart(2, '0');
    const s = String(callSeconds % 60).padStart(2, '0');
    if (timerEl) timerEl.textContent = `${m}:${s}`;
  }, 1000);

  startNativeCallService(peerDisplayName);
}

function createVoiceMaskProcessedTrack(stream) {
  try {
    const rawAudioTrack = stream.getAudioTracks()[0];
    if (!rawAudioTrack) return null;

    if (!voiceMaskAudioCtx) {
      voiceMaskAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (voiceMaskAudioCtx.state === 'suspended') {
      voiceMaskAudioCtx.resume();
    }

    voiceMaskSourceNode = voiceMaskAudioCtx.createMediaStreamSource(new MediaStream([rawAudioTrack]));
    voiceMaskDestinationNode = voiceMaskAudioCtx.createMediaStreamDestination();

    // Voice Masking Filter Chain (Pitch Shift / Pitch modification via BiquadFilters + WaveShaper)
    const lowShelf = voiceMaskAudioCtx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 350;
    lowShelf.gain.value = 14;

    const highPass = voiceMaskAudioCtx.createBiquadFilter();
    highPass.type = 'highpass';
    highPass.frequency.value = 120;

    const peaking = voiceMaskAudioCtx.createBiquadFilter();
    peaking.type = 'peaking';
    peaking.frequency.value = 800;
    peaking.Q.value = 3.0;
    peaking.gain.value = 10;

    // Connect Web Audio processing nodes
    voiceMaskSourceNode.connect(lowShelf);
    lowShelf.connect(highPass);
    highPass.connect(peaking);
    peaking.connect(voiceMaskDestinationNode);

    maskedAudioTrack = voiceMaskDestinationNode.stream.getAudioTracks()[0];
    return maskedAudioTrack;
  } catch (err) {
    console.error("Voice masking creation error:", err);
    return null;
  }
}

async function toggleVoiceMasking(forcedState = null) {
  const newState = forcedState !== null ? forcedState : !isVoiceMaskActive;
  isVoiceMaskActive = newState;

  const maskBtn = document.getElementById('toggle-voice-mask-btn');
  const maskBadge = document.getElementById('voice-mask-status-badge');

  if (maskBtn) {
    maskBtn.classList.toggle('active', isVoiceMaskActive);
  }
  if (maskBadge) {
    maskBadge.classList.toggle('active', isVoiceMaskActive);
    maskBadge.textContent = isVoiceMaskActive ? 'Voice Mask: AN' : 'Voice Mask: AUS';
  }

  if (isVoiceMaskActive) {
    showToast("Voice Masking aktiviert (Stimmverfremdung)");
  } else {
    showToast("Voice Masking deaktiviert");
  }

  if (peerConnection && localMediaStream) {
    const rawTrack = localMediaStream.getAudioTracks()[0];
    if (!rawTrack) return;

    if (isVoiceMaskActive && !maskedAudioTrack) {
      createVoiceMaskProcessedTrack(localMediaStream);
    }

    const trackToUse = isVoiceMaskActive ? maskedAudioTrack : rawTrack;
    if (trackToUse) {
      const sender = peerConnection.getSenders().find(s => s.track && s.track.kind === 'audio');
      if (sender) {
        try {
          await sender.replaceTrack(trackToUse);
        } catch (e) {
          console.error("Error replacing audio track for voice masking:", e);
        }
      }
    }
  }
}

function cleanupVoiceMasking() {
  isVoiceMaskActive = false;
  if (maskedAudioTrack) {
    try { maskedAudioTrack.stop(); } catch(e) {}
    maskedAudioTrack = null;
  }
  if (voiceMaskAudioCtx) {
    try { voiceMaskAudioCtx.close(); } catch(e) {}
    voiceMaskAudioCtx = null;
  }
  voiceMaskSourceNode = null;
  voiceMaskDestinationNode = null;

  const maskBtn = document.getElementById('toggle-voice-mask-btn');
  const maskBadge = document.getElementById('voice-mask-status-badge');
  if (maskBtn) maskBtn.classList.remove('active');
  if (maskBadge) {
    maskBadge.classList.remove('active');
    maskBadge.textContent = 'Voice Mask: AUS';
  }
}

function cleanupCallState(options = {}) {
  stopNativeCallService();
  cleanupVoiceMasking();
  stopRingtoneSound();
  clearCallTimeout();

  const peerNumber = activeCallPeerNumber;
  const wasInitiator = isCallInitiator;
  const wasActive = callWasActive;
  const callType = currentCallType || 'audio';
  const duration = callSeconds || 0;
  const recordEvent = options.recordEvent !== false;

  if (peerNumber && recordEvent) {
    const isActiveChat = !!(activeContact && activeContact.number === peerNumber);
    const callEventObj = {
      id: generate8DigitId(),
      type: wasInitiator ? 'own' : 'other',
      sender_number: wasInitiator ? (currentUser ? currentUser.main_number : 'own') : peerNumber,
      recipient_number: wasInitiator ? peerNumber : (currentUser ? currentUser.main_number : 'me'),
      timestamp: Date.now(),
      text: JSON.stringify({
        type: 'call_event',
        call_type: callType,
        event: wasActive ? 'ended' : 'missed',
        duration: wasActive ? duration : 0
      })
    };
    saveChatMessage(peerNumber, callEventObj);
    if (isActiveChat && document.getElementById('messages-container')) {
      appendMessageUI(callEventObj, true);
    }
    // Verpasste eingehende Anrufe erzeugen einen Ungelesen-Badge (außer man lehnt selbst ab).
    if (!wasInitiator && !wasActive && !isActiveChat && !options.skipMissedUnread) {
      incrementUnreadFor(peerNumber);
    }
    renderContacts();
  }

  activeCallPeerNumber = null;
  activeCallId = null;
  callPhase = 'idle';
  callWasActive = false;
  pendingIceCandidates = [];
  earlyIceCandidates.clear();
  isCallInitiator = false;
  window._pendingCallOffer = null;

  if (callTimerInterval) {
    clearInterval(callTimerInterval);
    callTimerInterval = null;
  }
  callSeconds = 0;

  if (localMediaStream) {
    localMediaStream.getTracks().forEach(track => track.stop());
    localMediaStream = null;
  }
  if (remoteMediaStream) {
    remoteMediaStream.getTracks().forEach(track => track.stop());
    remoteMediaStream = null;
  }
  if (peerConnection) {
    try { peerConnection.close(); } catch(e) {}
    peerConnection = null;
  }

  // Clean up mesh group call state
  meshPeerConnections.forEach(pc => {
    try { pc.close(); } catch(e) {}
  });
  meshPeerConnections.clear();

  meshRemoteStreams.forEach(s => {
    s.getTracks().forEach(track => track.stop());
  });
  meshRemoteStreams.clear();

  const container = document.querySelector('.video-viewport-container');
  if (container) {
    const grid = container.querySelector('.mesh-video-grid');
    if (grid) grid.remove();
  }

  const remoteVideo = document.getElementById('remote-video');
  const localVideo = document.getElementById('local-video');
  const fallbackAvatar = document.getElementById('audio-call-fallback-avatar');
  if (remoteVideo) {
    remoteVideo.srcObject = null;
    remoteVideo.classList.remove('hidden');
  }
  if (localVideo) {
    localVideo.srcObject = null;
    localVideo.classList.add('hidden');
  }
  if (fallbackAvatar) fallbackAvatar.classList.add('hidden');

  resetCallControlIndicators();
  const modal = document.getElementById('call-modal');
  if (modal) {
    modal.classList.remove('call-type-video', 'call-type-audio');
  }

  hideCallModal();
}

// --- VIEW ONCE FILE BURNING ---

async function burnViewOnceMedia(fileId, msgId, contactNumber) {
  if (!fileId) return;

  try {
    await fetch('/api/files/burn', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
      },
      body: JSON.stringify({ file_id: fileId })
    });

    if (msgId) {
      await fetch(`/api/messages?id=${encodeURIComponent(msgId)}`, {
        method: 'DELETE',
        headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
      }).catch(() => {});
      removeLocalChatMessage(contactNumber, msgId);
      removeMessageBubble(msgId);
    }

    showToast("View Once Medium wurde dauerhaft gelöscht.");
  } catch (err) {
    console.error("Burn View Once error:", err);
  }
}

function generate8DigitId() {
  return Math.floor(10000000 + Math.random() * 90000000).toString();
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// --- DARSTELLUNG & CHAT-DESIGN (Schriftgröße, Blasengröße, Themes) ---
let chatDisplayPrefs = { fontSize: 14.5, bubbleSize: 65, theme: 'default', bubbleColor: '' };

function normalizeHexColor(value) {
  const v = String(value || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return ('#' + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]).toLowerCase();
  return null;
}

function rgbToHex(value) {
  const m = String(value || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return normalizeHexColor(value);
  const toHex = (n) => Math.min(255, Math.max(0, parseInt(n, 10))).toString(16).padStart(2, '0');
  return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
}

function getContrastTextColor(hex) {
  const color = normalizeHexColor(hex) || '#d9fdd3';
  const r = parseInt(color.slice(1, 3), 16);
  const g = parseInt(color.slice(3, 5), 16);
  const b = parseInt(color.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? '#111b21' : '#ffffff';
}

function loadChatDisplayPrefs() {
  try {
    const stored = JSON.parse(localStorage.getItem('aegis_chat_display') || '{}');
    if (stored && typeof stored === 'object') {
      chatDisplayPrefs.fontSize = Math.min(22, Math.max(12, Number(stored.fontSize) || 14.5));
      chatDisplayPrefs.bubbleSize = Math.min(88, Math.max(50, Number(stored.bubbleSize) || 65));
      chatDisplayPrefs.theme = typeof stored.theme === 'string' && stored.theme ? stored.theme : 'default';
      chatDisplayPrefs.bubbleColor = normalizeHexColor(stored.bubbleColor) || '';
    }
  } catch (e) {}
  applyChatDisplayPrefs();
}

function saveChatDisplayPrefs() {
  try { localStorage.setItem('aegis_chat_display', JSON.stringify(chatDisplayPrefs)); } catch (e) {}
}

function syncDisplaySettingsControls() {
  const fontRange = document.getElementById('settings-font-size-range');
  const fontVal = document.getElementById('settings-font-size-value');
  const bubbleRange = document.getElementById('settings-bubble-size-range');
  const bubbleVal = document.getElementById('settings-bubble-size-value');
  const themeSel = document.getElementById('settings-chat-theme-select');
  const colorInput = document.getElementById('settings-bubble-color');
  if (fontRange) fontRange.value = chatDisplayPrefs.fontSize;
  if (fontVal) fontVal.textContent = `${Number(chatDisplayPrefs.fontSize).toFixed(1)} px`;
  if (bubbleRange) bubbleRange.value = chatDisplayPrefs.bubbleSize;
  if (bubbleVal) bubbleVal.textContent = `${Math.round(chatDisplayPrefs.bubbleSize)} %`;
  if (themeSel) themeSel.value = chatDisplayPrefs.theme || 'default';
  if (colorInput) {
    if (chatDisplayPrefs.bubbleColor) {
      colorInput.value = chatDisplayPrefs.bubbleColor;
    } else {
      const shell = document.querySelector('.wa-shell');
      const computed = shell ? getComputedStyle(shell).getPropertyValue('--wa-own-bubble').trim() : '';
      colorInput.value = rgbToHex(computed) || '#d9fdd3';
    }
  }
}

function applyChatDisplayPrefs() {
  const root = document.documentElement;
  root.style.setProperty('--chat-font-size', `${chatDisplayPrefs.fontSize}px`);
  root.style.setProperty('--chat-bubble-max-width', `${chatDisplayPrefs.bubbleSize}%`);
  const shell = document.querySelector('.wa-shell');
  if (shell) {
    const theme = chatDisplayPrefs.theme || 'default';
    shell.setAttribute('data-chat-theme', theme);
    if (chatDisplayPrefs.bubbleColor) {
      const textColor = getContrastTextColor(chatDisplayPrefs.bubbleColor);
      shell.style.setProperty('--wa-own-bubble', chatDisplayPrefs.bubbleColor);
      shell.style.setProperty('--wa-own-text', textColor);
      shell.style.setProperty('--wa-own-meta', textColor === '#ffffff' ? 'rgba(255, 255, 255, 0.72)' : 'rgba(17, 27, 33, 0.55)');
    } else {
      shell.style.removeProperty('--wa-own-bubble');
      shell.style.removeProperty('--wa-own-text');
      shell.style.removeProperty('--wa-own-meta');
    }
    const preview = document.getElementById('theme-preview');
    if (preview) {
      const cs = getComputedStyle(shell);
      const own = chatDisplayPrefs.bubbleColor || rgbToHex(cs.getPropertyValue('--wa-own-bubble').trim()) || '#d9fdd3';
      const ownText = chatDisplayPrefs.bubbleColor ? getContrastTextColor(chatDisplayPrefs.bubbleColor) : (cs.getPropertyValue('--wa-own-text').trim() || '#111b21');
      preview.style.setProperty('--theme-preview-own', own);
      preview.style.setProperty('--theme-preview-own-text', ownText);
    }
  }
  syncDisplaySettingsControls();
}

// --- AVATARE ---
function isSafeAvatarUrl(url) {
  const v = String(url || '').trim();
  if (!v) return false;
  // Nur eigener Proxy oder data:image – keine externen URLs (kein IP-/Tracking-Leak).
  return /^\/api\/avatars\/[A-Za-z0-9-]+$/i.test(v) || /^data:image\//i.test(v);
}

function renderAvatarInto(el, name, avatarUrl, fallbackHtml = '') {
  if (!el) return;
  if (avatarUrl && isSafeAvatarUrl(avatarUrl)) {
    if (avatarUrl.startsWith('/api/avatars/')) {
      const initials = String(name || '?').trim().slice(0, 2).toUpperCase() || '?';
      el.textContent = initials;
      fetch(avatarUrl, { headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {} })
        .then(r => r.ok ? r.blob() : null)
        .then(blob => {
          if (!blob || !el.isConnected) return;
          const objectUrl = URL.createObjectURL(blob);
          const img = document.createElement('img');
          img.src = objectUrl;
          img.alt = '';
          img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover;';
          el.innerHTML = '';
          el.appendChild(img);
        })
        .catch(() => {});
    } else {
      el.innerHTML = `<img src="${escapeHtml(avatarUrl)}" alt="" referrerpolicy="no-referrer" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">`;
    }
  } else if (fallbackHtml) {
    el.innerHTML = fallbackHtml;
  } else {
    el.textContent = String(name || '?').trim().slice(0, 2).toUpperCase() || '?';
  }
}

function getContactDisplayName(contact) {
  if (!contact) return '';
  return contact.nickname || contact.display_name || contact.username || contact.number || '';
}

// --- VERBINDUNG PRÜFEN: SICHERHEITSNUMMER & VERIFIZIERUNG ---
const VERIFICATION_KEY_PREFIX = 'aegis_contact_verifications_';

function getVerificationMap() {
  if (!currentUser) return {};
  try {
    const parsed = JSON.parse(localStorage.getItem(VERIFICATION_KEY_PREFIX + currentUser.id) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function saveVerificationMap(map) {
  if (!currentUser) return;
  try { localStorage.setItem(VERIFICATION_KEY_PREFIX + currentUser.id, JSON.stringify(map)); } catch (e) {}
}

function getContactSecurityState(contact) {
  if (!contact || contact.isSupport || !contact.pubKeyB64) return { state: 'unavailable', label: 'Nicht verfügbar' };
  const stored = getVerificationMap()[String(contact.number)];
  if (!stored) return { state: 'unverified', label: 'Nicht verifiziert' };
  if (stored.pubKey === contact.pubKeyB64) return { state: 'verified', label: 'Verifiziert', verifiedAt: stored.verifiedAt || null };
  return { state: 'changed', label: 'Sicherheitsnummer hat sich geändert' };
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text || ''));
  const digest = await window.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function computeSecurityNumber(contact) {
  const myKey = localPubKeyB64 || '';
  const peerKey = (contact && contact.pubKeyB64) || '';
  const canonical = 'SQUALL-SN-v2|' + [myKey, peerKey].sort().join('|');
  let bytes = new Uint8Array(await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical)));
  // Iteratives Hash-Verfahren (Signal-Stil) für 60-stellige Sicherheitsnummer.
  for (let i = 0; i < 5199; i++) {
    const round = new Uint8Array(bytes.length + 4);
    round.set(bytes, 0);
    new DataView(round.buffer).setUint32(bytes.length, i, false);
    bytes = new Uint8Array(await window.crypto.subtle.digest('SHA-256', round));
  }
  const groups = [];
  for (let i = 0; i < 12; i++) {
    const value = ((bytes[i * 2] << 8) | bytes[i * 2 + 1]) % 100000;
    groups.push(String(value).padStart(5, '0'));
  }
  return groups;
}

async function getKeyFingerprint(pubKeyB64) {
  const hex = await sha256Hex(pubKeyB64 || '');
  return (hex.slice(0, 16).match(/.{1,4}/g) || []).join(' ');
}

// --- WEBCRYPTO API: ECDH (P-256), Argon2id/PBKDF2 & AES-GCM-256 ---

const sharedKeyPeerMap = new WeakMap();
const VAULT_ARGON2 = { m: 32768, t: 3, p: 1, hashLength: 32 };
const VAULT_PBKDF2_ITERATIONS = 600000;

function rememberSharedKeyPeer(sharedKey, peerPubKeyB64, peerCryptoCaps = null) {
  if (sharedKey && peerPubKeyB64) {
    try { sharedKeyPeerMap.set(sharedKey, { pubKeyB64: peerPubKeyB64, caps: String(peerCryptoCaps || '') }); } catch (e) {}
  }
}

function peerSupportsV2(sharedKey) {
  const meta = sharedKeyPeerMap.get(sharedKey);
  if (!meta) return false;
  return String(meta.caps || '').split(',').map(s => s.trim()).includes('v2');
}

function bytesToBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function base64UrlToBytes(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob(b64 + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function hkdfBytes(ikm, salt, info, length = 32) {
  const key = await window.crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await window.crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode(info) },
    key,
    length * 8
  ));
}

async function generateEcdhKeyPair() {
  return await window.crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey", "deriveBits"]
  );
}

async function exportPublicKey(key) {
  const exported = await window.crypto.subtle.exportKey("jwk", key);
  return btoa(JSON.stringify(exported));
}

async function importPublicKey(jwkB64) {
  if (!jwkB64 || typeof jwkB64 !== 'string') {
    throw new Error("Public Key nicht verfügbar");
  }
  try {
    const jwk = JSON.parse(atob(jwkB64));
    return await window.crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDH", namedCurve: "P-256" },
      true,
      []
    );
  } catch (e) {
    console.error("importPublicKey error:", e);
    throw new Error("Public Key nicht verfügbar");
  }
}

async function deriveSharedAesKey(privateKey, peerPublicKey, peerPubKeyB64 = null, peerCryptoCaps = null) {
  const key = await window.crypto.subtle.deriveKey(
    { name: "ECDH", public: peerPublicKey },
    privateKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  rememberSharedKeyPeer(key, peerPubKeyB64, peerCryptoCaps);
  return key;
}

async function derivePasswordKeyLegacy(password, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );
  return await window.crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt, iterations: 100000, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function derivePasswordKey(password, salt, params = null) {
  if (window.hashwasm && typeof window.hashwasm.argon2id === 'function') {
    const p = params || VAULT_ARGON2;
    const out = await window.hashwasm.argon2id({
      password,
      salt,
      parallelism: p.p || 1,
      iterations: p.t || 3,
      memorySize: p.m || 32768,
      hashLength: p.hashLength || 32,
      outputType: 'binary'
    });
    return await window.crypto.subtle.importKey('raw', out, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey("raw", enc.encode(password), { name: "PBKDF2" }, false, ["deriveKey"]);
  return await window.crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt, iterations: VAULT_PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encryptPrivateKey(privateKey, password) {
  const jwk = await window.crypto.subtle.exportKey("jwk", privateKey);
  const jwkString = JSON.stringify(jwk);
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const useArgon = !!(window.hashwasm && typeof window.hashwasm.argon2id === 'function');
  const params = useArgon ? VAULT_ARGON2 : null;
  const aesKey = await derivePasswordKey(password, salt, params);
  const enc = new TextEncoder();
  const encryptedBuffer = await window.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    aesKey,
    enc.encode(jwkString)
  );
  const out = {
    encryptedJwkB64: bytesToBase64(new Uint8Array(encryptedBuffer)),
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv)
  };
  if (useArgon) {
    out.kdf = 'argon2id';
    out.m = params.m; out.t = params.t; out.p = params.p;
  } else {
    out.kdf = 'pbkdf2-600k';
    out.iterations = VAULT_PBKDF2_ITERATIONS;
  }
  return JSON.stringify(out);
}

async function decryptPrivateKey(encryptedDataStr, password) {
  const encryptedData = JSON.parse(encryptedDataStr);
  const salt = new Uint8Array(atob(encryptedData.saltB64).split('').map(c => c.charCodeAt(0)));
  const iv = new Uint8Array(atob(encryptedData.ivB64).split('').map(c => c.charCodeAt(0)));
  const binaryEncrypted = atob(encryptedData.encryptedJwkB64);
  const encryptedBytes = new Uint8Array(binaryEncrypted.length);
  for (let i = 0; i < binaryEncrypted.length; i++) {
    encryptedBytes[i] = binaryEncrypted.charCodeAt(i);
  }
  let aesKey;
  if (encryptedData.kdf === 'argon2id') {
    if (!(window.hashwasm && typeof window.hashwasm.argon2id === 'function')) {
      throw new Error('Argon2id wird von diesem Browser nicht unterstützt.');
    }
    aesKey = await derivePasswordKey(password, salt, { m: encryptedData.m || 32768, t: encryptedData.t || 3, p: encryptedData.p || 1, hashLength: 32 });
  } else if (encryptedData.kdf === 'pbkdf2-600k') {
    const enc = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey("raw", enc.encode(password), { name: "PBKDF2" }, false, ["deriveKey"]);
    aesKey = await window.crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations: encryptedData.iterations || VAULT_PBKDF2_ITERATIONS, hash: "SHA-256" },
      keyMaterial,
      { name: "AES-GCM", length: 256 },
      false, ["encrypt", "decrypt"]
    );
  } else {
    // Legacy-Vault (PBKDF2 100k) – wird nach erfolgreichem Login auf Argon2id migriert.
    aesKey = await derivePasswordKeyLegacy(password, salt);
  }
  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv },
    aesKey,
    encryptedBytes.buffer
  );
  const jwkString = new TextDecoder().decode(decryptedBuffer);
  const jwk = JSON.parse(jwkString);
  return await window.crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveKey", "deriveBits"]
  );
}

// --- HIGH-END SECURITY: STEGANOGRAPHY (COVERT IMAGE MESSAGING) ---

async function encodeStegoImage(imageElement, secretText, sharedKey) {
  const encryptedPayload = await encryptPayload(secretText, sharedKey);
  const stegoPayloadStr = 'AEGIS_STEGO:' + encryptedPayload;

  const enc = new TextEncoder();
  const payloadBytes = enc.encode(stegoPayloadStr);
  const payloadLen = payloadBytes.length;

  const totalBytes = new Uint8Array(4 + payloadLen);
  const view = new DataView(totalBytes.buffer);
  view.setUint32(0, payloadLen, false);
  totalBytes.set(payloadBytes, 4);

  const bits = [];
  for (let i = 0; i < totalBytes.length; i++) {
    const byte = totalBytes[i];
    for (let bitIndex = 7; bitIndex >= 0; bitIndex--) {
      bits.push((byte >> bitIndex) & 1);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = imageElement.naturalWidth || imageElement.width;
  canvas.height = imageElement.naturalHeight || imageElement.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(imageElement, 0, 0);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imgData.data;

  const availableRgbChannels = Math.floor(pixels.length * 0.75);
  if (bits.length > availableRgbChannels) {
    throw new Error('Das gewählte Bild ist zu klein für diese Geheimbotschaft.');
  }

  let bitIdx = 0;
  for (let i = 0; i < pixels.length && bitIdx < bits.length; i++) {
    if ((i + 1) % 4 === 0) continue;
    pixels[i] = (pixels[i] & 0xFE) | bits[bitIdx++];
  }

  ctx.putImageData(imgData, 0, 0);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Erzeugen des Steganografie-Bildes fehlgeschlagen.'));
    }, 'image/png');
  });
}

async function decodeStegoFromCanvas(canvas, sharedKey) {
  const ctx = canvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = imgData.data;

  let bits = [];
  let headerBytes = new Uint8Array(4);

  let pIdx = 0;
  while (pIdx < pixels.length && bits.length < 32) {
    if ((pIdx + 1) % 4 === 0) { pIdx++; continue; }
    bits.push(pixels[pIdx] & 1);
    pIdx++;
  }

  if (bits.length < 32) return null;

  for (let i = 0; i < 4; i++) {
    let byteVal = 0;
    for (let b = 0; b < 8; b++) {
      byteVal = (byteVal << 1) | bits[i * 8 + b];
    }
    headerBytes[i] = byteVal;
  }

  const view = new DataView(headerBytes.buffer);
  const payloadLen = view.getUint32(0, false);

  if (payloadLen <= 0 || payloadLen > 500000) return null;

  const targetBits = payloadLen * 8;
  bits = [];

  while (pIdx < pixels.length && bits.length < targetBits) {
    if ((pIdx + 1) % 4 === 0) { pIdx++; continue; }
    bits.push(pixels[pIdx] & 1);
    pIdx++;
  }

  if (bits.length < targetBits) return null;

  const payloadBytes = new Uint8Array(payloadLen);
  for (let i = 0; i < payloadLen; i++) {
    let byteVal = 0;
    for (let b = 0; b < 8; b++) {
      byteVal = (byteVal << 1) | bits[i * 8 + b];
    }
    payloadBytes[i] = byteVal;
  }

  const decodedStr = new TextDecoder().decode(payloadBytes);
  if (!decodedStr.startsWith('AEGIS_STEGO:')) return null;

  const encryptedPayloadStr = decodedStr.slice('AEGIS_STEGO:'.length);
  return await decryptPayload(encryptedPayloadStr, sharedKey);
}

async function tryDecodeStegoFromImgElement(imgElement, sharedKey) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = imgElement.naturalWidth || imgElement.width;
    canvas.height = imgElement.naturalHeight || imgElement.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(imgElement, 0, 0);
    return await decodeStegoFromCanvas(canvas, sharedKey);
  } catch (e) {
    return null;
  }
}

// --- HIGH-END SECURITY: DEAD MAN'S SWITCH (INACTIVITY AUTO-DESTRUCTION) ---

function recordAppActivity() {
  localStorage.setItem('aegis_last_active_time', Date.now().toString());
}

function getDeadMansTimeoutMs(val) {
  if (val === '24h') return 24 * 3600 * 1000;
  if (val === '48h') return 48 * 3600 * 1000;
  if (val === '7d') return 7 * 24 * 3600 * 1000;
  return 0;
}

function checkDeadMansSwitch() {
  const settingVal = localStorage.getItem('aegis_deadmans_timeout') || 'off';
  const timeoutMs = getDeadMansTimeoutMs(settingVal);
  if (timeoutMs <= 0) return;

  const lastActiveStr = localStorage.getItem('aegis_last_active_time');
  if (!lastActiveStr) {
    recordAppActivity();
    return;
  }

  const lastActiveTime = parseInt(lastActiveStr, 10);
  const elapsed = Date.now() - lastActiveTime;

  if (elapsed > timeoutMs) {
    executeDeadMansWipe(settingVal);
  }
}

function executeDeadMansWipe(settingVal) {
  clearSessionData();
  localStorage.clear();
  alert(`Dead Man's Switch: Inaktivitäts-Timer (${settingVal}) abgelaufen!\n\nAlle lokalen Schlüssel, Kontakte und gespeicherten Daten wurden automatisch und unwiderruflich gelöscht.`);
  location.reload();
}

function setupDeadMansSwitchActivityListeners() {
  const events = ['mousemove', 'keydown', 'touchstart', 'focus', 'click'];
  let throttleTimer = null;
  events.forEach(evt => {
    window.addEventListener(evt, () => {
      if (!throttleTimer) {
        recordAppActivity();
        throttleTimer = setTimeout(() => { throttleTimer = null; }, 10000);
      }
    });
  });
  recordAppActivity();
  checkDeadMansSwitch();
  setInterval(checkDeadMansSwitch, 60000);
}

// --- HIGH-END SECURITY: DYNAMIC MESSAGE PADDING & DUMMY TRAFFIC ---

function isMessagePaddingEnabled() {
  // Padding ist aus Sicherheitsgründen immer aktiv; Einstellung bleibt nur als UI-Hinweis erhalten.
  return true;
}

function padMessagePayload(text) {
  const enc = new TextEncoder();
  const initialBytes = enc.encode(text).length;
  let targetSize = 512;
  while (targetSize <= initialBytes + 64) targetSize += 512;
  const baseObj = { type: 'padded_msg', payload: text, pad: '' };
  const baseLength = enc.encode(JSON.stringify(baseObj)).length;
  const padNeeded = Math.max(0, targetSize - baseLength);
  const padChars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const rnd = window.crypto.getRandomValues(new Uint8Array(padNeeded));
  let padStr = '';
  for (let i = 0; i < padNeeded; i++) padStr += padChars.charAt(rnd[i] % padChars.length);
  baseObj.pad = padStr;
  return JSON.stringify(baseObj);
}

function unpadMessagePayload(decryptedStr) {
  try {
    if (decryptedStr && decryptedStr.startsWith('{')) {
      const parsed = JSON.parse(decryptedStr);
      if (parsed && parsed.type === 'padded_msg' && parsed.payload !== undefined) {
        return parsed.payload;
      }
    }
  } catch (e) {}
  return decryptedStr;
}

// Dummy-Traffic wurde entfernt: D1 speichert ausschließlich echte E2EE-Nachrichten.

async function encryptPayload(text, sharedKey) {
  const paddedText = padMessagePayload(text);
  const enc = new TextEncoder();
  const peerMeta = sharedKeyPeerMap.get(sharedKey);
  const peerPubB64 = peerMeta && peerMeta.pubKeyB64;
  // Protokoll v2 nur senden, wenn der Gegenüber es laut Profil unterstützt (Abwärtskompatibilität zu alten Clients).
  if (peerPubB64 && peerSupportsV2(sharedKey) && localKeyPair && localPubKeyB64 && localKeyPair.privateKey) {
    try {
      const peerPub = await importPublicKey(peerPubB64);
      const eph = await window.crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
      const ephPubRaw = new Uint8Array(await window.crypto.subtle.exportKey('raw', eph.publicKey));
      const ephBits = new Uint8Array(await window.crypto.subtle.deriveBits({ name: 'ECDH', public: peerPub }, eph.privateKey, 256));
      const authBits = new Uint8Array(await window.crypto.subtle.deriveBits({ name: 'ECDH', public: peerPub }, localKeyPair.privateKey, 256));
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const ivB64 = bytesToBase64(iv);
      const senderKeyId = (await sha256Hex(localPubKeyB64)).slice(0, 16);
      const ikm = new Uint8Array(ephBits.length + authBits.length);
      ikm.set(ephBits, 0);
      ikm.set(authBits, ephBits.length);
      const msgKey = await hkdfBytes(ikm, iv, 'squall-v2|' + senderKeyId + '|v2', 32);
      const aesKey = await window.crypto.subtle.importKey('raw', msgKey, { name: 'AES-GCM' }, false, ['encrypt']);
      const aad = enc.encode('squall-v2|' + senderKeyId + '|' + ivB64);
      const ciphertextBuffer = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        aesKey,
        enc.encode(paddedText)
      );
      return JSON.stringify({
        v: 2,
        ivB64,
        ciphertextB64: bytesToBase64(new Uint8Array(ciphertextBuffer)),
        ephemeral_key: bytesToBase64Url(ephPubRaw),
        sender_key_id: senderKeyId,
        epoch: 0
      });
    } catch (e) {
      console.warn('v2 encryption fallback:', e);
    }
  }
  // v1-Fallback (ältere Kontakte/Support-Schlüssel ohne Peer-Metadaten)
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const ciphertextBuffer = await window.crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    sharedKey,
    enc.encode(paddedText)
  );
  return JSON.stringify({
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(ciphertextBuffer))
  });
}

async function decryptPayload(payloadJsonOrObj, sharedKey) {
  if (!sharedKey) throw new Error('Kein Entschlüsselungsschlüssel vorhanden.');
  let data = payloadJsonOrObj;
  if (typeof data === 'string') {
    try {
      data = JSON.parse(data);
    } catch (e) {
      throw new Error('Verschlüsselte Nutzlast ist kein gültiges JSON.');
    }
  }
  if (!data || typeof data !== 'object' || typeof data.ivB64 !== 'string' || typeof data.ciphertextB64 !== 'string') {
    throw new Error('Verschlüsselte Nutzlast ist unvollständig.');
  }
  const iv = new Uint8Array(atob(data.ivB64).split('').map(c => c.charCodeAt(0)));
  const binaryCiphertext = atob(data.ciphertextB64);
  const ciphertextBytes = new Uint8Array(binaryCiphertext.length);
  for (let i = 0; i < binaryCiphertext.length; i++) {
    ciphertextBytes[i] = binaryCiphertext.charCodeAt(i);
  }

  let decryptedBuffer;
  if (data.v === 2 && data.ephemeral_key && data.sender_key_id) {
    const peerMeta = sharedKeyPeerMap.get(sharedKey);
    const peerPubB64 = peerMeta && peerMeta.pubKeyB64;
    if (!peerPubB64 || !localKeyPair || !localKeyPair.privateKey) {
      throw new Error('v2-Nachricht kann ohne Peer-Schlüssel nicht entschlüsselt werden.');
    }
    const peerPub = await importPublicKey(peerPubB64);
    const ephPubBytes = base64UrlToBytes(data.ephemeral_key);
    const ephPub = await window.crypto.subtle.importKey('raw', ephPubBytes, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const ephBits = new Uint8Array(await window.crypto.subtle.deriveBits({ name: 'ECDH', public: ephPub }, localKeyPair.privateKey, 256));
    const authBits = new Uint8Array(await window.crypto.subtle.deriveBits({ name: 'ECDH', public: peerPub }, localKeyPair.privateKey, 256));
    const ikm = new Uint8Array(ephBits.length + authBits.length);
    ikm.set(ephBits, 0);
    ikm.set(authBits, ephBits.length);
    const msgKey = await hkdfBytes(ikm, iv, 'squall-v2|' + data.sender_key_id + '|v2', 32);
    const aesKey = await window.crypto.subtle.importKey('raw', msgKey, { name: 'AES-GCM' }, false, ['decrypt']);
    const aad = new TextEncoder().encode('squall-v2|' + data.sender_key_id + '|' + data.ivB64);
    try {
      decryptedBuffer = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv, additionalData: aad },
        aesKey,
        ciphertextBytes.buffer
      );
    } catch (e) {
      throw new Error('Entschlüsselung fehlgeschlagen (falscher Schlüssel oder manipulierte Nachricht).');
    }
  } else {
    try {
      decryptedBuffer = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: iv },
        sharedKey,
        ciphertextBytes.buffer
      );
    } catch (e) {
      throw new Error('Entschlüsselung fehlgeschlagen (falscher Schlüssel oder beschädigte Nachricht).');
    }
  }

  const rawText = new TextDecoder().decode(decryptedBuffer);
  return unpadMessagePayload(rawText);
}

// --- BACKEND HEALTH & PUBLIC SETTINGS CHECK ---

async function checkBackendHealth() {
  try {
    const res = await fetch('/api/health');
    const contentType = res.headers.get('content-type');
    if (res.ok && contentType && contentType.includes('application/json')) {
      const data = await res.json();
    }
  } catch (err) {
    console.log("Backend offline or static mode.");
  }
}

function urlBase64ToUint8Array(base64String) {
  const base64 = base64String.trim().replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const rawData = window.atob(base64 + padding);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// --- NATIVE ANDROID-APP (CAPACITOR) ---
// Die Android-App lädt die gehostete Weboberfläche im WebView. Push läuft dort über FCM,
// weil Web-Push im Android-WebView nicht verfügbar ist.

function isNativeApp() {
  try {
    return !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  } catch (e) {
    return false;
  }
}

function nativePluginCall(plugin, method, options) {
  try {
    const cap = window.Capacitor;
    if (!cap || typeof cap.nativePromise !== 'function') {
      return Promise.reject(new Error('Native Brücke nicht verfügbar'));
    }
    return cap.nativePromise(plugin, method, options || {});
  } catch (err) {
    return Promise.reject(err);
  }
}

function nativeAddListener(plugin, eventName, callback) {
  try {
    const cap = window.Capacitor;
    if (!cap || typeof cap.addListener !== 'function') return null;
    return cap.addListener(plugin, eventName, callback);
  } catch (err) {
    console.warn('Native Listener konnte nicht registriert werden:', err);
    return null;
  }
}

let nativePushInfo = null;

async function getNativePushInfo() {
  if (nativePushInfo) return nativePushInfo;
  try {
    const info = await nativePluginCall('AegisNative', 'getInfo', {});
    nativePushInfo = {
      pushAvailable: !!(info && info.pushAvailable)
    };
  } catch (err) {
    nativePushInfo = { pushAvailable: false };
  }
  return nativePushInfo;
}

async function syncNativePushToken(token) {
  if (!token || !accessToken || !currentUser) return;
  nativePushToken = token;
  try {
    const res = await fetch('/api/push/fcm', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({ token, platform: 'android' })
    });
    if (!res.ok) throw new Error(`Status ${res.status}`);
    const data = await res.json().catch(() => ({}));
    if (data && data.fcmConfigured === false) {
      console.warn('FCM ist auf dem Server noch nicht eingerichtet (FIREBASE_SERVICE_ACCOUNT fehlt).');
    }
  } catch (err) {
    console.warn('Native Push-Token konnte nicht gespeichert werden:', err);
  }
}

async function refreshNativePushState(options = {}) {
  const toggle = document.getElementById('settings-push-toggle');
  if (!isNativeApp()) return;
  const info = await getNativePushInfo();
  if (!info.pushAvailable || isNativePushDisabledByUser()) {
    if (toggle) toggle.checked = false;
    return;
  }
  try {
    let perm = await nativePluginCall('PushNotifications', 'checkPermissions', {});
    const receive = perm && perm.receive;
    if (receive === 'granted') {
      if (toggle) toggle.checked = true;
      await nativePluginCall('PushNotifications', 'register', {});
      return;
    }
    if (options.requestIfNeeded && (receive === 'prompt' || receive === 'prompt-with-rationale')) {
      if (!localStorage.getItem(NATIVE_PUSH_ASKED_KEY)) {
        localStorage.setItem(NATIVE_PUSH_ASKED_KEY, '1');
        perm = await nativePluginCall('PushNotifications', 'requestPermissions', {});
        if (perm && perm.receive === 'granted') {
          if (toggle) toggle.checked = true;
          await nativePluginCall('PushNotifications', 'register', {});
          return;
        }
      }
    }
    if (toggle) toggle.checked = false;
  } catch (err) {
    console.warn('Native Push-Status konnte nicht geprüft werden:', err);
    if (toggle) toggle.checked = false;
  }
}

async function initNativePush() {
  if (!isNativeApp()) return;
  if (!nativePushListenersBound) {
    nativePushListenersBound = true;
    nativeAddListener('PushNotifications', 'registration', (token) => {
      if (token && token.value) syncNativePushToken(token.value);
    });
    nativeAddListener('PushNotifications', 'registrationError', (err) => {
      console.warn('Native Push-Registrierung fehlgeschlagen:', err);
    });
    nativeAddListener('PushNotifications', 'pushNotificationReceived', (notification) => {
      const type = notification && notification.data && notification.data.type;
      if (type === 'call') showToast('Eingehender Anruf...');
    });
    nativeAddListener('PushNotifications', 'pushNotificationActionPerformed', (action) => {
      if (!currentUser || !accessToken) return;
      const data = (action && action.notification && action.notification.data) || {};
      if (!realtimeManualClose) {
        const wsOpen = !!(realtimeSocket && realtimeSocket.readyState === WebSocket.OPEN);
        if (!wsOpen) {
          realtimeReconnectAttempts = 0;
          connectRealtimeWebSocket();
        }
      }
      syncChatsAndMessages();
      processPendingCallSignals();
      const chatNumber = String(data.chat_number || '').trim();
      if (data.type !== 'call' && chatNumber) openChatFromNotification(chatNumber);
    });
  }
  await refreshNativePushState({ requestIfNeeded: true });
}

function initNativeAppLifecycle() {
  if (!isNativeApp() || nativeAppListenersBound) return;
  nativeAppListenersBound = true;
  nativeAddListener('App', 'appStateChange', (state) => {
    if (!state || !state.isActive) return;
    if (!currentUser || !accessToken) return;
    if (!realtimeManualClose) {
      const wsOpen = !!(realtimeSocket && realtimeSocket.readyState === WebSocket.OPEN);
      if (!wsOpen) {
        realtimeReconnectAttempts = 0;
        connectRealtimeWebSocket();
      }
    }
    syncChatsAndMessages();
    processPendingCallSignals();
  });
}

async function handleNativePushToggle(toggle, isChecked) {
  const info = await getNativePushInfo();
  if (!info.pushAvailable) {
    toggle.checked = false;
    showToast('Push ist noch nicht eingerichtet. Lege google-services.json in android/app/ und baue die App neu.', true);
    return;
  }
  if (isChecked) {
    try {
      let perm = await nativePluginCall('PushNotifications', 'checkPermissions', {});
      if (!perm || perm.receive !== 'granted') {
        perm = await nativePluginCall('PushNotifications', 'requestPermissions', {});
      }
      if (!perm || perm.receive !== 'granted') {
        toggle.checked = false;
        showToast('Benachrichtigungs-Berechtigung verweigert. Aktiviere sie in den Android-Einstellungen.', true);
        return;
      }
      localStorage.removeItem(NATIVE_PUSH_DISABLED_KEY);
      await nativePluginCall('PushNotifications', 'register', {});
      showToast('Push-Benachrichtigungen aktiviert!');
    } catch (err) {
      toggle.checked = false;
      showToast(`Push-Aktivierung fehlgeschlagen: ${err && err.message ? err.message : err}`, true);
    }
  } else {
    try {
      localStorage.setItem(NATIVE_PUSH_DISABLED_KEY, '1');
      const tokenToRemove = nativePushToken;
      const authToken = accessToken;
      nativePushToken = null;
      if (tokenToRemove && authToken) {
        await fetch('/api/push/fcm', {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`
          },
          body: JSON.stringify({ token: tokenToRemove })
        }).catch(() => {});
      }
      await nativePluginCall('PushNotifications', 'unregister', {});
      showToast('Push-Benachrichtigungen deaktiviert.');
    } catch (err) {
      showToast(`Fehler beim Deaktivieren: ${err && err.message ? err.message : err}`, true);
    }
  }
}

// Hält einen laufenden Anruf im Hintergrund am Leben (Vordergrunddienst mit Hinweis-Benachrichtigung).
function startNativeCallService(peerName) {
  if (!isNativeApp()) return;
  nativePluginCall('AegisNative', 'startCallService', {
    callType: currentCallType === 'video' ? 'video' : 'audio',
    peerName: peerName || ''
  }).catch((err) => console.warn('Anrufdienst konnte nicht gestartet werden:', err));
}

function stopNativeCallService() {
  if (!isNativeApp()) return;
  nativePluginCall('AegisNative', 'stopCallService', {}).catch(() => {});
}

function registerServiceWorker() {
  if (isNativeApp()) return;
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
      .then(reg => {
        swRegistration = reg;
        checkPushSubscriptionState();
      })
      .catch(err => console.error('Service Worker registration error:', err));
  }
}

// --- PWA INSTALLATION (Home-Bildschirm / Desktop-App) ---

function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isPwaStandalone() {
  try {
    return window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches ||
      window.matchMedia('(display-mode: window-controls-overlay)').matches ||
      window.navigator.standalone === true;
  } catch (e) {
    return window.navigator.standalone === true;
  }
}

function updatePwaInstallUI() {
  const installed = isPwaStandalone() || pwaAppInstalled;
  document.body.classList.toggle('pwa-standalone', installed);

  const landingPanel = document.getElementById('pwa-install-panel');
  if (landingPanel) landingPanel.classList.toggle('hidden', installed);

  const menuInstallBtn = document.getElementById('install-app-btn');
  if (menuInstallBtn) menuInstallBtn.classList.toggle('hidden', installed);

  const titleEl = document.getElementById('pwa-install-btn-title');
  const subtitleEl = document.getElementById('pwa-install-btn-subtitle');
  if (titleEl) {
    titleEl.textContent = isIosDevice() ? 'Zum Home-Bildschirm hinzufügen' : 'Als App installieren';
  }
  if (subtitleEl) {
    subtitleEl.textContent = isIosDevice()
      ? 'SQUALL mit eigenem Icon direkt vom Home-Bildschirm starten.'
      : 'Auf dem Home-Bildschirm öffnen – im Vollbild, ohne Browser-Leiste.';
  }
}

function closePwaInstallModal() {
  const modal = document.getElementById('pwa-install-modal');
  if (modal) modal.classList.add('hidden');
}

function openPwaInstallModal() {
  const modal = document.getElementById('pwa-install-modal');
  if (!modal) return;

  const isIos = isIosDevice();
  const isAndroid = /Android/i.test(navigator.userAgent);
  const iosSteps = document.getElementById('pwa-steps-ios');
  const androidSteps = document.getElementById('pwa-steps-android');
  const desktopSteps = document.getElementById('pwa-steps-desktop');
  if (iosSteps) iosSteps.classList.toggle('hidden', !isIos);
  if (androidSteps) androidSteps.classList.toggle('hidden', isIos || !isAndroid);
  if (desktopSteps) desktopSteps.classList.toggle('hidden', isIos || isAndroid);

  modal.classList.remove('hidden');
}

async function handlePwaInstallClick() {
  const sidebarDropdown = document.getElementById('sidebar-dropdown');
  if (sidebarDropdown) sidebarDropdown.classList.add('hidden');

  if (isPwaStandalone() || pwaAppInstalled) return;

  if (deferredPwaInstallPrompt) {
    const promptEvent = deferredPwaInstallPrompt;
    deferredPwaInstallPrompt = null;
    try {
      promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        showToast('SQUALL wird installiert…');
      }
    } catch (e) {
      openPwaInstallModal();
    }
    updatePwaInstallUI();
    return;
  }

  openPwaInstallModal();
}

function initPwaInstall() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPwaInstallPrompt = event;
    updatePwaInstallUI();
  });

  window.addEventListener('appinstalled', () => {
    deferredPwaInstallPrompt = null;
    pwaAppInstalled = true;
    updatePwaInstallUI();
    closePwaInstallModal();
    showToast('SQUALL wurde auf diesem Gerät installiert.');
  });

  try {
    const standaloneMedia = window.matchMedia('(display-mode: standalone)');
    if (standaloneMedia && typeof standaloneMedia.addEventListener === 'function') {
      standaloneMedia.addEventListener('change', updatePwaInstallUI);
    }
  } catch (e) {}

  window.addEventListener('pageshow', updatePwaInstallUI);

  const installLandingBtn = document.getElementById('pwa-install-btn');
  if (installLandingBtn) installLandingBtn.addEventListener('click', handlePwaInstallClick);
  const installMenuBtn = document.getElementById('install-app-btn');
  if (installMenuBtn) installMenuBtn.addEventListener('click', handlePwaInstallClick);

  ['close-pwa-install-modal-btn', 'pwa-install-modal-close-btn'].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.addEventListener('click', closePwaInstallModal);
  });

  const installModal = document.getElementById('pwa-install-modal');
  if (installModal) {
    installModal.addEventListener('click', (event) => {
      if (event.target === installModal) closePwaInstallModal();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePwaInstallModal();
  });

  updatePwaInstallUI();
}

function checkIosPwaNotice() {
  const isIos = isIosDevice();
  const isStandalone = isPwaStandalone() || pwaAppInstalled;
  const noticeEl = document.getElementById('ios-pwa-notice');
  if (noticeEl) {
    if (isIos && !isStandalone) {
      noticeEl.classList.remove('hidden');
    } else {
      noticeEl.classList.add('hidden');
    }
  }
}

// --- LESEBESTÄTIGUNGEN, BENACHRICHTIGUNGEN & PWA-INTENTS ---

function isReadReceiptsEnabled() {
  return !userProfile || userProfile.read_receipts_enabled !== false;
}

function getOwnReceiptState(msgObj) {
  if (!msgObj || msgObj.type !== 'own') return null;
  if (msgObj.read_at && isReadReceiptsEnabled()) return 'read';
  if (msgObj.delivered_at) return 'delivered';
  return 'sent';
}

function buildOwnTickHtml(msgObj, isSupportMsg = false) {
  if (!msgObj || msgObj.type !== 'own') return '';
  if (isSupportMsg) return '<span class="msg-tick" title="Ticket gesendet">Ticket gesendet</span>';
  const state = getOwnReceiptState(msgObj);
  if (state === 'read') return '<span class="msg-tick read" title="Gelesen" aria-label="Gelesen">✓✓</span>';
  if (state === 'delivered') return '<span class="msg-tick delivered" title="Zugestellt" aria-label="Zugestellt">✓✓</span>';
  return '<span class="msg-tick sent" title="Gesendet" aria-label="Gesendet">✓</span>';
}

function getTotalUnreadCount() {
  return Object.values(unreadCounts).reduce((sum, count) => sum + (Number(count) || 0), 0);
}

function updateAppBadge() {
  try {
    const total = getTotalUnreadCount();
    if (total > 0) {
      if (navigator && typeof navigator.setAppBadge === 'function') {
        Promise.resolve(navigator.setAppBadge(Math.min(total, 9999))).catch(() => {});
      }
    } else if (navigator && typeof navigator.clearAppBadge === 'function') {
      Promise.resolve(navigator.clearAppBadge()).catch(() => {});
    }
  } catch (e) {}
}

function queueDeliveredAck(messageId) {
  if (!messageId || !accessToken || !currentUser) return;
  deliveredAckQueue.add(String(messageId));
  if (deliveredAckTimer) return;
  deliveredAckTimer = setTimeout(() => {
    deliveredAckTimer = null;
    flushDeliveredReceipts();
  }, 300);
}

async function flushDeliveredReceipts() {
  if (!accessToken || !currentUser) return;
  const ids = [...deliveredAckQueue].slice(0, 100);
  if (!ids.length) return;
  ids.forEach(id => deliveredAckQueue.delete(id));
  try {
    const res = await fetch('/api/messages/delivered', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify({ message_ids: ids })
    });
    if (!res.ok) throw new Error(`Zustellbestätigung fehlgeschlagen (${res.status})`);
  } catch (e) {
    ids.forEach(id => { if (deliveredAckQueue.size < 500) deliveredAckQueue.add(id); });
    if (!deliveredAckRetryTimer) {
      deliveredAckRetryTimer = setTimeout(() => {
        deliveredAckRetryTimer = null;
        flushDeliveredReceipts();
      }, 5000);
    }
    return;
  }
  if (deliveredAckQueue.size) {
    if (!deliveredAckTimer) {
      deliveredAckTimer = setTimeout(() => {
        deliveredAckTimer = null;
        flushDeliveredReceipts();
      }, 150);
    }
  }
}

async function markActiveChatRead() {
  if (!currentUser || !accessToken || !activeContact || !activeRoomId) return;
  if (activeGroup || activeContact.isSupport) return;
  if (document.hidden || !isReadReceiptsEnabled()) return;
  if (readAckInFlight) {
    readAckQueued = true;
    return;
  }
  readAckInFlight = true;
  try {
    const res = await fetch('/api/messages/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify({ room_id: activeRoomId })
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data && data.read_receipts_enabled === false && userProfile && userProfile.read_receipts_enabled !== false) {
        userProfile.read_receipts_enabled = false;
        const toggle = document.getElementById('settings-read-receipts-toggle');
        if (toggle) toggle.checked = false;
      }
    }
  } catch (e) {
  } finally {
    readAckInFlight = false;
    if (readAckQueued) {
      readAckQueued = false;
      setTimeout(() => { markActiveChatRead(); }, 120);
    }
  }
}

function findPeerNumberForRoom(roomId) {
  if (!roomId) return null;
  if (activeRoomId === roomId && activeContact) return activeContact.number;
  for (const c of contacts) {
    if (contactMetaCache[c.number] && contactMetaCache[c.number].room_id === roomId) return c.number;
  }
  const chat = chatOverviewCache.find(item => item && item.room_id === roomId);
  if (chat && chat.peer && chat.peer.main_number) return chat.peer.main_number;
  return null;
}

function patchLocalChatMessageReceipt(contactNumber, msgId, patch) {
  if (!contactNumber || !msgId) return null;
  const history = getChatHistory(contactNumber);
  const idx = history.findIndex(m => m && m.id === msgId);
  if (idx === -1) return null;
  const next = { ...history[idx] };
  if (patch.read_at) {
    next.read_at = next.read_at || patch.read_at;
    next.delivered_at = next.delivered_at || patch.delivered_at || next.read_at;
  } else if (patch.delivered_at) {
    next.delivered_at = next.delivered_at || patch.delivered_at;
  }
  history[idx] = next;
  try { sessionStorage.setItem(SESSION_CHAT_PREFIX + contactNumber, JSON.stringify(history)); } catch (e) {}
  return next;
}

function handleMessageReceiptEvent(data) {
  if (!data || !data.room_id || !Array.isArray(data.message_ids) || !data.message_ids.length) return;
  const status = data.status === 'read' ? 'read' : 'delivered';
  const readAt = status === 'read' ? (data.read_at || new Date().toISOString()) : null;
  const deliveredAt = data.delivered_at || readAt;
  const peerNumber = findPeerNumberForRoom(data.room_id);
  let changed = false;
  data.message_ids.forEach(rawId => {
    const id = String(rawId);
    let updatedMsg = null;
    if (peerNumber) {
      updatedMsg = patchLocalChatMessageReceipt(peerNumber, id, { read_at: readAt, delivered_at: deliveredAt });
      if (updatedMsg) changed = true;
    }
    const bubble = document.getElementById(`msg-${id}`);
    if (bubble) {
      const tick = bubble.querySelector('.msg-tick');
      const base = updatedMsg || {
        id,
        type: 'own',
        recipient_number: activeContact ? activeContact.number : '',
        delivered_at: deliveredAt,
        read_at: readAt
      };
      const isSupportMsg = base.recipient_number === '11111111' || base.recipient_number === '00000000';
      if (tick) tick.outerHTML = buildOwnTickHtml({ ...base, type: 'own' }, isSupportMsg);
    }
  });
  if (changed) renderContacts();
}

function isNotificationPreviewEnabled() {
  try { return localStorage.getItem(NOTIFICATION_PREVIEW_KEY) === 'true'; } catch (e) { return false; }
}

function getNotificationPreviewForMessage(msgObj) {
  if (!msgObj) return '';
  const preview = String(getMessagePreviewText(msgObj) || '').replace(/\s+/g, ' ').trim();
  if (!preview) return '';
  return preview.length > 140 ? preview.slice(0, 139) + '…' : preview;
}

async function showLocalMessageNotification(peerNumber, senderName, previewText) {
  if (!currentUser || !('Notification' in window) || Notification.permission !== 'granted') return;
  let reg = swRegistration;
  if (!reg && 'serviceWorker' in navigator) {
    try { reg = await navigator.serviceWorker.ready; } catch (e) { reg = null; }
  }
  if (!reg || typeof reg.showNotification !== 'function') return;
  const showPreview = isNotificationPreviewEnabled();
  const title = senderName || 'SQUALL';
  const body = showPreview && previewText ? previewText : 'Neue Nachricht';
  const chatTag = peerNumber ? `squall-chat-${peerNumber}` : 'squall-chat-message';
  try {
    await reg.showNotification(title, {
      body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: chatTag,
      renotify: true,
      lang: 'de',
      dir: 'auto',
      vibrate: [100, 50, 100],
      data: { type: 'message', chat_number: peerNumber || null, url: peerNumber ? `/?chat=${encodeURIComponent(peerNumber)}` : '/' },
      actions: [{ action: 'open', title: 'Chat öffnen' }]
    });
  } catch (e) {}
}

function rememberPushNotifiedMessage(id) {
  if (!id) return;
  const now = Date.now();
  pushNotifiedMessageIds.set(String(id), now);
  for (const [key, ts] of pushNotifiedMessageIds) {
    if (now - ts > PUSH_NOTIFICATION_DEDUPE_MS) pushNotifiedMessageIds.delete(key);
  }
}

function consumePushNotifiedMessage(id) {
  if (!id) return false;
  const key = String(id);
  const ts = pushNotifiedMessageIds.get(key);
  pushNotifiedMessageIds.delete(key);
  return typeof ts === 'number' && Date.now() - ts <= PUSH_NOTIFICATION_DEDUPE_MS;
}

function handlePushForwardedToPage(payload) {
  if (!payload || payload.type !== 'message' || !currentUser) return;
  const messageId = String(payload.message_id || '').trim();
  // Hat der WebSocket die Nachricht schon verarbeitet, hat die Seite bereits benachrichtigt.
  if (messageId && processedMsgIds.has(messageId)) return;
  if (messageId && pushNotifiedMessageIds.has(messageId)) return;
  const peerNumber = String(payload.chat_number || '').trim();
  const isActiveVisible = !!(activeContact && peerNumber && activeContact.number === peerNumber && !document.hidden);
  if (isActiveVisible) return;
  if (messageId) rememberPushNotifiedMessage(messageId);
  const contact = contacts.find(c => c.number === peerNumber);
  const senderName = (contact && (contact.nickname || contact.display_name || contact.username)) || payload.sender_name || 'SQUALL';
  showLocalMessageNotification(peerNumber, senderName, '');
}

function readPendingAppIntent() {
  try {
    const raw = sessionStorage.getItem(PENDING_APP_INTENT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch (e) { return null; }
}

function writePendingAppIntent(intent) {
  const clean = {};
  if (intent && typeof intent === 'object') {
    ['action', 'chat', 'share', 'id'].forEach(key => {
      if (typeof intent[key] === 'string' && intent[key].trim()) clean[key] = intent[key].trim();
    });
  }
  try {
    if (Object.keys(clean).length) sessionStorage.setItem(PENDING_APP_INTENT_KEY, JSON.stringify(clean));
    else sessionStorage.removeItem(PENDING_APP_INTENT_KEY);
  } catch (e) {}
  return Object.keys(clean).length ? clean : null;
}

function mergePendingAppIntent(patch) {
  return writePendingAppIntent({ ...(readPendingAppIntent() || {}), ...(patch || {}) });
}

function clearPendingAppIntent() {
  try { sessionStorage.removeItem(PENDING_APP_INTENT_KEY); } catch (e) {}
}

function updateShareTargetPreviewUI() {
  const box = document.getElementById('share-target-preview');
  const txt = document.getElementById('share-target-text');
  const intent = readPendingAppIntent();
  const share = intent && intent.share ? intent.share : '';
  if (box) box.classList.toggle('hidden', !share);
  if (txt) txt.textContent = share ? (share.length > 260 ? share.slice(0, 259) + '…' : share) : '';
}

function openNewChatModal() {
  const quickModal = document.getElementById('quick-action-modal');
  if (quickModal) quickModal.classList.add('hidden');
  updateShareTargetPreviewUI();
  const modal = document.getElementById('new-chat-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  const input = document.getElementById('peer-number-input');
  if (input) input.focus();
}

function openNewChatModalWithShare(share) {
  writePendingAppIntent({ share });
  openNewChatModal();
}

function closeNewChatModal(keepShare = false) {
  const modal = document.getElementById('new-chat-modal');
  if (modal) modal.classList.add('hidden');
  if (!keepShare) {
    const intent = readPendingAppIntent();
    if (intent) {
      const rest = { ...intent };
      delete rest.share;
      if (rest.action === 'new-chat') delete rest.action;
      writePendingAppIntent(rest);
    }
    updateShareTargetPreviewUI();
  }
}

function putShareInComposer(share) {
  if (!share) return false;
  if (!activeContact || activeContact.isSupport || activeGroup) return false;
  const input = document.getElementById('message-input');
  if (!input) return false;
  clearPendingAppIntent();
  input.value = share.replace(/\s*\n+\s*/g, ' ');
  updateShareTargetPreviewUI();
  input.focus();
  showToast('Geteilter Inhalt im Chat eingefügt.');
  return true;
}

function deliverPendingShareToComposer() {
  const intent = readPendingAppIntent();
  const share = intent && intent.share ? intent.share : '';
  if (!share) return false;
  return putShareInComposer(share);
}

function captureAppIntentFromUrl(urlObj, options = {}) {
  if (!urlObj) return false;
  const params = urlObj.searchParams;
  const patch = {};
  const action = params.get('action');
  if (action === 'new-chat' || action === 'settings' || action === 'support') patch.action = action;
  const chat = (params.get('chat') || '').trim();
  if (chat) patch.chat = chat.slice(0, 100);
  const directId = (params.get('id') || '').trim();
  if (directId) patch.id = directId.slice(0, 100);
  const shareTitle = (params.get('share_title') || '').trim();
  const shareText = (params.get('share_text') || '').trim();
  const shareUrl = (params.get('share_url') || '').trim();
  if (shareText || shareUrl || shareTitle) {
    let combined = shareText;
    if (shareUrl && !combined.includes(shareUrl)) combined = combined ? `${combined}\n${shareUrl}` : shareUrl;
    if (!combined && shareTitle) combined = shareTitle;
    combined = combined.trim();
    if (combined.length > 4000) combined = combined.slice(0, 4000);
    if (combined) patch.share = combined;
  }
  const captured = Object.keys(patch).length > 0;
  if (captured) mergePendingAppIntent(patch);
  if (!options.skipClean && urlObj.origin === window.location.origin) {
    const recognized = ['action', 'chat', 'share_title', 'share_text', 'share_url', 'id'];
    if (recognized.some(key => params.has(key))) {
      const clean = new URL(urlObj.href);
      recognized.forEach(key => clean.searchParams.delete(key));
      try {
        history.replaceState(null, '', clean.pathname + (clean.search || '') + (clean.hash || ''));
      } catch (e) {}
    }
  }
  return captured;
}

function captureInitialAppIntent() {
  const u = new URL(window.location.href);
  if (u.pathname !== '/' && u.pathname !== '/index.html' && u.pathname !== '/support') return;
  const params = u.searchParams;
  const hasIntent = ['action', 'chat', 'share_title', 'share_text', 'share_url', 'id'].some(key => params.has(key));
  if (hasIntent) captureAppIntentFromUrl(u);
}

function setupLaunchQueue() {
  if (!('launchQueue' in window) || typeof window.launchQueue.setConsumer !== 'function') return;
  window.launchQueue.setConsumer(async (launchParams) => {
    if (!launchParams || !launchParams.targetURL) return;
    try {
      const u = new URL(launchParams.targetURL);
      if (u.origin !== window.location.origin) return;
      const captured = captureAppIntentFromUrl(u, { skipClean: true });
      if (captured && currentUser) await processPendingAppIntent();
    } catch (e) {}
  });
}

function setupServiceWorkerMessages() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'squall-open-chat') {
      openChatFromNotification(data.chatNumber || data.chat_number);
    } else if (data.type === 'squall-push') {
      handlePushForwardedToPage(data.payload);
    }
  });
}

async function openChatByNumber(rawNumber) {
  const clean = String(rawNumber || '').trim();
  if (!clean || !currentUser) return false;
  if (clean === '11111111' || clean === '00000000' || clean === '111111' || clean === '000000') {
    openSupportTicketModal();
    return true;
  }
  const settingsModal = document.getElementById('settings-modal');
  if (settingsModal) settingsModal.classList.add('hidden');
  const newChatModal = document.getElementById('new-chat-modal');
  if (newChatModal) newChatModal.classList.add('hidden');
  let contact = contacts.find(c => c.number === clean || (c.username && c.username.toLowerCase() === clean.toLowerCase()));
  if (!contact) {
    try {
      contact = await addOrResolveContact(clean, { silent: true });
    } catch (e) {
      contact = null;
    }
  }
  if (!contact) {
    showToast('Der Chat aus der Benachrichtigung konnte nicht geöffnet werden.', true);
    return false;
  }
  unmarkContactDeleted(contact.number);
  selectContact(contact);
  return true;
}

async function openChatFromNotification(chatNumber) {
  const clean = String(chatNumber || '').trim();
  if (!clean) return;
  if (!currentUser) {
    mergePendingAppIntent({ chat: clean });
    return;
  }
  await openChatByNumber(clean);
}

async function processPendingAppIntent() {
  if (!currentUser || processingAppIntent) return;
  const initial = readPendingAppIntent();
  if (!initial) return;
  processingAppIntent = true;
  try {
    if (initial.chat) {
      const rest = { ...initial };
      delete rest.chat;
      writePendingAppIntent(rest);
      const opened = await openChatByNumber(initial.chat);
      if (opened) {
        deliverPendingShareToComposer();
        return;
      }
    }
    const intent = readPendingAppIntent();
    if (!intent) return;
    if (intent.action === 'settings') {
      clearPendingAppIntent();
      openSettingsModal();
      return;
    }
    if (intent.action === 'support') {
      clearPendingAppIntent();
      openSupportTicketModal();
      return;
    }
    if (intent.id) {
      const targetId = intent.id === '111111' || intent.id === '000000' ? '11111111' : intent.id;
      const rest = { ...intent };
      delete rest.id;
      writePendingAppIntent(rest);
      try {
        const contact = await addOrResolveContact(targetId, { persist: true, silent: true });
        if (contact) selectContact(contact);
      } catch (e) {}
      return;
    }
    if (intent.action === 'new-chat' || intent.share) {
      const share = intent.share || '';
      const action = intent.action || '';
      clearPendingAppIntent();
      if (share && !action && activeContact && !activeContact.isSupport && !activeGroup) {
        putShareInComposer(share);
        return;
      }
      if (share) {
        openNewChatModalWithShare(share);
        return;
      }
      if (action === 'new-chat') {
        openNewChatModal();
      }
      return;
    }
    clearPendingAppIntent();
  } finally {
    processingAppIntent = false;
  }
}

function updatePushStatusUI(subscribed) {
  const statusEl = document.getElementById('push-status-text');
  if (!statusEl) return;
  if (isNativeApp()) {
    if (subscribed) {
      statusEl.textContent = 'Push ist auf diesem Gerät aktiv. Benachrichtigungen kommen auch bei geschlossener App an.';
    } else if (nativePushInfo && !nativePushInfo.pushAvailable) {
      statusEl.textContent = 'Push ist in dieser Android-App noch nicht eingerichtet.';
    } else {
      statusEl.textContent = 'Push ist aus. Aktiviere ihn, um auch bei geschlossener App benachrichtigt zu werden.';
    }
    return;
  }
  if (!('Notification' in window)) {
    statusEl.textContent = 'Benachrichtigungen werden von diesem Browser nicht unterstützt.';
    return;
  }
  if (!swRegistration || !swRegistration.pushManager) {
    statusEl.textContent = 'Push-Benachrichtigungen werden von diesem Browser nicht unterstützt.';
    return;
  }
  if (Notification.permission === 'denied') {
    statusEl.textContent = 'Benachrichtigungen sind im Browser blockiert. Erlaube sie in den Browser-Einstellungen.';
    return;
  }
  if (subscribed) {
    statusEl.textContent = 'Push ist auf diesem Gerät aktiv. Benachrichtigungen kommen auch bei geschlossener App an.';
  } else if (Notification.permission === 'granted') {
    statusEl.textContent = 'Berechtigung ist erteilt, Push ist aber noch nicht aktiviert. Schalte den Schalter oben ein.';
  } else {
    statusEl.textContent = 'Push ist aus. Aktiviere ihn, um auch bei geschlossener App benachrichtigt zu werden.';
  }
}

async function checkPushSubscriptionState() {
  const toggle = document.getElementById('settings-push-toggle');
  let subscribed = false;
  if (isNativeApp()) {
    const info = await getNativePushInfo();
    if (info.pushAvailable && !isNativePushDisabledByUser()) {
      try {
        const perm = await nativePluginCall('PushNotifications', 'checkPermissions', {});
        subscribed = !!(perm && perm.receive === 'granted');
      } catch (e) {
        subscribed = false;
      }
    }
  } else if (swRegistration && swRegistration.pushManager) {
    try {
      const sub = await swRegistration.pushManager.getSubscription();
      subscribed = !!sub;
    } catch (e) {
      subscribed = false;
    }
  }
  pushSubscriptionActive = subscribed;
  if (toggle) toggle.checked = subscribed;
  updatePushStatusUI(subscribed);
}

async function handleTogglePushNotifications(e) {
  const toggle = e.target;
  const isChecked = toggle.checked;

  if (isNativeApp()) {
    await handleNativePushToggle(toggle, isChecked);
    await checkPushSubscriptionState();
    return;
  }

  if (!swRegistration || !swRegistration.pushManager) {
    showToast("Push-Benachrichtigungen werden von diesem Browser nicht unterstützt.", true);
    toggle.checked = false;
    updatePushStatusUI(false);
    return;
  }
  if (!('Notification' in window)) {
    showToast("Benachrichtigungen werden von diesem Browser nicht unterstützt.", true);
    toggle.checked = false;
    updatePushStatusUI(false);
    return;
  }

  toggle.disabled = true;
  if (isChecked) {
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        showToast(permission === 'denied' ? 'Benachrichtigungs-Berechtigung blockiert. Erlaube sie in den Browser-Einstellungen.' : 'Benachrichtigungs-Berechtigung verweigert.', true);
        toggle.checked = false;
        updatePushStatusUI(false);
        return;
      }

      if (!vapidPublicKey) {
        showToast("VAPID Key konnte nicht vom Server geladen werden.", true);
        toggle.checked = false;
        updatePushStatusUI(false);
        return;
      }

      let subscription = await swRegistration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await swRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey.trim())
        });
      }

      const res = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
        },
        body: JSON.stringify({ subscription: subscription })
      });

      if (res.ok) {
        pushSubscriptionActive = true;
        showToast("Push-Benachrichtigungen erfolgreich aktiviert!");
        updatePushStatusUI(true);
      } else {
        throw new Error('Speichern der Subscription fehlgeschlagen.');
      }
    } catch (err) {
      showToast(`Push-Aktivierung fehlgeschlagen: ${err.message}`, true);
      pushSubscriptionActive = false;
      toggle.checked = false;
      updatePushStatusUI(false);
    } finally {
      toggle.disabled = false;
    }
  } else {
    try {
      await fetch('/api/push/subscribe', {
        method: 'DELETE',
        headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
      });
      const sub = await swRegistration.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
      pushSubscriptionActive = false;
      showToast("Push-Benachrichtigungen deaktiviert.");
    } catch (err) {
      showToast(`Fehler beim Deaktivieren: ${err.message}`, true);
    } finally {
      toggle.disabled = false;
      updatePushStatusUI(false);
    }
  }
}

async function handleSendTestNotification() {
  if (!('Notification' in window)) {
    showToast('Benachrichtigungen werden von diesem Browser nicht unterstützt.', true);
    return;
  }
  let permission = Notification.permission;
  if (permission === 'default') {
    try { permission = await Notification.requestPermission(); } catch (e) { permission = 'denied'; }
  }
  if (permission !== 'granted') {
    showToast('Benachrichtigungs-Berechtigung nicht erteilt. Erlaube Benachrichtigungen für diese Seite.', true);
    await checkPushSubscriptionState();
    return;
  }
  let reg = swRegistration;
  if (!reg && 'serviceWorker' in navigator) {
    try { reg = await navigator.serviceWorker.ready; } catch (e) { reg = null; }
  }
  if (!reg || typeof reg.showNotification !== 'function') {
    showToast('Test-Benachrichtigung benötigt den Service Worker.', true);
    return;
  }
  try {
    await reg.showNotification('SQUALL Test-Benachrichtigung', {
      body: 'Benachrichtigungen funktionieren auf diesem Gerät.',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: 'squall-test',
      lang: 'de',
      data: { type: 'contact', url: '/' },
      actions: [{ action: 'open', title: 'App öffnen' }]
    });
    showToast('Test-Benachrichtigung gesendet.');
    await checkPushSubscriptionState();
  } catch (err) {
    showToast(`Test-Benachrichtigung fehlgeschlagen: ${err.message}`, true);
  }
}

function handleToggleNotificationPreview(e) {
  const enabled = !!e.target.checked;
  try { localStorage.setItem(NOTIFICATION_PREVIEW_KEY, enabled ? 'true' : 'false'); } catch (err) {}
  showToast(enabled ? 'Nachrichtenvorschau in Benachrichtigungen aktiviert.' : 'Nachrichtenvorschau deaktiviert.');
}

async function handleToggleReadReceipts(e) {
  const toggle = e.target;
  const enabled = !!toggle.checked;
  if (!currentUser || !accessToken) {
    toggle.checked = !enabled;
    return;
  }
  toggle.disabled = true;
  try {
    const res = await fetch('/api/profiles/update', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({ read_receipts_enabled: enabled })
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error((data && data.error) || 'Lesebestätigung konnte nicht gespeichert werden.');
    if (!userProfile) userProfile = {};
    userProfile.read_receipts_enabled = enabled;
    await saveSessionData();
    showToast(enabled
      ? 'Lesebestätigungen aktiviert.'
      : 'Lesebestätigungen deaktiviert. Du sendest keine blauen Haken und siehst auch keine von anderen.');
    if (activeContact && !activeContact.isSupport) {
      await loadAndRenderChatHistory(activeContact.number, { silent: true });
    }
    renderContacts();
    if (enabled) markActiveChatRead();
  } catch (err) {
    toggle.checked = !enabled;
    showToast(err.message, true);
  } finally {
    toggle.disabled = false;
  }
}

async function fetchPublicSettings() {
  try {
    const res = await fetch('/api/settings/public');
    const contentType = res.headers.get('content-type');
    if (res.ok && contentType && contentType.includes('application/json')) {
      const data = await res.json();
      publicRequireInviteCode = !!data.require_invite_code;
      publicBannerConfig = data.banner_config || null;
      if (data.vapidPublicKey) vapidPublicKey = data.vapidPublicKey;
      renderGlobalBanner();
    }
  } catch (err) {
    console.error("Fetch public settings error:", err);
  }
}

function renderGlobalBanner() {
  const bannerEl = document.getElementById('global-banner');
  if (!bannerEl) return;

  if (!publicBannerConfig || !publicBannerConfig.enabled || !publicBannerConfig.text) {
    bannerEl.classList.add('hidden');
    return;
  }

  const isHome = !currentUser;
  const isGlobal = publicBannerConfig.location === 'global';

  if (!isGlobal && !isHome) {
    bannerEl.classList.add('hidden');
    return;
  }

  bannerEl.className = `global-banner banner-type-${publicBannerConfig.type || 'info'}`;

  const badgeEl = document.getElementById('banner-badge');
  const textEl = document.getElementById('banner-text');

  if (badgeEl) {
    if (publicBannerConfig.type === 'warning') badgeEl.textContent = 'Achtung';
    else if (publicBannerConfig.type === 'beta') badgeEl.textContent = 'Beta';
    else badgeEl.textContent = 'Info';
  }

  if (textEl) {
    textEl.textContent = publicBannerConfig.text;
  }

  bannerEl.classList.remove('hidden');
}

// --- INITIALIZATION & SESSION MANAGEMENT ---

document.addEventListener('DOMContentLoaded', async () => {
  registerServiceWorker();
  initPwaInstall();
  setupLaunchQueue();
  setupServiceWorkerMessages();
  captureInitialAppIntent();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && currentUser && accessToken) {
      flushDeliveredReceipts();
      markActiveChatRead();
    }
  });
  await checkBackendHealth();
  await fetchPublicSettings();
  loadChatDisplayPrefs();
  initStealthMode();
  checkSessionState();
  if (!currentUser) initAuthUI();
  setupEventListeners();
  setupTabBlurProtection();

  // Check URL route for Admin Dashboard (/admin/dashboard)
  if (window.location.pathname === '/admin/dashboard') {
    openAdminDashboard();
  }
});

function initStealthMode() {
  const saved = localStorage.getItem('aegis_stealth_mode') || 'off';
  applyStealthMode(saved, false);
}

function applyStealthMode(mode, showNotification = true) {
  currentStealthMode = mode;
  localStorage.setItem('aegis_stealth_mode', mode);

  let iconLink = document.querySelector("link[rel~='icon']");
  if (!iconLink) {
    iconLink = document.createElement('link');
    iconLink.rel = 'icon';
    document.getElementsByTagName('head')[0].appendChild(iconLink);
  }

  if (mode === 'calculator') {
    document.title = "Taschenrechner";
    const calcSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%2338bdf8"><rect x="4" y="2" width="16" height="20" rx="3" fill="%231e293b" stroke="%2338bdf8" stroke-width="2"/><rect x="7" y="5" width="10" height="4" rx="1" fill="%230f172a"/><circle cx="8" cy="12" r="1" fill="%2338bdf8"/><circle cx="12" cy="12" r="1" fill="%2338bdf8"/><circle cx="16" cy="12" r="1" fill="%2338bdf8"/><circle cx="8" cy="16" r="1" fill="%2338bdf8"/><circle cx="12" cy="16" r="1" fill="%2338bdf8"/><circle cx="16" cy="16" r="1" fill="%2338bdf8"/></svg>`;
    iconLink.href = 'data:image/svg+xml,' + encodeURIComponent(calcSvg);
    if (showNotification) showToast("Stealth-Modus aktiviert (Taschenrechner)");
  } else if (mode === 'notes') {
    document.title = "Meine Notizen";
    const notesSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23a855f7"><rect x="4" y="2" width="16" height="20" rx="3" fill="%231e293b" stroke="%23a855f7" stroke-width="2"/><line x1="8" y1="7" x2="16" y2="7" stroke="%23a855f7" stroke-width="2"/><line x1="8" y1="11" x2="16" y2="11" stroke="%23a855f7" stroke-width="2"/><line x1="8" y1="15" x2="12" y2="15" stroke="%23a855f7" stroke-width="2"/></svg>`;
    iconLink.href = 'data:image/svg+xml,' + encodeURIComponent(notesSvg);
    if (showNotification) showToast("Stealth-Modus aktiviert (Meine Notizen)");
  } else {
    document.title = "SQUALL Encrypted Messenger";
    iconLink.href = "/favicon.svg";
    if (showNotification) showToast("Stealth-Modus deaktiviert");
  }

  const stealthSelect = document.getElementById('stealth-mode-select');
  if (stealthSelect) stealthSelect.value = mode;
}

async function hashPanicPassword(password) {
  const enc = new TextEncoder();
  const hashBuffer = await window.crypto.subtle.digest("SHA-256", enc.encode(password));
  return btoa(String.fromCharCode(...new Uint8Array(hashBuffer)));
}

function setupTabBlurProtection() {
  const overlay = document.getElementById('tab-blur-overlay');

  document.addEventListener('visibilitychange', () => {
    if (!currentUser) return;

    if (document.hidden) {
      if (overlay) overlay.classList.remove('hidden');
      if (tabLockTimer) clearTimeout(tabLockTimer);
      tabLockTimer = setTimeout(() => {
        tabLockTimer = null;
        lockSession();
      }, TAB_LOCK_DELAY_MS);
    } else {
      if (tabLockTimer) {
        clearTimeout(tabLockTimer);
        tabLockTimer = null;
      }
      if (overlay) overlay.classList.add('hidden');
    }
  });

  window.addEventListener('pagehide', () => {
    if (tabLockTimer) {
      clearTimeout(tabLockTimer);
      tabLockTimer = null;
    }
  });
}

function checkSessionState() {
  const sessionStr = sessionStorage.getItem(SESSION_KEY);
  if (sessionStr) {
    try {
      const sess = JSON.parse(sessionStr);
      currentUser = sess.user;
      userProfile = sess.profile || null;
      accessToken = sess.accessToken;
      localPubKeyB64 = sess.pubKeyB64;

      Promise.all([
        importPublicKey(sess.pubKeyB64),
        window.crypto.subtle.importKey("jwk", JSON.parse(atob(sess.privKeyJwkB64)), { name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey", "deriveBits"])
      ]).then(([pubKey, privKey]) => {
        localKeyPair = { publicKey: pubKey, privateKey: privKey };
        initMainChatUI();
      }).catch(err => {
        console.error("Session restore key import error:", err);
        clearSessionData();
      });
      return;
    } catch (e) {
      clearSessionData();
    }
  }

  document.getElementById('landing-page').classList.remove('hidden');
  document.getElementById('app').classList.add('hidden');
  renderGlobalBanner();
}

async function saveSessionData() {
  if (!currentUser || !localKeyPair) return;
  const jwkPriv = await window.crypto.subtle.exportKey("jwk", localKeyPair.privateKey);
  const privKeyJwkB64 = btoa(JSON.stringify(jwkPriv));

  const sessionObj = {
    user: currentUser,
    profile: userProfile,
    accessToken: accessToken,
    pubKeyB64: localPubKeyB64,
    privKeyJwkB64: privKeyJwkB64
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(sessionObj));
}

function clearSessionData() {
  // Laufenden Anruf sauber beenden, bevor Session und Schlüssel geleert werden.
  if (callPhase !== 'idle' || activeCallPeerNumber || isCallModalOpen()) {
    try {
      hangUpCall({ recordEvent: false });
    } catch (e) {
      cleanupCallState({ recordEvent: false });
    }
  }
  // Native Push-Token beim Abmelden vom Server entfernen, solange das Auth-Token noch existiert.
  if (isNativeApp()) {
    const tokenToRemove = nativePushToken;
    const authToken = accessToken;
    nativePushToken = null;
    if (tokenToRemove && authToken) {
      try {
        fetch('/api/push/fcm', {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`
          },
          body: JSON.stringify({ token: tokenToRemove }),
          keepalive: true
        }).catch(() => {});
      } catch (e) {}
    }
    // Zusätzlich den lokalen FCM-Token verwerfen, damit nach dem Abmelden keine Pushes mehr ankommen.
    if (tokenToRemove || (nativePushInfo && nativePushInfo.pushAvailable)) {
      nativePluginCall('PushNotifications', 'unregister', {}).catch(() => {});
    }
  }
  try { localStorage.removeItem(PASSKEY_KEY_PREFIX + (currentUser ? currentUser.id : '')); } catch (e) {}
  sessionStorage.clear();
  currentUser = null;
  userProfile = null;
  accessToken = null;
  localKeyPair = null;
  localPubKeyB64 = null;
  contacts = [];
  myBurnerNumbers = [];
  activeContact = null;
  verifiedInviteCode = null;

  activeAudioObjectURLs.forEach(url => {
    try { URL.revokeObjectURL(url); } catch (e) {}
  });
  activeAudioObjectURLs.clear();

  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  realtimeManualClose = true;
  if (realtimeReconnectTimer) {
    clearTimeout(realtimeReconnectTimer);
    realtimeReconnectTimer = null;
  }
  if (realtimePingTimer) {
    clearInterval(realtimePingTimer);
    realtimePingTimer = null;
  }
  if (realtimeSocket) {
    try { realtimeSocket.close(); } catch (e) {}
    realtimeSocket = null;
  }
  realtimeReconnectAttempts = 0;
  if (chatSyncTimer) {
    clearInterval(chatSyncTimer);
    chatSyncTimer = null;
  }
  chatSyncGeneration++;
  chatSyncInFlight = false;
  chatSyncReady = false;
  chatSyncBaseline = {};
  lastChatListSignature = null;
  deletedContactNumbers = new Set();
  unreadCounts = {};
  if (deliveredAckTimer) { clearTimeout(deliveredAckTimer); deliveredAckTimer = null; }
  if (deliveredAckRetryTimer) { clearTimeout(deliveredAckRetryTimer); deliveredAckRetryTimer = null; }
  deliveredAckQueue.clear();
  readAckInFlight = false;
  readAckQueued = false;
  try {
    if (navigator && typeof navigator.clearAppBadge === 'function') Promise.resolve(navigator.clearAppBadge()).catch(() => {});
  } catch (e) {}
  chatMetaCache = {};
  contactMetaCache = {};
  chatOverviewCache = [];
  activeRoomId = null;
  historyState = { contactNumber: null, hasMore: false, nextBefore: null, loading: false, loaded: false };
  processedMsgIds.clear();
  pushNotifiedMessageIds.clear();
  viewOnceAckTimers.forEach(t => clearTimeout(t));
  viewOnceAckTimers.clear();
  document.getElementById('landing-page').classList.remove('hidden');
  document.getElementById('app').classList.add('hidden');
  renderGlobalBanner();
}

// --- ONBOARDING TOUR LOGIC ---

function showOnboardingTour() {
  onboardingCurrentStep = 1;
  updateOnboardingStepUI();
  document.getElementById('onboarding-modal').classList.remove('hidden');
}

function updateOnboardingStepUI() {
  for (let i = 1; i <= 3; i++) {
    const stepEl = document.getElementById(`onboarding-step-${i}`);
    const dotEl = document.getElementById(`dot-${i}`);
    if (i === onboardingCurrentStep) {
      stepEl.classList.remove('hidden');
      dotEl.classList.add('active');
    } else {
      stepEl.classList.add('hidden');
      dotEl.classList.remove('active');
    }
  }

  const prevBtn = document.getElementById('onboarding-prev-btn');
  const nextBtn = document.getElementById('onboarding-next-btn');

  prevBtn.disabled = onboardingCurrentStep === 1;
  nextBtn.textContent = onboardingCurrentStep === 3 ? 'Tour Beenden' : 'Weiter';
}

function completeOnboardingTour() {
  localStorage.setItem(LOCAL_ONBOARDED_KEY, 'true');
  document.getElementById('onboarding-modal').classList.add('hidden');
}

// --- DOM EVENT LISTENERS ---

function openSettingsModal() {
  if (!currentUser) return;
  const mainIdEl = document.getElementById('settings-main-id-display');
  const unameEl = document.getElementById('settings-username-display');
  if (mainIdEl) mainIdEl.textContent = currentUser.main_number || '--------';
  if (unameEl) unameEl.textContent = currentUser.username || '--';
  if (userProfile) {
    const dnInput = document.getElementById('settings-display-name-input');
    const avInput = document.getElementById('settings-avatar-file-input');
    const shareToggle = document.getElementById('settings-share-profile-toggle');
    const bioInput = document.getElementById('settings-bio-input');
    if (dnInput) dnInput.value = userProfile.display_name || '';
    if (avInput) avInput.value = '';
    if (bioInput) bioInput.value = userProfile.bio || '';
    if (shareToggle) shareToggle.checked = userProfile.share_profile !== false;
  }
  const readReceiptsToggle = document.getElementById('settings-read-receipts-toggle');
  if (readReceiptsToggle) readReceiptsToggle.checked = isReadReceiptsEnabled();
  const previewToggle = document.getElementById('settings-notification-preview-toggle');
  if (previewToggle) previewToggle.checked = isNotificationPreviewEnabled();
  const wmToggle = document.getElementById('settings-watermark-toggle');
  if (wmToggle) wmToggle.checked = isWatermarkEnabled();
  const padToggle = document.getElementById('settings-padding-toggle');
  if (padToggle) padToggle.checked = isMessagePaddingEnabled();
  applyChatDisplayPrefs();
  checkIosPwaNotice();
  checkPushSubscriptionState();
  cleanupLegacyPasskeyStorage();
  loadChatOverview();
  const stSel = document.getElementById('stealth-mode-select');
  if (stSel) stSel.value = currentStealthMode;
  const sidebarDropdown = document.getElementById('sidebar-dropdown');
  if (sidebarDropdown) sidebarDropdown.classList.add('hidden');
  document.getElementById('settings-modal').classList.remove('hidden');
}

function setupEventListeners() {
  // Call PiP toggle
  const pipBtn = document.getElementById('toggle-pip-call-btn');
  if (pipBtn) {
    pipBtn.onclick = async () => {
      const remoteVideo = document.getElementById('remote-video');
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else if (remoteVideo && remoteVideo.srcObject && document.pictureInPictureEnabled) {
          await remoteVideo.requestPictureInPicture();
        } else {
          showNotification('Bild-im-Bild wird nicht unterstützt oder kein Video aktiv', 'error');
        }
      } catch (err) {
        console.error('PiP Error:', err);
      }
    };
  }

  // Call Fullscreen toggle
  const fullscreenBtn = document.getElementById('toggle-fullscreen-call-btn');
  if (fullscreenBtn) {
    fullscreenBtn.onclick = async () => {
      const callOverlay = document.getElementById('call-modal');
      try {
        if (document.fullscreenElement) {
          await document.exitFullscreen();
        } else if (callOverlay) {
          await callOverlay.requestFullscreen();
        }
      } catch (err) {
        console.error('Fullscreen Error:', err);
      }
    };
  }

  ['login-form', 'register-credentials-step', 'auto-lock-form'].forEach((formId) => {
    const form = document.getElementById(formId);
    if (form) form.addEventListener('submit', (e) => e.preventDefault());
  });

  const showRegBtn = document.getElementById('show-register-modal-btn');
  const showLoginBtn = document.getElementById('show-login-modal-btn');

  if (showRegBtn) showRegBtn.addEventListener('click', openRegisterModal);
  if (showLoginBtn) showLoginBtn.addEventListener('click', openLoginModal);

  const verifyInviteBtn = document.getElementById('verify-invite-code-btn');
  if (verifyInviteBtn) verifyInviteBtn.addEventListener('click', handleVerifyInviteCode);
  const submitRegisterBtn = document.getElementById('submit-register-btn');
  if (submitRegisterBtn) submitRegisterBtn.addEventListener('click', handleRegistration);
  const submitLoginBtn = document.getElementById('submit-login-btn');
  if (submitLoginBtn) submitLoginBtn.addEventListener('click', handleLogin);

  const switchAccountBtn = document.getElementById('switch-account-btn');
  if (switchAccountBtn) switchAccountBtn.addEventListener('click', handleSwitchAccount);
  const waNewChatBtn = document.getElementById('wa-new-chat-btn');
  if (waNewChatBtn) waNewChatBtn.addEventListener('click', () => document.getElementById('quick-action-modal').classList.remove('hidden'));
  const waMenuBtn = document.getElementById('wa-menu-btn');
  if (waMenuBtn) waMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('sidebar-dropdown').classList.toggle('hidden');
  });
  const sidebarDropdownEl = document.getElementById('sidebar-dropdown');
  if (sidebarDropdownEl) {
    sidebarDropdownEl.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => sidebarDropdownEl.classList.add('hidden'));
    });
  }
  const closeQuickActionBtn = document.getElementById('close-quick-action-modal-btn');
  if (closeQuickActionBtn) closeQuickActionBtn.addEventListener('click', () => document.getElementById('quick-action-modal').classList.add('hidden'));
  const quickNewChatBtn = document.getElementById('quick-new-chat-btn');
  if (quickNewChatBtn) quickNewChatBtn.addEventListener('click', () => openNewChatModal());
  const quickSupportBtn = document.getElementById('quick-support-btn');
  if (quickSupportBtn) quickSupportBtn.addEventListener('click', () => {
    document.getElementById('quick-action-modal').classList.add('hidden');
    openSupportTicketModal();
  });
  const closeNewChatBtn = document.getElementById('close-new-chat-modal-btn');
  if (closeNewChatBtn) closeNewChatBtn.addEventListener('click', () => closeNewChatModal());
  const closeSupportTicketBtn = document.getElementById('close-support-ticket-modal-btn');
  if (closeSupportTicketBtn) closeSupportTicketBtn.addEventListener('click', () => document.getElementById('support-ticket-modal').classList.add('hidden'));
  const submitSupportTicketBtn = document.getElementById('submit-support-ticket-btn');
  if (submitSupportTicketBtn) submitSupportTicketBtn.addEventListener('click', handleCreateSupportTicket);
  const supportTicketCreateBtn = document.getElementById('support-ticket-create-btn');
  if (supportTicketCreateBtn) supportTicketCreateBtn.addEventListener('click', openSupportTicketModal);

  const chatOptionsBtn = document.getElementById('chat-options-btn');
  if (chatOptionsBtn) chatOptionsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('chat-options-menu').classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    const sidebarDropdown = document.getElementById('sidebar-dropdown');
    const chatOptionsMenu = document.getElementById('chat-options-menu');
    const attachSheetEl = document.getElementById('attach-sheet');
    if (sidebarDropdown && !sidebarDropdown.contains(e.target) && e.target.id !== 'wa-menu-btn') {
      sidebarDropdown.classList.add('hidden');
    }
    if (chatOptionsMenu && !chatOptionsMenu.contains(e.target) && e.target.id !== 'chat-options-btn') {
      chatOptionsMenu.classList.add('hidden');
    }
    if (attachSheetEl && !attachSheetEl.classList.contains('hidden') && !attachSheetEl.contains(e.target) && !(e.target.closest && e.target.closest('#attach-menu-btn'))) {
      toggleAttachSheet(false);
    }
  });

  document.getElementById('logout-btn').addEventListener('click', handleLogout);
  document.getElementById('mobile-logout-btn').addEventListener('click', handleLogout);

  // Banner close button
  const closeBannerBtn = document.getElementById('close-banner-btn');
  if (closeBannerBtn) {
    closeBannerBtn.addEventListener('click', () => {
      const bannerEl = document.getElementById('global-banner');
      if (bannerEl) bannerEl.classList.add('hidden');
    });
  }

  // Admin Dashboard Open / Close
  const openAdminBtn = document.getElementById('open-admin-btn');
  const mobileAdminBtn = document.getElementById('mobile-admin-btn');
  if (openAdminBtn) openAdminBtn.addEventListener('click', openAdminDashboard);
  if (mobileAdminBtn) mobileAdminBtn.addEventListener('click', openAdminDashboard);

  const closeAdminBtn = document.getElementById('close-admin-modal-btn');
  if (closeAdminBtn) closeAdminBtn.addEventListener('click', closeAdminDashboard);

  // Admin Controls Listeners
  const requireInviteToggle = document.getElementById('admin-require-invite-toggle');
  if (requireInviteToggle) requireInviteToggle.addEventListener('change', handleToggleRequireInvite);

  const inviteTypeSelect = document.getElementById('admin-invite-type-select');
  if (inviteTypeSelect) {
    inviteTypeSelect.addEventListener('change', (e) => {
      const wrapper = document.getElementById('admin-invite-uses-wrapper');
      if (wrapper) {
        if (e.target.value === 'multi') wrapper.classList.remove('hidden');
        else wrapper.classList.add('hidden');
      }
    });
  }

  const generateInviteBtn = document.getElementById('admin-generate-invite-btn');
  if (generateInviteBtn) generateInviteBtn.addEventListener('click', handleAdminGenerateInvite);

  const saveBannerBtn = document.getElementById('admin-save-banner-btn');
  if (saveBannerBtn) saveBannerBtn.addEventListener('click', handleAdminSaveBanner);

  // Admin Tab Switching
  const adminTabBtns = document.querySelectorAll('.admin-tab-btn');
  adminTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tabName = btn.dataset.tab;
      switchAdminTab(tabName);
    });
  });

  // Emergency Lock / Panic Buttons
  document.getElementById('panic-lock-btn').addEventListener('click', handleEmergencyLock);
  document.getElementById('mobile-panic-btn').addEventListener('click', handleEmergencyLock);

  // Onboarding controls
  document.getElementById('onboarding-next-btn').addEventListener('click', () => {
    if (onboardingCurrentStep < 3) {
      onboardingCurrentStep++;
      updateOnboardingStepUI();
    } else {
      completeOnboardingTour();
    }
  });

  document.getElementById('onboarding-prev-btn').addEventListener('click', () => {
    if (onboardingCurrentStep > 1) {
      onboardingCurrentStep--;
      updateOnboardingStepUI();
    }
  });

  document.getElementById('skip-onboarding-btn').addEventListener('click', completeOnboardingTour);

  // Push Notifications toggle & Optionen
  const pushToggle = document.getElementById('settings-push-toggle');
  if (pushToggle) pushToggle.addEventListener('change', handleTogglePushNotifications);
  const pushTestBtn = document.getElementById('push-test-btn');
  if (pushTestBtn) pushTestBtn.addEventListener('click', handleSendTestNotification);
  const notificationPreviewToggle = document.getElementById('settings-notification-preview-toggle');
  if (notificationPreviewToggle) notificationPreviewToggle.addEventListener('change', handleToggleNotificationPreview);
  const readReceiptsToggle = document.getElementById('settings-read-receipts-toggle');
  if (readReceiptsToggle) readReceiptsToggle.addEventListener('change', handleToggleReadReceipts);

  // Stealth Mode Select Listener
  const stealthSelect = document.getElementById('stealth-mode-select');
  if (stealthSelect) {
    stealthSelect.addEventListener('change', (e) => applyStealthMode(e.target.value, true));
  }

  // Settings Modal controls
  document.getElementById('open-settings-btn').addEventListener('click', openSettingsModal);
  document.getElementById('close-settings-modal-btn').addEventListener('click', () => {
    document.getElementById('settings-modal').classList.add('hidden');
  });

  document.getElementById('restart-onboarding-btn').addEventListener('click', () => {
    document.getElementById('settings-modal').classList.add('hidden');
    showOnboardingTour();
  });

  const saveProfileBtn = document.getElementById('save-profile-settings-btn');
  if (saveProfileBtn) saveProfileBtn.addEventListener('click', handleSaveProfileSettings);

  document.getElementById('export-keys-btn').addEventListener('click', handleExportKeysBackup);
  const savePanicBtn = document.getElementById('save-panic-password-btn');
  if (savePanicBtn) savePanicBtn.addEventListener('click', handleSavePanicPassword);
  document.getElementById('deactivate-account-btn').addEventListener('click', handleDeactivateAccount);
  document.getElementById('delete-account-btn').addEventListener('click', handleDeleteAccount);

  // Voice Recording Listeners
  const micBtn = document.getElementById('mic-btn');
  const stopRecBtn = document.getElementById('stop-recording-btn');
  const cancelRecBtn = document.getElementById('cancel-recording-btn');

  if (micBtn) micBtn.addEventListener('click', startVoiceRecording);
  if (stopRecBtn) stopRecBtn.addEventListener('click', stopAndSendVoiceRecording);
  if (cancelRecBtn) cancelRecBtn.addEventListener('click', cancelVoiceRecording);

  // Contact Prompt Bar
  document.getElementById('prompt-save-btn').addEventListener('click', handleSavePromptContact);
  document.getElementById('prompt-dismiss-btn').addEventListener('click', () => {
    document.getElementById('contact-prompt-bar').classList.add('hidden');
  });

  // Kontaktkarte & Nickname Modal
  document.getElementById('active-user-clickable').addEventListener('click', openContactCard);
  const editNickHeaderBtn = document.getElementById('edit-nickname-header-btn');
  if (editNickHeaderBtn) {
    editNickHeaderBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openNicknameModal();
    });
  }
  document.getElementById('close-nickname-modal-btn').addEventListener('click', () => {
    document.getElementById('nickname-modal').classList.add('hidden');
  });
  document.getElementById('save-nickname-btn').addEventListener('click', handleSaveNickname);
  document.getElementById('delete-contact-btn').addEventListener('click', handleDeleteContact);

  // Kontaktkarte: Buttons & Tabs
  const closeContactCardBtn = document.getElementById('close-contact-card-btn');
  if (closeContactCardBtn) closeContactCardBtn.addEventListener('click', closeContactCard);
  const contactCardEditBtn = document.getElementById('contact-card-edit-btn');
  if (contactCardEditBtn) contactCardEditBtn.addEventListener('click', () => { closeContactCard(); openNicknameModal(); });
  const contactCardVerifyBtn = document.getElementById('contact-card-verify-btn');
  if (contactCardVerifyBtn) contactCardVerifyBtn.addEventListener('click', () => openSecurityModal(activeContact));
  const contactCardCallBtn = document.getElementById('contact-card-call-btn');
  if (contactCardCallBtn) contactCardCallBtn.addEventListener('click', () => { closeContactCard(); startE2eeCall('audio'); });
  const contactCardDeleteBtn = document.getElementById('contact-card-delete-btn');
  if (contactCardDeleteBtn) contactCardDeleteBtn.addEventListener('click', handleDeleteContact);
  document.querySelectorAll('.contact-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => renderContactCardTab(btn.dataset.contactTab));
  });
  const contactCardModal = document.getElementById('contact-card-modal');
  if (contactCardModal) contactCardModal.addEventListener('click', (e) => { if (e.target === contactCardModal) closeContactCard(); });

  // Sicherheitsnummer-Modal
  const closeSecurityBtn = document.getElementById('close-security-modal-btn');
  if (closeSecurityBtn) closeSecurityBtn.addEventListener('click', closeSecurityModal);
  const securityCloseBtn = document.getElementById('security-close-btn');
  if (securityCloseBtn) securityCloseBtn.addEventListener('click', closeSecurityModal);
  const securityVerifyBtn = document.getElementById('security-verify-btn');
  if (securityVerifyBtn) securityVerifyBtn.addEventListener('click', toggleSecurityVerification);
  const securityModal = document.getElementById('security-modal');
  if (securityModal) securityModal.addEventListener('click', (e) => { if (e.target === securityModal) closeSecurityModal(); });

  // Chat-Optionen: Kontaktinfo & Verbindung prüfen
  const chatOptionsContactBtn = document.getElementById('chat-options-contact-btn');
  if (chatOptionsContactBtn) chatOptionsContactBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('chat-options-menu')?.classList.add('hidden');
    openContactCard();
  });
  const chatOptionsVerifyBtn = document.getElementById('chat-options-verify-btn');
  if (chatOptionsVerifyBtn) chatOptionsVerifyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('chat-options-menu')?.classList.add('hidden');
    openSecurityModal(activeContact);
  });

  // Wasserzeichen- & Padding-Schalter (wirken sofort)
  const watermarkToggle = document.getElementById('settings-watermark-toggle');
  if (watermarkToggle) {
    watermarkToggle.addEventListener('change', (e) => {
      localStorage.setItem('aegis_watermark_enabled', e.target.checked ? 'true' : 'false');
      updateForensicWatermarks();
      showToast(e.target.checked ? 'Wasserzeichen aktiviert.' : 'Wasserzeichen deaktiviert.');
    });
  }
  const paddingToggle = document.getElementById('settings-padding-toggle');
  if (paddingToggle) {
    paddingToggle.addEventListener('change', (e) => {
      localStorage.setItem('aegis_padding_enabled', e.target.checked ? 'true' : 'false');
      showToast(e.target.checked ? 'Nachrichtengröße wird ausgeglichen.' : 'Größenausgleich deaktiviert.');
    });
  }

  // Darstellung: Schriftgröße, Blasengröße, Themes & Blasenfarbe
  const fontRange = document.getElementById('settings-font-size-range');
  if (fontRange) {
    fontRange.addEventListener('input', (e) => {
      chatDisplayPrefs.fontSize = Math.min(22, Math.max(12, parseFloat(e.target.value) || 14.5));
      saveChatDisplayPrefs();
      applyChatDisplayPrefs();
    });
  }
  const bubbleRange = document.getElementById('settings-bubble-size-range');
  if (bubbleRange) {
    bubbleRange.addEventListener('input', (e) => {
      chatDisplayPrefs.bubbleSize = Math.min(88, Math.max(50, parseInt(e.target.value, 10) || 65));
      saveChatDisplayPrefs();
      applyChatDisplayPrefs();
    });
  }
  const chatThemeSelect = document.getElementById('settings-chat-theme-select');
  if (chatThemeSelect) {
    chatThemeSelect.addEventListener('change', (e) => {
      chatDisplayPrefs.theme = e.target.value || 'default';
      chatDisplayPrefs.bubbleColor = '';
      saveChatDisplayPrefs();
      applyChatDisplayPrefs();
    });
  }
  const bubbleColorInput = document.getElementById('settings-bubble-color');
  if (bubbleColorInput) {
    bubbleColorInput.addEventListener('input', (e) => {
      chatDisplayPrefs.bubbleColor = normalizeHexColor(e.target.value) || '';
      saveChatDisplayPrefs();
      applyChatDisplayPrefs();
    });
  }
  const bubbleColorReset = document.getElementById('settings-bubble-color-reset');
  if (bubbleColorReset) {
    bubbleColorReset.addEventListener('click', () => {
      chatDisplayPrefs.bubbleColor = '';
      saveChatDisplayPrefs();
      applyChatDisplayPrefs();
    });
  }

  // Group Room Controls
  const createGroupModalBtn = document.getElementById('create-group-modal-btn');
  const closeGroupModalBtn = document.getElementById('close-create-group-modal-btn');
  const cancelGroupBtn = document.getElementById('cancel-create-group-btn');
  const submitGroupBtn = document.getElementById('submit-create-group-btn');

  if (createGroupModalBtn) createGroupModalBtn.addEventListener('click', openCreateGroupModal);
  if (closeGroupModalBtn) closeGroupModalBtn.addEventListener('click', () => document.getElementById('create-group-modal').classList.add('hidden'));
  if (cancelGroupBtn) cancelGroupBtn.addEventListener('click', () => document.getElementById('create-group-modal').classList.add('hidden'));
  if (submitGroupBtn) submitGroupBtn.addEventListener('click', handleCreateGroup);

  // Messaging Form & Contact Addition
  document.getElementById('add-contact-btn').addEventListener('click', handleAddContact);
  document.getElementById('send-message-form').addEventListener('submit', handleSendMessage);

  // View Once Toggle Listener
  const viewOnceToggleBtn = document.getElementById('view-once-toggle-btn');
  if (viewOnceToggleBtn) {
    viewOnceToggleBtn.addEventListener('click', () => {
      isViewOnceActive = !isViewOnceActive;
      if (isViewOnceActive) {
        viewOnceToggleBtn.classList.add('active');
        showToast("View Once Modus AKTIV (Einmal-Ansicht)");
      } else {
        viewOnceToggleBtn.classList.remove('active');
        showToast("View Once Modus deaktiviert");
      }
    });
  }

  // E2EE Audio & Video Call Listeners
  const startAudioCallBtn = document.getElementById('start-audio-call-btn');
  const startVideoCallBtn = document.getElementById('start-video-call-btn');
  const cancelOutgoingCallBtn = document.getElementById('cancel-outgoing-call-btn');
  const acceptIncomingCallBtn = document.getElementById('accept-incoming-call-btn');
  const rejectIncomingCallBtn = document.getElementById('reject-incoming-call-btn');
  const endCallBtn = document.getElementById('end-call-btn');

  if (startAudioCallBtn) startAudioCallBtn.addEventListener('click', () => startE2eeCall('audio'));
  if (startVideoCallBtn) startVideoCallBtn.addEventListener('click', () => startE2eeCall('video'));
  if (cancelOutgoingCallBtn) cancelOutgoingCallBtn.addEventListener('click', rejectIncomingCall);
  if (acceptIncomingCallBtn) acceptIncomingCallBtn.addEventListener('click', acceptIncomingCall);
  if (rejectIncomingCallBtn) rejectIncomingCallBtn.addEventListener('click', rejectIncomingCall);
  if (endCallBtn) endCallBtn.addEventListener('click', rejectIncomingCall);

  // Call Audio / Camera / Voice Masking Controls
  const toggleMuteMicBtn = document.getElementById('toggle-mute-mic-btn');
  const toggleCamBtn = document.getElementById('toggle-camera-btn');
  const switchCamBtn = document.getElementById('switch-camera-btn');
  const toggleVoiceMaskBtn = document.getElementById('toggle-voice-mask-btn');

  if (toggleVoiceMaskBtn) {
    toggleVoiceMaskBtn.addEventListener('click', () => toggleVoiceMasking());
  }

  if (toggleMuteMicBtn) {
    toggleMuteMicBtn.addEventListener('click', () => {
      if (localMediaStream) {
        const audioTrack = localMediaStream.getAudioTracks()[0];
        if (audioTrack) {
          audioTrack.enabled = !audioTrack.enabled;
          toggleMuteMicBtn.classList.toggle('off', !audioTrack.enabled);
          const iconOn = toggleMuteMicBtn.querySelector('.icon-mic-on');
          const iconOff = toggleMuteMicBtn.querySelector('.icon-mic-off');
          if (iconOn && iconOff) {
            iconOn.classList.toggle('hidden', !audioTrack.enabled);
            iconOff.classList.toggle('hidden', audioTrack.enabled);
          }
          const muteLabel = document.getElementById('toggle-mute-mic-label');
          if (muteLabel) muteLabel.textContent = audioTrack.enabled ? 'Stumm' : 'Ton an';
        }
      }
    });
  }

  if (toggleCamBtn) {
    toggleCamBtn.addEventListener('click', () => {
      if (localMediaStream) {
        const videoTrack = localMediaStream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.enabled = !videoTrack.enabled;
          toggleCamBtn.classList.toggle('off', !videoTrack.enabled);
          const iconOn = toggleCamBtn.querySelector('.icon-cam-on');
          const iconOff = toggleCamBtn.querySelector('.icon-cam-off');
          if (iconOn && iconOff) {
            iconOn.classList.toggle('hidden', !videoTrack.enabled);
            iconOff.classList.toggle('hidden', videoTrack.enabled);
          }
        }
      }
    });
  }

  if (switchCamBtn) {
    switchCamBtn.addEventListener('click', async () => {
      if (localMediaStream && currentCallType === 'video') {
        const currentTrack = localMediaStream.getVideoTracks()[0];
        if (currentTrack) {
          const currentFacing = currentTrack.getSettings().facingMode;
          const newFacing = currentFacing === 'user' ? 'environment' : 'user';
          currentTrack.stop();

          try {
            const newStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: newFacing, width: { ideal: 1280 }, height: { ideal: 720 } }
            });
            const newVideoTrack = newStream.getVideoTracks()[0];
            localMediaStream.removeTrack(currentTrack);
            localMediaStream.addTrack(newVideoTrack);

            const sender = peerConnection ? peerConnection.getSenders().find(s => s.track && s.track.kind === 'video') : null;
            if (sender) sender.replaceTrack(newVideoTrack);

            const localVideo = document.getElementById('local-video');
            if (localVideo) localVideo.srcObject = localMediaStream;
          } catch (e) {}
        }
      }
    });
  }

  // Anhang-Menü (ein Button für Event / Datei-Foto / Standort) & Lightbox
  const attachMenuBtn = document.getElementById('attach-menu-btn');
  const attachSheet = document.getElementById('attach-sheet');
  const fileInput = document.getElementById('file-input');
  const cancelFileBtn = document.getElementById('cancel-file-btn');
  const closeLightboxBtn = document.getElementById('close-lightbox-btn');
  const lightboxModal = document.getElementById('lightbox-modal');

  if (attachMenuBtn) {
    attachMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleAttachSheet();
    });
  }
  if (attachSheet) {
    attachSheet.addEventListener('click', (e) => e.stopPropagation());
  }
  const attachEventBtn = document.getElementById('attach-event-btn');
  if (attachEventBtn) attachEventBtn.addEventListener('click', () => { toggleAttachSheet(false); openEventModal(); });
  const attachFileOptionBtn = document.getElementById('attach-file-option-btn');
  if (attachFileOptionBtn) attachFileOptionBtn.addEventListener('click', () => { toggleAttachSheet(false); if (fileInput) fileInput.click(); });
  const attachLocationBtn = document.getElementById('attach-location-btn');
  if (attachLocationBtn) attachLocationBtn.addEventListener('click', () => { toggleAttachSheet(false); openLocationModal(); });

  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) {
        selectedFile = file;
        document.getElementById('file-preview-name').textContent = file.name;
        document.getElementById('file-preview-size').textContent = formatFileSize(file.size);
        document.getElementById('file-preview-bar').classList.remove('hidden');
      }
    });
  }

  if (cancelFileBtn) {
    cancelFileBtn.addEventListener('click', clearSelectedFile);
  }

  if (closeLightboxBtn && lightboxModal) {
    closeLightboxBtn.addEventListener('click', () => {
      lightboxModal.classList.add('hidden');
      updateForensicWatermarks();
    });
    lightboxModal.addEventListener('click', (e) => {
      if (e.target === lightboxModal) {
        lightboxModal.classList.add('hidden');
        updateForensicWatermarks();
      }
    });
  }

  // Event-Modal
  const closeEventBtn = document.getElementById('close-event-modal-btn');
  if (closeEventBtn) closeEventBtn.addEventListener('click', closeEventModal);
  const cancelEventBtn = document.getElementById('cancel-event-btn');
  if (cancelEventBtn) cancelEventBtn.addEventListener('click', closeEventModal);
  const sendEventBtn = document.getElementById('send-event-btn');
  if (sendEventBtn) sendEventBtn.addEventListener('click', handleSendEvent);
  const eventModal = document.getElementById('event-modal');
  if (eventModal) eventModal.addEventListener('click', (e) => { if (e.target === eventModal) closeEventModal(); });

  // Standort-Modal (OpenStreetMap)
  const closeLocationBtn = document.getElementById('close-location-modal-btn');
  if (closeLocationBtn) closeLocationBtn.addEventListener('click', closeLocationModal);
  const cancelLocationBtn = document.getElementById('cancel-location-btn');
  if (cancelLocationBtn) cancelLocationBtn.addEventListener('click', closeLocationModal);
  const locationSearchBtn = document.getElementById('location-search-btn');
  if (locationSearchBtn) locationSearchBtn.addEventListener('click', handleLocationSearch);
  const locationSearchInput = document.getElementById('location-search-input');
  if (locationSearchInput) locationSearchInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleLocationSearch(); } });
  const locationMyPosBtn = document.getElementById('location-my-position-btn');
  if (locationMyPosBtn) locationMyPosBtn.addEventListener('click', handleUseMyLocation);
  const sendLocationBtn = document.getElementById('send-location-btn');
  if (sendLocationBtn) sendLocationBtn.addEventListener('click', handleSendLocation);
  const locationModal = document.getElementById('location-modal');
  if (locationModal) locationModal.addEventListener('click', (e) => { if (e.target === locationModal) closeLocationModal(); });

  // Chat-Aufbewahrung (gilt für den gesamten Chat, wird in D1 gespeichert)
  document.getElementById('self-destruct-select').addEventListener('change', handleChatRetentionSelectChange);
  const deleteAllChatsBtn = document.getElementById('delete-all-chats-btn');
  if (deleteAllChatsBtn) deleteAllChatsBtn.addEventListener('click', handleDeleteAllChats);

  // Typing Indicator Input Trigger
  document.getElementById('message-input').addEventListener('input', handleTypingInput);

  // Burner IDs Modal
  document.getElementById('manage-burners-btn').addEventListener('click', () => {
    renderBurnerList();
    document.getElementById('burner-modal').classList.remove('hidden');
  });
  document.getElementById('close-burner-modal-btn').addEventListener('click', () => {
    document.getElementById('burner-modal').classList.add('hidden');
  });
  document.getElementById('generate-burner-btn').addEventListener('click', handleGenerateBurner);

  // QR Modals
  document.getElementById('show-qr-btn').addEventListener('click', () => {
    document.getElementById('qr-modal-title').textContent = "Haupt-ID QR-Code";
    document.getElementById('qr-modal-subtext').textContent = `Scanne diesen Code, um Nachrichten an Haupt-ID ${currentUser.main_number} zu senden.`;
    displayQrCode(currentUser.main_number);
    document.getElementById('qr-modal').classList.remove('hidden');
  });
  document.getElementById('close-qr-modal-btn').addEventListener('click', () => {
    document.getElementById('qr-modal').classList.add('hidden');
  });
  document.getElementById('copy-qr-number-btn').addEventListener('click', () => {
    const num = document.getElementById('copy-qr-number-btn').getAttribute('data-number') || currentUser.main_number;
    navigator.clipboard.writeText(num);
    showToast(`Nummer ${num} kopiert!`);
  });

  document.getElementById('scan-qr-btn').addEventListener('click', startQrScanner);
  document.getElementById('close-scanner-modal-btn').addEventListener('click', stopQrScanner);

  // Mobile Drawer Navigation
  document.getElementById('mobile-back-btn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.remove('mobile-hidden');
  });
}

// ==========================================================================
// ANHANG-MENÜ: EVENT, DATEI/FOTO & STANDORT (OPENSTREETMAP)
// ==========================================================================

function toggleAttachSheet(forceOpen) {
  const sheet = document.getElementById('attach-sheet');
  const btn = document.getElementById('attach-menu-btn');
  if (!sheet) return;
  const willOpen = forceOpen !== undefined ? !!forceOpen : sheet.classList.contains('hidden');
  sheet.classList.toggle('hidden', !willOpen);
  if (btn) btn.classList.toggle('active', willOpen);
}

function openEventModal() {
  const modal = document.getElementById('event-modal');
  if (!modal) return;
  document.getElementById('event-title-input').value = '';
  document.getElementById('event-date-input').value = '';
  document.getElementById('event-time-input').value = '';
  document.getElementById('event-location-input').value = '';
  document.getElementById('event-description-input').value = '';
  modal.classList.remove('hidden');
  setTimeout(() => { const el = document.getElementById('event-title-input'); if (el) el.focus(); }, 80);
}

function closeEventModal() {
  const modal = document.getElementById('event-modal');
  if (modal) modal.classList.add('hidden');
}

function formatEventDate(dateStr) {
  if (!dateStr) return '';
  const parts = String(dateStr).split('-').map(Number);
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return String(dateStr);
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  if (isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}

function buildEventCardHtml(ev) {
  const dateStr = formatEventDate(ev.date);
  const metaParts = [];
  if (dateStr && ev.time) metaParts.push(`${dateStr} · ${ev.time} Uhr`);
  else if (dateStr) metaParts.push(dateStr);
  else if (ev.time) metaParts.push(`${ev.time} Uhr`);
  if (ev.location) metaParts.push(ev.location);
  return `<div class="event-card"><div class="event-card-icon"><svg class="ui-icon"><use href="#i-calendar"></use></svg></div><div class="event-card-info"><span class="event-card-title">${escapeHtml(ev.title || 'Event')}</span>${metaParts.length ? `<span class="event-card-meta">${escapeHtml(metaParts.join(' · '))}</span>` : ''}${ev.description ? `<span class="event-card-desc">${escapeHtml(ev.description)}</span>` : ''}</div></div>`;
}

function buildEventSummaryText(ev) {
  const parts = [`📅 Event: ${ev.title || 'Event'}`];
  const dateStr = formatEventDate(ev.date);
  if (dateStr || ev.time) parts.push([dateStr, ev.time ? `${ev.time} Uhr` : ''].filter(Boolean).join(' '));
  if (ev.location) parts.push(`Ort: ${ev.location}`);
  if (ev.description) parts.push(ev.description);
  return parts.join('\n');
}

async function handleSendEvent() {
  const title = document.getElementById('event-title-input').value.trim();
  const date = document.getElementById('event-date-input').value;
  const time = document.getElementById('event-time-input').value;
  const location = document.getElementById('event-location-input').value.trim();
  const description = document.getElementById('event-description-input').value.trim();
  if (!title) {
    showToast('Bitte einen Event-Titel eingeben.', true);
    return;
  }
  if (!date && !time) {
    showToast('Bitte Datum oder Uhrzeit angeben.', true);
    return;
  }
  if (!activeContact && !activeGroup) {
    showToast('Bitte zuerst einen Chat auswählen.', true);
    return;
  }
  const payload = { type: 'event', title, date, time, location, description };
  if (activeGroup) {
    const ok = await handleSendGroupMessage(buildEventSummaryText(payload));
    if (ok !== false) closeEventModal();
    return;
  }
  const ok = await sendStructuredPayload(payload);
  if (ok) closeEventModal();
}

// --- OpenStreetMap Karten & Standort-Modal ---
let locationSelection = null;
let locationSearchResults = [];

function buildOsmEmbedUrl(lat, lon) {
  const dLat = 0.004;
  const dLon = 0.006;
  const bbox = `${(lon - dLon).toFixed(5)},${(lat - dLat).toFixed(5)},${(lon + dLon).toFixed(5)},${(lat + dLat).toFixed(5)}`;
  return `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${encodeURIComponent(`${lat.toFixed(5)},${lon.toFixed(5)}`)}`;
}

function buildOsmLink(lat, lon) {
  return `https://www.openstreetmap.org/?mlat=${lat.toFixed(5)}&mlon=${lon.toFixed(5)}#map=16/${lat.toFixed(5)}/${lon.toFixed(5)}`;
}

function buildMapPreviewHtml(lat, lon, title, address, href) {
  const link = href || buildOsmLink(lat, lon);
  return `<a class="msg-map-card" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer"><div class="msg-map-frame-wrap"><iframe src="${escapeHtml(buildOsmEmbedUrl(lat, lon))}" loading="lazy" tabindex="-1" aria-hidden="true"></iframe><span class="msg-map-overlay-link"></span><span class="msg-map-pin"><svg class="ui-icon" style="width:11px;height:11px;"><use href="#i-pin"></use></svg> OpenStreetMap</span></div><div class="msg-map-caption"><strong>${escapeHtml(title || 'Standort')}</strong>${address ? `<small>${escapeHtml(address)}</small>` : ''}</div></a>`;
}

function createMapPreviewElement(lat, lon, title, address, href) {
  const wrap = document.createElement('div');
  wrap.innerHTML = buildMapPreviewHtml(lat, lon, title, address, href);
  return wrap.firstElementChild;
}

function openLocationModal() {
  const modal = document.getElementById('location-modal');
  if (!modal) return;
  locationSelection = null;
  locationSearchResults = [];
  document.getElementById('location-search-input').value = '';
  document.getElementById('location-search-results').innerHTML = '';
  document.getElementById('location-search-results').classList.add('hidden');
  document.getElementById('location-preview').innerHTML = '';
  document.getElementById('location-preview').classList.add('hidden');
  document.getElementById('location-selected-label').textContent = '';
  document.getElementById('location-selected-label').classList.add('hidden');
  document.getElementById('send-location-btn').disabled = true;
  modal.classList.remove('hidden');
  setTimeout(() => { const el = document.getElementById('location-search-input'); if (el) el.focus(); }, 80);
}

function closeLocationModal() {
  const modal = document.getElementById('location-modal');
  if (modal) modal.classList.add('hidden');
}

function selectLocationForSending(loc) {
  const lat = Number(loc.lat);
  const lon = Number(loc.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const label = (loc.label || loc.name || loc.display_name || 'Standort').toString().trim();
  const address = (loc.address || loc.display_name || '').toString().trim();
  locationSelection = { lat, lon, label, address: address && address !== label ? address : '' };
  const preview = document.getElementById('location-preview');
  preview.innerHTML = `<iframe src="${escapeHtml(buildOsmEmbedUrl(lat, lon))}" loading="lazy" title="OpenStreetMap Vorschau"></iframe>`;
  preview.classList.remove('hidden');
  const labelEl = document.getElementById('location-selected-label');
  labelEl.innerHTML = `<strong>${escapeHtml(locationSelection.label)}</strong>${locationSelection.address ? `<br>${escapeHtml(locationSelection.address)}` : ''}`;
  labelEl.classList.remove('hidden');
  document.getElementById('send-location-btn').disabled = false;
}

async function handleLocationSearch() {
  const input = document.getElementById('location-search-input');
  const resultsEl = document.getElementById('location-search-results');
  const query = input.value.trim();
  if (query.length < 3) {
    showToast('Bitte eine Adresse mit mindestens 3 Zeichen eingeben.', true);
    return;
  }
  resultsEl.classList.remove('hidden');
  resultsEl.innerHTML = '<div class="wa-location-result">Suche Adresse auf OpenStreetMap…</div>';
  try {
    const res = await fetch(`/api/geo/search?q=${encodeURIComponent(query)}`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Adresssuche fehlgeschlagen.');
    locationSearchResults = Array.isArray(data.results) ? data.results : [];
    if (!locationSearchResults.length) {
      resultsEl.innerHTML = '<div class="wa-location-result">Keine Adresse gefunden. Versuche es mit Straße, Hausnummer und Stadt.</div>';
      return;
    }
    resultsEl.innerHTML = '';
    locationSearchResults.forEach((r) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'wa-location-result';
      btn.textContent = r.display_name || r.name || query;
      btn.addEventListener('click', () => {
        selectLocationForSending({ lat: r.lat, lon: r.lon, label: (r.name || r.display_name || query).split(',')[0].trim(), address: r.display_name || '' });
        resultsEl.querySelectorAll('.wa-location-result').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      });
      resultsEl.appendChild(btn);
    });
    const first = locationSearchResults[0];
    if (first) selectLocationForSending({ lat: first.lat, lon: first.lon, label: (first.name || first.display_name || query).split(',')[0].trim(), address: first.display_name || '' });
  } catch (err) {
    resultsEl.innerHTML = `<div class="wa-location-result">${escapeHtml(err.message || 'Suche fehlgeschlagen.')}</div>`;
  }
}

function handleUseMyLocation() {
  if (!navigator.geolocation) {
    showToast('Standortbestimmung wird von diesem Browser nicht unterstützt.', true);
    return;
  }
  const btn = document.getElementById('location-my-position-btn');
  if (btn) { btn.disabled = true; }
  showToast('Standort wird ermittelt…');
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const lat = pos.coords.latitude;
    const lon = pos.coords.longitude;
    let label = 'Mein Standort';
    let address = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    try {
      const res = await fetch(`/api/geo/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
      });
      if (res.ok) {
        const data = await res.json();
        if (data) {
          label = data.name || 'Mein Standort';
          address = data.display_name || address;
        }
      }
    } catch (e) {}
    selectLocationForSending({ lat, lon, label, address });
    document.getElementById('location-search-results').classList.add('hidden');
    if (btn) btn.disabled = false;
  }, (err) => {
    if (btn) btn.disabled = false;
    const msg = (err && err.code === 1) ? 'Standortzugriff wurde verweigert.' : 'Standort konnte nicht ermittelt werden.';
    showToast(msg, true);
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}

async function handleSendLocation() {
  if (!activeContact && !activeGroup) {
    showToast('Bitte zuerst einen Chat auswählen.', true);
    return;
  }
  if (!locationSelection) {
    const query = document.getElementById('location-search-input').value.trim();
    if (query.length >= 3) {
      await handleLocationSearch();
    }
  }
  if (!locationSelection) {
    showToast('Bitte zuerst eine Adresse suchen oder deinen Standort verwenden.', true);
    return;
  }
  const payload = {
    type: 'location',
    lat: locationSelection.lat,
    lon: locationSelection.lon,
    label: locationSelection.label,
    address: locationSelection.address
  };
  if (activeGroup) {
    const text = `📍 Standort: ${payload.label}${payload.address ? ' – ' + payload.address : ''}\n${buildOsmLink(payload.lat, payload.lon)}`;
    const ok = await handleSendGroupMessage(text);
    if (ok !== false) closeLocationModal();
    return;
  }
  const ok = await sendStructuredPayload(payload);
  if (ok) closeLocationModal();
}

// --- Verschlüsseltes Senden strukturierter Nachrichten ---
async function ensureActivePeerSharedKey() {
  if (!activeContact) throw new Error('Kein Kontakt ausgewählt.');
  if (!activeContact.sharedKey) {
    if (activeContact.pubKeyB64) {
      const peerKey = await importPublicKey(activeContact.pubKeyB64);
      activeContact.sharedKey = await deriveSharedAesKey(localKeyPair.privateKey, peerKey, activeContact.pubKeyB64, activeContact.cryptoCaps);
    } else {
      throw new Error('Kein Schlüssel für diesen Kontakt vorhanden. Bitte Kontakt erneut hinzufügen.');
    }
  }
  return activeContact.sharedKey;
}

async function sendStructuredPayload(payloadObj) {
  if (!activeContact || activeContact.isSupport) {
    showToast('Bitte zuerst einen Chat auswählen.', true);
    return false;
  }
  try {
    const sharedKey = await ensureActivePeerSharedKey();
    const senderNumber = (document.getElementById('send-as-select') && document.getElementById('send-as-select').value) || (currentUser ? currentUser.main_number : '00000000');
    const recipientNumber = activeContact.number;
    const payloadText = JSON.stringify(payloadObj);
    const encryptedPayloadStr = await encryptPayload(payloadText, sharedKey);
    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
      },
      body: JSON.stringify({
        sender_id: currentUser ? currentUser.id : null,
        sender_number: senderNumber,
        recipient_number: recipientNumber,
        encrypted_payload: encryptedPayloadStr
      })
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let errJson = {};
      if (errText) { try { errJson = JSON.parse(errText); } catch (e) {} }
      throw new Error(errJson.error || errJson.message || `Fehler beim Senden (${res.status}).`);
    }
    const savedMsg = await res.json();
    registerOwnSavedMessage(savedMsg, payloadText, recipientNumber, senderNumber);
    playSoundFeedback('send');
    return true;
  } catch (err) {
    showToast(err.message, true);
    return false;
  }
}

// ==========================================================================
// URL-VORSCHAU, OPENSTREETMAP-ADRESSVORSCHAU & LINK-ERKENNUNG
// ==========================================================================

const linkPreviewCache = new Map();
const addressGeocodeCache = new Map();

function escapeHtmlWithLinks(text) {
  const raw = String(text || '');
  const re = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(raw))) {
    let url = m[0];
    let trailing = '';
    while (/[.,;:!?)]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    out += escapeHtml(raw.slice(last, m.index));
    const href = url.startsWith('www.') ? `https://${url}` : url;
    out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>${escapeHtml(trailing)}`;
    last = m.index + m[0].length;
  }
  out += escapeHtml(raw.slice(last));
  return out;
}

function extractUrls(text) {
  const raw = String(text || '');
  const re = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
  const urls = [];
  let m;
  while ((m = re.exec(raw))) {
    let url = m[0];
    while (/[.,;:!?)]$/.test(url)) url = url.slice(0, -1);
    if (url) urls.push(url.startsWith('www.') ? `https://${url}` : url);
  }
  return [...new Set(urls)];
}

function parseMapCoordsFromUrl(urlStr) {
  try {
    const full = /^https?:\/\//i.test(urlStr) ? urlStr : `https://${urlStr}`;
    const u = new URL(full);
    const host = u.hostname.toLowerCase();
    const isMapHost = /(^|\.)openstreetmap\.org$|(^|\.)osm\.org$|(^|\.)google\.[a-z.]+$|(^|\.)maps\.apple\.com$|(^|\.)bing\.com$/i.test(host) || /(^|\.)maps\.google\./i.test(host);
    if (!isMapHost) return null;
    if (/google/i.test(host) && !/\/maps/i.test(u.pathname) && !/(maps\.google\.)/i.test(host) && !u.search) return null;
    let lat = null;
    let lon = null;
    const decodedHref = decodeURIComponent(u.href);
    let m = (u.hash || '').match(/map=\d+(?:\.\d+)?\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/);
    if (m) { lat = parseFloat(m[1]); lon = parseFloat(m[2]); }
    if (lat === null || lon === null) {
      const mLat = u.search.match(/[?&](?:mlat|lat|latitude)=(-?\d+(?:\.\d+)?)/);
      const mLon = u.search.match(/[?&](?:mlon|lon|longitude)=(-?\d+(?:\.\d+)?)/);
      if (mLat && mLon) { lat = parseFloat(mLat[1]); lon = parseFloat(mLon[1]); }
    }
    if (lat === null || lon === null) {
      m = decodedHref.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
      if (m) { lat = parseFloat(m[1]); lon = parseFloat(m[2]); }
    }
    if (lat === null || lon === null) {
      m = decodedHref.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
      if (m) { lat = parseFloat(m[1]); lon = parseFloat(m[2]); }
    }
    if (lat === null || lon === null) {
      m = decodeURIComponent(u.search).match(/[?&](?:q|query|ll|sll|center)=(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
      if (m) { lat = parseFloat(m[1]); lon = parseFloat(m[2]); }
    }
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return { lat, lon };
    }
  } catch (e) {}
  return null;
}

function detectAddressQuery(text) {
  const clean = String(text || '').trim();
  if (!clean || clean.length < 6 || clean.length > 200) return null;
  if (/https?:\/\/|www\./i.test(clean) || clean.includes('\n')) return null;
  const coord = clean.match(/^(-?\d{1,2}\.\d{3,})\s*[,;]\s*(-?\d{1,3}\.\d{3,})$/);
  if (coord) {
    const lat = parseFloat(coord[1]);
    const lon = parseFloat(coord[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { query: clean, coords: { lat, lon } };
    return null;
  }
  const plzRe = /\b\d{5}\s+[A-ZÄÖÜ][\p{L}\-]+/u;
  const streetMatch = clean.match(/\b[A-ZÄÖÜ][\p{L}.\-]*(?:stra(?:ß|ss)e|str\.|weg|allee|platz|gasse|ring|damm|ufer|steig)\s+\d+[a-zA-Z]?(?:\s*,\s*\d{5}\s+[A-ZÄÖÜ][\p{L}\-]+)?/iu);
  const plzMatch = clean.match(plzRe);
  const hasStreet = !!streetMatch;
  const hasPlz = !!plzMatch;
  const words = clean.split(/\s+/).length;
  // Ort nach dem Straßenteil, z. B. "Alexanderplatz 1, Berlin" (nur kurze, großgeschriebene Ortsangabe).
  let locality = '';
  if (streetMatch) {
    const afterStreet = clean.slice(streetMatch.index + streetMatch[0].length);
    const locMatch = afterStreet.match(/^\s*,\s*([A-ZÄÖÜ][\p{L}.\-]+(?:\s+[A-ZÄÖÜ][\p{L}.\-]+){0,3})(?=\s*(?:,|$))/u);
    if (locMatch) locality = locMatch[1].trim();
  }
  // Einfache Ortsangabe mit Komma, z. B. "Eiffelturm, Paris".
  const commaPlaceRe = /^[A-ZÄÖÜ][\p{L}.\-]+(?:\s+[A-ZÄÖÜ][\p{L}.\-]+){0,3}(?:,\s*[A-ZÄÖÜ][\p{L}.\-]+(?:\s+[A-ZÄÖÜ][\p{L}.\-]+){0,3})+$/u;
  const looksLikeAddress = (hasStreet && (hasPlz || locality !== '' || words <= 5)) || (hasPlz && words <= 12);
  const looksLikePlace = !hasStreet && !hasPlz && commaPlaceRe.test(clean);
  if (!looksLikeAddress && !looksLikePlace) return null;
  let query = clean;
  if (streetMatch) {
    query = streetMatch[0].trim();
    if (!/\d{5}/.test(query)) {
      if (plzMatch && !query.includes(plzMatch[0])) {
        query = `${query}, ${plzMatch[0].trim()}`;
      } else if (locality) {
        query = `${query}, ${locality}`;
      }
    }
  } else if (plzMatch) {
    query = plzMatch[0].trim();
  }
  return { query: query.replace(/\s+/g, ' ').slice(0, 180) };
}

async function fetchLinkPreview(rawUrl) {
  if (linkPreviewCache.has(rawUrl)) return linkPreviewCache.get(rawUrl);
  try {
    const res = await fetch(`/api/link-preview?url=${encodeURIComponent(rawUrl)}`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
    });
    if (!res.ok) throw new Error('preview failed');
    const data = await res.json();
    linkPreviewCache.set(rawUrl, data);
    return data;
  } catch (e) {
    linkPreviewCache.set(rawUrl, null);
    return null;
  }
}

async function geocodePreview(query) {
  if (addressGeocodeCache.has(query)) return addressGeocodeCache.get(query);
  try {
    const res = await fetch(`/api/geo/search?q=${encodeURIComponent(query)}`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
    });
    if (!res.ok) throw new Error('geo failed');
    const data = await res.json();
    const first = Array.isArray(data.results) && data.results.length ? data.results[0] : null;
    addressGeocodeCache.set(query, first);
    return first;
  } catch (e) {
    addressGeocodeCache.set(query, null);
    return null;
  }
}

function placeBubbleCard(bubble, cardEl) {
  if (!bubble || !cardEl) return;
  const meta = bubble.querySelector('.msg-meta');
  if (meta && meta.parentNode === bubble) bubble.insertBefore(cardEl, meta);
  else bubble.appendChild(cardEl);
}

function createLinkPreviewCardElement(preview, fallbackUrl) {
  const a = document.createElement('a');
  a.className = 'msg-preview-card';
  const finalUrl = preview.final_url || preview.url || fallbackUrl;
  a.href = /^https?:\/\//i.test(finalUrl) ? finalUrl : fallbackUrl;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  let html = '';
  if (preview.image && /^https?:\/\//i.test(preview.image)) {
    html += `<img class="msg-preview-thumb" src="${escapeHtml(preview.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
  }
  html += '<div class="msg-preview-body">';
  if (preview.site_name) html += `<span class="msg-preview-site">${escapeHtml(preview.site_name)}</span>`;
  html += `<span class="msg-preview-title">${escapeHtml(preview.title || preview.site_name || fallbackUrl)}</span>`;
  if (preview.description) html += `<span class="msg-preview-desc">${escapeHtml(preview.description)}</span>`;
  html += '</div>';
  a.innerHTML = html;
  return a;
}

async function enhanceLinkPreview(bubble, url) {
  const placeholder = document.createElement('div');
  placeholder.className = 'msg-preview-card';
  placeholder.innerHTML = '<div class="msg-preview-body"><span class="msg-preview-site">Linkvorschau</span><span class="msg-preview-title">Vorschau wird geladen…</span></div>';
  placeBubbleCard(bubble, placeholder);
  const preview = await fetchLinkPreview(url);
  if (!preview) {
    placeholder.remove();
    return;
  }
  const card = createLinkPreviewCardElement(preview, url);
  if (placeholder.parentNode) placeholder.replaceWith(card);
}

async function enhanceAddressPreview(bubble, info) {
  if (info.coords) {
    const { lat, lon } = info.coords;
    placeBubbleCard(bubble, createMapPreviewElement(lat, lon, `${lat.toFixed(5)}, ${lon.toFixed(5)}`, 'Koordinaten', buildOsmLink(lat, lon)));
    return;
  }
  const result = await geocodePreview(info.query);
  if (!result) return;
  const title = (result.name || result.display_name || info.query).split(',')[0].trim() || 'Standort';
  placeBubbleCard(bubble, createMapPreviewElement(result.lat, result.lon, title, result.display_name || '', buildOsmLink(result.lat, result.lon)));
}

function enhancePlainTextMessage(bubble, text, msgObj) {
  if (!bubble || !text) return;
  if (msgObj && (msgObj.decryptError || msgObj.viewOnce)) return;
  const urls = extractUrls(text);
  if (urls.length) {
    const firstUrl = urls[0];
    const coords = parseMapCoordsFromUrl(firstUrl);
    if (coords) {
      placeBubbleCard(bubble, createMapPreviewElement(coords.lat, coords.lon, `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`, '', firstUrl));
    } else {
      enhanceLinkPreview(bubble, firstUrl);
    }
    return;
  }
  const addr = detectAddressQuery(text);
  if (addr) enhanceAddressPreview(bubble, addr);
}

// ==========================================================================
// KONTAKTKARTE, VERLAUF, MEDIEN-GALERIE & VERBINDUNG PRÜFEN
// ==========================================================================

let contactCardItems = [];
let contactCardActiveTab = 'all';
let contactCardBlobUrls = [];
let contactCardHistoryHasMore = false;
let contactCardHistoryBefore = null;
let contactCardHistoryLoading = false;
let contactCardMediaExpanded = false;
let securityModalContact = null;

function revokeContactCardBlobs() {
  contactCardBlobUrls.forEach(url => { try { URL.revokeObjectURL(url); } catch (e) {} });
  contactCardBlobUrls = [];
}

function updateHeaderSecurityIndicator() {
  const sub = document.getElementById('active-contact-subtext');
  const badge = document.getElementById('verified-badge');
  if (!sub) return;
  sub.textContent = 'Ende-zu-Ende verschlüsselt';
  if (!badge) return;
  if (!activeContact || activeContact.isSupport) {
    badge.classList.add('hidden');
    return;
  }
  const st = getContactSecurityState(activeContact);
  if (st.state === 'verified') {
    badge.classList.remove('hidden');
    badge.classList.remove('changed');
    badge.innerHTML = '<svg class="ui-icon"><use href="#i-check"></use></svg> Verifiziert';
    badge.title = 'Sicherheitsnummer verifiziert';
  } else if (st.state === 'changed') {
    badge.classList.remove('hidden');
    badge.classList.add('changed');
    badge.textContent = 'Schlüssel geändert';
    badge.title = 'Die Sicherheitsnummer hat sich geändert – bitte erneut prüfen.';
  } else {
    badge.classList.add('hidden');
  }
}

function renderContactCardHeader() {
  const contact = activeContact;
  if (!contact) return;
  const isSupport = !!(contact.isSupport || contact.number === '11111111' || contact.number === '00000000');
  const displayName = isSupport ? 'Offizieller Support' : getContactDisplayName(contact);
  const avatarEl = document.getElementById('contact-card-avatar');
  renderAvatarInto(avatarEl, displayName, isSupport ? null : contact.avatar_url, isSupport ? '<svg class="ui-icon" style="width:40px;height:40px;"><use href="#i-ticket"></use></svg>' : '');
  document.getElementById('contact-card-name').textContent = displayName;
  let numberLine = `ID: ${contact.number}`;
  if (contact.username) numberLine += ` · @${contact.username}`;
  document.getElementById('contact-card-number').textContent = numberLine;
  const bioEl = document.getElementById('contact-card-bio');
  const bio = isSupport ? '' : String(contact.bio || '').trim();
  bioEl.textContent = bio || (isSupport ? 'Offizieller Support-Kontakt' : 'Keine Bio vorhanden');
  bioEl.classList.toggle('empty', !bio);

  const verifiedRow = document.getElementById('contact-card-verified');
  const st = getContactSecurityState(contact);
  if (st.state === 'verified') {
    verifiedRow.innerHTML = '<span class="contact-verified-pill"><svg class="ui-icon"><use href="#i-check"></use></svg> Verifiziert</span>';
  } else if (st.state === 'changed') {
    verifiedRow.innerHTML = '<span class="contact-verified-pill warn">Sicherheitsnummer geändert</span>';
  } else if (st.state === 'unverified') {
    verifiedRow.innerHTML = '<span class="contact-verified-pill unverified">Nicht verifiziert</span>';
  } else {
    verifiedRow.innerHTML = '';
  }

  const securityEl = document.getElementById('contact-card-security');
  let statusHtml = 'Für den Support ist keine Sicherheitsprüfung verfügbar.';
  if (st.state === 'verified') statusHtml = 'Du hast diese Verbindung als sicher verifiziert.';
  else if (st.state === 'changed') statusHtml = '<strong>Sicherheitsnummer hat sich geändert.</strong> Der Schlüssel deines Gegenübers ist nicht mehr derselbe wie bei der Verifizierung. Prüfe die Verbindung erneut.';
  else if (st.state === 'unverified') statusHtml = 'Prüfe die Sicherheitsnummer, um sicherzugehen, dass du wirklich mit der richtigen Person schreibst.';
  securityEl.innerHTML = `<strong>Ende-zu-Ende verschlüsselt</strong><br>${statusHtml}`;

  ['contact-card-verify-btn', 'contact-card-call-btn', 'contact-card-delete-btn'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.classList.toggle('hidden', isSupport);
  });
}

async function refreshActiveContactProfile(contact) {
  if (!contact || contact.isSupport) return;
  try {
    const res = await fetch(`/api/profiles/resolve?number=${encodeURIComponent(contact.number)}`);
    if (!res.ok) return;
    const data = await res.json();
    contact.username = data.username || contact.username;
    contact.display_name = data.display_name || null;
    contact.avatar_url = data.avatar_url || null;
    contact.bio = data.bio || '';
    const nextCaps = data.crypto_caps || '';
    contact.cryptoCaps = nextCaps;
    if (data.public_key && data.public_key !== contact.pubKeyB64) {
      contact.pubKeyB64 = data.public_key;
      try {
        const peerKey = await importPublicKey(data.public_key);
        contact.sharedKey = await deriveSharedAesKey(localKeyPair.privateKey, peerKey, contact.pubKeyB64, nextCaps);
      } catch (e) {}
    } else if (contact.sharedKey && contact.pubKeyB64) {
      rememberSharedKeyPeer(contact.sharedKey, contact.pubKeyB64, nextCaps);
    }
    if (activeContact === contact) {
      const isSupportChat = !!(contact.isSupport || contact.number === '11111111' || contact.number === '00000000');
      const customName = contact.nickname || contact.display_name || contact.username;
      const displayName = isSupportChat ? 'Offizieller Support (11111111)' : (customName ? `${customName} (${contact.number})` : `Chat ID: ${contact.number}`);
      const nameEl = document.getElementById('active-contact-name');
      if (nameEl) {
        const supportBadge = isSupportChat ? '<span class="badge-supporter">Support</span>' : '';
        nameEl.innerHTML = `<span class="contact-name-text">${escapeHtml(displayName)}</span> ${supportBadge} ${getFounderBadgeHtml(contact.username || contact.nickname || '')}`;
      }
      renderAvatarInto(document.getElementById('active-avatar'), contact.nickname || contact.display_name || contact.username || contact.number, isSupportChat ? null : contact.avatar_url, isSupportChat ? '<svg class="ui-icon"><use href="#i-shield"></use></svg>' : '');
      updateHeaderSecurityIndicator();
    }
  } catch (e) {}
}

async function openContactCard() {
  if (activeGroup || !activeContact) {
    showToast(activeGroup ? 'Kontaktinfo ist in Gruppenchats nicht verfügbar.' : 'Bitte wähle zuerst einen Chat aus.', true);
    return;
  }
  const contact = activeContact;
  const modal = document.getElementById('contact-card-modal');
  if (!modal) return;
  contactCardItems = [];
  contactCardActiveTab = 'all';
  contactCardHistoryHasMore = false;
  contactCardHistoryBefore = null;
  contactCardMediaExpanded = false;
  document.querySelectorAll('.contact-tab-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.contactTab === 'all'));
  renderContactCardHeader();
  document.getElementById('contact-card-content').innerHTML = '<div class="contact-empty">Lade Verlauf…</div>';
  modal.classList.remove('hidden');
  const chatOptions = document.getElementById('chat-options-menu');
  if (chatOptions) chatOptions.classList.add('hidden');
  await refreshActiveContactProfile(contact);
  if (activeContact !== contact) return;
  renderContactCardHeader();
  renderContacts();
  updateHeaderSecurityIndicator();
  await loadContactCardHistory(contact);
}

function closeContactCard() {
  const modal = document.getElementById('contact-card-modal');
  if (modal) modal.classList.add('hidden');
  revokeContactCardBlobs();
  contactCardItems = [];
  contactCardHistoryHasMore = false;
  contactCardHistoryBefore = null;
  contactCardHistoryLoading = false;
}

// Lädt bis zu maxPages Seiten à 100 Nachrichten und wandelt sie in Einträge um.
async function fetchContactHistoryBatch(contact, startBefore, maxPages = 12) {
  const records = [];
  let before = startBefore || null;
  let hasMore = false;
  for (let page = 0; page < maxPages; page++) {
    let url = `/api/conversations/${encodeURIComponent(contact.number)}/messages?limit=100`;
    if (before) url += `&before=${encodeURIComponent(before)}`;
    const res = await fetch(url, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
    if (!res.ok) throw new Error('Verlauf konnte nicht geladen werden.');
    const data = await res.json();
    const pageRecords = Array.isArray(data.messages) ? data.messages : [];
    records.push(...pageRecords);
    if (!data.has_more || !data.next_before) {
      hasMore = false;
      before = null;
      break;
    }
    before = data.next_before;
    hasMore = true;
  }
  const items = [];
  for (const record of records) {
    if (!record || !record.id) continue;
    const msgObj = await recordToMsgObj(record, contact);
    const item = classifyContactHistoryItem(msgObj);
    if (item) items.push(item);
  }
  return { items, nextBefore: hasMore ? before : null, hasMore: hasMore && !!before };
}

async function loadContactCardHistory(contact) {
  const content = document.getElementById('contact-card-content');
  contactCardHistoryLoading = true;
  contactCardHistoryHasMore = false;
  contactCardHistoryBefore = null;
  try {
    const batch = await fetchContactHistoryBatch(contact, null, 12);
    if (activeContact !== contact) return;
    contactCardItems = batch.items;
    contactCardHistoryHasMore = batch.hasMore;
    contactCardHistoryBefore = batch.nextBefore;
    renderContactCardTab(contactCardActiveTab);
  } catch (err) {
    if (activeContact !== contact) return;
    content.innerHTML = `<div class="contact-empty">${escapeHtml(err.message || 'Verlauf konnte nicht geladen werden.')}</div>`;
  } finally {
    contactCardHistoryLoading = false;
  }
}

async function loadMoreContactCardHistory() {
  const contact = activeContact;
  if (!contact || contactCardHistoryLoading || !contactCardHistoryHasMore || !contactCardHistoryBefore) return;
  contactCardHistoryLoading = true;
  const btn = document.getElementById('contact-card-load-more-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Lade ältere Nachrichten…'; }
  try {
    const batch = await fetchContactHistoryBatch(contact, contactCardHistoryBefore, 12);
    if (activeContact !== contact) return;
    contactCardItems = [...contactCardItems, ...batch.items];
    contactCardHistoryHasMore = batch.hasMore;
    contactCardHistoryBefore = batch.nextBefore;
    renderContactCardTab(contactCardActiveTab);
  } catch (err) {
    showToast(err.message || 'Verlauf konnte nicht geladen werden.', true);
    if (btn) { btn.disabled = false; btn.textContent = 'Ältere Nachrichten laden'; }
  } finally {
    contactCardHistoryLoading = false;
  }
}

function appendContactCardLoadMore(content) {
  if (!contactCardHistoryHasMore) return;
  const wrap = document.createElement('div');
  wrap.className = 'contact-load-more-wrap';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'contact-card-load-more-btn';
  btn.className = 'btn secondary-btn contact-load-more-btn';
  btn.textContent = 'Ältere Nachrichten laden';
  btn.addEventListener('click', loadMoreContactCardHistory);
  wrap.appendChild(btn);
  content.appendChild(wrap);
}

function classifyContactHistoryItem(msgObj) {
  if (!msgObj) return null;
  const base = { msgObj, timestamp: msgObj.timestamp || 0, own: msgObj.type === 'own' };
  if (msgObj.decryptError) return { ...base, kind: 'text', text: 'Nachricht konnte nicht entschlüsselt werden.', decryptError: true };
  const raw = typeof msgObj.text === 'string' ? msgObj.text : '';
  let parsed = null;
  if (raw.trim().startsWith('{') && raw.trim().endsWith('}')) {
    try { parsed = JSON.parse(raw); } catch (e) {}
  }
  if (parsed && typeof parsed === 'object') {
    if (parsed.type === 'call-signal' || parsed.type === 'group_chat' || parsed.type === 'dummy_traffic') return null;
    if (parsed.type === 'file' && parsed.file_url) {
      const mime = parsed.mime_type || '';
      const isImage = mime.startsWith('image/');
      const isVideo = mime.startsWith('video/');
      return { ...base, kind: (isImage || isVideo) ? 'media' : 'file', file: parsed, text: parsed.caption || '', isImage, isVideo };
    }
    if (parsed.type === 'voice' && parsed.file_url) {
      return { ...base, kind: 'file', file: { ...parsed, file_name: 'Sprachnachricht', mime_type: parsed.mime_type || 'audio/webm', file_size: 0 }, isVoice: true, text: '' };
    }
    if (parsed.type === 'location' && Number.isFinite(Number(parsed.lat)) && Number.isFinite(Number(parsed.lon))) {
      return { ...base, kind: 'place', location: { ...parsed, lat: Number(parsed.lat), lon: Number(parsed.lon) }, text: parsed.label || parsed.address || 'Standort' };
    }
    if (parsed.type === 'event') {
      return { ...base, kind: 'place', event: parsed, text: parsed.title || 'Event' };
    }
    if (parsed.type === 'call_event') {
      const isVideo = parsed.call_type === 'video';
      const dur = parsed.duration ? ` · ${Math.floor(parsed.duration / 60)}:${String(parsed.duration % 60).padStart(2, '0')}` : '';
      return { ...base, kind: 'text', text: `${parsed.event === 'missed' ? 'Verpasster ' : ''}${isVideo ? 'Videoanruf' : 'Sprachanruf'}${dur}` };
    }
    const textVal = parsed.text || parsed.message || '';
    const urls = extractUrls(textVal);
    return { ...base, kind: urls.length ? 'link' : 'text', text: textVal || 'Nachricht', urls };
  }
  const urls = extractUrls(raw);
  return { ...base, kind: urls.length ? 'link' : 'text', text: raw, urls };
}

function formatContactTimestamp(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function contactCardEmptyText(tab) {
  if (tab === 'media') return 'Noch keine Bilder oder Videos in diesem Chat.';
  if (tab === 'files') return 'Noch keine Dateien oder Sprachnachrichten in diesem Chat.';
  if (tab === 'links') return 'Noch keine Links in diesem Chat.';
  if (tab === 'places') return 'Noch keine Standorte oder Events in diesem Chat.';
  return 'Noch keine Nachrichten in diesem Chat.';
}

function renderContactCardTab(tab) {
  contactCardActiveTab = tab || 'all';
  document.querySelectorAll('.contact-tab-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.contactTab === contactCardActiveTab));
  const content = document.getElementById('contact-card-content');
  if (!content || !activeContact) return;
  revokeContactCardBlobs();
  const all = [...contactCardItems].sort((a, b) => b.timestamp - a.timestamp);
  const filtered = contactCardActiveTab === 'all' ? all : all.filter(it => {
    if (contactCardActiveTab === 'media') return it.kind === 'media';
    if (contactCardActiveTab === 'files') return it.kind === 'file';
    if (contactCardActiveTab === 'links') return it.kind === 'link' || (it.urls && it.urls.length);
    if (contactCardActiveTab === 'places') return it.kind === 'place';
    return true;
  });
  if (!filtered.length) {
    content.innerHTML = `<div class="contact-empty">${contactCardEmptyText(contactCardActiveTab)}</div>`;
    appendContactCardLoadMore(content);
    return;
  }
  if (contactCardActiveTab === 'media') renderContactMediaGrid(content, filtered, activeContact);
  else if (contactCardActiveTab === 'files') renderContactFilesList(content, filtered, activeContact);
  else if (contactCardActiveTab === 'links') renderContactLinksList(content, filtered, activeContact);
  else if (contactCardActiveTab === 'places') renderContactPlacesList(content, filtered);
  else renderContactAllHistory(content, filtered, activeContact);
  appendContactCardLoadMore(content);
}

function renderContactAllHistory(content, items, contact) {
  content.innerHTML = '';
  const peerName = getContactDisplayName(contact);
  items.forEach(item => {
    const div = document.createElement('div');
    div.className = `contact-history-item${item.own ? ' own' : ''}`;
    let label = item.text || '';
    if (item.kind === 'media') label = item.isVideo ? '🎬 Video' : '📷 Foto';
    else if (item.kind === 'file') label = item.isVoice ? '🎤 Sprachnachricht' : `📎 Datei: ${item.file.file_name || 'Datei'}`;
    else if (item.kind === 'place' && item.location) label = `📍 Standort: ${item.location.label || item.location.address || ''}`;
    else if (item.kind === 'place' && item.event) label = `📅 Event: ${item.event.title || ''}`;
    if (item.kind === 'media' && item.text) label += ` – ${item.text}`;
    else if (item.kind === 'file' && item.text) label += ` – ${item.text}`;
    div.innerHTML = `<div class="contact-history-meta"><span>${item.own ? 'Du' : escapeHtml(peerName)}</span><span>${escapeHtml(formatContactTimestamp(item.timestamp))}</span></div><div>${escapeHtml(label)}</div>`;
    content.appendChild(div);
  });
}

function renderContactMediaGrid(content, items, contact) {
  content.innerHTML = '';
  const grid = document.createElement('div');
  grid.className = 'contact-media-grid';
  content.appendChild(grid);
  const visibleItems = contactCardMediaExpanded ? items : items.slice(0, 36);
  visibleItems.forEach(item => {
    const tile = document.createElement('div');
    tile.className = 'contact-media-tile';
    tile.innerHTML = `<svg class="ui-icon" style="width:22px;height:22px;"><use href="#i-${item.isVideo ? 'video' : 'image'}"></use></svg>`;
    grid.appendChild(tile);
    if (!contact || !contact.sharedKey) return;
    fetchAndDecryptFileBlob(item.file.file_url, contact.sharedKey, item.file.mime_type || 'application/octet-stream')
      .then(objectUrl => {
        contactCardBlobUrls.push(objectUrl);
        if (!tile.isConnected && !grid.isConnected) return;
        if (item.isVideo) {
          tile.innerHTML = '';
          const v = document.createElement('video');
          v.src = objectUrl;
          v.controls = true;
          v.playsInline = true;
          v.preload = 'metadata';
          tile.appendChild(v);
          tile.classList.add('is-video');
        } else {
          tile.innerHTML = '';
          const img = document.createElement('img');
          img.src = objectUrl;
          img.alt = item.file.file_name || 'Foto';
          img.loading = 'lazy';
          img.addEventListener('click', () => openLightbox(objectUrl, item.file.file_name || 'Foto'));
          tile.appendChild(img);
          const badge = document.createElement('span');
          badge.className = 'tile-badge';
          badge.textContent = formatContactTimestamp(item.timestamp).slice(0, 8);
          tile.appendChild(badge);
        }
      })
      .catch(() => {
        tile.innerHTML = '<span style="font-size:10px;padding:4px;text-align:center;">Vorschau nicht verfügbar</span>';
      });
  });
  if (!contactCardMediaExpanded && items.length > 36) {
    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'btn secondary-btn contact-load-more-btn';
    moreBtn.textContent = `Alle ${items.length} Medien anzeigen`;
    moreBtn.addEventListener('click', () => {
      contactCardMediaExpanded = true;
      renderContactCardTab('media');
    });
    content.appendChild(moreBtn);
  }
}

function renderContactFilesList(content, items, contact) {
  content.innerHTML = '';
  items.forEach(item => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'contact-list-item clickable';
    const sizeLabel = item.file.file_size ? ` · ${formatFileSize(item.file.file_size)}` : '';
    btn.innerHTML = `<span class="contact-list-icon"><svg class="ui-icon" style="width:16px;height:16px;"><use href="#i-${item.isVoice ? 'mic' : 'file'}"></use></svg></span><span class="contact-list-body"><strong>${escapeHtml(item.file.file_name || (item.isVoice ? 'Sprachnachricht' : 'Datei'))}</strong><small>${escapeHtml((item.own ? 'Du' : getContactDisplayName(contact)) + ' · ' + formatContactTimestamp(item.timestamp) + sizeLabel)}</small></span>`;
    btn.addEventListener('click', async () => {
      if (!contact || !contact.sharedKey) return;
      try {
        showToast('Datei wird entschlüsselt…');
        const objectUrl = await fetchAndDecryptFileBlob(item.file.file_url, contact.sharedKey, item.file.mime_type || 'application/octet-stream');
        if (item.isVoice) {
          const audio = new Audio(objectUrl);
          audio.play();
          setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
        } else {
          const a = document.createElement('a');
          a.href = objectUrl;
          a.download = item.file.file_name || 'datei';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
        }
      } catch (e) {
        showToast('Datei konnte nicht geöffnet werden.', true);
      }
    });
    content.appendChild(btn);
  });
}

function renderContactLinksList(content, items, contact) {
  content.innerHTML = '';
  const linkEntries = [];
  items.forEach(item => {
    const urls = (item.urls && item.urls.length) ? item.urls : extractUrls(item.text || '');
    urls.forEach(u => linkEntries.push({ url: u, timestamp: item.timestamp, own: item.own, text: item.text || '' }));
  });
  if (!linkEntries.length) {
    content.innerHTML = `<div class="contact-empty">${contactCardEmptyText('links')}</div>`;
    return;
  }
  linkEntries.forEach((entry, index) => {
    const div = document.createElement('div');
    div.className = 'contact-list-item';
    const host = (() => { try { return new URL(entry.url).hostname.replace(/^www\./, ''); } catch (e) { return 'Link'; } })();
    div.innerHTML = `<span class="contact-list-icon"><svg class="ui-icon" style="width:16px;height:16px;"><use href="#i-link"></use></svg></span><span class="contact-list-body"><strong class="link-preview-title">${escapeHtml(host)}</strong><a href="${escapeHtml(entry.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(entry.url)}</a><small>${escapeHtml((entry.own ? 'Du' : getContactDisplayName(contact)) + ' · ' + formatContactTimestamp(entry.timestamp))}</small></span>`;
    content.appendChild(div);
    // Nur für die ersten Einträge Titel nachladen, um viele Anfragen zu vermeiden.
    if (index < 20) {
      fetchLinkPreview(entry.url).then(preview => {
        const titleEl = div.querySelector('.link-preview-title');
        if (titleEl && preview && preview.title) titleEl.textContent = preview.title;
      });
    }
  });
}

function renderContactPlacesList(content, items) {
  content.innerHTML = '';
  const places = items.filter(it => it.kind === 'place');
  if (!places.length) {
    content.innerHTML = `<div class="contact-empty">${contactCardEmptyText('places')}</div>`;
    return;
  }
  places.forEach(item => {
    if (item.location) {
      const wrap = document.createElement('div');
      wrap.innerHTML = buildMapPreviewHtml(item.location.lat, item.location.lon, item.location.label || 'Standort', item.location.address || '', buildOsmLink(item.location.lat, item.location.lon));
      content.appendChild(wrap.firstElementChild);
    } else if (item.event) {
      const wrap = document.createElement('div');
      wrap.innerHTML = buildEventCardHtml(item.event);
      content.appendChild(wrap.firstElementChild);
    }
  });
}

// --- Sicherheitsnummer-Modal ---
function renderSecurityModalContent(grid, statusBox, fingerprintsEl, verifyBtn) {
  const contact = securityModalContact;
  if (!contact) return;
  const st = getContactSecurityState(contact);
  if (st.state === 'verified') {
    statusBox.className = 'security-status-box verified';
    statusBox.innerHTML = `✓ Verbindung verifiziert${st.verifiedAt ? ' am ' + escapeHtml(new Date(st.verifiedAt).toLocaleDateString('de-DE')) : ''}. Die Sicherheitsnummer stimmt überein.`;
    verifyBtn.textContent = 'Verifizierung aufheben';
  } else if (st.state === 'changed') {
    statusBox.className = 'security-status-box warn';
    statusBox.innerHTML = '⚠ Die Sicherheitsnummer hat sich geändert! Der Schlüssel deines Gegenübers ist nicht mehr derselbe wie bei der Verifizierung. Prüfe die Nummer persönlich, bevor du weiterschreibst.';
    verifyBtn.textContent = 'Neuen Schlüssel als verifiziert markieren';
  } else {
    statusBox.className = 'security-status-box';
    statusBox.innerHTML = 'Noch nicht verifiziert. Vergleiche die Nummer mit deinem Gegenüber und markiere die Verbindung danach als verifiziert.';
    verifyBtn.textContent = 'Als verifiziert markieren';
  }
}

async function openSecurityModal(contact = activeContact) {
  if (!contact) {
    showToast(activeGroup ? 'Die Sicherheitsprüfung ist in Gruppenchats nicht verfügbar.' : 'Bitte wähle zuerst einen Chat aus.', true);
    return;
  }
  if (contact.isSupport) {
    showToast('Für den Support ist keine Sicherheitsprüfung verfügbar.', true);
    return;
  }
  securityModalContact = contact;
  const modal = document.getElementById('security-modal');
  if (!modal) return;
  document.getElementById('security-peer-name').textContent = `${getContactDisplayName(contact)} · ${contact.number}`;
  const grid = document.getElementById('security-code-grid');
  const statusBox = document.getElementById('security-status-box');
  const fingerprintsEl = document.getElementById('security-fingerprints');
  const verifyBtn = document.getElementById('security-verify-btn');
  renderSecurityModalContent(grid, statusBox, fingerprintsEl, verifyBtn);
  grid.innerHTML = '<span>Berechne…</span>';
  modal.classList.remove('hidden');
  try {
    const [groups, myFp, peerFp] = await Promise.all([
      computeSecurityNumber(contact),
      getKeyFingerprint(localPubKeyB64 || ''),
      getKeyFingerprint(contact.pubKeyB64 || '')
    ]);
    if (securityModalContact !== contact) return;
    grid.innerHTML = groups.map(g => `<span>${escapeHtml(g)}</span>`).join('');
    fingerprintsEl.innerHTML = `<div class="security-fingerprint-card"><span>Dein Schlüssel</span><code>${escapeHtml(myFp)}</code></div><div class="security-fingerprint-card"><span>${escapeHtml(getContactDisplayName(contact))}</span><code>${escapeHtml(peerFp)}</code></div>`;
  } catch (e) {
    grid.innerHTML = '<span style="grid-column:1/-1;">Sicherheitsnummer konnte nicht berechnet werden.</span>';
  }
  renderSecurityModalContent(grid, statusBox, fingerprintsEl, verifyBtn);
}

function closeSecurityModal() {
  const modal = document.getElementById('security-modal');
  if (modal) modal.classList.add('hidden');
  securityModalContact = null;
}

function toggleSecurityVerification() {
  const contact = securityModalContact;
  if (!contact) return;
  const map = getVerificationMap();
  const existing = map[String(contact.number)];
  const st = getContactSecurityState(contact);
  if (st.state === 'verified' && existing) {
    delete map[String(contact.number)];
    saveVerificationMap(map);
    showToast('Verifizierung aufgehoben.');
  } else {
    map[String(contact.number)] = { pubKey: contact.pubKeyB64 || '', verifiedAt: Date.now() };
    saveVerificationMap(map);
    showToast('Verbindung als verifiziert markiert.');
  }
  const grid = document.getElementById('security-code-grid');
  const statusBox = document.getElementById('security-status-box');
  const fingerprintsEl = document.getElementById('security-fingerprints');
  const verifyBtn = document.getElementById('security-verify-btn');
  renderSecurityModalContent(grid, statusBox, fingerprintsEl, verifyBtn);
  renderContactCardHeader();
  updateHeaderSecurityIndicator();
  renderContacts();
}

// --- REGISTRATION & INVITE CODE VERIFICATION ---

function getSavedLogin() {
  try {
    const raw = localStorage.getItem(SAVED_LOGIN_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function showAuthTab(tab) {
  const loginPanel = document.getElementById('auth-login-panel');
  const registerPanel = document.getElementById('auth-register-panel');
  const loginTab = document.getElementById('show-login-modal-btn');
  const registerTab = document.getElementById('show-register-modal-btn');
  if (!loginPanel || !registerPanel) return;

  const isLogin = tab !== 'register';
  loginPanel.classList.toggle('hidden', !isLogin);
  registerPanel.classList.toggle('hidden', isLogin);
  if (loginTab) {
    loginTab.classList.toggle('active', isLogin);
    loginTab.setAttribute('aria-selected', isLogin ? 'true' : 'false');
  }
  if (registerTab) {
    registerTab.classList.toggle('active', !isLogin);
    registerTab.setAttribute('aria-selected', isLogin ? 'false' : 'true');
  }
}

function initAuthUI() {
  cleanupLegacyPasskeyStorage();
  const saved = getSavedLogin();
  const identifierGroup = document.getElementById('login-identifier-group');
  const identifierInput = document.getElementById('login-user-identifier');
  const banner = document.getElementById('saved-login-banner');
  const savedName = document.getElementById('saved-login-name');
  const remember = document.getElementById('login-remember-checkbox');

  if (saved && saved.identifier) {
    if (identifierInput) identifierInput.value = saved.identifier;
    if (identifierGroup) identifierGroup.classList.add('hidden');
    if (banner) banner.classList.remove('hidden');
    if (savedName) savedName.textContent = saved.label || saved.identifier;
    if (remember) remember.checked = true;
    showAuthTab('login');
    setTimeout(() => {
      const pwd = document.getElementById('login-password');
      if (pwd) pwd.focus();
    }, 120);
  } else {
    if (identifierGroup) identifierGroup.classList.remove('hidden');
    if (banner) banner.classList.add('hidden');
    if (remember) remember.checked = false;
  }
}

function handleSwitchAccount() {
  localStorage.removeItem(SAVED_LOGIN_KEY);
  const identifierGroup = document.getElementById('login-identifier-group');
  const identifierInput = document.getElementById('login-user-identifier');
  const banner = document.getElementById('saved-login-banner');
  const remember = document.getElementById('login-remember-checkbox');
  if (identifierGroup) identifierGroup.classList.remove('hidden');
  if (identifierInput) {
    identifierInput.value = '';
    identifierInput.focus();
  }
  if (banner) banner.classList.add('hidden');
  if (remember) remember.checked = false;
}

function openRegisterModal() {
  document.getElementById('register-status').textContent = '';
  document.getElementById('reg-username').value = '';
  document.getElementById('reg-password').value = '';
  document.getElementById('reg-invite-code').value = '';

  const inviteStep = document.getElementById('register-invite-step');
  const credsStep = document.getElementById('register-credentials-step');

  if (publicRequireInviteCode && !verifiedInviteCode) {
    inviteStep.classList.remove('hidden');
    credsStep.classList.add('hidden');
  } else {
    inviteStep.classList.add('hidden');
    credsStep.classList.remove('hidden');
  }

  showAuthTab('register');
}

function openLoginModal() {
  showAuthTab('login');
  initAuthUI();
}

async function handleVerifyInviteCode() {
  const inputCode = document.getElementById('reg-invite-code').value.trim();
  const statusEl = document.getElementById('register-status');
  const verifyBtn = document.getElementById('verify-invite-code-btn');

  if (!inputCode) {
    statusEl.textContent = 'Bitte Einladungscode eingeben.';
    return;
  }

  verifyBtn.disabled = true;
  statusEl.textContent = 'Prüfe Einladungscode...';

  try {
    const res = await fetch('/api/invite/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: inputCode })
    });

    const data = await res.json();
    if (!res.ok || !data.valid) {
      throw new Error(data.error || 'Ungültiger Einladungscode.');
    }

    verifiedInviteCode = inputCode.toUpperCase();
    statusEl.textContent = '';
    showToast("Einladungscode akzeptiert! Bitte wähle Nutzername & Passwort.");

    document.getElementById('register-invite-step').classList.add('hidden');
    document.getElementById('register-credentials-step').classList.remove('hidden');
  } catch (err) {
    statusEl.textContent = err.message;
    showToast(err.message, true);
  } finally {
    verifyBtn.disabled = false;
  }
}

async function handleRegistration() {
  const username = document.getElementById('reg-username').value.trim();
  const password = document.getElementById('reg-password').value;
  const statusEl = document.getElementById('register-status');
  const submitBtn = document.getElementById('submit-register-btn');

  if (!username || !password) {
    statusEl.textContent = 'Bitte Nutzername und Passwort ausfüllen.';
    return;
  }
  if (password.length < 6) {
    statusEl.textContent = 'Das Passwort muss mindestens 6 Zeichen lang sein.';
    return;
  }

  submitBtn.disabled = true;
  statusEl.textContent = 'Konto wird erstellt...';

  try {
    const mainNumber = generate8DigitId();
    const keyPair = await generateEcdhKeyPair();
    const pubKeyB64 = await exportPublicKey(keyPair.publicKey);
    const encryptedPrivateKeyStr = await encryptPrivateKey(keyPair.privateKey, password);

    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: username,
        password: password,
        main_number: mainNumber,
        encrypted_private_key: encryptedPrivateKeyStr,
        public_key: pubKeyB64,
        crypto_caps: 'v1,v2',
        invite_code: verifiedInviteCode
      })
    });

    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error || 'Registrierung fehlgeschlagen.');
    }

    currentUser = data.user;
    userProfile = data.profile || null;
    accessToken = data.access_token;
    localKeyPair = keyPair;
    localPubKeyB64 = pubKeyB64;

    localStorage.removeItem(SAVED_LOGIN_KEY);
    await saveSessionData();
    showToast(`Registrierung erfolgreich! Haupt-ID: ${mainNumber}`);
    initMainChatUI();

    if (!localStorage.getItem(LOCAL_ONBOARDED_KEY)) {
      showOnboardingTour();
    }
  } catch (err) {
    statusEl.textContent = `Fehler: ${err.message}`;
    showToast(err.message, true);
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleLogin() {
  const savedLogin = getSavedLogin();
  const identifierInput = document.getElementById('login-user-identifier');
  const identifier = (identifierInput && identifierInput.value.trim()) || (savedLogin && savedLogin.identifier) || '';
  const password = document.getElementById('login-password').value;
  const statusEl = document.getElementById('login-status');
  const submitBtn = document.getElementById('submit-login-btn');

  if (!identifier || !password) {
    statusEl.textContent = 'Bitte Nutzername/ID und Passwort eingeben.';
    return;
  }

  // Check if entered password matches Panic Password (Duress PIN)
  if (password) {
    const enteredHash = await hashPanicPassword(password);
    const storedPanicHash = localStorage.getItem('aegis_panic_hash');
    if (storedPanicHash && enteredHash === storedPanicHash) {
      // Silent complete wipe-out
      clearSessionData();
      localStorage.clear();
      statusEl.textContent = 'Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.';
      showToast("Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.", true);
      return;
    }
  }

  submitBtn.disabled = true;
  statusEl.textContent = 'Anmeldung läuft...';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: identifier,
        password: password
      })
    });

    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error || 'Anmeldung fehlgeschlagen.');
    }

    let privateKey = null;
    let publicKey = null;
    let pubKeyB64 = data.profile.public_key;

    if (!pubKeyB64 || !data.profile.encrypted_private_key) {
      // Keypair missing on profile, generate fresh keypair and upload public key
      const keyPair = await generateEcdhKeyPair();
      pubKeyB64 = await exportPublicKey(keyPair.publicKey);
      const encryptedPrivateKeyStr = await encryptPrivateKey(keyPair.privateKey, password);
      privateKey = keyPair.privateKey;
      publicKey = keyPair.publicKey;

      // Update profile with missing keys
      await fetch('/api/profiles/update', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${data.access_token}`
        },
        body: JSON.stringify({
          public_key: pubKeyB64,
          encrypted_private_key: encryptedPrivateKeyStr
        })
      });
      data.profile.public_key = pubKeyB64;
      data.profile.encrypted_private_key = encryptedPrivateKeyStr;
    } else {
      privateKey = await decryptPrivateKey(data.profile.encrypted_private_key, password);
      publicKey = await importPublicKey(data.profile.public_key);
      // Vault transparent auf Argon2id migrieren (alte PBKDF2-Vaults bleiben bis dahin lesbar).
      try {
        const vaultObj = JSON.parse(data.profile.encrypted_private_key);
        if (vaultObj.kdf !== 'argon2id') {
          const reencrypted = await encryptPrivateKey(privateKey, password);
          const patchRes = await fetch('/api/profiles/update', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${data.access_token}` },
            body: JSON.stringify({ encrypted_private_key: reencrypted })
          });
          if (patchRes.ok) data.profile.encrypted_private_key = reencrypted;
        }
      } catch (e) {}
    }

    currentUser = data.user;
    userProfile = data.profile;
    accessToken = data.access_token;
    localKeyPair = { publicKey, privateKey };
    localPubKeyB64 = pubKeyB64;

    const remember = document.getElementById('login-remember-checkbox');
    if (remember && remember.checked) {
      localStorage.setItem(SAVED_LOGIN_KEY, JSON.stringify({
        identifier: data.user.username,
        label: data.user.username
      }));
    } else {
      localStorage.removeItem(SAVED_LOGIN_KEY);
    }

    await saveSessionData();
    showToast("Erfolgreich angemeldet!");
    initMainChatUI();

    if (window.location.pathname === '/admin/dashboard') {
      openAdminDashboard();
    }
  } catch (err) {
    statusEl.textContent = `Fehler: ${err.message}`;
    showToast(err.message, true);
  } finally {
    submitBtn.disabled = false;
  }
}

async function cleanupPushSubscriptionOnLogout(token) {
  pushSubscriptionActive = false;
  pushNotifiedMessageIds.clear();
  const tasks = [];
  if (token) {
    tasks.push(fetch('/api/push/subscribe', {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token}` },
      keepalive: true
    }).catch(() => {}));
  }
  if (swRegistration && swRegistration.pushManager) {
    tasks.push((async () => {
      const sub = await swRegistration.pushManager.getSubscription();
      if (sub) await sub.unsubscribe();
    })().catch(() => {}));
  }
  if (!tasks.length) return;
  await Promise.race([
    Promise.allSettled(tasks),
    new Promise(resolve => setTimeout(resolve, 1200))
  ]);
}

async function handleLogout() {
  await cleanupPushSubscriptionOnLogout(accessToken);
  clearSessionData();
  showToast("Abgemeldet & Keys aus RAM gelöscht");
  location.reload();
}

async function handleEmergencyLock() {
  const token = accessToken;
  if (currentUser) localStorage.removeItem(PASSKEY_KEY_PREFIX + currentUser.id);
  localStorage.removeItem(SAVED_LOGIN_KEY);
  await cleanupPushSubscriptionOnLogout(token);
  clearSessionData();
  showToast("Emergency Lock: Session & Keys unwiderruflich aus RAM gelöscht!", true);
  location.reload();
}

// --- LOCAL SEARCH & AUTO-SESSION LOCK ---

function initLocalSearch() {
  const searchInput = document.getElementById('sidebar-search-input');
  if (!searchInput) return;

  searchInput.addEventListener('input', (e) => {
    const query = e.target.value.toLowerCase().trim();
    filterSidebarAndChat(query);
  });
}

function filterSidebarAndChat(query) {
  const contactItems = document.querySelectorAll('#contacts-list .contact-item');
  contactItems.forEach(item => {
    const text = item.textContent.toLowerCase();
    if (!query || text.includes(query)) {
      item.style.display = '';
    } else {
      item.style.display = 'none';
    }
  });

  const msgBubbles = document.querySelectorAll('#messages-container .msg-bubble');
  msgBubbles.forEach(bubble => {
    const text = bubble.textContent.toLowerCase();
    if (!query || text.includes(query)) {
      bubble.style.display = '';
    } else {
      bubble.style.display = 'none';
    }
  });
}

let inactivityTimer = null;
let currentAutoLockSetting = 'off';

function resetInactivityTimer() {
  if (inactivityTimer) clearTimeout(inactivityTimer);
  const lockOverlay = document.getElementById('auto-lock-overlay');
  if (lockOverlay && !lockOverlay.classList.contains('hidden')) return;

  const sel = document.getElementById('auto-lock-timer-select');
  if (sel) currentAutoLockSetting = sel.value;

  if (currentAutoLockSetting === 'off') return;

  let ms = 5 * 60 * 1000;
  if (currentAutoLockSetting === '1m') ms = 1 * 60 * 1000;
  if (currentAutoLockSetting === '5m') ms = 5 * 60 * 1000;
  if (currentAutoLockSetting === '15m') ms = 15 * 60 * 1000;

  inactivityTimer = setTimeout(lockSession, ms);
}

function lockSession() {
  const lockOverlay = document.getElementById('auto-lock-overlay');
  if (lockOverlay) {
    lockOverlay.classList.remove('hidden');
    const pwdInput = document.getElementById('auto-lock-password-input');
    if (pwdInput) {
      pwdInput.value = '';
      pwdInput.focus();
    }
  }
}

function setupAutoLockListeners() {
  ['mousemove', 'keydown', 'touchstart', 'scroll', 'click'].forEach(evt => {
    window.addEventListener(evt, resetInactivityTimer, { passive: true });
  });

  const lockForm = document.getElementById('auto-lock-form');
  if (lockForm) {
    lockForm.addEventListener('submit', handleUnlockSession);
  }

  const sel = document.getElementById('auto-lock-timer-select');
  if (sel) {
    sel.addEventListener('change', (e) => {
      currentAutoLockSetting = e.target.value;
      resetInactivityTimer();
    });
  }
}

async function handleUnlockSession(e) {
  if (e) e.preventDefault();
  const pwdInput = document.getElementById('auto-lock-password-input');
  const pwd = pwdInput ? pwdInput.value : '';

  if (!pwd || !currentUser) {
    showToast('Bitte Passwort eingeben.', true);
    return;
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: currentUser.username, password: pwd })
    });

    if (res.ok) {
      const lockOverlay = document.getElementById('auto-lock-overlay');
      if (lockOverlay) lockOverlay.classList.add('hidden');
      if (pwdInput) pwdInput.value = '';
      showToast('Session erfolgreich entsperrt');
      resetInactivityTimer();
    } else {
      showToast('Falsches Passwort!', true);
    }
  } catch (err) {
    showToast('Entsperren fehlgeschlagen.', true);
  }
}

// --- SUPPORT TICKETS ---

function openSupportTicketModal() {
  const modal = document.getElementById('support-ticket-modal');
  if (!modal) return;
  const statusEl = document.getElementById('support-ticket-status');
  if (statusEl) statusEl.textContent = '';
  const subject = document.getElementById('ticket-subject-input');
  const message = document.getElementById('ticket-message-input');
  const category = document.getElementById('ticket-category-select');
  if (subject) subject.value = '';
  if (message) message.value = '';
  if (category) category.value = 'Allgemein';
  modal.classList.remove('hidden');
  setTimeout(() => { if (subject) subject.focus(); }, 100);
}

async function handleCreateSupportTicket() {
  const subject = document.getElementById('ticket-subject-input').value.trim();
  const category = document.getElementById('ticket-category-select').value;
  const message = document.getElementById('ticket-message-input').value.trim();
  const statusEl = document.getElementById('support-ticket-status');
  const submitBtn = document.getElementById('submit-support-ticket-btn');

  if (!subject || !message) {
    if (statusEl) statusEl.textContent = 'Bitte Betreff und Nachricht ausfüllen.';
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  if (statusEl) statusEl.textContent = 'Ticket wird erstellt...';

  try {
    let ticketPayload = { subject, category, message };
    try {
      const keyRes = await fetch('/api/profiles/resolve?number=11111111', {
        headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
      });
      if (keyRes.ok && localKeyPair) {
        const suppData = await keyRes.json();
        if (suppData && suppData.public_key) {
          const suppPub = await importPublicKey(suppData.public_key);
          const suppKey = await deriveSharedAesKey(localKeyPair.privateKey, suppPub, suppData.public_key, suppData.crypto_caps);
          const encPayload = await encryptPayload(JSON.stringify({ subject, category, message }), suppKey);
          ticketPayload = { encrypted_payload: encPayload, category, subject };
        }
      }
    } catch (e) {}
    const res = await fetch('/api/support/tickets', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
      },
      body: JSON.stringify(ticketPayload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Ticket konnte nicht erstellt werden.');

    document.getElementById('support-ticket-modal').classList.add('hidden');
    showToast('Support-Ticket erstellt! Das Team antwortet dir hier im Messenger.');

    saveChatMessage('11111111', {
      id: data.ticket.id,
      sender_number: currentUser.main_number,
      recipient_number: '11111111',
      text: `[${category}] ${subject}\n\n${message}`,
      type: 'own',
      timestamp: Date.now(),
      status: 'sent'
    });

    const contact = await addOrResolveContact('11111111', { allowSupport: true });
    if (contact) selectContact(contact);
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
    showToast(err.message, true);
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

// --- PASSKEYS DEAKTIVIERT (P0) ---
function cleanupLegacyPasskeyStorage() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith('aegis_passkey_key_')) localStorage.removeItem(k);
    }
  } catch (e) {}
}

// --- MAIN CHAT INTERFACE LOGIC ---

async function ensureCryptoCapabilitiesAdvertised() {
  if (!accessToken || !currentUser) return;
  const caps = 'v1,v2';
  if (userProfile && userProfile.crypto_caps === caps) return;
  try {
    const res = await fetch('/api/profiles/update', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify({ crypto_caps: caps })
    });
    if (res.ok) {
      if (!userProfile) userProfile = {};
      userProfile.crypto_caps = caps;
      saveSessionData().catch(() => {});
    }
  } catch (e) {}
}

async function initMainChatUI() {
  document.getElementById('landing-page').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  refreshRtcConfig();
  await ensureCryptoCapabilitiesAdvertised();

  const myAvatarEl = document.getElementById('my-avatar');
  const ownName = (userProfile && userProfile.display_name) || currentUser.username;
  renderAvatarInto(myAvatarEl, currentUser.username, userProfile ? userProfile.avatar_url : null, '');
  document.getElementById('my-username').innerHTML = `${escapeHtml(ownName)} ${getFounderBadgeHtml(currentUser.username)}`;
  document.getElementById('my-id').textContent = `ID: ${currentUser.main_number}`;

  // Toggle Admin Button visibility
  if (userProfile && userProfile.is_admin) {
    document.getElementById('open-admin-btn').classList.remove('hidden');
    document.getElementById('mobile-admin-btn').classList.remove('hidden');
  } else {
    document.getElementById('open-admin-btn').classList.add('hidden');
    document.getElementById('mobile-admin-btn').classList.add('hidden');
  }

  renderGlobalBanner();
  loadChatDisplayPrefs();
  updateForensicWatermarks();
  initLocalSearch();
  setupAutoLockListeners();
  resetInactivityTimer();
  await fetchMyBurnerNumbers();
  updateSenderDropdown();
  loadDeletedContactMarkers();
  loadUnreadCounts();
  await loadContactsFromApi();
  loadGroupsFromStorage();
  connectRealtimeWebSocket();
  await loadChatOverview();
  startChatSyncLoop();
  checkUrlRouteRedirect();
  processPendingCallSignals();
  initNativeAppLifecycle();
  initNativePush();
}

// --- GROUP CHAT & P2P FULL MESH CALL LOGIC ---

function loadGroupsFromStorage() {
  if (!currentUser) return;
  const stored = localStorage.getItem(`aegis_groups_${currentUser.id}`);
  if (stored) {
    try {
      groups = JSON.parse(stored);
    } catch (e) {
      groups = [];
    }
  }
  renderGroupsList();
}

function saveGroupsToStorage() {
  if (!currentUser) return;
  localStorage.setItem(`aegis_groups_${currentUser.id}`, JSON.stringify(groups));
}

function openCreateGroupModal() {
  const quickModal = document.getElementById('quick-action-modal');
  if (quickModal) quickModal.classList.add('hidden');
  const checklist = document.getElementById('group-members-checklist');
  checklist.innerHTML = '';
  const groupContacts = contacts.filter(c => !c.isSupport);

  if (groupContacts.length === 0) {
    checklist.innerHTML = '<p class="modal-subtext" style="text-align: center; padding: 12px;">Keine Kontakte vorhanden. Füge zuerst Kontakte hinzu.</p>';
  } else {
    groupContacts.forEach(c => {
      const row = document.createElement('label');
      row.className = 'group-member-checkbox-row';
      const displayName = c.nickname ? `${c.nickname} (${c.number})` : c.number;
      row.innerHTML = `
        <input type="checkbox" value="${c.number}">
        <span>${escapeHtml(displayName)}</span>
      `;
      checklist.appendChild(row);
    });
  }

  document.getElementById('group-name-input').value = '';
  document.getElementById('create-group-modal').classList.remove('hidden');
}

function handleCreateGroup() {
  const nameInput = document.getElementById('group-name-input').value.trim();
  if (!nameInput) {
    showToast("Bitte einen Gruppennamen eingeben.", true);
    return;
  }

  const selectedMembers = [];
  document.querySelectorAll('#group-members-checklist input[type="checkbox"]:checked').forEach(cb => {
    selectedMembers.push(cb.value);
  });

  if (selectedMembers.length === 0) {
    showToast("Bitte mindestens ein Mitglied auswählen.", true);
    return;
  }

  const groupId = 'grp-' + generate8DigitId();
  const newGroup = {
    id: groupId,
    name: nameInput,
    members: selectedMembers
  };

  groups.push(newGroup);
  saveGroupsToStorage();
  renderGroupsList();
  selectGroup(newGroup);

  document.getElementById('create-group-modal').classList.add('hidden');
  showToast(`Gruppe "${nameInput}" erstellt!`);
}

function renderGroupsList() {
  const list = document.getElementById('groups-list');
  if (!list) return;
  list.innerHTML = '';

  if (groups.length === 0) {
    list.innerHTML = '<li style="color: var(--text-muted); font-size: 12px; text-align: center; padding: 8px;">Keine Gruppenräume.</li>';
    return;
  }

  groups.forEach(g => {
    const li = document.createElement('li');
    li.className = `contact-item ${activeGroup && activeGroup.id === g.id ? 'active' : ''}`;
    const displayName = escapeHtml(g.name);

    li.innerHTML = `
      <div class="avatar avatar-group"><svg class="ui-icon"><use href="#i-users"></use></svg></div>
      <div class="contact-details">
        <span class="contact-name">${displayName}</span>
        <span class="contact-id">${g.members.length + 1} Mitglieder</span>
      </div>
      <span class="contact-type-tag">Gruppe</span>
    `;
    li.addEventListener('click', () => selectGroup(g));
    list.appendChild(li);
  });
}

function selectGroup(group) {
  activeContact = null;
  activeGroup = group;

  renderContacts();
  renderGroupsList();

  document.getElementById('empty-state').classList.add('hidden');
  document.getElementById('chat-header').classList.remove('hidden');
  document.getElementById('messages-container').classList.remove('hidden');
  document.getElementById('send-message-form').classList.remove('hidden');

  if (window.innerWidth <= 768) {
    document.getElementById('sidebar').classList.add('mobile-hidden');
  }

  document.getElementById('active-avatar').innerHTML = '<svg class="ui-icon"><use href="#i-users"></use></svg>';
  document.getElementById('active-contact-name').innerHTML = `<span class="contact-name-text">${escapeHtml(`Gruppe: ${group.name}`)}</span>`;
  ['chat-options-contact-btn', 'chat-options-verify-btn'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.classList.add('hidden');
  });
  const groupChatOptions = document.getElementById('chat-options-menu');
  if (groupChatOptions) groupChatOptions.classList.add('hidden');
  updateHeaderSecurityIndicator();
  toggleAttachSheet(false);

  loadAndRenderGroupHistory(group.id);
}

function loadAndRenderGroupHistory(groupId) {
  const container = document.getElementById('messages-container');
  container.innerHTML = '';
  const stored = sessionStorage.getItem(`aegis_group_chat_${groupId}`);
  if (!stored) return;

  try {
    const history = JSON.parse(stored);
    const now = Date.now();
    history.forEach(msg => {
      if (msg.expiresAt && msg.expiresAt <= now) return;
      appendMessageUI(msg, false);
    });
    container.scrollTop = container.scrollHeight;
  } catch (e) {}
}

function saveGroupChatMessage(groupId, msgObj) {
  const key = `aegis_group_chat_${groupId}`;
  const stored = sessionStorage.getItem(key);
  let history = [];
  if (stored) {
    try { history = JSON.parse(stored); } catch (e) {}
  }
  history.push(msgObj);
  sessionStorage.setItem(key, JSON.stringify(history));
}

function updateSenderDropdown() {
  const select = document.getElementById('send-as-select');
  select.innerHTML = '';

  const optMain = document.createElement('option');
  optMain.value = currentUser.main_number;
  optMain.textContent = `Haupt-ID (${currentUser.main_number})`;
  select.appendChild(optMain);

  myBurnerNumbers.filter(b => b.active).forEach(b => {
    const opt = document.createElement('option');
    opt.value = b.burner_number;
    opt.textContent = `Burner (${b.burner_number})`;
    select.appendChild(opt);
  });
}

// --- ADMIN DASHBOARD LOGIC (/admin/dashboard) ---

async function loadAdminSupportTickets() {
  const tbody = document.getElementById('admin-support-tbody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-secondary);">Lade Tickets...</td></tr>';

  try {
    const res = await fetchWithAuth('/api/admin/support/tickets');
    if (!res.ok) throw new Error('Tickets konnten nicht geladen werden');
    const data = await res.json();
    const tickets = Array.isArray(data) ? data : (data.tickets || []);

    if (tickets.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: var(--text-secondary);">Keine Support-Tickets vorhanden.</td></tr>';
      return;
    }

    tbody.innerHTML = '';
    tickets.forEach(ticket => {
      const tr = document.createElement('tr');
      const dateStr = ticket.updated_at ? new Date(ticket.updated_at).toLocaleString() : '-';
      const rawMessage = ticket.message || (ticket.ciphertext ? '[Ende-zu-Ende-verschlüsselt – Support-Client erforderlich]' : '');
      const msgSnippet = rawMessage ? escapeHtml(rawMessage.length > 70 ? rawMessage.substring(0, 70) + '...' : rawMessage) : '<em>Keine Nachricht</em>';
      const subjectLine = ticket.subject ? `<strong>${escapeHtml(ticket.subject)}</strong><br>` : '';
      const categoryLine = ticket.category ? `<span class="ticket-category">${escapeHtml(ticket.category)}</span> ` : '';

      tr.innerHTML = `
        <td><code>${escapeHtml(ticket.ticket_ref || ticket.id)}</code></td>
        <td style="max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${subjectLine}${categoryLine}${msgSnippet}</td>
        <td><span class="status-badge badge-${(ticket.ticket_status || ticket.status || 'open') === 'open' ? 'inactive' : 'active'}">${escapeHtml(ticket.ticket_status || ticket.status || 'open')}</span></td>
        <td>${dateStr}</td>
        <td style="display: flex; gap: 4px; align-items: center;">
          <select class="burner-select ticket-status-select" data-ticket-id="${ticket.id}" style="padding: 4px; font-size: 11px;">
            <option value="open" ${(ticket.ticket_status || ticket.status) === 'open' ? 'selected' : ''}>Offen</option>
            <option value="in_progress" ${(ticket.ticket_status || ticket.status) === 'in_progress' ? 'selected' : ''}>In Bearbeitung</option>
            <option value="resolved" ${(ticket.ticket_status || ticket.status) === 'resolved' ? 'selected' : ''}>Gelöst</option>
          </select>
          <button class="btn primary-btn open-support-reply-btn" style="padding: 4px 8px; font-size: 11px; width: auto;" data-ticket-id="${escapeHtml(ticket.id)}">Antworten</button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    // Add event listeners for status select
    tbody.querySelectorAll('.ticket-status-select').forEach(select => {
      select.onchange = async (e) => {
        const ticketId = e.target.dataset.ticketId;
        const userNum = e.target.dataset.userNumber;
        const newStatus = e.target.value;
        try {
          const updateRes = await fetchWithAuth('/api/admin/support/tickets', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticket_id: ticketId, user_number: userNum, status: newStatus })
          });
          if (!updateRes.ok) throw new Error('Status-Update fehlgeschlagen');
          showToast('Ticket-Status aktualisiert');
        } catch (err) {
          showToast(err.message, true);
        }
      };
    });

    // Add event listeners for open chat / reply
    tbody.querySelectorAll('.open-support-reply-btn').forEach(btn => {
      btn.onclick = (e) => {
        const userNum = e.target.dataset.userNumber;
        const ticketId = e.target.dataset.ticketId;
        if (userNum) {
          const replyText = prompt(`Antwort an Support-Ticket ${userNum} eingeben (oder Leerlassen, um nur Chat zu öffnen):`);
          if (replyText !== null) {
            if (replyText.trim().length > 0) {
              fetchWithAuth('/api/admin/support/tickets', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ticket_id: ticketId,
                  user_number: userNum,
                  status: 'in_progress',
                  reply_message: replyText.trim()
                })
              }).then(res => {
                if (res.ok) showToast(`Antwort an Nutzer ${userNum} gesendet!`);
              }).catch(() => {});
            }
            closeModal('admin-dashboard-modal');
            openDirectChat(userNum);
          }
        }
      };
    });
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="5" style="color: var(--danger); text-align: center;">${escapeHtml(err.message)}</td></tr>`;
  }
}

function switchAdminTab(tabName) {
  const tabs = document.querySelectorAll('.admin-tab-btn');
  tabs.forEach(btn => {
    if (btn.dataset.tab === tabName) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  const tabContents = document.querySelectorAll('.admin-tab-content');
  tabContents.forEach(content => {
    if (content.id === 'admin-tab-' + tabName) {
      content.classList.remove('hidden');
      content.classList.add('active');
    } else {
      content.classList.add('hidden');
      content.classList.remove('active');
    }
  });

  if (tabName === 'support') {
    loadAdminSupportTickets();
  }
}

async function openAdminDashboard() {
  if (!currentUser || !userProfile || !userProfile.is_admin) {
    showToast('Admin-Zugriff verweigert. Bitte melde dich mit einem Admin-Konto an.', true);
    if (!currentUser) {
      showAuthTab('login');
    }
    return;
  }

  document.getElementById('admin-dashboard-modal').classList.remove('hidden');
  await refreshAdminDashboardData();
}

function closeAdminDashboard() {
  document.getElementById('admin-dashboard-modal').classList.add('hidden');
  if (window.location.pathname === '/admin/dashboard') {
    window.history.pushState({}, '', '/');
  }
}

async function refreshAdminDashboardData() {
  await Promise.all([
    loadAdminStats(),
    loadAdminSettings(),
    loadAdminInvites(),
    loadAdminUsers()
  ]);
}

async function loadAdminStats() {
  try {
    const res = await fetchWithAuth('/api/admin/stats');
    if (res.ok) {
      const data = await res.json();
      document.getElementById('admin-stat-users').textContent = data.activeUsers || 0;
      document.getElementById('admin-stat-burners').textContent = data.burnerNumbers || 0;
      document.getElementById('admin-stat-messages').textContent = data.messageCount || 0;

      const storageSizeEl = document.getElementById('admin-stat-storage-size');
      const storageFilesEl = document.getElementById('admin-stat-storage-files');
      if (storageSizeEl) storageSizeEl.textContent = formatFileSize(data.storageSizeBytes || 0);
      if (storageFilesEl) storageFilesEl.textContent = data.storageCount || 0;
    }
  } catch (e) {
    console.error("Load admin stats error:", e);
  }
}

async function loadAdminSettings() {
  try {
    const res = await fetchWithAuth('/api/admin/settings');
    if (res.ok) {
      const data = await res.json();
      data.forEach(item => {
        if (item.key === 'require_invite_code') {
          const toggle = document.getElementById('admin-require-invite-toggle');
          if (toggle) toggle.checked = !!(item.value && item.value.enabled);
          publicRequireInviteCode = toggle ? toggle.checked : false;
        }
        if (item.key === 'maintenance_mode') {
          const toggle = document.getElementById('admin-maintenance-toggle');
          if (toggle) toggle.checked = !!(item.value && item.value.enabled);
        }
        if (item.key === 'banner_config') {
          const cfg = item.value || {};
          publicBannerConfig = cfg;
          if (document.getElementById('admin-banner-text')) document.getElementById('admin-banner-text').value = cfg.text || '';
          if (document.getElementById('admin-banner-type')) document.getElementById('admin-banner-type').value = cfg.type || 'info';
          if (document.getElementById('admin-banner-location')) document.getElementById('admin-banner-location').value = cfg.location || 'home';
          if (document.getElementById('admin-banner-enable-toggle')) document.getElementById('admin-banner-enable-toggle').checked = !!cfg.enabled;
          renderGlobalBanner();
        }
      });
    }
  } catch (e) {
    console.error("Load admin settings error:", e);
  }
}

async function handleToggleMaintenanceMode(e) {
  const isEnabled = e.target.checked;
  try {
    const res = await fetchWithAuth('/api/admin/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: 'maintenance_mode',
        value: { enabled: isEnabled, message: 'Plattform befindet sich derzeit im Wartungsmodus.' }
      })
    });
    if (res.ok) {
      showToast(`Wartungsmodus ${isEnabled ? 'aktiviert' : 'deaktiviert'}.`);
    } else {
      e.target.checked = !isEnabled;
      showToast("Fehler beim Speichern des Wartungsmodus.", true);
    }
  } catch (err) {
    e.target.checked = !isEnabled;
    showToast(err.message, true);
  }
}

async function handleSavePanicPassword() {
  const panicInput = document.getElementById('settings-panic-password');
  if (!panicInput) return;
  const panicPass = panicInput.value.trim();
  if (!panicPass) {
    showToast("Bitte ein Panik-Passwort eingeben.", true);
    return;
  }
  const panicHash = await hashPanicPassword(panicPass);
  localStorage.setItem('aegis_panic_hash', panicHash);
  panicInput.value = '';
  document.getElementById('settings-modal').classList.add('hidden');
  showToast("Panik-Passwort erfolgreich gespeichert!");
}

async function handleToggleRequireInvite(e) {
  const isEnabled = e.target.checked;
  try {
    const res = await fetchWithAuth('/api/admin/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: 'require_invite_code',
        value: { enabled: isEnabled }
      })
    });
    if (res.ok) {
      publicRequireInviteCode = isEnabled;
      showToast(`Registrierungsbeschränkung ${isEnabled ? 'aktiviert' : 'deaktiviert'}.`);
    } else {
      e.target.checked = !isEnabled;
      showToast("Fehler beim Speichern der Einstellung.", true);
    }
  } catch (err) {
    e.target.checked = !isEnabled;
    showToast(err.message, true);
  }
}

async function loadAdminInvites() {
  const tbody = document.getElementById('admin-invites-tbody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">Lade Einladungscodes...</td></tr>';

  try {
    const res = await fetchWithAuth('/api/admin/invites');
    if (res.ok) {
      const data = await res.json();
      tbody.innerHTML = '';
      if (!Array.isArray(data) || data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color: var(--text-muted);">Keine Invite Codes vorhanden.</td></tr>';
        return;
      }

      data.forEach(item => {
        const tr = document.createElement('tr');
        const isActive = item.is_active && item.used_count < item.max_uses;
        const statusBadge = isActive
          ? '<span class="status-badge badge-active">Aktiv</span>'
          : '<span class="status-badge badge-inactive">Inaktiv</span>';

        tr.innerHTML = `
          <td><strong>${escapeHtml(item.code)}</strong></td>
          <td>${statusBadge}</td>
          <td>${item.used_count} / ${item.max_uses}</td>
          <td>
            <button class="btn secondary-btn style-danger delete-invite-btn" style="padding: 4px 8px; font-size: 11px; width: auto;" data-code="${escapeHtml(item.code)}">Löschen</button>
          </td>
        `;

        tr.querySelector('.delete-invite-btn').addEventListener('click', () => handleDeleteInvite(item.code));
        tbody.appendChild(tr);
      });
    }
  } catch (e) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color: var(--danger);">Fehler beim Laden.</td></tr>';
  }
}

async function handleAdminGenerateInvite() {
  const type = document.getElementById('admin-invite-type-select').value;
  let maxUses = 1;

  if (type === 'multi') {
    const usesInput = parseInt(document.getElementById('admin-invite-max-uses').value, 10);
    maxUses = isNaN(usesInput) || usesInput < 1 ? 5 : usesInput;
  }

  try {
    const res = await fetchWithAuth('/api/admin/invites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ max_uses: maxUses })
    });

    if (res.ok) {
      const created = await res.json();
      const codeObj = Array.isArray(created) ? created[0] : created;
      showToast(`Einladungscode ${codeObj.code} generiert!`);
      loadAdminInvites();
    } else {
      showToast("Fehler beim Erstellen des Codes.", true);
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDeleteInvite(code) {
  if (confirm(`Code ${code} wirklich löschen?`)) {
    try {
      const res = await fetchWithAuth(`/api/admin/invites?code=${encodeURIComponent(code)}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        showToast(`Code ${code} gelöscht.`);
        loadAdminInvites();
      }
    } catch (e) {
      showToast(e.message, true);
    }
  }
}

async function handleAdminSaveBanner() {
  const text = document.getElementById('admin-banner-text').value.trim();
  const type = document.getElementById('admin-banner-type').value;
  const location = document.getElementById('admin-banner-location').value;
  const enabled = document.getElementById('admin-banner-enable-toggle').checked;

  const bannerObj = { enabled, text, type, location };

  try {
    const res = await fetchWithAuth('/api/admin/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: 'banner_config',
        value: bannerObj
      })
    });

    if (res.ok) {
      publicBannerConfig = bannerObj;
      renderGlobalBanner();
      showToast("Banner-Einstellungen erfolgreich gespeichert!");
    } else {
      showToast("Fehler beim Speichern der Banner-Einstellungen.", true);
    }
  } catch (err) {
    showToast(err.message, true);
  }
}

async function loadAdminUsers() {
  const tbody = document.getElementById('admin-users-tbody');
  if (!tbody) return;
  tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;">Lade Benutzerliste...</td></tr>';

  try {
    const res = await fetchWithAuth('/api/admin/users');
    if (res.ok) {
      const data = await res.json();
      tbody.innerHTML = '';
      if (!Array.isArray(data) || data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color: var(--text-muted);">Keine Nutzer gefunden.</td></tr>';
        return;
      }

      data.forEach(user => {
        const tr = document.createElement('tr');
        const isFrozen = user.is_disabled === true || user.is_disabled === "true";
        const roleBadge = user.is_admin ? '<span class="status-badge badge-admin">Admin</span>' : '<span class="status-badge badge-user">Nutzer</span>';
        const statusBadge = isFrozen
          ? '<span class="status-badge badge-inactive">Eingefroren</span>'
          : '<span class="status-badge badge-active">Aktiv</span>';

        const freezeBtnText = isFrozen ? 'Freigeben' : 'Einfrieren';
        const freezeBtnClass = isFrozen ? 'btn secondary-btn' : 'btn secondary-btn style-danger';

        const founderBadge = getFounderBadgeHtml(user.username);
        tr.innerHTML = `
          <td><strong>${escapeHtml(user.username)}</strong> ${founderBadge} ${roleBadge}</td>
          <td>${user.main_number}</td>
          <td>${statusBadge}</td>
          <td>
            ${user.id === currentUser.id ? '<span style="font-size: 11px; opacity: 0.6;">(Dein Konto)</span>' : `<button class="btn freeze-user-btn ${freezeBtnClass}" style="padding: 4px 8px; font-size: 11px; width: auto;" data-id="${user.id}" data-frozen="${isFrozen}">${freezeBtnText}</button>`}
          </td>
        `;

        const btn = tr.querySelector('.freeze-user-btn');
        if (btn) {
          btn.addEventListener('click', () => handleToggleFreezeUser(user.id, !isFrozen));
        }

        tbody.appendChild(tr);
      });
    }
  } catch (e) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; color: var(--danger);">Fehler beim Laden der Nutzer.</td></tr>';
  }
}

async function handleToggleFreezeUser(userId, newDisabledState) {
  const actionText = newDisabledState ? 'einfrieren' : 'entsperren / freigeben';
  if (confirm(`Möchtest du dieses Konto wirklich ${actionText}?`)) {
    try {
      const res = await fetchWithAuth('/api/admin/users/toggle-freeze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          is_disabled: newDisabledState
        })
      });

      if (res.ok) {
        showToast(`Nutzerkonto ${newDisabledState ? 'eingefroren' : 'freigegeben'}.`);
        loadAdminUsers();
      } else {
        showToast("Fehler beim Ändern des Kontostatus.", true);
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }
}

// --- CONTACT MANAGEMENT & NICKNAMES ---

async function loadContactsFromApi() {
  if (!currentUser) return;
  try {
    const res = await fetch(`/api/contacts?user_id=${currentUser.id}`, {
      headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
    });
    if (res.ok) {
      const dbContacts = await res.json();
      contacts = [];
      for (const item of dbContacts) {
        try {
          const resKey = await fetch(`/api/profiles/resolve?number=${item.contact_number}`);
          if (resKey.ok) {
            const keyData = await resKey.json();
            const isSupportContact = !!keyData.isSupport || item.contact_number === '11111111' || item.contact_number === '00000000';
            let sharedKey = null;
            if (!isSupportContact) {
              const peerKey = await importPublicKey(keyData.public_key);
              sharedKey = await deriveSharedAesKey(localKeyPair.privateKey, peerKey, keyData.public_key, keyData.crypto_caps);
            }
            contacts.push({
              number: item.contact_number,
              username: keyData.username || null,
              display_name: keyData.display_name || null,
              avatar_url: keyData.avatar_url || null,
              bio: keyData.bio || '',
              cryptoCaps: keyData.crypto_caps || '',
              share_profile: keyData.share_profile,
              nickname: item.nickname || (isSupportContact ? 'Support' : null),
              isBurner: keyData.isBurner,
              isSupport: isSupportContact,
              pubKeyB64: keyData.public_key,
              sharedKey: sharedKey
            });
          }
        } catch (e) {
          console.error("Error restoring contact item:", e);
        }
      }
      renderContacts();
    }
  } catch (err) {
    console.error("Load contacts error:", err);
  }
}

async function saveContactToApi(contactNumber, nickname = null) {
  if (!currentUser) return;
  try {
    await fetch('/api/contacts', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
      },
      body: JSON.stringify({
        user_id: currentUser.id,
        contact_number: contactNumber,
        nickname: nickname
      })
    });
  } catch (err) {
    console.error("Save contact error:", err);
  }
}

async function deleteContactFromApi(contactNumber) {
  if (!currentUser) return;
  try {
    await fetch(`/api/contacts?user_id=${currentUser.id}&contact_number=${contactNumber}`, {
      method: 'DELETE',
      headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
    });
  } catch (err) {
    console.error("Delete contact error:", err);
  }
}

function getUnreadStorageKey() {
  return currentUser ? `aegis_unread_${currentUser.id}` : null;
}

function loadUnreadCounts() {
  unreadCounts = {};
  const key = getUnreadStorageKey();
  if (!key) return;
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      Object.keys(parsed).forEach(num => {
        const count = Number(parsed[num]);
        if (count > 0) unreadCounts[num] = Math.floor(count);
      });
    }
  } catch (e) {}
  updateAppBadge();
}

function saveUnreadCounts() {
  const key = getUnreadStorageKey();
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify(unreadCounts)); } catch (e) {}
  updateAppBadge();
}

function clearUnreadFor(number) {
  if (!number) return;
  if (unreadCounts[number]) {
    delete unreadCounts[number];
    saveUnreadCounts();
  }
}

function incrementUnreadFor(number) {
  if (!number) return;
  unreadCounts[number] = (unreadCounts[number] || 0) + 1;
  saveUnreadCounts();
}

function getChatOverviewForPeer(number) {
  return chatOverviewCache.find(c => c && c.peer && String(c.peer.main_number) === String(number)) || null;
}

function formatSidebarTime(timestamp) {
  if (!timestamp) return '';
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return '';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  if (date.getTime() >= startOfToday) {
    return date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  }
  if (date.getTime() >= startOfToday - dayMs) return 'Gestern';
  if (now.getTime() - date.getTime() < 6 * dayMs) {
    return date.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '');
  }
  return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function getMessagePreviewText(msg) {
  if (!msg) return '';
  if (msg.decryptError) return 'Nachricht konnte nicht entschlüsselt werden';
  if (msg.viewOnce) return 'Einmal-Nachricht';
  const raw = typeof msg.text === 'string' ? msg.text.trim() : '';
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.type === 'call_event') {
        return parsed.call_type === 'video' ? 'Videoanruf' : 'Sprachanruf';
      }
      if (parsed && parsed.type === 'voice') return 'Sprachnachricht';
      if (parsed && parsed.type === 'location') return 'Standort';
      if (parsed && parsed.type === 'event') return parsed.title ? `Event: ${parsed.title}` : 'Event';
      if (parsed && parsed.type === 'file') {
        if (parsed.mime_type && parsed.mime_type.startsWith('image/')) return 'Foto';
        if (parsed.mime_type && parsed.mime_type.startsWith('video/')) return 'Video';
        return parsed.file_name || 'Datei';
      }
      if (parsed && parsed.text) return parsed.text;
      if (parsed && parsed.message) return parsed.message;
      return 'Nachricht';
    } catch (e) {}
  }
  return raw || 'Nachricht';
}

function applyContactSearchFilter() {
  const input = document.getElementById('sidebar-search-input');
  const query = input ? input.value.toLowerCase().trim() : '';
  if (!query) return;
  document.querySelectorAll('#contacts-list .contact-item').forEach(item => {
    item.style.display = item.textContent.toLowerCase().includes(query) ? '' : 'none';
  });
}

function renderContacts() {
  const list = document.getElementById('contacts-list');
  if (!list) return;
  list.innerHTML = '';

  if (contacts.length === 0) {
    list.innerHTML = '<li style="color: var(--text-muted); font-size: 13px; text-align: center; padding: 12px;">Noch keine Kontakte vorhanden.</li>';
    return;
  }

  contacts.forEach(c => {
    const li = document.createElement('li');
    const isActive = !!(activeContact && activeContact.number === c.number);
    const unread = unreadCounts[c.number] || 0;
    li.className = `contact-item ${isActive ? 'active' : ''}${unread > 0 && !isActive ? ' has-unread' : ''}`;
    const rawDisplayName = c.nickname || c.display_name || c.username || c.number;
    const displayName = c.nickname ? escapeHtml(c.nickname) : (c.display_name ? escapeHtml(c.display_name) : escapeHtml(c.number));
    const tag = c.isBurner ? '<span class="contact-type-tag">Burner</span>' : (c.isSupport ? '<span class="contact-type-tag">Support</span>' : '');
    const founderBadge = getFounderBadgeHtml(c.username || c.nickname || '');
    const history = getChatHistory(c.number);
    const lastMsg = history.length ? history[history.length - 1] : null;
    const overview = getChatOverviewForPeer(c.number);
    const lastTs = lastMsg && lastMsg.timestamp
      ? lastMsg.timestamp
      : (overview && overview.last_message_at ? new Date(overview.last_message_at).getTime() : null);
    const timeLabel = formatSidebarTime(lastTs);

    let preview = lastMsg ? getMessagePreviewText(lastMsg) : `ID: ${c.number}`;
    preview = String(preview).replace(/\s+/g, ' ').trim();
    if (lastMsg && lastMsg.type === 'own' && !lastMsg.decryptError) preview = `Du: ${preview}`;
    if (preview.length > 42) preview = preview.slice(0, 42) + '…';
    let tickHtml = '';
    if (lastMsg && lastMsg.type === 'own' && !lastMsg.decryptError && !c.isSupport && !String(lastMsg.recipient_number || '').startsWith('grp-')) {
      const receiptState = getOwnReceiptState(lastMsg) || 'sent';
      tickHtml = `<span class="contact-ticks ${receiptState}" aria-hidden="true">${receiptState === 'sent' ? '✓' : '✓✓'}</span>`;
    }
    const unreadBadge = unread > 0 ? `<span class="contact-unread-badge" aria-label="${unread} ungelesene Nachrichten">${unread > 99 ? '99+' : unread}</span>` : '';

    li.innerHTML = `
      <div class="avatar" data-avatar></div>
      <div class="contact-details">
        <div class="contact-top-row">
          <span class="contact-name">${displayName} ${founderBadge}</span>
          ${timeLabel ? `<span class="contact-time">${escapeHtml(timeLabel)}</span>` : ''}
        </div>
        <div class="contact-bottom-row">
          <span class="contact-preview">${tickHtml}${escapeHtml(preview)}</span>
          ${tag}
        </div>
      </div>
      ${unreadBadge}
    `;
    renderAvatarInto(li.querySelector('[data-avatar]'), rawDisplayName, c.isSupport ? null : c.avatar_url, c.isSupport ? '<svg class="ui-icon"><use href="#i-ticket"></use></svg>' : '');
    li.addEventListener('click', () => selectContact(c));
    list.appendChild(li);
  });
  applyContactSearchFilter();
}

async function handleAddContact() {
  const input = document.getElementById('peer-number-input');
  const rawInput = input.value.trim();

  if (!rawInput) {
    showToast('Bitte eine 8-stellige ID, Einweg-Nummer oder Nutzername eingeben.', true);
    return;
  }

  try {
    await addOrResolveContact(rawInput, { persist: true });
    input.value = '';
    closeNewChatModal();
  } catch (err) {
    showToast(`Fehler beim Auflösen: ${err.message}`, true);
  }
}

async function addOrResolveContact(rawNumber, options = {}) {
  let cleanNumber = String(rawNumber).trim();
  if (cleanNumber === '111111' || cleanNumber === '000000') cleanNumber = '11111111';

  const isSupportNumber = cleanNumber === '11111111' || cleanNumber === '00000000' || cleanNumber.toLowerCase() === 'support';
  if (isSupportNumber && options.allowSupport !== true) {
    openSupportTicketModal();
    return null;
  }

  let existing = contacts.find(c => c.number === cleanNumber || (c.username && c.username.toLowerCase() === cleanNumber.toLowerCase()));
  if (existing) {
    if (!options.silent) {
      unmarkContactDeleted(existing.number);
      selectContact(existing);
    }
    return existing;
  }

  const res = await fetch(`/api/profiles/resolve?number=${encodeURIComponent(cleanNumber)}`);
  const data = await res.json();

  if (!res.ok || data.error) {
    throw new Error(data.error || 'Nummer/Profil konnte nicht aufgelöst werden.');
  }

  const targetNumber = data.number || cleanNumber;
  let peerPubKeyObj = null;
  let sharedKey = null;
  const resolvedIsSupport = !!data.isSupport || targetNumber === '11111111' || targetNumber === '00000000';

  if (!resolvedIsSupport) {
    try {
      peerPubKeyObj = await importPublicKey(data.public_key);
      sharedKey = await deriveSharedAesKey(localKeyPair.privateKey, peerPubKeyObj, data.public_key, data.crypto_caps);
    } catch (e) {
      throw new Error("Public Key nicht verfügbar");
    }
  }

  const initialNickname = (data.share_profile && data.display_name) ? data.display_name : (resolvedIsSupport ? 'Support' : null);

  const newContact = {
    number: targetNumber,
    username: data.username || null,
    display_name: data.display_name || null,
    avatar_url: data.avatar_url || null,
    bio: data.bio || '',
    cryptoCaps: data.crypto_caps || '',
    share_profile: data.share_profile,
    nickname: initialNickname,
    isBurner: !!data.isBurner,
    isSupport: resolvedIsSupport,
    pubKeyB64: data.public_key,
    sharedKey: sharedKey
  };

  contacts.push(newContact);
  if (!resolvedIsSupport && !options.silent) unmarkContactDeleted(targetNumber);
  // Nur explizit vom Nutzer gestartete Chats dauerhaft speichern (nicht z. B. Call-Signale).
  if (options.persist && !resolvedIsSupport) {
    await saveContactToApi(targetNumber, newContact.nickname);
  }
  renderContacts();
  if (!options.silent) selectContact(newContact);
  if (!options.silent && !resolvedIsSupport) showSavePromptBar(targetNumber);
  return newContact;
}

function checkUrlRouteRedirect() {
  const path = window.location.pathname;
  if (path === '/support' && currentUser) {
    openSupportTicketModal();
  }
  const u = new URL(window.location.href);
  const params = u.searchParams;
  if (['action', 'chat', 'id', 'share_title', 'share_text', 'share_url'].some(key => params.has(key))) {
    captureAppIntentFromUrl(u);
  }
  if (currentUser) processPendingAppIntent();
}

function showSavePromptBar(number) {
  const isSaved = contacts.some(c => c.number === number && c.nickname !== undefined);
  const promptBar = document.getElementById('contact-prompt-bar');
  if (!isSaved) {
    document.getElementById('prompt-number').textContent = number;
    promptBar.classList.remove('hidden');
  } else {
    promptBar.classList.add('hidden');
  }
}

async function handleSavePromptContact() {
  if (!activeContact) return;
  await saveContactToApi(activeContact.number, activeContact.nickname);
  document.getElementById('contact-prompt-bar').classList.add('hidden');
  showToast(`Nummer ${activeContact.number} in Kontakten gespeichert.`);
}

function openNicknameModal() {
  if (!activeContact) return;
  document.getElementById('nickname-number-display').value = activeContact.number;
  document.getElementById('nickname-input').value = activeContact.nickname || '';
  document.getElementById('nickname-modal').classList.remove('hidden');
}

async function handleSaveNickname() {
  if (!activeContact) return;
  const newNickname = document.getElementById('nickname-input').value.trim();
  activeContact.nickname = newNickname || null;

  await saveContactToApi(activeContact.number, activeContact.nickname);
  renderContacts();
  selectContact(activeContact);

  document.getElementById('nickname-modal').classList.add('hidden');
  showToast('Nickname gespeichert!');
}

async function handleDeleteContact() {
  if (!activeContact) return;
  if (confirm(`Möchtest du ${activeContact.nickname || activeContact.number} wirklich aus den Kontakten entfernen?`)) {
    const deletedNumber = activeContact.number;
    await deleteContactFromApi(deletedNumber);
    // Merken, damit der Chat nicht beim nächsten D1-Abgleich automatisch wieder auftaucht.
    markContactDeleted(deletedNumber);
    clearUnreadFor(deletedNumber);
    contacts = contacts.filter(c => c.number !== deletedNumber);
    activeContact = null;
    renderContacts();

    document.getElementById('empty-state').classList.remove('hidden');
    document.getElementById('chat-header').classList.add('hidden');
    document.getElementById('messages-container').classList.add('hidden');
    document.getElementById('send-message-form').classList.add('hidden');
    document.getElementById('nickname-modal').classList.add('hidden');
    closeContactCard();
    closeSecurityModal();
    updateHeaderSecurityIndicator();
    showToast('Kontakt entfernt.');
  }
}

function selectContact(contact) {
  activeContact = contact;
  activeGroup = null;
  if (contact && contact.number) clearUnreadFor(contact.number);
  renderContacts();
  renderGroupsList();

  document.getElementById('empty-state').classList.add('hidden');
  document.getElementById('chat-header').classList.remove('hidden');
  document.getElementById('messages-container').classList.remove('hidden');

  if (window.innerWidth <= 768) {
    document.getElementById('sidebar').classList.add('mobile-hidden');
  }

  const isSupportChat = contact.number === '11111111' || contact.number === '00000000' || contact.isSupport;
  const supportBanner = document.getElementById('support-disclaimer-banner');
  if (supportBanner) {
    supportBanner.classList.toggle('hidden', !isSupportChat);
  }

  const sendForm = document.getElementById('send-message-form');
  if (sendForm) sendForm.classList.toggle('hidden', isSupportChat);
  ['start-audio-call-btn', 'start-video-call-btn'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.classList.toggle('hidden', isSupportChat);
  });

  const customName = contact.nickname || contact.display_name || contact.username;
  const displayName = isSupportChat ? 'Offizieller Support (11111111)' : (customName ? `${customName} (${contact.number})` : `Chat ID: ${contact.number}`);
  const founderBadge = getFounderBadgeHtml(contact.username || contact.nickname || '');
  const supportBadge = isSupportChat ? '<span class="badge-supporter">Support</span>' : '';
  ['chat-options-contact-btn', 'chat-options-verify-btn'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.classList.remove('hidden');
  });

  const activeAvatar = document.getElementById('active-avatar');
  renderAvatarInto(activeAvatar, contact.nickname || contact.display_name || contact.username || contact.number, isSupportChat ? null : contact.avatar_url, isSupportChat ? '<svg class="ui-icon"><use href="#i-shield"></use></svg>' : '');
  document.getElementById('active-contact-name').innerHTML = `<span class="contact-name-text">${escapeHtml(displayName)}</span> ${supportBadge} ${founderBadge}`;
  updateHeaderSecurityIndicator();
  toggleAttachSheet(false);

  activeRoomId = contactMetaCache[contact.number] ? contactMetaCache[contact.number].room_id : null;
  syncRetentionSelector(contactMetaCache[contact.number] || null);
  showSavePromptBar(contact.number);
  deliverPendingShareToComposer();
  loadAndRenderChatHistory(contact.number);
}

async function handleSendGroupMessage(text) {
  if (!activeGroup || !text) return;
  const senderNumber = document.getElementById('send-as-select').value || currentUser.main_number;

  const groupPayload = JSON.stringify({
    type: 'group_chat',
    groupId: activeGroup.id,
    groupName: activeGroup.name,
    text: text,
    sender: senderNumber
  });

  // Multi-recipient E2EE payload encryption and dispatch to all members
  for (const memberNumber of activeGroup.members) {
    let memberContact = contacts.find(c => c.number === memberNumber);
    if (!memberContact) {
      try {
        memberContact = await addOrResolveContact(memberNumber);
      } catch (e) {
        continue;
      }
    }

    if (memberContact && memberContact.sharedKey) {
      try {
        const encryptedPayloadStr = await encryptPayload(groupPayload, memberContact.sharedKey);

        await fetch('/api/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
          },
          body: JSON.stringify({
            sender_id: currentUser ? currentUser.id : null,
            sender_number: senderNumber,
            recipient_number: memberNumber,
            encrypted_payload: encryptedPayloadStr
          })
        });
      } catch (e) {
        console.error(`Error sending group message to ${memberNumber}:`, e);
      }
    }
  }

  const msgObj = {
    id: generate8DigitId(),
    sender_number: senderNumber,
    recipient_number: activeGroup.id,
    text: text,
    type: 'own',
    timestamp: Date.now()
  };

  appendMessageUI(msgObj, true);
  saveGroupChatMessage(activeGroup.id, msgObj);
  playSoundFeedback('send');
}

// --- ACCOUNT SETTINGS, DEACTIVATION, DELETE & BACKUP ---

async function handleSaveProfileSettings() {
  const dnInput = document.getElementById('settings-display-name-input');
  const avInput = document.getElementById('settings-avatar-file-input');
  const bioInput = document.getElementById('settings-bio-input');
  const shareToggle = document.getElementById('settings-share-profile-toggle');

  const displayName = dnInput ? dnInput.value.trim() : '';
  const avatarFile = avInput && avInput.files && avInput.files[0] ? avInput.files[0] : null;
  const bio = bioInput ? bioInput.value.trim().slice(0, 160) : '';
  const shareProfile = shareToggle ? shareToggle.checked : true;

  try {
    let avatarUrl = userProfile ? userProfile.avatar_url : null;
    if (avatarFile) {
      if (!avatarFile.type.startsWith('image/')) throw new Error('Bitte eine Bilddatei auswählen.');
      if (avatarFile.size > 512 * 1024) throw new Error('Profilbild ist zu groß (max. 512 KB).');
      const upRes = await fetch('/api/avatar', {
        method: 'POST',
        headers: {
          'Content-Type': avatarFile.type,
          'Authorization': `Bearer ${accessToken}`
        },
        body: await avatarFile.arrayBuffer()
      });
      const upData = await upRes.json();
      if (!upRes.ok) throw new Error(upData.error || 'Profilbild-Upload fehlgeschlagen.');
      avatarUrl = upData.avatar_url || null;
      if (avInput) avInput.value = '';
    }
    const res = await fetch('/api/profiles/update', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        display_name: displayName,
        bio: bio,
        share_profile: shareProfile
      })
    });

    if (res.ok) {
      if (userProfile) {
        userProfile.display_name = displayName;
        userProfile.avatar_url = avatarUrl;
        userProfile.bio = bio;
        userProfile.share_profile = shareProfile;
      }
      showToast('Profil gespeichert!');
      if (currentUser) {
        const nameToUse = displayName || currentUser.username;
        document.getElementById('my-username').innerHTML = `${escapeHtml(nameToUse)} ${getFounderBadgeHtml(currentUser.username)}`;
        renderAvatarInto(document.getElementById('my-avatar'), currentUser.username, avatarUrl || null, '');
      }
      await saveSessionData();
    } else {
      const err = await res.json();
      showToast(err.error || 'Fehler beim Speichern der Profil-Einstellungen.', true);
    }
  } catch (e) {
    showToast(e.message, true);
  }
}

async function handleExportKeysBackup() {
  if (!currentUser || !localKeyPair || !localPubKeyB64) return;
  try {
    const jwkPriv = await window.crypto.subtle.exportKey("jwk", localKeyPair.privateKey);

    const backupData = {
      app: "SQUALL",
      version: "2.0",
      timestamp: new Date().toISOString(),
      user: currentUser,
      publicKey: localPubKeyB64,
      privateKeyJwk: jwkPriv
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `squall-keys-backup-${currentUser.main_number}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Schlüssel-Backup heruntergeladen!');
  } catch (err) {
    showToast(`Export-Fehler: ${err.message}`, true);
  }
}

async function handleDeactivateAccount() {
  if (!currentUser) return;
  if (confirm("Möchtest du dein Konto wirklich vorübergehend einfrieren / deaktivieren? Du wirst sofort abgemeldet.")) {
    try {
      const res = await fetch('/api/auth/deactivate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
        },
        body: JSON.stringify({ user_id: currentUser.id })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Deaktivierung fehlgeschlagen.');

      showToast('Konto eingefroren.');
      localStorage.removeItem(SAVED_LOGIN_KEY);
      localStorage.removeItem(PASSKEY_KEY_PREFIX + currentUser.id);
      clearSessionData();
      location.reload();
    } catch (err) {
      showToast(err.message, true);
    }
  }
}

async function handleDeleteAccount() {
  if (!currentUser) return;
  const confirmation = prompt(`ACHTUNG: Dies löscht dein Konto (${currentUser.username}), deine Burner-IDs und alle Daten UNWIDERRUFLICH.\n\nTippe "${currentUser.username}" zur Bestätigung ein:`);

  if (confirmation === currentUser.username) {
    try {
      const res = await fetch('/api/auth/delete-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
        },
        body: JSON.stringify({ user_id: currentUser.id })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Löschen fehlgeschlagen.');

      showToast('Konto unwiderruflich gelöscht.');
      localStorage.removeItem(SAVED_LOGIN_KEY);
      localStorage.removeItem(PASSKEY_KEY_PREFIX + currentUser.id);
      clearSessionData();
      location.reload();
    } catch (err) {
      showToast(err.message, true);
    }
  } else if (confirmation !== null) {
    showToast('Bestätigung stimmte nicht überein.', true);
  }
}

// --- BURNER NUMBERS MANAGEMENT & AUTO-EXPIRY ---

async function fetchMyBurnerNumbers() {
  if (!currentUser) return;
  try {
    const res = await fetch(`/api/burners?user_id=${currentUser.id}`, {
      headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
    });
    if (res.ok) {
      const data = await res.json();
      const now = new Date();
      myBurnerNumbers = data.map(b => {
        if (b.expires_at && new Date(b.expires_at) <= now) {
          b.active = false;
        }
        return b;
      });
    }
  } catch (e) {
    console.error("Fetch burners error:", e);
  }
}

async function handleGenerateBurner() {
  const expiryType = document.getElementById('burner-expiry-select').value;
  let expiresAt = null;

  if (expiryType === '1h') {
    expiresAt = new Date(Date.now() + 3600 * 1000).toISOString();
  } else if (expiryType === '24h') {
    expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  } else if (expiryType === '7d') {
    expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
  }

  const newBurnerNumber = generate8DigitId();
  const btn = document.getElementById('generate-burner-btn');
  btn.disabled = true;

  try {
    const res = await fetch('/api/burners', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
      },
      body: JSON.stringify({
        user_id: currentUser.id,
        burner_number: newBurnerNumber,
        active: true,
        expires_at: expiresAt
      })
    });

    const data = await res.json();
    if (!res.ok || data.error) {
      throw new Error(data.error || 'Erstellen der Einweg-Nummer fehlgeschlagen.');
    }

    myBurnerNumbers.push(Array.isArray(data) ? data[0] : data);
    updateSenderDropdown();
    renderBurnerList();
    showToast(`Einweg-Nummer ${newBurnerNumber} erstellt!`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

function renderBurnerList() {
  const list = document.getElementById('burner-list');
  list.innerHTML = '';

  if (myBurnerNumbers.length === 0) {
    list.innerHTML = '<li style="color: var(--text-muted); font-size: 13px;">Keine Einweg-Nummern vorhanden.</li>';
    return;
  }

  const now = new Date();

  myBurnerNumbers.forEach(b => {
    const li = document.createElement('li');
    li.className = 'burner-item';

    let expiryText = 'Kein Verfall';
    if (b.expires_at) {
      const expDate = new Date(b.expires_at);
      const diffMs = expDate - now;
      if (diffMs > 0) {
        const diffMins = Math.floor(diffMs / 60000);
        const hours = Math.floor(diffMins / 60);
        const mins = diffMins % 60;
        expiryText = `Ablauf in ${hours > 0 ? hours + 'h ' : ''}${mins} Min`;
      } else {
        expiryText = 'Abgelaufen';
        b.active = false;
      }
    }

    const statusBadge = b.active
      ? '<span class="burner-status active">Aktiv</span>'
      : '<span class="burner-status inactive">Inaktiv / Abgelaufen</span>';

    li.innerHTML = `
      <div class="burner-info">
        <span class="burner-num">${b.burner_number}</span>
        <span class="burner-expiry">${expiryText} • ${statusBadge}</span>
      </div>
      <div class="burner-actions">
        <button class="icon-btn qr-btn" title="QR-Code"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M7 12H12V17M3.01 12H3M8.01 17H8M12.01 21H12M21.01 12H21M3 17H4.5M15.5 12H17.5M3 21H8M12 2V8M17.6 21H19.4C19.9601 21 20.2401 21 20.454 20.891C20.6422 20.7951 20.7951 20.6422 20.891 20.454C21 20.2401 21 19.9601 21 19.4V17.6C21 17.0399 21 16.7599 20.891 16.546C20.7951 16.3578 20.6422 16.2049 20.454 16.109C20.2401 16 19.9601 16 19.4 16H17.6C17.0399 16 16.7599 16 16.546 16.109C16.3578 16.2049 16.2049 16.3578 16.109 16.546C16 16.7599 16 17.0399 16 17.6V19.4C16 19.9601 16 20.2401 16.109 20.454C16.2049 20.6422 16.3578 20.7951 16.546 20.891C16.7599 21 17.0399 21 17.6 21ZM17.6 8H19.4C19.9601 8 20.2401 8 20.454 7.89101C20.6422 7.79513 20.7951 7.64215 20.891 7.45399C21 7.24008 21 6.96005 21 6.4V4.6C21 4.03995 21 3.75992 20.891 3.54601C20.7951 3.35785 20.6422 3.20487 20.454 3.10899C20.2401 3 19.9601 3 19.4 3H17.6C17.0399 3 16.7599 3 16.546 3.10899C16.3578 3.20487 16.2049 3.35785 16.109 3.54601C16 3.75992 16 4.03995 16 4.6V6.4C16 6.96005 16 7.24008 16.109 7.45399C16.2049 7.64215 16.3578 7.79513 16.546 7.89101C16.7599 8 17.0399 8 17.6 8ZM4.6 8H6.4C6.96005 8 7.24008 8 7.45399 7.89101C7.64215 7.79513 7.79513 7.64215 7.89101 7.45399C8 7.24008 8 6.96005 8 6.4V4.6C8 4.03995 8 3.75992 7.89101 3.54601C7.79513 3.35785 7.64215 3.20487 7.45399 3.10899C7.24008 3 6.96005 3 6.4 3H4.6C4.03995 3 3.75992 3 3.54601 3.10899C3.35785 3.20487 3.20487 3.35785 3.10899 3.54601C3 3.75992 3 4.03995 3 4.6V6.4C3 6.96005 3 7.24008 3.10899 7.45399C3.20487 7.64215 3.35785 7.79513 3.54601 7.89101C3.75992 8 4.03995 8 4.6 8Z" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="icon-btn revoke-btn style-danger" title="Sofort Deaktivieren / Revoke"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg></button>
      </div>
    `;

    li.querySelector('.qr-btn').addEventListener('click', () => {
      document.getElementById('qr-modal-title').textContent = "Einweg-Nummer QR-Code";
      document.getElementById('qr-modal-subtext').textContent = `Scanne diesen Code für anonymen Empfang an ${b.burner_number}.`;
      displayQrCode(b.burner_number);
      document.getElementById('qr-modal').classList.remove('hidden');
    });

    li.querySelector('.revoke-btn').addEventListener('click', async () => {
      if (confirm(`Möchtest du Einweg-Nummer ${b.burner_number} sofort deaktivieren / löschen?`)) {
        await fetch(`/api/burners?id=${b.id}`, {
          method: 'DELETE',
          headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
        });
        myBurnerNumbers = myBurnerNumbers.filter(x => x.id !== b.id);
        updateSenderDropdown();
        renderBurnerList();
        showToast(`Einweg-Nummer ${b.burner_number} widerrufen.`);
      }
    });

    list.appendChild(li);
  });
}

// --- MESSAGING, TYPING INDICATOR & SELF-DESTRUCT TIMER ---

async function handleSendMessage(e) {
  e.preventDefault();
  const input = document.getElementById('message-input');
  const text = input.value.trim();
  if ((!text && !selectedFile) || (!activeContact && !activeGroup)) return;

  if (activeContact && (activeContact.number === '11111111' || activeContact.number === '00000000' || activeContact.isSupport)) {
    openSupportTicketModal();
    return;
  }

  if (activeGroup) {
    await handleSendGroupMessage(text);
    input.value = '';
    return;
  }

  const progressContainer = document.getElementById('upload-progress-container');
  const progressBar = document.getElementById('upload-progress-bar');

  try {
    const senderNumber = (document.getElementById('send-as-select') && document.getElementById('send-as-select').value) || (currentUser ? currentUser.main_number : '00000000');
    const recipientNumber = activeContact.number;
    let payloadText = text;

    // Support läuft ausschließlich über /api/support/tickets (kein Klartext-Chat).
    if (activeContact.isSupport || recipientNumber === '11111111' || recipientNumber === '00000000') {
      openSupportTicketModal();
      return;
    }

    if (!activeContact.sharedKey) {
      if (activeContact.pubKeyB64) {
        try {
          const peerKey = await importPublicKey(activeContact.pubKeyB64);
          activeContact.sharedKey = await deriveSharedAesKey(localKeyPair.privateKey, peerKey, activeContact.pubKeyB64, activeContact.cryptoCaps);
        } catch (e) {
          throw new Error('Verschlüsselungsschlüssel (Shared Key) konnte nicht abgeleitet werden. Bitte Kontakt erneut hinzufügen.');
        }
      } else {
        throw new Error('Kein Verschlüsselungsschlüssel für diesen Kontakt vorhanden.');
      }
    }

    if (selectedFile) {
      if (progressContainer) progressContainer.classList.remove('hidden');
      if (progressBar) progressBar.style.width = '0%';

      const uploadResult = await encryptFile(selectedFile, activeContact.sharedKey, (percent) => {
        if (progressBar) progressBar.style.width = `${percent}%`;
      });

      payloadText = JSON.stringify({
        type: 'file',
        file_url: uploadResult.file_url,
        file_id: uploadResult.file_id,
        file_name: selectedFile.name,
        file_size: selectedFile.size,
        mime_type: selectedFile.type || 'application/octet-stream',
        caption: text,
        view_once: isViewOnceActive
      });

      if (isViewOnceActive) {
        isViewOnceActive = false;
        const viewOnceBtn = document.getElementById('view-once-toggle-btn');
        if (viewOnceBtn) viewOnceBtn.classList.remove('active');
      }
    }

    const encryptedPayloadStr = await encryptPayload(payloadText, activeContact.sharedKey);

    const res = await fetch('/api/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {})
      },
      body: JSON.stringify({
        sender_id: currentUser ? currentUser.id : null,
        sender_number: senderNumber,
        recipient_number: recipientNumber,
        encrypted_payload: encryptedPayloadStr
      })
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      let errJson = {};
      if (errText) {
        try { errJson = JSON.parse(errText); } catch (e) {}
      }
      const concreteError = errJson.error || errJson.message || errJson.msg || errJson.details || (errText && errText.length < 200 ? errText : null) || `Fehler beim Senden der Nachricht (${res.status}).`;
      throw new Error(concreteError);
    }

    const savedMsg = await res.json();
    registerOwnSavedMessage(savedMsg, payloadText, recipientNumber, senderNumber);
    input.value = '';
    clearSelectedFile();
    playSoundFeedback('send');
  } catch (err) {
    showToast(err.message, true);
  } finally {
    if (progressContainer) progressContainer.classList.add('hidden');
    if (progressBar) progressBar.style.width = '0%';
  }
}

function handleTypingInput() {
  if (!activeContact || activeContact.isSupport) return;
  if (!realtimeSocket || realtimeSocket.readyState !== WebSocket.OPEN) return;
  const now = Date.now();
  if (now - lastTypingSentAt < 2000) return;
  lastTypingSentAt = now;
  try {
    realtimeSocket.send(JSON.stringify({ type: 'typing', recipient_number: activeContact.number }));
  } catch (e) {}
}

function removeMessageBubble(msgId) {
  if (!msgId) return;
  const bubble = document.getElementById(`msg-${msgId}`);
  if (bubble && bubble.parentNode) bubble.parentNode.removeChild(bubble);
}

function removeLocalChatMessage(contactNumber, msgId) {
  if (!contactNumber || !msgId) return;
  const history = getChatHistory(contactNumber);
  const updated = history.filter(m => m.id !== msgId);
  sessionStorage.setItem(SESSION_CHAT_PREFIX + contactNumber, JSON.stringify(updated));
}

function scheduleSelfDestruct(msgId, contactNumber, delayMs) {
  if (!delayMs || delayMs <= 0) return;
  setTimeout(() => {
    removeMessageBubble(msgId);
    removeLocalChatMessage(contactNumber, msgId);
  }, Math.min(delayMs, 2147483000));
}

function serverMessageToOwnMsg(saved, payloadText, recipientNumber, senderNumber) {
  const ts = saved && saved.created_at ? new Date(saved.created_at).getTime() : Date.now();
  return {
    id: saved && saved.id ? saved.id : generate8DigitId(),
    sender_number: senderNumber || (saved && saved.sender_number) || (currentUser ? currentUser.main_number : ''),
    recipient_number: recipientNumber || (saved && saved.recipient_number) || '',
    text: payloadText,
    type: 'own',
    timestamp: ts,
    expiresAt: saved && saved.expires_at ? new Date(saved.expires_at).getTime() : null,
    viewOnce: !!(saved && saved.view_once),
    delivered_at: saved && saved.delivered_at ? saved.delivered_at : null,
    read_at: saved && saved.read_at ? saved.read_at : null
  };
}

function rememberProcessedMessage(id) {
  if (!id) return;
  processedMsgIds.add(id);
  if (processedMsgIds.size > 2000) {
    const oldest = processedMsgIds.values().next().value;
    processedMsgIds.delete(oldest);
  }
}

function registerOwnSavedMessage(savedMsg, payloadText, contactNumber, senderNumber) {
  const msgObj = serverMessageToOwnMsg(savedMsg, payloadText, contactNumber, senderNumber);
  const alreadyRendered = processedMsgIds.has(msgObj.id);
  rememberProcessedMessage(msgObj.id);
  if (!alreadyRendered) {
    saveChatMessage(contactNumber, msgObj);
    if (activeContact && activeContact.number === contactNumber) {
      appendMessageUI(msgObj, true);
    }
  }
  if (msgObj.expiresAt) scheduleSelfDestruct(msgObj.id, contactNumber, msgObj.expiresAt - Date.now());
  renderContacts();
  return msgObj;
}

function retentionModeToSelectValue(mode, seconds) {
  if (mode === 'view_once') return 'view_once';
  if (mode === 'duration') {
    const secs = Number(seconds);
    if (secs === 3600) return '1h';
    if (secs === 86400) return '24h';
    if (secs === 604800) return '7d';
    if (secs === 2592000) return '30d';
  }
  return 'forever';
}

function retentionSelectValueToPayload(value) {
  if (value === 'view_once') return { retention_mode: 'view_once', retention_seconds: null };
  if (value === '1h') return { retention_mode: 'duration', retention_seconds: 3600 };
  if (value === '24h') return { retention_mode: 'duration', retention_seconds: 86400 };
  if (value === '7d') return { retention_mode: 'duration', retention_seconds: 604800 };
  if (value === '30d') return { retention_mode: 'duration', retention_seconds: 2592000 };
  return { retention_mode: 'forever', retention_seconds: null };
}

function syncRetentionSelector(meta) {
  const sel = document.getElementById('self-destruct-select');
  if (!sel) return;
  const mode = meta && meta.retention_mode ? meta.retention_mode : 'forever';
  const seconds = meta && meta.retention_seconds ? Number(meta.retention_seconds) : null;
  sel.value = retentionModeToSelectValue(mode, seconds);
  sel.disabled = !!(activeContact && activeContact.isSupport);
}

function scheduleViewOnceAck(record, msgObj) {
  if (!record || !record.view_once || !currentUser) return;
  if (record.sender_id === currentUser.id) return;
  if (record.recipient_id && record.recipient_id !== currentUser.id) return;
  // Medien werden erst beim tatsächlichen Öffnen gelöscht (burnViewOnceMedia), nicht vorher.
  if (msgObj && typeof msgObj.text === 'string' && msgObj.text.startsWith('{')) {
    try {
      const parsed = JSON.parse(msgObj.text);
      if (parsed.type === 'file' || parsed.type === 'voice') return;
    } catch (e) {}
  }
  if (!record.id || viewOnceAckTimers.has(record.id)) return;
  const timer = setTimeout(() => {
    viewOnceAckTimers.delete(record.id);
    ackViewOnceMessage(record.id);
  }, 2500);
  viewOnceAckTimers.set(record.id, timer);
}

async function ackViewOnceMessage(messageId) {
  if (!messageId) return;
  try {
    await fetch(`/api/messages/${encodeURIComponent(messageId)}/viewed`, {
      method: 'POST',
      headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
    });
  } catch (e) {}
}

async function recordToMsgObj(record, contact) {
  const isOwn = !!(currentUser && record.sender_id === currentUser.id);
  const ts = record.created_at ? new Date(record.created_at).getTime() : Date.now();
  let text = null;
  let decryptError = null;
  try {
    if (!contact || !contact.sharedKey) throw new Error('Kein Schlüssel für diesen Kontakt.');
    text = await decryptPayload(record.encrypted_payload, contact.sharedKey);
  } catch (err) {
    decryptError = (err && err.message) || 'Entschlüsselung fehlgeschlagen.';
  }
  return {
    id: record.id,
    sender_number: record.sender_number || (isOwn && currentUser ? currentUser.main_number : (contact ? contact.number : '')),
    recipient_number: record.recipient_number || (isOwn && contact ? contact.number : ''),
    text: text,
    decryptError: decryptError,
    type: isOwn ? 'own' : 'other',
    timestamp: ts,
    expiresAt: record.expires_at ? new Date(record.expires_at).getTime() : null,
    viewOnce: !!record.view_once,
    delivered_at: isOwn && record.delivered_at ? record.delivered_at : null,
    read_at: isOwn && record.read_at ? record.read_at : null,
    status: isOwn ? (record.read_at ? 'read' : (record.delivered_at ? 'delivered' : 'sent')) : undefined
  };
}

function updateLoadOlderButton() {
  const container = document.getElementById('messages-container');
  if (!container) return;
  const existing = document.getElementById('load-older-btn');
  if (existing) existing.remove();
  if (!historyState.hasMore || !historyState.nextBefore || !historyState.contactNumber) return;
  const btn = document.createElement('button');
  btn.id = 'load-older-btn';
  btn.type = 'button';
  btn.className = 'load-older-btn';
  btn.textContent = 'Ältere Nachrichten laden';
  btn.addEventListener('click', async () => {
    if (historyState.loading || !historyState.contactNumber) return;
    btn.disabled = true;
    btn.textContent = 'Lade ältere Nachrichten...';
    await loadAndRenderChatHistory(historyState.contactNumber, { append: true });
  });
  container.insertBefore(btn, container.firstChild);
}

function getDeletedContactsKey() {
  return currentUser ? `aegis_deleted_contacts_${currentUser.id}` : null;
}

function loadDeletedContactMarkers() {
  deletedContactNumbers = new Set();
  const key = getDeletedContactsKey();
  if (!key) return;
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(parsed)) deletedContactNumbers = new Set(parsed.map(String));
  } catch (e) {}
}

function saveDeletedContactMarkers() {
  const key = getDeletedContactsKey();
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify([...deletedContactNumbers])); } catch (e) {}
}

function markContactDeleted(number) {
  if (!number) return;
  deletedContactNumbers.add(String(number));
  saveDeletedContactMarkers();
}

function unmarkContactDeleted(number) {
  if (!number) return;
  if (deletedContactNumbers.delete(String(number))) saveDeletedContactMarkers();
}

function applyChatOverview(chats) {
  chatOverviewCache = chats;
  for (const chat of chats) {
    chatMetaCache[chat.room_id] = { room_id: chat.room_id, retention_mode: chat.retention_mode, retention_seconds: chat.retention_seconds };
  }
  renderSettingsChatList();
}

async function loadChatOverview() {
  if (!currentUser || !accessToken) return;
  try {
    const res = await fetch('/api/chats', { headers: { 'Authorization': `Bearer ${accessToken}` } });
    if (!res.ok) return;
    const data = await res.json();
    if (!currentUser) return;
    applyChatOverview(Array.isArray(data.chats) ? data.chats : []);
    await hydrateContactsFromChats();
    renderContacts();
  } catch (e) {
    console.warn('Chatliste konnte nicht geladen werden.');
  }
}

// Chats mit gespeicherten Nachrichten erscheinen auch ohne manuell gespeicherten Kontakt
// in der Seitenleiste (nur im Speicher, inkl. Schlüssel). Explizit gelöschte Kontakte bleiben ausgenommen.
async function hydrateContactsFromChats() {
  if (!currentUser || !accessToken || contactHydrationInFlight) return;
  const missing = [];
  for (const chat of chatOverviewCache) {
    const peerNumber = chat && chat.peer ? chat.peer.main_number : null;
    if (!peerNumber) continue;
    if (peerNumber === '11111111' || peerNumber === '00000000') continue;
    if (deletedContactNumbers.has(String(peerNumber))) continue;
    if (contacts.some(c => c.number === peerNumber)) continue;
    if (missing.includes(peerNumber)) continue;
    missing.push(peerNumber);
  }
  if (!missing.length) return;
  contactHydrationInFlight = true;
  try {
    for (const number of missing) {
      if (!currentUser || !accessToken) break;
      if (deletedContactNumbers.has(String(number))) continue;
      try {
        await addOrResolveContact(number, { silent: true });
      } catch (e) {
        console.warn('Chat-Sync: Kontakt konnte nicht aufgelöst werden:', number);
      }
    }
  } finally {
    contactHydrationInFlight = false;
  }
}

// Holt alle noch nicht verarbeiteten Nachrichten einer Konversation seit `since`
// (oder alle bei einer neuen Konversation) über alle Seiten hinweg.
// Gibt false zurück, wenn etwas fehlschlägt; der Aufrufer lässt den Baseline-Stand dann unverändert.
async function fetchNewMessagesForChat(chat, since, gen) {
  const peerNumber = chat && chat.peer ? chat.peer.main_number : null;
  if (!peerNumber) return true;
  const collected = [];
  let before = null;
  for (let page = 0; page < 20; page++) {
    if (gen !== chatSyncGeneration || !currentUser || !accessToken) return false;
    let url = `/api/conversations/${encodeURIComponent(peerNumber)}/messages?limit=50`;
    if (before) url += `&before=${encodeURIComponent(before)}`;
    let res = null;
    try {
      res = await fetch(url, { headers: { 'Authorization': `Bearer ${accessToken}` } });
    } catch (e) {
      console.warn('Chat-Sync: Verlauf konnte nicht geladen werden.');
      return false;
    }
    if (gen !== chatSyncGeneration || !currentUser || !accessToken) return false;
    if (!res.ok) {
      console.warn('Chat-Sync: Verlauf antwortete mit Status', res.status);
      return false;
    }
    let data = null;
    try { data = await res.json(); } catch (e) { return false; }
    const records = Array.isArray(data.messages) ? data.messages : [];
    let reachedSince = false;
    for (let i = records.length - 1; i >= 0; i--) {
      const record = records[i];
      if (!record || !record.id) continue;
      if (since && record.created_at && record.created_at <= since) { reachedSince = true; break; }
      collected.push(record);
    }
    if (since && (reachedSince || !data.has_more || !data.next_before)) break;
    if (!since && (!data.has_more || !data.next_before)) break;
    before = data.next_before;
  }
  collected.reverse();
  for (const record of collected) {
    if (processedMsgIds.has(record.id)) continue;
    if (gen !== chatSyncGeneration || !currentUser) return false;
    try {
      await handleIncomingMessage(record);
    } catch (e) {
      processedMsgIds.delete(record.id);
      console.warn('Chat-Sync: Nachricht konnte nicht verarbeitet werden.');
      return false;
    }
  }
  return true;
}

async function syncChatsAndMessages() {
  if (!currentUser || !accessToken || chatSyncInFlight) return;
  chatSyncInFlight = true;
  const gen = chatSyncGeneration;
  try {
    const res = await fetch('/api/chats', { headers: { 'Authorization': `Bearer ${accessToken}` } });
    if (!res.ok || gen !== chatSyncGeneration) return;
    const data = await res.json();
    if (gen !== chatSyncGeneration || !currentUser || !accessToken) return;
    const chats = Array.isArray(data.chats) ? data.chats : [];
    const firstSync = !chatSyncReady;
    const pending = [];
    if (firstSync) {
      for (const chat of chats) {
        if (chat.last_message_at) chatSyncBaseline[chat.room_id] = { lastAt: chat.last_message_at, count: Number(chat.message_count) || 0 };
      }
      chatSyncReady = true;
    } else {
      for (const chat of chats) {
        const lastAt = chat.last_message_at || null;
        const count = Number(chat.message_count) || 0;
        const prev = chatSyncBaseline[chat.room_id];
        const prevAt = prev ? prev.lastAt : null;
        const changed = !!lastAt && (!prev || lastAt > prevAt || (lastAt === prevAt && count > (prev.count || 0)));
        if (changed) pending.push({ chat, since: prev ? prevAt : null, nextBaseline: { lastAt, count } });
      }
    }
    applyChatOverview(chats);
    await hydrateContactsFromChats();
    if (gen !== chatSyncGeneration || !currentUser) return;
    // Baseline erst nach erfolgreicher Verarbeitung fortschreiben, sonst versucht es der nächste Sync erneut.
    for (const entry of pending) {
      const ok = await fetchNewMessagesForChat(entry.chat, entry.since, gen);
      if (ok && gen === chatSyncGeneration) {
        chatSyncBaseline[entry.chat.room_id] = entry.nextBaseline;
      }
    }
  } catch (e) {
    console.warn('Chat-Sync: Abgleich mit D1 fehlgeschlagen.');
  } finally {
    if (gen === chatSyncGeneration) chatSyncInFlight = false;
  }
}

// Echtzeit läuft über WebSocket; zusätzlich gleicht dieser Loop regelmäßig mit D1 ab,
// damit Nachrichten auch bei blockiertem WebSocket oder nach Verbindungslücken ankommen.
function startChatSyncLoop() {
  if (chatSyncTimer) {
    clearInterval(chatSyncTimer);
    chatSyncTimer = null;
  }
  if (!chatSyncVisibilityBound) {
    chatSyncVisibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && currentUser && accessToken) {
        syncChatsAndMessages();
        processPendingCallSignals();
      }
    });
  }
  let tick = 0;
  syncChatsAndMessages();
  chatSyncTimer = setInterval(() => {
    if (!currentUser || !accessToken) return;
    tick = (tick + 1) % 3;
    const wsOpen = !!(realtimeSocket && realtimeSocket.readyState === WebSocket.OPEN);
    if (!wsOpen || tick === 0) syncChatsAndMessages();
  }, 5000);
}

function retentionOptionsHtml(mode, seconds) {
  const selected = retentionModeToSelectValue(mode, seconds);
  return [
    ['forever', 'Dauerhaft speichern'],
    ['view_once', 'Nach Ansehen löschen'],
    ['1h', '1 Stunde'],
    ['24h', '24 Stunden'],
    ['7d', '7 Tage'],
    ['30d', '30 Tage']
  ].map(([val, label]) => `<option value="${val}" ${val === selected ? 'selected' : ''}>${label}</option>`).join('');
}

function renderSettingsChatList() {
  const list = document.getElementById('settings-chat-list');
  if (!list) return;
  const signature = JSON.stringify(chatOverviewCache.map(c => [c.room_id, c.last_message_at, c.message_count, c.retention_mode, c.retention_seconds]));
  // Nur neu aufbauen, wenn sich wirklich etwas geändert hat (offene Selects nicht zurücksetzen).
  if (signature === lastChatListSignature) return;
  lastChatListSignature = signature;
  list.innerHTML = '';
  if (chatOverviewCache.length === 0) {
    list.innerHTML = '<p class="settings-desc" style="padding: 10px 0;">Keine Chats mit gespeicherten Nachrichten vorhanden.</p>';
    return;
  }
  chatOverviewCache.forEach(chat => {
    const row = document.createElement('div');
    row.className = 'chat-settings-row';
    const peer = chat.peer || {};
    const title = peer.display_name || peer.username || peer.main_number || 'Chat';
    const subtitle = (peer.main_number ? `ID: ${peer.main_number} · ` : '') + `${chat.message_count || 0} Nachrichten`;
    row.innerHTML = `
      <div class="chat-settings-info">
        <span class="chat-settings-name">${escapeHtml(title)}</span>
        <span class="chat-settings-meta">${escapeHtml(subtitle)}</span>
      </div>
      <div class="chat-settings-actions">
        <select class="sender-dropdown chat-retention-select" title="Aufbewahrung">
          ${retentionOptionsHtml(chat.retention_mode, chat.retention_seconds)}
        </select>
        <button type="button" class="btn secondary-btn style-danger chat-delete-btn" title="Chat löschen">Löschen</button>
      </div>
    `;
    row.querySelector('.chat-retention-select').addEventListener('change', async (e) => {
      const ok = await requestChatRetentionUpdate(chat.room_id, e.target.value);
      if (!ok) e.target.value = retentionModeToSelectValue(chat.retention_mode, chat.retention_seconds);
    });
    row.querySelector('.chat-delete-btn').addEventListener('click', () => handleDeleteChat(chat));
    list.appendChild(row);
  });
}

async function requestChatRetentionUpdate(roomId, selectValue) {
  if (!roomId || !accessToken) return false;
  const payload = retentionSelectValueToPayload(selectValue);
  try {
    const res = await fetch(`/api/chats/${encodeURIComponent(roomId)}/retention`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${accessToken}` },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Aufbewahrung konnte nicht gespeichert werden.');
    chatMetaCache[roomId] = { room_id: roomId, retention_mode: data.retention_mode, retention_seconds: data.retention_seconds };
    if (activeRoomId === roomId) {
      syncRetentionSelector(chatMetaCache[roomId]);
      if (activeContact) contactMetaCache[activeContact.number] = chatMetaCache[roomId];
    }
    if (Array.isArray(data.purged_ids) && data.purged_ids.length) {
      data.purged_ids.forEach(id => {
        removeMessageBubble(id);
        if (activeContact) removeLocalChatMessage(activeContact.number, id);
      });
    }
    showToast('Aufbewahrung für diesen Chat gespeichert.');
    loadChatOverview();
    return true;
  } catch (err) {
    showToast(err.message, true);
    return false;
  }
}

async function handleChatRetentionSelectChange(e) {
  if (!activeContact || activeContact.isSupport) return;
  if (!activeRoomId) {
    await loadAndRenderChatHistory(activeContact.number, { silent: true });
  }
  if (!activeRoomId) {
    showToast('Chat wird geladen – bitte erneut versuchen.', true);
    return;
  }
  const ok = await requestChatRetentionUpdate(activeRoomId, e.target.value);
  if (ok) contactMetaCache[activeContact.number] = chatMetaCache[activeRoomId];
}

async function handleDeleteChat(chat) {
  if (!chat || !chat.room_id) return;
  const peer = chat.peer || {};
  const name = peer.display_name || peer.username || peer.main_number || 'diesen Chat';
  if (!confirm(`Möchtest du den Chat mit ${name} wirklich löschen? Die Nachrichten werden für dich entfernt.`)) return;
  try {
    const res = await fetch(`/api/chats/${encodeURIComponent(chat.room_id)}`, {
      method: 'DELETE',
      headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Chat konnte nicht gelöscht werden.');
    }
    delete chatMetaCache[chat.room_id];
    if (peer.main_number) clearUnreadFor(peer.main_number);
    Object.keys(contactMetaCache).forEach(num => {
      if (contactMetaCache[num] && contactMetaCache[num].room_id === chat.room_id) {
        delete contactMetaCache[num];
        sessionStorage.removeItem(SESSION_CHAT_PREFIX + num);
      }
    });
    if (activeRoomId === chat.room_id) {
      const container = document.getElementById('messages-container');
      if (container) container.innerHTML = '';
      activeRoomId = null;
      historyState.hasMore = false;
      historyState.nextBefore = null;
      if (activeContact) syncRetentionSelector(null);
    }
    showToast('Chat gelöscht.');
    loadChatOverview();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDeleteAllChats() {
  if (!confirm('Möchtest du wirklich ALLE Chats löschen? Deine Nachrichtenverläufe werden für dich entfernt.')) return;
  try {
    const res = await fetch('/api/chats', {
      method: 'DELETE',
      headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Chats konnten nicht gelöscht werden.');
    }
    chatMetaCache = {};
    contactMetaCache = {};
    activeRoomId = null;
    historyState.hasMore = false;
    historyState.nextBefore = null;
    contacts.forEach(c => sessionStorage.removeItem(SESSION_CHAT_PREFIX + c.number));
    unreadCounts = {};
    saveUnreadCounts();
    const container = document.getElementById('messages-container');
    if (container) container.innerHTML = '';
    syncRetentionSelector(null);
    showToast('Alle Chats gelöscht.');
    renderContacts();
    loadChatOverview();
  } catch (err) {
    showToast(err.message, true);
  }
}

function getChatHistory(contactNumber) {
  const stored = sessionStorage.getItem(SESSION_CHAT_PREFIX + contactNumber);
  if (!stored) return [];
  try {
    const history = JSON.parse(stored);
    const now = Date.now();
    return history.filter(m => !m.expiresAt || m.expiresAt > now);
  } catch (e) { return []; }
}

function saveChatMessage(contactNumber, msgObj) {
  const history = getChatHistory(contactNumber);
  history.push(msgObj);
  sessionStorage.setItem(SESSION_CHAT_PREFIX + contactNumber, JSON.stringify(history));
}

async function loadAndRenderChatHistory(contactNumber, options = {}) {
  const container = document.getElementById('messages-container');
  if (!container) return;
  const contact = contacts.find(c => c.number === contactNumber) || (activeContact && activeContact.number === contactNumber ? activeContact : null);

  if (!options.append) {
    container.innerHTML = '';
    historyState = { contactNumber: contactNumber, hasMore: false, nextBefore: null, loading: false, loaded: false };
    activeRoomId = null;
    if (contact && !contact.isSupport) syncRetentionSelector(contactMetaCache[contactNumber] || null);
  } else {
    historyState.contactNumber = contactNumber;
  }
  if (historyState.loading) return;
  historyState.loading = true;

  try {
    let url = `/api/conversations/${encodeURIComponent(contactNumber)}/messages?limit=30`;
    if (options.append && historyState.nextBefore) url += `&before=${encodeURIComponent(historyState.nextBefore)}`;
    const res = await fetch(url, { headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {} });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Chatverlauf konnte nicht geladen werden.');
    }
    const data = await res.json();
    if (!options.append && activeContact && activeContact.number !== contactNumber) return;

    activeRoomId = data.room_id;
    if (data.read_receipts_enabled !== undefined) {
      const serverReadEnabled = data.read_receipts_enabled !== false;
      if (!userProfile) userProfile = {};
      if (userProfile.read_receipts_enabled !== serverReadEnabled) {
        userProfile.read_receipts_enabled = serverReadEnabled;
        saveSessionData().catch(() => {});
        const toggle = document.getElementById('settings-read-receipts-toggle');
        if (toggle) toggle.checked = serverReadEnabled;
      }
    }
    chatMetaCache[data.room_id] = { room_id: data.room_id, retention_mode: data.retention_mode, retention_seconds: data.retention_seconds };
    contactMetaCache[contactNumber] = { room_id: data.room_id, retention_mode: data.retention_mode, retention_seconds: data.retention_seconds };
    if (!options.append && contact && !contact.isSupport) syncRetentionSelector(contactMetaCache[contactNumber]);

    const records = Array.isArray(data.messages) ? data.messages : [];
    const rendered = [];
    for (const record of records) {
      if (record && record.id) rememberProcessedMessage(record.id);
      const msgObj = await recordToMsgObj(record, contact);
      if (!msgObj.decryptError && typeof msgObj.text === 'string' && msgObj.text.startsWith('{')) {
        try {
          const parsed = JSON.parse(msgObj.text);
          if (parsed && (parsed.type === 'group_chat' || parsed.type === 'call-signal' || parsed.type === 'dummy_traffic')) continue;
        } catch (e) {}
      }
      if (record && record.id && currentUser && record.sender_id !== currentUser.id && !(contact && contact.isSupport)) {
        queueDeliveredAck(record.id);
      }
      rendered.push({ record, msgObj });
    }

    if (options.append) {
      const prevHeight = container.scrollHeight;
      for (let i = rendered.length - 1; i >= 0; i--) {
        const { msgObj } = rendered[i];
        if (document.getElementById(`msg-${msgObj.id}`)) continue;
        appendMessageUI(msgObj, false, { prepend: true });
        if (msgObj.expiresAt) scheduleSelfDestruct(msgObj.id, contactNumber, msgObj.expiresAt - Date.now());
      }
      container.scrollTop = container.scrollHeight - prevHeight + container.scrollTop;
    } else {
      for (const { record, msgObj } of rendered) {
        if (document.getElementById(`msg-${msgObj.id}`)) continue;
        appendMessageUI(msgObj, false);
        scheduleViewOnceAck(record, msgObj);
        if (msgObj.expiresAt) scheduleSelfDestruct(msgObj.id, contactNumber, msgObj.expiresAt - Date.now());
      }
      container.scrollTop = container.scrollHeight;
    }

    historyState.hasMore = !!data.has_more;
    historyState.nextBefore = data.next_before || null;
    historyState.loaded = true;
    updateLoadOlderButton();
    flushDeliveredReceipts();
    markActiveChatRead();
  } catch (err) {
    console.error('Load chat history error:', err);
    if (!options.silent) showToast(err.message || 'Chatverlauf konnte nicht geladen werden.', true);
  } finally {
    historyState.loading = false;
  }
}

function appendMessageUI(msgObj, isNew = false, options = {}) {
  const container = document.getElementById('messages-container');
  if (!container) return;
  const time = new Date(msgObj.timestamp || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const div = document.createElement('div');
  div.id = `msg-${msgObj.id || Date.now()}`;
  div.className = `msg-bubble ${msgObj.type}${msgObj.decryptError ? ' msg-decrypt-error-bubble' : ''}`;

  if (isNew) {
    div.classList.add(msgObj.type === 'own' ? 'encrypting-pulse' : 'decrypting-pulse');
  }

  const contactNum = msgObj.type === 'own' ? msgObj.recipient_number : msgObj.sender_number;
  const contact = contacts.find(c => c.number === contactNum);
  let founderBadge = '';
  if (msgObj.type === 'own' && currentUser && isFounder(currentUser.username)) {
    founderBadge = getFounderBadgeHtml(currentUser.username);
  } else if (msgObj.type !== 'own' && contact && isFounder(contact.username || contact.nickname)) {
    founderBadge = getFounderBadgeHtml(contact.username || contact.nickname);
  } else if (msgObj.sender_username && isFounder(msgObj.sender_username)) {
    founderBadge = getFounderBadgeHtml(msgObj.sender_username);
  }

  const senderMeta = escapeHtml(msgObj.type === 'own' ? `An: ${msgObj.recipient_number}` : `Von: ${msgObj.sender_number}`);
  const isSupportMsg = msgObj.recipient_number === '11111111' || msgObj.sender_number === '11111111' || msgObj.recipient_number === '00000000' || msgObj.sender_number === '00000000';
  const isGroupMsg = !!(activeGroup || String(msgObj.recipient_number || '').startsWith('grp-'));
  const tickIcon = msgObj.type === 'own' && !isGroupMsg ? buildOwnTickHtml(msgObj, isSupportMsg) : '';
  const timerBadge = msgObj.expiresAt ? '<span style="font-size: 10px; margin-right: 4px;" title="Nachrichten laufen automatisch ab"><svg class="ui-icon" style="width:12px;height:12px;"><use href="#i-clock"></use></svg></span>' : '';
  const viewOnceBadge = msgObj.viewOnce ? '<span class="msg-view-once-badge" title="Nach Ansehen löschen">1×</span>' : '';

  let messageContentHtml = '';
  let isFileMessage = false;
  let isVoiceMessage = false;
  let isCallEvent = false;
  let isLocationMessage = false;
  let isEventMessage = false;
  let isPlainTextMessage = false;
  let plainTextContent = '';
  let fileMeta = null;
  let voiceMeta = null;
  let callEventMeta = null;
  let locationMeta = null;
  let eventMeta = null;

  try {
    if (msgObj.text && msgObj.text.startsWith('{')) {
      const parsed = JSON.parse(msgObj.text);
      if (parsed && parsed.type === 'file' && parsed.file_url) {
        isFileMessage = true;
        fileMeta = parsed;
      } else if (parsed && parsed.type === 'voice' && parsed.file_url) {
        isVoiceMessage = true;
        voiceMeta = parsed;
      } else if (parsed && parsed.type === 'location' && Number.isFinite(Number(parsed.lat)) && Number.isFinite(Number(parsed.lon))) {
        isLocationMessage = true;
        locationMeta = parsed;
      } else if (parsed && parsed.type === 'event') {
        isEventMessage = true;
        eventMeta = parsed;
      } else if (parsed && (parsed.type === 'call_event' || parsed.type === 'call-signal' || parsed.event)) {
        isCallEvent = true;
        callEventMeta = parsed;
      }
    }
  } catch (e) {}

  if (msgObj.decryptError) {
    messageContentHtml = `<div class="msg-decrypt-error"><svg class="ui-icon" style="width:14px;height:14px;vertical-align:middle;"><use href="#i-lock"></use></svg> Nachricht konnte nicht entschlüsselt werden. <span style="opacity:0.75;">${escapeHtml(msgObj.decryptError)}</span></div>`;
  } else if ((isFileMessage && fileMeta && (fileMeta.view_once || msgObj.viewOnce)) || (isVoiceMessage && voiceMeta && (voiceMeta.view_once || msgObj.viewOnce))) {
    const meta = fileMeta || voiceMeta;
    const viewOnceCardId = `vo-${msgObj.id || Math.random().toString(36).substr(2, 9)}`;

    messageContentHtml = `
      <div id="${viewOnceCardId}">
        <div class="view-once-card" id="btn-${viewOnceCardId}">
          <div class="view-once-badge">1</div>
          <div class="view-once-text">Einmal-Medium (Klicken zum Öffnen)</div>
        </div>
      </div>
    `;

    setTimeout(() => {
      const btn = document.getElementById(`btn-${viewOnceCardId}`);
      if (btn) {
        btn.addEventListener('click', async () => {
          if (!contact || !contact.sharedKey) return;
          btn.innerHTML = `<div class="view-once-badge">...</div><div class="view-once-text">Entschlüssele Einmal-Medium...</div>`;

          try {
            const objectUrl = await fetchAndDecryptFileBlob(meta.file_url, contact.sharedKey, meta.mime_type || 'application/octet-stream');

            if (meta.type === 'file' && meta.mime_type && meta.mime_type.startsWith('image/')) {
              openLightbox(objectUrl, meta.file_name || 'Einmal-Bild');

              const closeLightboxBtn = document.getElementById('close-lightbox-btn');
              const onLightboxClose = () => {
                URL.revokeObjectURL(objectUrl);
                const targetEl = document.getElementById(viewOnceCardId);
                if (targetEl) {
                  targetEl.innerHTML = `<div class="view-once-card view-once-burned"><div class="view-once-badge">✓</div><div class="view-once-text">Geöffnet (Gespurt / Storage gelöscht)</div></div>`;
                }
                burnViewOnceMedia(meta.file_id, msgObj.id, contactNum);
                if (closeLightboxBtn) closeLightboxBtn.removeEventListener('click', onLightboxClose);
              };
              if (closeLightboxBtn) closeLightboxBtn.addEventListener('click', onLightboxClose, { once: true });
            } else {
              const audio = new Audio(objectUrl);
              showToast("Spiele Einmal-Audio ab...");
              audio.play();
              audio.onended = () => {
                URL.revokeObjectURL(objectUrl);
                const targetEl = document.getElementById(viewOnceCardId);
                if (targetEl) {
                  targetEl.innerHTML = `<div class="view-once-card view-once-burned"><div class="view-once-badge">✓</div><div class="view-once-text">Abgespielt (Gespurt / Storage gelöscht)</div></div>`;
                }
                burnViewOnceMedia(meta.file_id, msgObj.id, contactNum);
              };
            }
          } catch (err) {
            showToast("Fehler beim Öffnen des Einmal-Mediums.", true);
          }
        });
      }
    }, 50);

  } else if (isVoiceMessage && voiceMeta) {
    const voiceContainerId = `voice-${msgObj.id || Math.random().toString(36).substr(2, 9)}`;
    const formatTime = (s) => {
      const m = Math.floor(s / 60);
      const sec = Math.floor(s % 60);
      return `${m}:${sec < 10 ? '0' : ''}${sec}`;
    };

    messageContentHtml = `
      <div id="${voiceContainerId}">
        <div class="file-loading-spinner">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 1s linear infinite;"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
          <span>Entschlüssele Sprachnachricht...</span>
        </div>
      </div>
    `;

    if (contact && contact.sharedKey) {
      fetchAndDecryptFileBlob(voiceMeta.file_url, contact.sharedKey, voiceMeta.mime_type || 'audio/webm')
        .then(objectUrl => {
          activeAudioObjectURLs.add(objectUrl);
          const targetEl = document.getElementById(voiceContainerId);
          if (!targetEl) return;

          const durFormatted = formatTime(voiceMeta.duration || 0);

          targetEl.innerHTML = `
            <div class="voice-player-card">
              <button class="voice-play-btn" id="pbtn-${msgObj.id}">▶</button>
              <div class="voice-player-info">
                <div class="voice-progress-track" id="ptrack-${msgObj.id}">
                  <div class="voice-progress-fill" id="pfill-${msgObj.id}"></div>
                </div>
                <div class="voice-time-display">
                  <span id="ptime-${msgObj.id}">0:00</span>
                  <span>${durFormatted}</span>
                </div>
              </div>
            </div>
          `;

          const audio = new Audio(objectUrl);
          const playBtn = document.getElementById(`pbtn-${msgObj.id}`);
          const fillEl = document.getElementById(`pfill-${msgObj.id}`);
          const timeEl = document.getElementById(`ptime-${msgObj.id}`);
          const trackEl = document.getElementById(`ptrack-${msgObj.id}`);

          if (playBtn) {
            playBtn.addEventListener('click', () => {
              if (audio.paused) {
                document.querySelectorAll('audio').forEach(a => { if (a !== audio) a.pause(); });
                audio.play();
                playBtn.textContent = '⏸';
              } else {
                audio.pause();
                playBtn.textContent = '▶';
              }
            });
          }

          audio.addEventListener('timeupdate', () => {
            if (audio.duration) {
              const pct = (audio.currentTime / audio.duration) * 100;
              if (fillEl) fillEl.style.width = `${pct}%`;
              if (timeEl) timeEl.textContent = formatTime(audio.currentTime);
            }
          });

          audio.addEventListener('ended', () => {
            if (playBtn) playBtn.textContent = '▶';
            if (fillEl) fillEl.style.width = '0%';
            if (timeEl) timeEl.textContent = '0:00';
          });

          if (trackEl) {
            trackEl.addEventListener('click', (e) => {
              const rect = trackEl.getBoundingClientRect();
              const clickPos = (e.clientX - rect.left) / rect.width;
              if (audio.duration) {
                audio.currentTime = clickPos * audio.duration;
              }
            });
          }

          container.scrollTop = container.scrollHeight;
        })
        .catch(err => {
          const targetEl = document.getElementById(voiceContainerId);
          if (targetEl) {
            targetEl.innerHTML = `<div class="file-loading-spinner" style="color: var(--danger);">Fehler beim Entschlüsseln der Sprachnachricht.</div>`;
          }
        });
    }
  } else if (isFileMessage && fileMeta) {
    const attachmentContainerId = `attach-${msgObj.id || Math.random().toString(36).substr(2, 9)}`;
    messageContentHtml = `
      <div id="${attachmentContainerId}">
        <div class="file-loading-spinner">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="animation: spin 1s linear infinite;"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
          <span>Entschlüssele Datei...</span>
        </div>
      </div>
    `;

    if (contact && contact.sharedKey) {
      fetchAndDecryptFileBlob(fileMeta.file_url, contact.sharedKey, fileMeta.mime_type)
        .then(objectUrl => {
          const targetEl = document.getElementById(attachmentContainerId);
          if (!targetEl) return;

          if (fileMeta.mime_type && fileMeta.mime_type.startsWith('image/')) {
            targetEl.innerHTML = `
              <div class="media-card">
                <img src="${objectUrl}" class="media-card-img" alt="${escapeHtml(fileMeta.file_name)}" onclick="openLightbox('${objectUrl}', '${escapeHtml(fileMeta.file_name)}')">
              </div>
              ${fileMeta.caption ? `<div style="margin-top: 4px;">${escapeHtml(fileMeta.caption)}</div>` : ''}
            `;
          } else {
            targetEl.innerHTML = `
              <a href="${objectUrl}" download="${escapeHtml(fileMeta.file_name)}" class="file-attachment-card">
                <svg class="file-attachment-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                <div class="file-attachment-info">
                  <span class="file-attachment-name">${escapeHtml(fileMeta.file_name)}</span>
                  <span class="file-attachment-size">${formatFileSize(fileMeta.file_size)}</span>
                </div>
                <div class="file-attachment-dl-btn">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                </div>
              </a>
              ${fileMeta.caption ? `<div style="margin-top: 4px;">${escapeHtml(fileMeta.caption)}</div>` : ''}
            `;
          }
          container.scrollTop = container.scrollHeight;
        })
        .catch(err => {
          const targetEl = document.getElementById(attachmentContainerId);
          if (targetEl) {
            targetEl.innerHTML = `<div class="file-loading-spinner" style="color: var(--danger);">Fehler beim Entschlüsseln der Datei.</div>`;
          }
        });
    }
  } else if (isLocationMessage && locationMeta) {
    const lat = Number(locationMeta.lat);
    const lon = Number(locationMeta.lon);
    const label = locationMeta.label || 'Standort';
    const address = locationMeta.address || '';
    const headerHtml = (locationMeta.label || address)
      ? `<div style="margin-bottom:2px;"><strong>${escapeHtml(label)}</strong>${address && address !== label ? `<div style="font-size:0.85em;opacity:0.75;">${escapeHtml(address)}</div>` : ''}</div>`
      : '';
    messageContentHtml = `${headerHtml}${buildMapPreviewHtml(lat, lon, label, address, buildOsmLink(lat, lon))}`;
  } else if (isEventMessage && eventMeta) {
    messageContentHtml = buildEventCardHtml(eventMeta);
  } else if (isCallEvent && callEventMeta) {
    const isVideo = callEventMeta.call_type === 'video' || callEventMeta.type === 'video';
    const icon = isVideo
      ? '<svg class="ui-icon"><use href="#i-video"></use></svg>'
      : '<svg class="ui-icon"><use href="#i-phone"></use></svg>';
    const callTypeName = isVideo ? 'Videoanruf' : 'Sprachanruf';

    let statusText = '';
    let statusClass = '';

    if (callEventMeta.event === 'missed' || callEventMeta.status === 'missed') {
      statusText = `Verpasster ${callTypeName}`;
      statusClass = 'call-widget-missed';
    } else if (callEventMeta.duration) {
      const m = Math.floor(callEventMeta.duration / 60);
      const s = callEventMeta.duration % 60;
      const durFormatted = `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
      statusText = `${callTypeName} • ${durFormatted} Min.`;
      statusClass = 'call-widget-ended';
    } else {
      statusText = `${callTypeName} Beendet`;
      statusClass = 'call-widget-ended';
    }

    messageContentHtml = `
      <div class="call-event-card ${statusClass}">
        <div class="call-event-icon">${icon}</div>
        <div class="call-event-info">
          <span class="call-event-title">${statusText}</span>
          <span class="call-event-sub">Verschlüsselter Anruf</span>
        </div>
      </div>
    `;
  } else {
    let cleanText = msgObj.text || '';
    if (cleanText.startsWith('{') && cleanText.endsWith('}')) {
      try {
        const p = JSON.parse(cleanText);
        if (p && p.text) cleanText = p.text;
        else if (p && p.message) cleanText = p.message;
        else cleanText = 'Sichere Systemnachricht';
      } catch (e) {}
    }
    isPlainTextMessage = true;
    plainTextContent = cleanText;
    messageContentHtml = `<div class="msg-text-content">${escapeHtmlWithLinks(cleanText)}</div>`;
  }

  div.innerHTML = `
    <div style="font-size: 11px; opacity: 0.8; font-family: var(--font-mono); margin-bottom: 2px;">${senderMeta} ${founderBadge}</div>
    ${messageContentHtml}
    <div class="msg-meta">
      ${viewOnceBadge}
      ${timerBadge}
      <span>${time}</span>
      ${tickIcon}
    </div>
  `;
  if (options.prepend) {
    container.insertBefore(div, container.firstChild);
  } else {
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
  }
  if (isPlainTextMessage) {
    enhancePlainTextMessage(div, plainTextContent, msgObj);
  }
}

// --- REALTIME MESSAGING WEBSOCKET STREAM ---

function getMyAllNumbers() {
  if (!currentUser) return [];
  const list = [currentUser.main_number];
  myBurnerNumbers.filter(b => b.active).forEach(b => list.push(b.burner_number));
  return list;
}

// Holt kürzlich eingegangene Nachrichten aus D1 und verarbeitet daraus nur Call-Signale.
// So erscheint ein eingehender Anruf auch nach Kaltstart, Login oder App-Resume,
// wenn das WebSocket-Offer nicht mehr live zugestellt wird.
async function processPendingCallSignals() {
  if (!currentUser || !accessToken || pendingCallScanInFlight) return;
  if (callPhase !== 'idle' || isCallModalOpen()) return;
  pendingCallScanInFlight = true;
  const gen = chatSyncGeneration;
  const maxAgeMs = CALL_RING_TIMEOUT_MS + 15000;
  try {
    const since = new Date(Date.now() - maxAgeMs).toISOString();
    const res = await fetch(`/api/messages/pending?since=${encodeURIComponent(since)}`, {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    if (!res.ok) return;
    const records = await res.json();
    if (!Array.isArray(records)) return;
    for (const record of records) {
      if (gen !== chatSyncGeneration || !currentUser || !accessToken) return;
      if (!record || !record.id || processedMsgIds.has(record.id)) continue;
      if (record.created_at) {
        const age = Date.now() - Date.parse(record.created_at);
        if (Number.isFinite(age) && age > maxAgeMs) continue;
      }
      try {
        await handleIncomingMessage(record, { callSignalsOnly: true });
      } catch (e) {
        console.warn('Ausstehendes Call-Signal konnte nicht verarbeitet werden.');
      }
    }
  } catch (e) {
    // Offline oder Serverfehler: beim nächsten Resume/Tap erneut versuchen.
  } finally {
    pendingCallScanInFlight = false;
  }
}

async function handleIncomingMessage(record, options = {}) {
  if (!record || !record.id || !currentUser) return;
  if (processedMsgIds.has(record.id)) return;
  const callSignalsOnly = !!options.callSignalsOnly;
  if (!callSignalsOnly) rememberProcessedMessage(record.id);

  const isOwn = record.sender_id === currentUser.id;
  const peerNumber = isOwn ? record.recipient_number : record.sender_number;
  if (!peerNumber) return;

  let contact = contacts.find(c => c.number === peerNumber);
  if (!contact) {
    try {
      contact = await addOrResolveContact(peerNumber, { allowSupport: true, silent: true });
    } catch (e) {
      contact = null;
    }
  }
  // Eine neue eingehende Nachricht holt einen zuvor ausgeblendeten Chat wieder in die Seitenleiste.
  if (!isOwn && contact) unmarkContactDeleted(peerNumber);

  let decryptedText = null;
  let decryptError = null;
  try {
    if (!contact || !contact.sharedKey) throw new Error('Kein Schlüssel für diesen Kontakt.');
    decryptedText = await decryptPayload(record.encrypted_payload, contact.sharedKey);
  } catch (err) {
    decryptError = (err && err.message) || 'Entschlüsselung fehlgeschlagen.';
  }

  if (!decryptError && decryptedText && decryptedText.startsWith('{')) {
    try {
      const parsed = JSON.parse(decryptedText);
      if (parsed && parsed.type === 'call-signal') {
        if (isOwn) return;
        rememberProcessedMessage(record.id);
        try {
          await handleIncomingCallSignal(parsed);
        } catch (err) {
          processedMsgIds.delete(record.id);
          throw err;
        }
        // Call-Signale sind flüchtig und werden nach der Verarbeitung aus D1 entfernt.
        fetch(`/api/messages?id=${encodeURIComponent(record.id)}`, { method: 'DELETE', headers: accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {} }).catch(() => {});
        return;
      }
      if (callSignalsOnly) return;
      if (parsed && parsed.type === 'group_chat' && parsed.groupId) {
        if (isOwn) return;
        const groupMsgObj = {
          id: record.id,
          sender_number: record.sender_number,
          recipient_number: parsed.groupId,
          text: parsed.text,
          type: 'other',
          timestamp: record.created_at ? new Date(record.created_at).getTime() : Date.now()
        };
        saveGroupChatMessage(parsed.groupId, groupMsgObj);
        playSoundFeedback('receive');
        if (activeGroup && activeGroup.id === parsed.groupId) {
          appendMessageUI(groupMsgObj, true);
        } else {
          showToast(`Neue Gruppennachricht in ${parsed.groupName || 'Gruppe'}!`);
        }
        return;
      }
      if (parsed && parsed.type === 'dummy_traffic') return;
    } catch (e) {}
  }

  if (callSignalsOnly) return;

  const myNumbers = getMyAllNumbers();
  const isForMe = isOwn || (record.recipient_id ? record.recipient_id === currentUser.id : myNumbers.includes(record.recipient_number));
  if (!isForMe) return;

  const msgObj = {
    id: record.id,
    sender_number: record.sender_number || (isOwn ? currentUser.main_number : peerNumber),
    recipient_number: record.recipient_number || (isOwn ? peerNumber : currentUser.main_number),
    text: decryptedText,
    decryptError: decryptError,
    type: isOwn ? 'own' : 'other',
    timestamp: record.created_at ? new Date(record.created_at).getTime() : Date.now(),
    expiresAt: record.expires_at ? new Date(record.expires_at).getTime() : null,
    viewOnce: !!record.view_once,
    delivered_at: isOwn && record.delivered_at ? record.delivered_at : null,
    read_at: isOwn && record.read_at ? record.read_at : null,
    status: isOwn ? (record.read_at ? 'read' : (record.delivered_at ? 'delivered' : 'sent')) : undefined
  };

  saveChatMessage(peerNumber, msgObj);
  if (!isOwn) {
    playSoundFeedback('receive');
    queueDeliveredAck(record.id);
  }

  const isActiveChat = !!(activeContact && activeContact.number === peerNumber);
  const isActiveVisible = isActiveChat && !document.hidden;
  if (isActiveChat) {
    clearUnreadFor(peerNumber);
    if (!document.getElementById(`msg-${msgObj.id}`)) {
      appendMessageUI(msgObj, true);
      if (!isOwn) scheduleViewOnceAck(record, msgObj);
    }
    if (!isOwn && !document.hidden) markActiveChatRead();
  } else if (!isOwn) {
    incrementUnreadFor(peerNumber);
    showToast(`Neue Nachricht von ${contact ? (contact.nickname || peerNumber) : peerNumber}!`);
  }
  if (!isOwn && !isActiveVisible) {
    const alreadyNotifiedByPush = consumePushNotifiedMessage(record.id);
    const hiddenPushHandlesIt = document.hidden && pushSubscriptionActive;
    if (!alreadyNotifiedByPush && !hiddenPushHandlesIt) {
      const notifName = contact ? (contact.nickname || contact.display_name || contact.username || peerNumber) : peerNumber;
      showLocalMessageNotification(peerNumber, notifName, getNotificationPreviewForMessage(msgObj));
    }
  }
  renderContacts();
  if (msgObj.expiresAt) scheduleSelfDestruct(msgObj.id, peerNumber, msgObj.expiresAt - Date.now());
}

function setRealtimeDot(online, title) {
  const dot = document.getElementById('realtime-status-dot');
  if (!dot) return;
  dot.className = `dot ${online ? 'online' : 'offline'}`;
  dot.title = title || (online ? 'Realtime Verbindung aktiv (WebSocket)' : 'Realtime Verbindung getrennt');
}

function showTypingIndicatorFor(record) {
  if (!activeContact) return;
  const matches = (record.room_id && activeRoomId && record.room_id === activeRoomId) ||
    (record.from_number && activeContact.number === record.from_number);
  if (!matches) return;
  const el = document.getElementById('typing-indicator');
  if (!el) return;
  el.classList.remove('hidden');
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => el.classList.add('hidden'), 2500);
}

function handleRealtimeEvent(data) {
  if (!data || typeof data !== 'object') return;
  switch (data.type) {
    case 'message':
      if (data.message) {
        handleIncomingMessage(data.message).catch(err => {
          if (data.message && data.message.id) processedMsgIds.delete(data.message.id);
          console.error('Incoming message error:', err);
        });
      }
      break;
    case 'message_receipt':
      handleMessageReceiptEvent(data);
      break;
    case 'message_deleted':
      if (data.id) {
        removeMessageBubble(data.id);
        if (activeContact) removeLocalChatMessage(activeContact.number, data.id);
      }
      break;
    case 'messages_deleted':
      if (Array.isArray(data.ids)) {
        data.ids.forEach(id => {
          removeMessageBubble(id);
          if (activeContact) removeLocalChatMessage(activeContact.number, id);
        });
      }
      break;
    case 'chat_updated':
      if (data.room_id) {
        chatMetaCache[data.room_id] = { room_id: data.room_id, retention_mode: data.retention_mode, retention_seconds: data.retention_seconds };
        if (activeRoomId && data.room_id === activeRoomId) {
          syncRetentionSelector(chatMetaCache[data.room_id]);
          if (activeContact) contactMetaCache[activeContact.number] = chatMetaCache[data.room_id];
        }
        loadChatOverview();
      }
      break;
    case 'chat_deleted':
      // Nur das Löschen durch den eigenen Nutzer leert den Chat; löscht der Peer, bleibt mein Verlauf.
      if (data.room_id && data.deleted_by && currentUser && data.deleted_by === currentUser.id) {
        Object.keys(contactMetaCache).forEach(num => {
          if (contactMetaCache[num] && contactMetaCache[num].room_id === data.room_id) {
            delete contactMetaCache[num];
            sessionStorage.removeItem(SESSION_CHAT_PREFIX + num);
          }
        });
        delete chatMetaCache[data.room_id];
        if (activeRoomId && data.room_id === activeRoomId) {
          const container = document.getElementById('messages-container');
          if (container) container.innerHTML = '';
          activeRoomId = null;
          historyState.hasMore = false;
          historyState.nextBefore = null;
          if (activeContact) syncRetentionSelector(null);
        }
        loadChatOverview();
      }
      break;
    case 'typing':
      showTypingIndicatorFor(data);
      break;
    case 'session_revoked':
      try { clearSessionData(); } catch (e) {}
      try { localStorage.removeItem(SAVED_LOGIN_KEY); } catch (e) {}
      showToast('Sitzung wurde vom Server widerrufen. Bitte erneut anmelden.', true);
      setTimeout(() => location.reload(), 800);
      break;
    default:
      break;
  }
}

function scheduleRealtimeReconnect() {
  if (realtimeManualClose || !accessToken) return;
  if (realtimeReconnectTimer) clearTimeout(realtimeReconnectTimer);
  const attempt = Math.min(realtimeReconnectAttempts, 6);
  const base = Math.min(30000, 1000 * Math.pow(2, attempt));
  const delay = base + Math.floor(Math.random() * 500);
  realtimeReconnectAttempts++;
  realtimeReconnectTimer = setTimeout(() => {
    realtimeReconnectTimer = null;
    if (!realtimeManualClose && accessToken) connectRealtimeWebSocket();
  }, delay);
}

async function connectRealtimeWebSocket() {
  if (!accessToken) return;
  realtimeManualClose = false;
  if (realtimeReconnectTimer) {
    clearTimeout(realtimeReconnectTimer);
    realtimeReconnectTimer = null;
  }
  if (realtimePingTimer) {
    clearInterval(realtimePingTimer);
    realtimePingTimer = null;
  }
  if (realtimeSocket) {
    try {
      realtimeSocket.onopen = null;
      realtimeSocket.onmessage = null;
      realtimeSocket.onerror = null;
      realtimeSocket.onclose = null;
      realtimeSocket.close();
    } catch (e) {}
    realtimeSocket = null;
  }

  if (!realtimeOnlineListenerBound) {
    realtimeOnlineListenerBound = true;
    window.addEventListener('online', () => {
      if (accessToken && !realtimeManualClose) {
        realtimeReconnectAttempts = 0;
        if (realtimeReconnectTimer) {
          clearTimeout(realtimeReconnectTimer);
          realtimeReconnectTimer = null;
        }
        connectRealtimeWebSocket();
      }
    });
  }

  let wsTicket = null;
  try {
    const tRes = await fetch('/api/ws-ticket', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    if (tRes.ok) {
      const tData = await tRes.json();
      wsTicket = tData.ticket || null;
    }
  } catch (e) {}
  if (!wsTicket) {
    scheduleRealtimeReconnect();
    return;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${protocol}//${window.location.host}/ws?ticket=${encodeURIComponent(wsTicket)}`;
  let ws;
  try {
    ws = new WebSocket(url);
  } catch (e) {
    scheduleRealtimeReconnect();
    return;
  }
  realtimeSocket = ws;

  ws.onopen = () => {
    if (realtimeSocket !== ws) return;
    realtimeReconnectAttempts = 0;
    setRealtimeDot(true, 'Verbindung aktiv');
    if (realtimePingTimer) clearInterval(realtimePingTimer);
    realtimePingTimer = setInterval(() => {
      if (realtimeSocket && realtimeSocket.readyState === WebSocket.OPEN) {
        try { realtimeSocket.send(JSON.stringify({ type: 'ping' })); } catch (e) {}
      }
    }, 25000);
    // Nach (Re-)Connect aktiven Chat und Chatliste aus D1 synchronisieren
    if (activeContact && !activeContact.isSupport) {
      loadAndRenderChatHistory(activeContact.number, { silent: true });
    }
    syncChatsAndMessages();
  };

  ws.onmessage = (event) => {
    if (realtimeSocket !== ws) return;
    try {
      const data = JSON.parse(event.data);
      if (data && data.type === 'pong') return;
      handleRealtimeEvent(data);
    } catch (e) {}
  };

  ws.onerror = () => {
    setRealtimeDot(false, 'Realtime Verbindung getrennt');
  };

  ws.onclose = () => {
    if (realtimeSocket !== ws) return;
    realtimeSocket = null;
    if (realtimePingTimer) {
      clearInterval(realtimePingTimer);
      realtimePingTimer = null;
    }
    setRealtimeDot(false, 'Realtime Verbindung getrennt – verbinde neu...');
    if (!realtimeManualClose) scheduleRealtimeReconnect();
  };
}

// --- QR CODE & SCANNER ---

function displayQrCode(text) {
  const container = document.getElementById('qr-code-container');
  container.innerHTML = '';
  document.getElementById('copy-qr-number-btn').setAttribute('data-number', text);
  if (typeof QRCode !== 'undefined') {
    new QRCode(container, {
      text: text,
      width: 180,
      height: 180,
      colorDark: "#000000",
      colorLight: "#ffffff",
      correctLevel: QRCode.CorrectLevel.L
    });
  }
}

function startQrScanner() {
  const quickModal = document.getElementById('quick-action-modal');
  if (quickModal) quickModal.classList.add('hidden');
  document.getElementById('scanner-modal').classList.remove('hidden');
  if (typeof Html5Qrcode !== 'undefined') {
    html5QrScanner = new Html5Qrcode("qr-reader");
    html5QrScanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      (decodedText) => {
        document.getElementById('peer-number-input').value = decodedText.trim();
        stopQrScanner();
        showToast("QR-Code gescannt!");
      },
      () => {}
    ).catch(err => console.error("Scanner error:", err));
  }
}

function stopQrScanner() {
  document.getElementById('scanner-modal').classList.add('hidden');
  if (html5QrScanner) {
    html5QrScanner.stop().then(() => {
      html5QrScanner.clear();
      html5QrScanner = null;
    }).catch(() => {});
  }
}
