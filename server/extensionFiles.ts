import zlib from 'node:zlib';
import type { ZipEntryInput } from './zipBuilder';

// Generate a clean, valid PNG icon without external image dependencies
function buildSolidPngIcon(size: number): Uint8Array {
  const width = size;
  const height = size;
  const rawRows: number[] = [];

  const cx = width / 2;
  const cy = height / 2;
  const rOuter = width * 0.44;
  const rInner = width * 0.24;

  for (let y = 0; y < height; y += 1) {
    rawRows.push(0); // PNG filter type 0
    for (let x = 0; x < width; x += 1) {
      const dx = x - cx + 0.5;
      const dy = y - cy + 0.5;
      const dist = Math.hypot(dx, dy);

      // Rounded square teal background (#0F766E) with crisp white sound wave / ring mark
      const cornerRadius = width * 0.22;
      const rx = Math.max(0, Math.abs(dx) - (width / 2 - cornerRadius));
      const ry = Math.max(0, Math.abs(dy) - (height / 2 - cornerRadius));
      const inBox = Math.hypot(rx, ry) <= cornerRadius;

      if (!inBox) {
        rawRows.push(0, 0, 0, 0);
      } else if (dist <= rOuter && dist >= rInner && (dx > -width * 0.08 || Math.abs(dy) < width * 0.12)) {
        rawRows.push(255, 255, 255, 255);
      } else if (dist < width * 0.11) {
        rawRows.push(255, 255, 255, 255);
      } else {
        rawRows.push(15, 118, 110, 255); // #0F766E
      }
    }
  }

  const compressed = zlib.deflateSync(Uint8Array.from(rawRows));

  function crc32Png(buf: Uint8Array): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
      c ^= buf[i];
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function makeChunk(type: string, data: Uint8Array): Uint8Array {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    const crc = crc32Png(out.slice(4, 8 + data.length));
    dv.setUint32(8 + data.length, crc, false);
    return out;
  }

  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(
    signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  );
  let pos = 0;
  for (const part of [signature, ihdrChunk, idatChunk, iendChunk]) {
    png.set(part, pos);
    pos += part.length;
  }
  return png;
}

export interface ExtensionFilePreview {
  name: string;
  language: string;
  content: string;
}

export function buildExtensionBundle(defaultAppUrl: string): {
  entries: ZipEntryInput[];
  previews: ExtensionFilePreview[];
  binaryAssets: Array<{ name: string; base64: string }>;
} {
  const cleanUrl = (
    defaultAppUrl || 'https://ais-pre-ptmnwaegaqawhi2mtnewvb-1020448857522.asia-southeast1.run.app'
  ).replace(/\/+$/, '');

  const manifestJson = JSON.stringify(
    {
      manifest_version: 3,
      name: '@Voice VN — Đọc Tiếng Việt & Tiếng Anh',
      version: '1.8.0',
      description:
        'Quét chuột chọn hoặc đọc toàn bài báo trên Chrome & Edge với 14 giọng đọc (8 Tiếng Việt + 6 Tiếng Anh Mỹ/Anh/Trẻ em), khóa cố định giọng đọc suốt đoạn chọn.',
      permissions: ['contextMenus', 'storage', 'activeTab', 'scripting', 'tts', 'offscreen'],
      host_permissions: ['http://*/*', 'https://*/*'],
      background: {
        service_worker: 'background.js',
      },
      action: {
        default_popup: 'popup.html',
        default_title: '@Voice VN — Đọc Tiếng Việt',
        default_icon: {
          '16': 'icons/icon16.png',
          '48': 'icons/icon48.png',
          '128': 'icons/icon128.png',
        },
      },
      commands: {
        'read-selection': {
          suggested_key: {
            default: 'Alt+R',
          },
          description: 'Đọc đoạn văn bản đang bôi đen trên trang hiện tại',
        },
      },
      content_scripts: [
        {
          matches: ['<all_urls>'],
          js: ['content.js'],
          run_at: 'document_idle',
        },
      ],
      icons: {
        '16': 'icons/icon16.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      },
    },
    null,
    2
  );

  const offscreenHtml = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>@Voice VN Offscreen Audio</title>
</head>
<body>
  <script src="offscreen.js"></script>
</body>
</html>
`;

  const offscreenJs = `let currentAudio = null;
let currentObjectUrl = null;
let currentPlayId = null;

function cleanupAudio() {
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    try {
      currentAudio.pause();
      currentAudio.removeAttribute('src');
      currentAudio.load();
    } catch (_e) {}
    currentAudio = null;
  }
  if (currentObjectUrl) {
    try {
      URL.revokeObjectURL(currentObjectUrl);
    } catch (_e) {}
    currentObjectUrl = null;
  }
}

function base64ToBlobUrl(base64, mimeType) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return false;

  if (msg.type === 'VOICE_VN_OFFSCREEN_PLAY') {
    cleanupAudio();
    currentPlayId = msg.playId;
    try {
      const objUrl = base64ToBlobUrl(msg.audioBase64, msg.mimeType || 'audio/wav');
      currentObjectUrl = objUrl;
      const audio = new Audio(objUrl);
      audio.playbackRate = Math.max(0.5, Math.min(2.5, Number(msg.rate) || 1.0));
      currentAudio = audio;

      const playId = msg.playId;
      audio.onended = () => {
        if (currentPlayId !== playId) return;
        cleanupAudio();
        chrome.runtime.sendMessage({
          type: 'VOICE_VN_OFFSCREEN_EVENT',
          playId,
          event: 'ended',
        });
      };

      audio.onerror = () => {
        if (currentPlayId !== playId) return;
        const mediaErr = audio.error ? 'Mã lỗi media ' + audio.error.code : 'Lỗi giải mã âm thanh';
        cleanupAudio();
        chrome.runtime.sendMessage({
          type: 'VOICE_VN_OFFSCREEN_EVENT',
          playId,
          event: 'error',
          error: mediaErr,
        });
      };

      audio
        .play()
        .then(() => {
          sendResponse({ ok: true, playId });
        })
        .catch((err) => {
          cleanupAudio();
          sendResponse({
            ok: false,
            error: err && err.message ? 'Không phát được âm thanh offscreen: ' + err.message : 'Lỗi phát âm thanh offscreen.',
          });
        });
    } catch (err) {
      cleanupAudio();
      sendResponse({
        ok: false,
        error: err && err.message ? 'Lỗi xử lý dữ liệu âm thanh: ' + err.message : 'Lỗi giải mã base64.',
      });
    }
    return true;
  }

  if (msg.type === 'VOICE_VN_OFFSCREEN_CONTROL') {
    if (msg.action === 'pause' && currentAudio) {
      currentAudio.pause();
    } else if (msg.action === 'resume' && currentAudio) {
      currentAudio.play().catch(() => {});
    } else if (msg.action === 'rate' && currentAudio) {
      currentAudio.playbackRate = Math.max(0.5, Math.min(2.5, Number(msg.rate) || 1.0));
    } else if (msg.action === 'stop') {
      currentPlayId = null;
      cleanupAudio();
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
`;

  const backgroundJs = `const DEFAULT_SETTINGS = {
  voiceId: 'mai-linh',
  engine: 'offline-clone',
  rate: 1.0,
  pitch: 1.0,
  showSelectionButton: true,
  appUrl: ${JSON.stringify(cleanUrl)},
};

const CLOUD_FALLBACK_URL = ${JSON.stringify(cleanUrl)};
const PORTABLE_HEALTH_BASES = [
  'http://127.0.0.1:43210',
  'http://127.0.0.1:43211',
  'http://127.0.0.1:43212',
];

const VOICE_META = {
  'mai-linh': { lang: 'vi-VN', gender: 'female', ageGroup: 'adult' },
  'ngoc-ha': { lang: 'vi-VN', gender: 'female', ageGroup: 'adult' },
  'minh-quan': { lang: 'vi-VN', gender: 'male', ageGroup: 'adult' },
  'gia-bao': { lang: 'vi-VN', gender: 'male', ageGroup: 'adult' },
  'hoang-dung': { lang: 'vi-VN', gender: 'male', ageGroup: 'adult' },
  'nam-minh': { lang: 'vi-VN', gender: 'male', ageGroup: 'adult' },
  'minh-quang': { lang: 'vi-VN', gender: 'male', ageGroup: 'adult' },
  'hoai-my': { lang: 'vi-VN', gender: 'female', ageGroup: 'adult' },
  'us-female': { lang: 'en-US', gender: 'female', ageGroup: 'adult' },
  'us-male': { lang: 'en-US', gender: 'male', ageGroup: 'adult' },
  'gb-female': { lang: 'en-GB', gender: 'female', ageGroup: 'adult' },
  'gb-male': { lang: 'en-GB', gender: 'male', ageGroup: 'adult' },
  'us-boy': { lang: 'en-US', gender: 'male', ageGroup: 'child' },
  'us-girl': { lang: 'en-US', gender: 'female', ageGroup: 'child' },
};

const VOICE_IDS = Object.keys(VOICE_META);

let activePlaybackTabId = null;
let creatingOffscreenPromise = null;

function setExtStatus(level, text, source) {
  if (!chrome.storage || !chrome.storage.local) return;
  chrome.storage.local.set({
    lastStatus: {
      level: level || 'info',
      text: String(text || ''),
      source: source || 'background',
      timestamp: Date.now(),
    },
  });
}

function normalizeEngine(val) {
  if (val === 'gemini' || val === 'browser' || val === 'offline-clone') return val;
  return 'offline-clone';
}

function normalizeVoiceId(val) {
  return Object.prototype.hasOwnProperty.call(VOICE_META, val) ? val : 'mai-linh';
}

function getVoiceMeta(voiceId) {
  const id = normalizeVoiceId(voiceId);
  return { id, ...VOICE_META[id] };
}

function readSettingsFromStorage(callback) {
  const keys = Object.keys(DEFAULT_SETTINGS);
  chrome.storage.local.get(keys, (localCfg) => {
    const localSafe = !chrome.runtime.lastError && localCfg ? localCfg : {};
    chrome.storage.sync.get(keys, (syncCfg) => {
      const syncSafe = !chrome.runtime.lastError && syncCfg ? syncCfg : {};
      const merged = { ...DEFAULT_SETTINGS, ...syncSafe, ...localSafe };
      merged.engine = normalizeEngine(merged.engine);
      merged.voiceId = normalizeVoiceId(merged.voiceId);
      callback(merged);
    });
  });
}

function isVoiceForLang(v, targetLang) {
  const lang = (v.lang || '').toLowerCase();
  const name = (v.voiceName || '').toLowerCase();
  if (targetLang === 'en-GB') {
    return (
      lang === 'en-gb' ||
      lang === 'en_gb' ||
      lang.startsWith('en-gb') ||
      name.includes('united kingdom') ||
      name.includes('british')
    );
  }
  if (targetLang === 'en-US') {
    return (
      lang === 'en-us' ||
      lang === 'en_us' ||
      lang.startsWith('en-us') ||
      lang === 'en'
    );
  }
  return (
    lang === 'vi' ||
    lang.startsWith('vi-') ||
    lang.startsWith('vi_') ||
    name.includes('vietnam') ||
    name.includes('tiếng việt') ||
    name.includes('tieng viet') ||
    name.includes('hoaimy') ||
    name.includes('namminh')
  );
}

function pickBestChromeVoice(langVoices, voiceId, lockedVoiceName) {
  if (lockedVoiceName) {
    const exact = langVoices.find((v) => v.voiceName === lockedVoiceName);
    if (exact) return exact;
  }
  const meta = getVoiceMeta(voiceId);
  const wantFemale = meta.gender === 'female';
  const matchingGender = langVoices.filter((v) => {
    const n = (v.voiceName || '').toLowerCase();
    const looksFemale =
      n.includes('hoaimy') ||
      n.includes('hoai my') ||
      n.includes('linh') ||
      n.includes('ha') ||
      n.includes('aria') ||
      n.includes('jenny') ||
      n.includes('ava') ||
      n.includes('emma') ||
      n.includes('emily') ||
      n.includes('charlotte') ||
      n.includes('libby') ||
      n.includes('sonia') ||
      n.includes('hazel') ||
      n.includes('lily') ||
      n.includes('ana') ||
      n.includes('zira') ||
      n.includes('samantha') ||
      n.includes('female') ||
      n.includes('nữ');
    const looksMale =
      n.includes('namminh') ||
      n.includes('nam minh') ||
      n.includes('minh') ||
      n.includes('guy') ||
      n.includes('andrew') ||
      n.includes('ryan') ||
      n.includes('oliver') ||
      n.includes('george') ||
      n.includes('daniel') ||
      n.includes('david') ||
      n.includes('mark') ||
      n.includes('male') ||
      n.includes('nam');
    if (wantFemale) return looksFemale || !looksMale;
    return looksMale || !looksFemale;
  });
  const pool = matchingGender.length ? matchingGender : langVoices;
  const sameLangIds = VOICE_IDS.filter((id) => VOICE_META[id].lang === meta.lang);
  const idx = Math.max(0, sameLangIds.indexOf(meta.id));
  return pool[idx % pool.length];
}

function isRestrictedTabUrl(url) {
  if (!url) return false;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('devtools://') ||
    url.startsWith('view-source:') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('extension://') ||
    url.startsWith('https://chromewebstore.google.com') ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://microsoftedge.microsoft.com')
  );
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function ensureOffscreenDocument() {
  if (!chrome.offscreen || typeof chrome.offscreen.createDocument !== 'function') {
    throw new Error('Trình duyệt chưa hỗ trợ Offscreen API.');
  }
  if (typeof chrome.runtime.getContexts === 'function') {
    const existing = await chrome.runtime.getContexts({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
      documentUrls: [chrome.runtime.getURL('offscreen.html')],
    });
    if (existing && existing.length > 0) return;
  }
  if (creatingOffscreenPromise) {
    await creatingOffscreenPromise;
    return;
  }
  creatingOffscreenPromise = chrome.offscreen
    .createDocument({
      url: 'offscreen.html',
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Phát âm thanh đọc văn bản tiếng Việt ổn định trên Chrome & Edge không bị chặn bởi CSP trang web.',
    })
    .catch((err) => {
      if (err && err.message && err.message.includes('single offscreen')) return;
      throw err;
    })
    .finally(() => {
      creatingOffscreenPromise = null;
    });
  await creatingOffscreenPromise;
}

function sendToTabWithInject(tabId, message, onDone) {
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError || !tab) {
      const errMsg = 'Không tìm thấy tab đang mở.';
      setExtStatus('error', errMsg, 'background');
      if (onDone) onDone({ ok: false, error: errMsg });
      return;
    }
    if (isRestrictedTabUrl(tab.url || '')) {
      const errMsg = 'Trình duyệt không cho phép tiện ích đọc trên trang hệ thống (' + (tab.url || '') + ').';
      setExtStatus('error', errMsg, 'background');
      if (onDone) onDone({ ok: false, error: errMsg });
      return;
    }

    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (!chrome.runtime.lastError && response) {
        if (onDone) onDone(response);
        return;
      }
      if (!chrome.scripting) {
        const errMsg = 'Không gửi được lệnh đọc tới trang web: ' + (chrome.runtime.lastError ? chrome.runtime.lastError.message : 'không phản hồi');
        setExtStatus('error', errMsg, 'background');
        if (onDone) onDone({ ok: false, error: errMsg });
        return;
      }
      chrome.scripting.executeScript(
        { target: { tabId }, files: ['content.js'] },
        () => {
          if (chrome.runtime.lastError) {
            const rawErr = chrome.runtime.lastError.message || '';
            const injectErr = rawErr.includes('file://')
              ? 'Để đọc tệp cục bộ file://, hãy bật "Cho phép truy cập vào URL tệp" trong trang Quản lý tiện ích.'
              : 'Không tiêm được script vào trang web (' + rawErr + '). Hãy tải lại trang (F5) rồi thử lại.';
            setExtStatus('error', injectErr, 'background');
            if (onDone) onDone({ ok: false, error: injectErr });
            return;
          }
          setTimeout(() => {
            chrome.tabs.sendMessage(tabId, message, (retryRes) => {
              if (chrome.runtime.lastError) {
                const retryErr =
                  'Trang web chưa phản hồi sau khi nạp lại script (' +
                  chrome.runtime.lastError.message +
                  '). Vui lòng nhấn F5 tải lại trang.';
                setExtStatus('error', retryErr, 'background');
                if (onDone) onDone({ ok: false, error: retryErr });
                return;
              }
              if (onDone) onDone(retryRes || { ok: true });
            });
          }, 90);
        }
      );
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  readSettingsFromStorage((merged) => {
    chrome.storage.local.set(merged, () => {
      void chrome.runtime.lastError;
    });
    chrome.storage.sync.set(merged, () => {
      void chrome.runtime.lastError;
    });
  });

  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'voice-vn-read-selection',
      title: 'Đọc đoạn đã chọn (@Voice VN)',
      contexts: ['selection'],
    });
    chrome.contextMenus.create({
      id: 'voice-vn-read-page',
      title: 'Đọc toàn bộ trang web (@Voice VN)',
      contexts: ['page'],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab || !tab.id) return;
  if (info.menuItemId === 'voice-vn-read-selection') {
    sendToTabWithInject(tab.id, {
      type: 'VOICE_VN_READ_SELECTION',
      text: info.selectionText || '',
    });
  } else if (info.menuItemId === 'voice-vn-read-page') {
    sendToTabWithInject(tab.id, { type: 'VOICE_VN_READ_PAGE' });
  }
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'read-selection') {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0] && tabs[0].id) {
        sendToTabWithInject(tabs[0].id, { type: 'VOICE_VN_READ_SELECTION' });
      }
    });
  }
});

async function fetchGeminiTtsWithFallback(base, text, voiceId, preferredModel) {
  const payloadObj = { text, voiceId };
  if (preferredModel) payloadObj.preferredModel = preferredModel;
  const payload = JSON.stringify(payloadObj);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 16000);

  try {
    let res;
    try {
      res = await fetch(base + '/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: payload,
        signal: controller.signal,
      });
    } catch (firstErr) {
      if (firstErr && firstErr.name === 'AbortError') throw firstErr;
      res = await fetch(base + '/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        body: payload,
        signal: controller.signal,
      });
    }

    if (res.url && res.url.includes('accounts.google')) {
      return {
        ok: false,
        error: 'Máy chủ ' + base + ' yêu cầu đăng nhập Google trước.',
      };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        error: 'Máy chủ ' + base + ' trả về HTTP ' + res.status + ' không phải JSON.',
      };
    }

    const data = await res.json();
    if (!res.ok || !data.audioBase64) {
      return {
        ok: false,
        error: data.error || 'Lỗi máy chủ AI TTS (HTTP ' + res.status + ').',
      };
    }
    return {
      ok: true,
      audioBase64: data.audioBase64,
      mimeType: data.mimeType || 'audio/wav',
      modelUsed: data.modelUsed || preferredModel || '',
      mode: 'AI Gemini',
    };
  } catch (err) {
    if (err && err.name === 'AbortError') {
      return { ok: false, error: 'Quá thời gian chờ (16s) khi kết nối máy chủ AI TTS: ' + base };
    }
    return {
      ok: false,
      error:
        'Không kết nối được máy chủ AI TTS (' +
        base +
        '): ' +
        (err && err.message ? err.message : 'Lỗi mạng'),
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchCloudFallbackTts(text, targetLang) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  try {
    const cleanText = String(text || '').trim().slice(0, 190);
    if (!cleanText) {
      return { ok: false, error: 'Đoạn văn bản trống.' };
    }
    const tl = targetLang === 'en-GB' ? 'en-GB' : targetLang === 'en-US' ? 'en' : 'vi';
    const url =
      'https://translate.google.com/translate_tts?ie=UTF-8&tl=' +
      tl +
      '&client=tw-ob&q=' +
      encodeURIComponent(cleanText);
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, error: 'Dịch vụ đọc trực tuyến trả về HTTP ' + res.status + '.' };
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('audio')) {
      return { ok: false, error: 'Dữ liệu phản hồi không phải tệp âm thanh.' };
    }
    const buf = await res.arrayBuffer();
    if (!buf || buf.byteLength < 100) {
      return { ok: false, error: 'Tệp âm thanh trả về trống.' };
    }
    return {
      ok: true,
      audioBase64: arrayBufferToBase64(buf),
      mimeType: 'audio/mpeg',
      provider: 'cloud_tts',
      mode: targetLang === 'en-GB' ? 'Trực tuyến en-GB' : targetLang === 'en-US' ? 'Trực tuyến en-US' : 'Trực tuyến vi-VN',
    };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? 'Lỗi tải giọng đọc trực tuyến: ' + err.message : 'Lỗi mạng khi tải giọng đọc.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

async function detectRunningPortableBase(extraCandidates) {
  const candidates = Array.from(
    new Set([...(Array.isArray(extraCandidates) ? extraCandidates : []), ...PORTABLE_HEALTH_BASES])
  ).filter((u) => typeof u === 'string' && (u.startsWith('http://127.0.0.1') || u.startsWith('http://localhost')));

  const probes = candidates.map(async (base) => {
    const cleanBase = base.replace(/\\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 450);
    try {
      const res = await fetch(cleanBase + '/api/health', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res || !res.ok) return '';
      const data = await res.json().catch(() => null);
      return data && data.ok === true && data.portable === true ? cleanBase : '';
    } catch (_e) {
      return '';
    } finally {
      clearTimeout(timer);
    }
  });

  const results = await Promise.all(probes);
  return results.find(Boolean) || '';
}

async function resolvePreferredAppTarget(cfg) {
  const savedUrl = (cfg && cfg.appUrl ? String(cfg.appUrl) : '').trim().replace(/\\/+$/, '');
  const portableBase = await detectRunningPortableBase(savedUrl ? [savedUrl] : []);
  if (portableBase) {
    return { base: portableBase, targetType: 'portable' };
  }
  const isLocalOrDev =
    !savedUrl ||
    savedUrl.startsWith('http://127.0.0.1') ||
    savedUrl.startsWith('http://localhost') ||
    savedUrl.includes('ais-dev-');
  return {
    base: isLocalOrDev ? CLOUD_FALLBACK_URL : savedUrl,
    targetType: 'cloud',
  };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.target === 'offscreen') return false;

  if (msg.type === 'VOICE_VN_OPEN_APP') {
    readSettingsFromStorage(async (cfg) => {
      const resolved = await resolvePreferredAppTarget(cfg);
      const cleanQuery = msg.query ? String(msg.query).replace(/^\\?+/, '') : '';
      const targetUrl = resolved.base + (cleanQuery ? '/?' + cleanQuery : '/');
      chrome.tabs.create({ url: targetUrl }, (tab) => {
        if (chrome.runtime.lastError) {
          sendResponse({
            ok: false,
            error: chrome.runtime.lastError.message,
            fallbackUrl: CLOUD_FALLBACK_URL + (cleanQuery ? '/?' + cleanQuery : '/'),
          });
          return;
        }
        sendResponse({
          ok: true,
          url: targetUrl,
          targetType: resolved.targetType,
          tabId: tab && tab.id ? tab.id : null,
        });
      });
    });
    return true;
  }

  if (msg.type === 'VOICE_VN_GET_DIAGNOSTICS') {
    readSettingsFromStorage((cfg) => {
      const onLine = !(typeof self !== 'undefined' && self.navigator && self.navigator.onLine === false);
      const appUrl = (cfg.appUrl || ${JSON.stringify(cleanUrl)}).replace(/\\/+$/, '');
      if (!chrome.tts) {
        sendResponse({
          ok: true,
          onLine,
          totalVoices: 0,
          viCount: 0,
          enCount: 0,
          localViCount: 0,
          localEnCount: 0,
          viVoiceNames: [],
          hasOffscreen: Boolean(chrome.offscreen),
          appUrl,
          engine: cfg.engine || DEFAULT_SETTINGS.engine,
          voiceId: cfg.voiceId || DEFAULT_SETTINGS.voiceId,
        });
        return;
      }
      chrome.tts.getVoices((voices) => {
        const list = voices || [];
        const allVi = list.filter((v) => isVoiceForLang(v, 'vi-VN'));
        const allEn = list.filter((v) => isVoiceForLang(v, 'en-US') || isVoiceForLang(v, 'en-GB'));
        const localVi = allVi.filter((v) => v.remote !== true);
        const localEn = allEn.filter((v) => v.remote !== true);
        sendResponse({
          ok: true,
          onLine,
          totalVoices: list.length,
          viCount: allVi.length,
          enCount: allEn.length,
          localViCount: localVi.length,
          localEnCount: localEn.length,
          viVoiceNames: allVi.map((v) => v.voiceName || v.lang || 'vi-VN'),
          hasOffscreen: Boolean(chrome.offscreen),
          appUrl,
          engine: cfg.engine || DEFAULT_SETTINGS.engine,
          voiceId: cfg.voiceId || DEFAULT_SETTINGS.voiceId,
        });
      });
    });
    return true;
  }

  // Proxy AI TTS fetch from background service worker — strictly honors locked voiceId & model without jumping to a different speaker
  if (msg.type === 'VOICE_VN_FETCH_TTS') {
    if (typeof self !== 'undefined' && self.navigator && self.navigator.onLine === false) {
      const offlineErr = 'Thiết bị đang ngoại tuyến (không có WiFi/Internet) nên không gọi được AI Gemini.';
      setExtStatus('error', offlineErr, 'gemini');
      sendResponse({ ok: false, offline: true, error: offlineErr });
      return false;
    }
    readSettingsFromStorage(async (cfg) => {
      const primaryBase = (cfg.appUrl || ${JSON.stringify(cleanUrl)}).replace(/\\/+$/, '');
      const lockedVoiceId = normalizeVoiceId(msg.voiceId || cfg.voiceId);
      const lockedModel = msg.preferredModel || '';
      let result = await fetchGeminiTtsWithFallback(primaryBase, msg.text, lockedVoiceId, lockedModel);
      if (!result.ok && primaryBase !== CLOUD_FALLBACK_URL) {
        const retryResult = await fetchGeminiTtsWithFallback(CLOUD_FALLBACK_URL, msg.text, lockedVoiceId, lockedModel);
        if (retryResult.ok) result = retryResult;
      }
      if (result.ok) {
        result.provider = 'gemini_api';
      } else if (result.error) {
        setExtStatus('error', '[AI Gemini] ' + result.error, 'gemini');
      }
      sendResponse(result);
    });
    return true;
  }

  // CSP-proof cloud fallback (locks provider choice across chunks so voice never switches mid-reading)
  if (msg.type === 'VOICE_VN_FETCH_CLOUD_TTS') {
    if (typeof self !== 'undefined' && self.navigator && self.navigator.onLine === false) {
      sendResponse({ ok: false, offline: true, error: 'Đang mất mạng Internet.' });
      return false;
    }
    readSettingsFromStorage(async (cfg) => {
      const lockedVoiceId = normalizeVoiceId(msg.voiceId || cfg.voiceId);
      const meta = getVoiceMeta(lockedVoiceId);
      const targetLang = msg.lang || meta.lang;
      const lockedProvider = msg.lockedCloudProvider || '';

      if (lockedProvider === 'cloud_tts') {
        const directCloud = await fetchCloudFallbackTts(msg.text, targetLang);
        sendResponse(directCloud);
        return;
      }

      const primaryBase = (cfg.appUrl || ${JSON.stringify(cleanUrl)}).replace(/\\/+$/, '');
      let result = await fetchGeminiTtsWithFallback(primaryBase, msg.text, lockedVoiceId, msg.preferredModel || '');
      if (!result.ok && primaryBase !== CLOUD_FALLBACK_URL) {
        const retryResult = await fetchGeminiTtsWithFallback(
          CLOUD_FALLBACK_URL,
          msg.text,
          lockedVoiceId,
          msg.preferredModel || ''
        );
        if (retryResult.ok) result = retryResult;
      }
      if (result.ok) {
        result.provider = 'gemini_api';
        sendResponse(result);
        return;
      }
      if (lockedProvider === 'gemini_api') {
        sendResponse(result);
        return;
      }
      const fallback = await fetchCloudFallbackTts(msg.text, targetLang);
      sendResponse(fallback);
    });
    return true;
  }

  // Play AI/Cloud audio in Extension offscreen document (immune to VnExpress/host CSP)
  if (msg.type === 'VOICE_VN_PLAY_AUDIO') {
    if (sender && sender.tab && sender.tab.id) {
      activePlaybackTabId = sender.tab.id;
    }
    ensureOffscreenDocument()
      .then(() => {
        chrome.runtime.sendMessage(
          {
            target: 'offscreen',
            type: 'VOICE_VN_OFFSCREEN_PLAY',
            playId: msg.playId,
            audioBase64: msg.audioBase64,
            mimeType: msg.mimeType,
            rate: msg.rate,
          },
          (res) => {
            if (chrome.runtime.lastError) {
              sendResponse({
                ok: false,
                fallbackDom: true,
                error: chrome.runtime.lastError.message,
              });
              return;
            }
            sendResponse(res || { ok: false, fallbackDom: true });
          }
        );
      })
      .catch((err) => {
        sendResponse({
          ok: false,
          fallbackDom: true,
          error: err && err.message ? err.message : 'Offscreen không khả dụng.',
        });
      });
    return true;
  }

  if (msg.type === 'VOICE_VN_OFFSCREEN_CONTROL') {
    chrome.runtime.sendMessage(
      {
        target: 'offscreen',
        type: 'VOICE_VN_OFFSCREEN_CONTROL',
        action: msg.action,
        rate: msg.rate,
      },
      () => {
        void chrome.runtime.lastError;
      }
    );
    sendResponse({ ok: true });
    return false;
  }

  if (msg.type === 'VOICE_VN_OFFSCREEN_EVENT') {
    if (activePlaybackTabId) {
      chrome.tabs.sendMessage(activePlaybackTabId, msg, () => {
        void chrome.runtime.lastError;
      });
    }
    return false;
  }

  // Native Chrome/Edge Extension TTS (discovers Vietnamese vi-VN, US English en-US, and British English en-GB voices)
  if (msg.type === 'VOICE_VN_TTS_SPEAK') {
    if (!chrome.tts) {
      sendResponse({ ok: false, available: false, error: 'Trình duyệt không hỗ trợ chrome.tts.' });
      return false;
    }
    chrome.tts.getVoices((voices) => {
      const list = voices || [];
      const isOffline = typeof self !== 'undefined' && self.navigator && self.navigator.onLine === false;
      const meta = getVoiceMeta(msg.voiceId);
      const targetLang = msg.lang || meta.lang;
      const strictForLang = list.filter((v) => isVoiceForLang(v, targetLang));
      const fallbackEn =
        targetLang === 'en-GB' && strictForLang.length === 0
          ? list.filter((v) => isVoiceForLang(v, 'en-US') || ((v.lang || '').toLowerCase().startsWith('en')))
          : [];
      const allForLang = strictForLang.length ? strictForLang : fallbackEn;
      const localForLang = allForLang.filter((v) => v.remote !== true);
      const langVoices = isOffline ? localForLang : (localForLang.length ? localForLang : allForLang);

      if (!langVoices.length) {
        const langLabel =
          targetLang === 'en-GB'
            ? 'tiếng Anh-Anh (en-GB)'
            : targetLang === 'en-US'
              ? 'tiếng Anh-Mỹ (en-US)'
              : 'tiếng Việt (vi-VN)';
        const reason = isOffline
          ? 'Thiết bị đang ngoại tuyến và trình duyệt chỉ thấy ' + localForLang.length + '/' + allForLang.length + ' giọng ' + langLabel + ' cục bộ (tổng ' + list.length + ' giọng trên máy).'
          : 'chrome.tts không thấy giọng ' + langLabel + ' (0/' + list.length + ' giọng trên máy).';
        sendResponse({
          ok: false,
          available: false,
          totalVoices: list.length,
          langCount: allForLang.length,
          localLangCount: localForLang.length,
          error: reason,
        });
        return;
      }

      const chosen = pickBestChromeVoice(langVoices, meta.id, msg.lockedVoiceName || '');
      const isRemoteVoice = chosen.remote === true;
      const clampedRate = Math.max(0.5, Math.min(2.0, Number(msg.rate) || 1.0));
      const clampedPitch = isRemoteVoice ? 1.0 : Math.max(0.5, Math.min(2.0, Number(msg.pitch) || 1.0));

      let settled = false;
      let started = false;
      let fallbackAttempted = false;

      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(startGuardTimer);
        clearTimeout(maxDurationTimer);
        sendResponse(payload);
      };

      const speakAttempt = (useVoiceName) => {
        const opts = {
          lang: targetLang,
          rate: clampedRate,
          pitch: clampedPitch,
          enqueue: false,
          onEvent: (event) => {
            if (settled) return;
            if (event.type === 'start' || event.type === 'word' || event.type === 'sentence') {
              started = true;
              clearTimeout(startGuardTimer);
              return;
            }
            if (event.type === 'end' || event.type === 'interrupted' || event.type === 'cancelled') {
              finish({
                ok: true,
                available: true,
                eventType: event.type,
                voiceName: useVoiceName && chosen.voiceName ? chosen.voiceName : targetLang,
              });
              return;
            }
            if (event.type === 'error') {
              if (useVoiceName && !fallbackAttempted) {
                fallbackAttempted = true;
                speakAttempt(false);
                return;
              }
              finish({
                ok: false,
                available: false,
                eventType: 'error',
                voiceName: chosen.voiceName,
                error:
                  'Lỗi chrome.tts (' +
                  (chosen.voiceName || targetLang) +
                  '): ' +
                  (event.errorMessage || 'không rõ nguyên nhân'),
              });
            }
          },
        };
        if (useVoiceName && chosen.voiceName) {
          opts.voiceName = chosen.voiceName;
        }
        chrome.tts.stop();
        chrome.tts.speak(msg.text, opts, () => {
          if (chrome.runtime.lastError && !settled) {
            if (useVoiceName && !fallbackAttempted) {
              fallbackAttempted = true;
              speakAttempt(false);
              return;
            }
            finish({
              ok: false,
              available: false,
              error: 'Lỗi gọi chrome.tts.speak: ' + chrome.runtime.lastError.message,
            });
          }
        });
      };

      const startGuardTimer = setTimeout(() => {
        if (!started && !settled) {
          chrome.tts.stop();
          finish({
            ok: false,
            available: false,
            error:
              'Giọng chrome.tts (' +
              (chosen.voiceName || targetLang) +
              ') không phản hồi âm thanh.',
          });
        }
      }, 2200);

      const maxDurationTimer = setTimeout(() => {
        if (!settled) {
          chrome.tts.stop();
          finish({
            ok: false,
            available: false,
            error: 'Quá thời gian phát câu với chrome.tts.',
          });
        }
      }, 25000);

      speakAttempt(true);
    });
    return true;
  }

  if (msg.type === 'VOICE_VN_TTS_STOP') {
    if (chrome.tts) {
      chrome.tts.stop();
    }
    chrome.runtime.sendMessage(
      { target: 'offscreen', type: 'VOICE_VN_OFFSCREEN_CONTROL', action: 'stop' },
      () => {
        void chrome.runtime.lastError;
      }
    );
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
`;

  const contentJs = `(() => {
  const INSTANCE_ID =
    (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id ? chrome.runtime.id : 'ext') +
    '::1.8.0';

  if (window.__voiceVnInstanceId === INSTANCE_ID) {
    try {
      if (chrome.runtime && chrome.runtime.id && document.getElementById('voice-vn-extension-host')) {
        return;
      }
    } catch (_e) {}
  }

  if (typeof window.__voiceVnTeardown === 'function') {
    try {
      window.__voiceVnTeardown();
    } catch (_e) {}
  }
  const staleHost = document.getElementById('voice-vn-extension-host');
  if (staleHost && staleHost.parentNode) {
    staleHost.parentNode.removeChild(staleHost);
  }
  window.__voiceVnInstanceId = INSTANCE_ID;
  window.__voiceVnInjected = true;

  const VOICES = [
    { id: 'mai-linh', name: 'Mai Linh (Nữ Bắc)', lang: 'vi-VN', gender: 'female', ageGroup: 'adult', pitch: 1.04, rateOffset: 0 },
    { id: 'ngoc-ha', name: 'Ngọc Hà (Nữ Nam)', lang: 'vi-VN', gender: 'female', ageGroup: 'adult', pitch: 1.1, rateOffset: -0.04 },
    { id: 'minh-quan', name: 'Minh Quân (Nam Bắc)', lang: 'vi-VN', gender: 'male', ageGroup: 'adult', pitch: 0.9, rateOffset: 0.04 },
    { id: 'gia-bao', name: 'Gia Bảo (Nam Nam)', lang: 'vi-VN', gender: 'male', ageGroup: 'adult', pitch: 0.95, rateOffset: -0.02 },
    { id: 'hoang-dung', name: 'Hoàng Dũng (Trầm)', lang: 'vi-VN', gender: 'male', ageGroup: 'adult', pitch: 0.82, rateOffset: -0.08 },
    { id: 'nam-minh', name: 'Nam Minh (Nam Neural)', lang: 'vi-VN', gender: 'male', ageGroup: 'adult', pitch: 0.94, rateOffset: 0 },
    { id: 'minh-quang', name: 'Minh Quang (Nam Trầm)', lang: 'vi-VN', gender: 'male', ageGroup: 'adult', pitch: 0.86, rateOffset: -0.03 },
    { id: 'hoai-my', name: 'Hoài My (Nữ Dịu)', lang: 'vi-VN', gender: 'female', ageGroup: 'adult', pitch: 1.06, rateOffset: -0.02 },
    { id: 'us-female', name: 'Emily (Anh Mỹ)', lang: 'en-US', gender: 'female', ageGroup: 'adult', pitch: 1.04, rateOffset: 0 },
    { id: 'us-male', name: 'Ryan (Anh Mỹ)', lang: 'en-US', gender: 'male', ageGroup: 'adult', pitch: 0.94, rateOffset: 0 },
    { id: 'gb-female', name: 'Charlotte (Anh Anh)', lang: 'en-GB', gender: 'female', ageGroup: 'adult', pitch: 1.04, rateOffset: -0.01 },
    { id: 'gb-male', name: 'Oliver (Anh Anh)', lang: 'en-GB', gender: 'male', ageGroup: 'adult', pitch: 0.92, rateOffset: -0.01 },
    { id: 'us-boy', name: 'Leo (Bé Trai Mỹ)', lang: 'en-US', gender: 'male', ageGroup: 'child', pitch: 1.42, rateOffset: 0.02 },
    { id: 'us-girl', name: 'Lily (Bé Gái Mỹ)', lang: 'en-US', gender: 'female', ageGroup: 'child', pitch: 1.52, rateOffset: 0.02 },
  ];

  let settings = {
    voiceId: 'mai-linh',
    engine: 'offline-clone',
    rate: 1.0,
    pitch: 1.0,
    showSelectionButton: true,
    appUrl: ${JSON.stringify(cleanUrl)},
  };

  function normalizeEngineVal(val) {
    if (val === 'gemini' || val === 'browser' || val === 'offline-clone') return val;
    return 'offline-clone';
  }

  function normalizeVoiceVal(val) {
    return VOICES.some((v) => v.id === val) ? val : 'mai-linh';
  }

  let activeSessionLock = null;
  let resolveSettingsReady = null;
  const settingsReadyPromise = new Promise((resolve) => {
    resolveSettingsReady = resolve;
  });
  setTimeout(() => {
    if (resolveSettingsReady) resolveSettingsReady();
  }, 350);

  function hydrateSettings() {
    const keys = Object.keys(settings);
    try {
      chrome.storage.local.get(keys, (localSaved) => {
        const localObj = !chrome.runtime.lastError && localSaved ? localSaved : {};
        chrome.storage.sync.get(keys, (syncSaved) => {
          const syncObj = !chrome.runtime.lastError && syncSaved ? syncSaved : {};
          settings = { ...settings, ...syncObj, ...localObj };
          settings.engine = normalizeEngineVal(settings.engine);
          settings.voiceId = normalizeVoiceVal(settings.voiceId);
          if (!activeSessionLock) syncPlayerUI();
          if (resolveSettingsReady) resolveSettingsReady();
        });
      });
    } catch (_e) {
      if (resolveSettingsReady) resolveSettingsReady();
    }
  }
  hydrateSettings();

  function saveSettingPatch(patch) {
    try {
      chrome.storage.local.set(patch, () => {
        void chrome.runtime.lastError;
      });
      chrome.storage.sync.set(patch, () => {
        void chrome.runtime.lastError;
      });
    } catch (_e) {}
  }

  const onStorageChanged = (changes, areaName) => {
    if (areaName && areaName !== 'sync' && areaName !== 'local') return;
    let changed = false;
    for (const [k, v] of Object.entries(changes)) {
      if (k === 'lastStatus') continue;
      if (v && Object.prototype.hasOwnProperty.call(settings, k)) {
        settings[k] =
          k === 'engine'
            ? normalizeEngineVal(v.newValue)
            : k === 'voiceId'
              ? normalizeVoiceVal(v.newValue)
              : v.newValue;
        changed = true;
      }
    }
    // Never overwrite locked UI/voice while an active selection/article session is reading
    if (changed && !activeSessionLock) syncPlayerUI();
  };
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(onStorageChanged);
  }

  function reportExtStatus(level, text) {
    try {
      chrome.storage.local.set(
        {
          lastStatus: {
            level: level || 'info',
            text: String(text || ''),
            source: window.location.hostname || 'page',
            timestamp: Date.now(),
          },
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch (_e) {}
  }

  // Shadow DOM host strongly isolated from aggressive website CSS rules
  const host = document.createElement('div');
  host.id = 'voice-vn-extension-host';
  host.style.cssText =
    'all:initial !important;display:block !important;position:fixed !important;z-index:2147483647 !important;top:0 !important;left:0 !important;width:0 !important;height:0 !important;overflow:visible !important;pointer-events:none !important;';
  (document.body || document.documentElement).appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = \`
    :host { all: initial; color-scheme: light; }
    *, *::before, *::after { box-sizing: border-box; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
    .sel-pill {
      position: fixed;
      pointer-events: auto;
      display: none;
      align-items: center;
      gap: 6px;
      background: #0F766E;
      color: #ffffff;
      border: 1px solid rgba(255,255,255,0.28);
      border-radius: 999px;
      padding: 7px 14px;
      font-size: 13px;
      font-weight: 600;
      line-height: 1.2;
      box-shadow: 0 10px 26px rgba(15, 23, 42, 0.3);
      cursor: pointer;
      white-space: nowrap;
      transition: transform 0.15s ease, background 0.15s ease;
    }
    .sel-pill:hover { background: #115E59; transform: translateY(-1px); }
    .player {
      position: fixed;
      right: 18px;
      bottom: 18px;
      width: 376px;
      max-width: calc(100vw - 24px);
      max-height: calc(100vh - 32px);
      overflow-y: auto;
      background: #ffffff;
      color: #0f172a;
      color-scheme: light;
      border: 1px solid #cbd5e1;
      border-radius: 16px;
      box-shadow: 0 20px 48px rgba(15, 23, 42, 0.24);
      padding: 14px;
      pointer-events: auto;
      display: none;
      flex-direction: column;
      gap: 10px;
    }
    .hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .brand { font-size: 13.5px; font-weight: 700; color: #0F766E; }
    .status { font-size: 11.5px; color: #475569; margin-top: 2px; line-height: 1.35; }
    .warn {
      display: none;
      background: #fef2f2;
      color: #991b1b;
      border: 1px solid #fecaca;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 11.5px;
      line-height: 1.45;
      word-break: break-word;
    }
    .close-btn {
      background: transparent; border: none; color: #64748b;
      width: 28px; height: 28px; border-radius: 8px; cursor: pointer; font-size: 17px;
      display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
    }
    .close-btn:hover { background: #f1f5f9; color: #0f172a; }
    .sentence-box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 12px;
      font-size: 13.5px;
      line-height: 1.55;
      color: #1e293b;
      max-height: 112px;
      overflow-y: auto;
    }
    .controls { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .btn {
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #0f172a;
      border-radius: 10px;
      padding: 7px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      line-height: 1.2;
    }
    .btn:hover { background: #f1f5f9; }
    .btn-primary {
      background: #0F766E;
      color: #ffffff;
      border-color: #0F766E;
      flex: 1;
    }
    .btn-primary:hover { background: #115E59; }
    .btn-danger {
      border-color: #fecaca;
      color: #b91c1c;
      background: #fef2f2;
    }
    .btn-danger:hover { background: #fee2e2; }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; align-items: end; }
    .row > div { min-width: 0; }
    select, input[type="range"] { width: 100%; max-width: 100%; }
    select {
      padding: 6px 8px; border-radius: 8px; border: 1px solid #cbd5e1;
      font-size: 12px; background: #ffffff; color: #0f172a;
    }
    input[type="range"] { accent-color: #0F766E; height: 28px; margin: 0; }
    .lbl { font-size: 11px; font-weight: 600; color: #475569; margin-bottom: 3px; display: flex; justify-content: space-between; gap: 4px; }
    .footer-links { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 11.5px; padding-top: 2px; border-top: 1px solid #f1f5f9; }
    .link-btn { background: none; border: none; color: #0F766E; font-weight: 600; cursor: pointer; padding: 3px 0; font-size: 11.5px; }
    .link-btn:hover { text-decoration: underline; }
  \`;
  shadow.appendChild(styleEl);

  const selBtn = document.createElement('button');
  selBtn.className = 'sel-pill';
  selBtn.type = 'button';
  selBtn.textContent = 'Đọc tiếng Việt';
  shadow.appendChild(selBtn);

  const player = document.createElement('div');
  player.className = 'player';
  player.innerHTML = \`
    <div class="hdr">
      <div style="min-width:0">
        <div class="brand">@Voice VN</div>
        <div class="status" id="vv-status">Sẵn sàng</div>
      </div>
      <button class="close-btn" id="vv-close" title="Đóng và dừng đọc" type="button">×</button>
    </div>
    <div class="warn" id="vv-warn"></div>
    <div class="sentence-box" id="vv-sentence"></div>
    <div class="controls">
      <button class="btn" id="vv-prev" type="button">Trước</button>
      <button class="btn btn-primary" id="vv-play" type="button">Tạm dừng</button>
      <button class="btn" id="vv-next" type="button">Sau</button>
      <button class="btn btn-danger" id="vv-stop" type="button">Dừng hẳn</button>
    </div>
    <div class="row">
      <div>
        <div class="lbl"><span>Giọng đọc (14)</span></div>
        <select id="vv-voice"></select>
      </div>
      <div>
        <div class="lbl"><span>Động cơ</span></div>
        <select id="vv-engine">
          <option value="offline-clone">Tự động (Ổn định)</option>
          <option value="gemini">AI Gemini (Cố định)</option>
          <option value="browser">Trình duyệt (Việt/Anh)</option>
        </select>
      </div>
    </div>
    <div class="row">
      <div>
        <div class="lbl"><span>Tốc độ</span><span id="vv-rate-val">1.0x</span></div>
        <input type="range" id="vv-rate" min="0.6" max="2.5" step="0.05" value="1.0" />
      </div>
      <div>
        <div class="lbl"><span>Hẹn giờ</span></div>
        <select id="vv-timer">
          <option value="0">Không hẹn</option>
          <option value="5">5 phút</option>
          <option value="15">15 phút</option>
          <option value="30">30 phút</option>
        </select>
      </div>
    </div>
    <div class="footer-links">
      <button class="link-btn" id="vv-read-page" type="button">Đọc toàn bài trên trang</button>
      <button class="link-btn" id="vv-open-app" type="button">Mở trong @Voice VN</button>
    </div>
  \`;
  shadow.appendChild(player);

  const voiceSelect = shadow.getElementById('vv-voice');
  VOICES.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v.id;
    opt.textContent = v.name;
    voiceSelect.appendChild(opt);
  });

  const statusEl = shadow.getElementById('vv-status');
  const warnEl = shadow.getElementById('vv-warn');
  const sentenceEl = shadow.getElementById('vv-sentence');
  const playBtn = shadow.getElementById('vv-play');
  const prevBtn = shadow.getElementById('vv-prev');
  const nextBtn = shadow.getElementById('vv-next');
  const stopBtn = shadow.getElementById('vv-stop');
  const closeBtn = shadow.getElementById('vv-close');
  const engineSelect = shadow.getElementById('vv-engine');
  const rateInput = shadow.getElementById('vv-rate');
  const rateValEl = shadow.getElementById('vv-rate-val');
  const timerSelect = shadow.getElementById('vv-timer');
  const readPageBtn = shadow.getElementById('vv-read-page');
  const openAppBtn = shadow.getElementById('vv-open-app');

  let sentences = [];
  let currentIndex = 0;
  let isPlaying = false;
  let isPaused = false;
  let activeAudio = null;
  let activeAudioUrl = null;
  let activeOffscreenPlayId = null;
  let offscreenWaiters = new Map();
  let playRunId = 0;
  let lastSelectedText = '';
  let sleepTimeout = null;
  let activeModeLabel = '';
  let pauseResolve = null;
  let activeChunkResolve = null;
  let abortedForPause = false;
  let activeSpeechTimer = null;

  // Split into sentence chunks AND short <= 160-char clauses so TTS never hangs and Pause/Stop is instant
  function splitSentences(text) {
    const rawSentences = text
      .replace(/\\s+/g, ' ')
      .trim()
      .split(/(?<=[.!?…]+)\\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const chunks = [];
    for (const s of rawSentences) {
      if (s.length <= 160) {
        chunks.push(s);
        continue;
      }
      const subParts = s.split(/(?<=[,;:])\\s+/);
      let buffer = '';
      for (const part of subParts) {
        if ((buffer + ' ' + part).trim().length <= 160) {
          buffer = (buffer + ' ' + part).trim();
        } else {
          if (buffer) chunks.push(buffer);
          if (part.length <= 160) {
            buffer = part;
          } else {
            const words = part.split(/\\s+/);
            let wBuf = '';
            for (const w of words) {
              if ((wBuf + ' ' + w).trim().length <= 160) {
                wBuf = (wBuf + ' ' + w).trim();
              } else {
                if (wBuf) chunks.push(wBuf);
                wBuf = w;
              }
            }
            buffer = wBuf;
          }
        }
      }
      if (buffer) chunks.push(buffer);
    }
    return chunks;
  }

  function openAppWithMode(forceOfflineClone) {
    const lockedVoice = activeSessionLock ? activeSessionLock.voiceId : settings.voiceId;
    const lockedEngine = forceOfflineClone
      ? 'offline-clone'
      : activeSessionLock
        ? activeSessionLock.engine
        : settings.engine;
    const fullText = sentences.join(' ');
    const queryParts = [
      'voiceId=' + encodeURIComponent(normalizeVoiceVal(lockedVoice)),
      'engine=' + encodeURIComponent(normalizeEngineVal(lockedEngine)),
    ];
    if (fullText.trim()) {
      queryParts.push(
        'importText=' + encodeURIComponent(fullText.slice(0, 6000)),
        'title=' + encodeURIComponent(document.title || 'Bài viết web')
      );
    }
    const query = queryParts.join('&');
    const fallbackUrl = ${JSON.stringify(cleanUrl)} + '/?' + query;
    try {
      chrome.runtime.sendMessage({ type: 'VOICE_VN_OPEN_APP', query }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          window.open(fallbackUrl, '_blank', 'noopener');
        }
      });
    } catch (_e) {
      window.open(fallbackUrl, '_blank', 'noopener');
    }
  }

  function showWarning(msg, showOfflineCloneCta) {
    warnEl.textContent = '';
    if (!msg) {
      warnEl.style.display = 'none';
      return;
    }
    warnEl.style.display = 'block';
    const textDiv = document.createElement('div');
    textDiv.textContent = msg;
    warnEl.appendChild(textDiv);
    if (showOfflineCloneCta) {
      const actionBtn = document.createElement('button');
      actionBtn.type = 'button';
      actionBtn.className = 'btn btn-primary';
      actionBtn.style.marginTop = '8px';
      actionBtn.style.width = '100%';
      actionBtn.textContent = 'Mở đọc bằng Clone Offline (@Voice VN)';
      actionBtn.addEventListener('click', () => openAppWithMode(true));
      warnEl.appendChild(actionBtn);
    }
  }

  function syncPlayerUI() {
    const displayedVoice = activeSessionLock ? activeSessionLock.voiceId : settings.voiceId;
    const displayedEngine = activeSessionLock ? activeSessionLock.engine : settings.engine;
    const displayedRate = activeSessionLock ? activeSessionLock.rate : settings.rate;
    voiceSelect.value = normalizeVoiceVal(displayedVoice);
    engineSelect.value = normalizeEngineVal(displayedEngine);
    rateInput.value = String(displayedRate || 1.0);
    rateValEl.textContent = Number(displayedRate || 1.0).toFixed(2).replace(/\\.00$/, '.0') + 'x';
    if (sentences.length > 0) {
      sentenceEl.textContent = sentences[currentIndex] || '';
      const stateText = isPlaying ? (isPaused ? 'Đã tạm dừng' : 'Đang đọc') : 'Đã dừng';
      const engineSuffix = activeModeLabel ? ' (' + activeModeLabel + ')' : '';
      statusEl.textContent =
        stateText + engineSuffix + ' · Đoạn ' + (currentIndex + 1) + '/' + sentences.length;
    }
    if (!isPlaying) {
      playBtn.textContent = 'Đọc lại';
    } else if (isPaused) {
      playBtn.textContent = 'Tiếp tục';
    } else {
      playBtn.textContent = 'Tạm dừng';
    }
  }

  function cleanupDomAudio() {
    if (activeAudio) {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      try {
        activeAudio.pause();
        activeAudio.removeAttribute('src');
        activeAudio.load();
      } catch (_e) {}
      activeAudio = null;
    }
    if (activeAudioUrl) {
      try {
        URL.revokeObjectURL(activeAudioUrl);
      } catch (_e) {}
      activeAudioUrl = null;
    }
  }

  function abortActiveAudioAndSpeech() {
    if (activeSpeechTimer) {
      clearTimeout(activeSpeechTimer);
      activeSpeechTimer = null;
    }
    cleanupDomAudio();
    if (activeOffscreenPlayId) {
      const pid = activeOffscreenPlayId;
      activeOffscreenPlayId = null;
      const waiter = offscreenWaiters.get(pid);
      if (waiter) {
        offscreenWaiters.delete(pid);
        waiter.resolve();
      }
      try {
        chrome.runtime.sendMessage({ type: 'VOICE_VN_OFFSCREEN_CONTROL', action: 'stop' });
      } catch (_e) {}
    }
    try {
      chrome.runtime.sendMessage({ type: 'VOICE_VN_TTS_STOP' });
    } catch (_e) {}
    if (window.speechSynthesis) {
      try {
        window.speechSynthesis.resume();
        window.speechSynthesis.cancel();
      } catch (_e) {}
    }
    window.__voiceVnUtteranceRef = null;
    if (activeChunkResolve) {
      const r = activeChunkResolve;
      activeChunkResolve = null;
      r();
    }
  }

  function stopPlayback() {
    playRunId += 1;
    isPlaying = false;
    isPaused = false;
    abortedForPause = false;
    activeSessionLock = null;
    if (pauseResolve) {
      const pr = pauseResolve;
      pauseResolve = null;
      pr();
    }
    abortActiveAudioAndSpeech();
    syncPlayerUI();
  }

  function waitIfPaused(myRun) {
    if (!isPaused || myRun !== playRunId) return Promise.resolve();
    return new Promise((resolve) => {
      pauseResolve = resolve;
    });
  }

  let chunkToken = 0;

  function isVoiceObjForLang(v, targetLang) {
    const lang = (v.lang || '').toLowerCase();
    const name = (v.name || '').toLowerCase();
    if (targetLang === 'en-GB') {
      return (
        lang === 'en-gb' ||
        lang === 'en_gb' ||
        lang.startsWith('en-gb') ||
        name.includes('united kingdom') ||
        name.includes('british')
      );
    }
    if (targetLang === 'en-US') {
      return lang === 'en-us' || lang === 'en_us' || lang.startsWith('en-us') || lang === 'en';
    }
    return (
      lang === 'vi' ||
      lang.startsWith('vi-') ||
      lang.startsWith('vi_') ||
      name.includes('vietnam') ||
      name.includes('tiếng việt') ||
      name.includes('tieng viet') ||
      name.includes('hoaimy') ||
      name.includes('namminh')
    );
  }

  function pickPreferredWebVoice(langVoices, voiceId, lockedVoice) {
    if (lockedVoice) {
      const exact = langVoices.find(
        (v) => v === lockedVoice || (lockedVoice.voiceURI && v.voiceURI === lockedVoice.voiceURI) || v.name === lockedVoice.name
      );
      if (exact) return exact;
    }
    const meta = VOICES.find((v) => v.id === voiceId) || VOICES[0];
    const wantFemale = meta.gender === 'female';
    const genderFiltered = langVoices.filter((v) => {
      const n = (v.name || '').toLowerCase();
      const isF =
        n.includes('hoaimy') ||
        n.includes('hoai my') ||
        n.includes('female') ||
        n.includes('linh') ||
        n.includes('ha') ||
        n.includes('nữ') ||
        n.includes('aria') ||
        n.includes('jenny') ||
        n.includes('ava') ||
        n.includes('emma') ||
        n.includes('emily') ||
        n.includes('charlotte') ||
        n.includes('libby') ||
        n.includes('sonia') ||
        n.includes('hazel') ||
        n.includes('lily') ||
        n.includes('ana') ||
        n.includes('zira') ||
        n.includes('samantha');
      const isM =
        n.includes('namminh') ||
        n.includes('nam minh') ||
        n.includes('male') ||
        n.includes('an') ||
        n.includes('nam') ||
        n.includes('guy') ||
        n.includes('andrew') ||
        n.includes('ryan') ||
        n.includes('oliver') ||
        n.includes('george') ||
        n.includes('daniel') ||
        n.includes('david') ||
        n.includes('mark');
      if (wantFemale) return isF || !isM;
      return isM || !isF;
    });
    const pool = genderFiltered.length ? genderFiltered : langVoices;
    const onlinePreferred = navigator.onLine !== false ? pool : pool.filter((v) => v.localService === true);
    const finalPool = onlinePreferred.length ? onlinePreferred : pool;
    const sameLangVoices = VOICES.filter((v) => v.lang === meta.lang);
    const idx = Math.max(0, sameLangVoices.findIndex((v) => v.id === meta.id));
    return finalPool[idx % finalPool.length];
  }

  function waitForWebVoicesByLang(targetLang) {
    return new Promise((resolve) => {
      if (!window.speechSynthesis) return resolve([]);
      const checkVoices = () => {
        const all = window.speechSynthesis.getVoices() || [];
        const strict = all.filter((v) => isVoiceObjForLang(v, targetLang));
        const fallback =
          targetLang === 'en-GB' && strict.length === 0
            ? all.filter((v) => isVoiceObjForLang(v, 'en-US') || ((v.lang || '').toLowerCase().startsWith('en')))
            : [];
        const matched = strict.length ? strict : fallback;
        return navigator.onLine === false ? matched.filter((v) => v.localService === true) : matched;
      };
      const immediate = checkVoices();
      if (immediate.length > 0) return resolve(immediate);

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        try {
          window.speechSynthesis.removeEventListener('voiceschanged', finish);
        } catch (_e) {}
        resolve(checkVoices());
      };
      try {
        window.speechSynthesis.addEventListener('voiceschanged', finish);
      } catch (_e) {}
      setTimeout(finish, 600);
    });
  }

  function speakWithChromeTts(text, runId, session, onStarted) {
    return new Promise((resolve) => {
      if (runId !== playRunId || abortedForPause) return resolve({ available: true });
      const voiceMeta = VOICES.find((v) => v.id === session.voiceId) || VOICES[0];
      const myToken = ++chunkToken;
      let startedNotified = false;
      const fallbackLabel = session.lockedChromeVoiceName || voiceMeta.name;
      const startTimer = setTimeout(() => {
        if (!startedNotified && myToken === chunkToken && runId === playRunId && !abortedForPause) {
          startedNotified = true;
          if (onStarted) onStarted(fallbackLabel);
        }
      }, 900);
      activeChunkResolve = () => {
        clearTimeout(startTimer);
        resolve({ available: true, voiceName: session.lockedChromeVoiceName });
      };
      chrome.runtime.sendMessage(
        {
          type: 'VOICE_VN_TTS_SPEAK',
          text,
          voiceId: session.voiceId,
          lang: session.lang,
          lockedVoiceName: session.lockedChromeVoiceName || '',
          rate: Math.max(0.5, Math.min(2.0, session.rate + voiceMeta.rateOffset)),
          pitch: Math.max(0.5, Math.min(2.0, settings.pitch * voiceMeta.pitch)),
        },
        (res) => {
          clearTimeout(startTimer);
          const runtimeErr = chrome.runtime.lastError ? chrome.runtime.lastError.message : '';
          if (myToken !== chunkToken) return;
          activeChunkResolve = null;
          if (!res || !res.available) {
            resolve({
              available: false,
              error: (res && res.error) || runtimeErr || 'chrome.tts không khả dụng.',
            });
          } else {
            if (res.voiceName && !session.lockedChromeVoiceName) {
              session.lockedChromeVoiceName = res.voiceName;
            }
            if (!startedNotified && onStarted) {
              startedNotified = true;
              onStarted(res.voiceName || fallbackLabel);
            }
            resolve({ available: true, voiceName: res.voiceName });
          }
        }
      );
    });
  }

  async function speakWithWebSpeech(text, runId, session, onStarted) {
    const langVoices = await waitForWebVoicesByLang(session.lang);
    if (runId !== playRunId || abortedForPause) return { available: true };
    if (!langVoices.length) {
      const totalWeb = window.speechSynthesis ? window.speechSynthesis.getVoices().length : 0;
      return {
        available: false,
        error: 'Trình duyệt có ' + totalWeb + ' giọng WebSpeech nhưng 0 giọng ' + session.lang + '.',
      };
    }

    return new Promise((resolve) => {
      const utter = new SpeechSynthesisUtterance(text);
      const voiceMeta = VOICES.find((v) => v.id === session.voiceId) || VOICES[0];
      const chosenVoice = pickPreferredWebVoice(langVoices, session.voiceId, session.lockedWebVoice);
      if (chosenVoice && !session.lockedWebVoice) {
        session.lockedWebVoice = chosenVoice;
      }
      const isOnlineNeural = chosenVoice && chosenVoice.localService === false;

      utter.voice = chosenVoice;
      utter.lang = session.lang;
      // Microsoft Edge Online Neural voices fail if pitch !== 1.0
      utter.pitch = isOnlineNeural ? 1.0 : Math.max(0.5, Math.min(2.0, settings.pitch * voiceMeta.pitch));
      utter.rate = Math.max(0.5, Math.min(2.0, session.rate + (isOnlineNeural ? 0 : voiceMeta.rateOffset)));

      // Prevent Chromium/Edge garbage collector from destroying active utterance mid-speech
      window.__voiceVnUtteranceRef = utter;

      let finished = false;
      let started = false;
      let startGuard = null;
      let watchdog = null;

      const finish = (result) => {
        if (finished) return;
        finished = true;
        clearTimeout(startGuard);
        clearTimeout(watchdog);
        if (activeSpeechTimer) {
          clearTimeout(activeSpeechTimer);
          activeSpeechTimer = null;
        }
        window.__voiceVnUtteranceRef = null;
        activeChunkResolve = null;
        resolve(result);
      };

      activeChunkResolve = () => finish({ available: true, voiceName: chosenVoice ? chosenVoice.name : session.lang });

      utter.onstart = () => {
        started = true;
        clearTimeout(startGuard);
        if (onStarted && !finished) {
          onStarted(chosenVoice ? chosenVoice.name : voiceMeta.name);
        }
      };

      utter.onend = () =>
        finish({ available: true, voiceName: chosenVoice ? chosenVoice.name : voiceMeta.name });

      utter.onerror = (ev) => {
        const errCode = ev && ev.error ? ev.error : 'unknown';
        if (abortedForPause || errCode === 'canceled' || errCode === 'interrupted') {
          finish({ available: true, voiceName: chosenVoice ? chosenVoice.name : voiceMeta.name });
          return;
        }
        finish({
          available: false,
          error: 'Web SpeechSynthesis bị lỗi (' + errCode + ')',
        });
      };

      startGuard = setTimeout(() => {
        if (!started && !finished) {
          try {
            window.speechSynthesis.cancel();
          } catch (_e) {}
          finish({
            available: false,
            error: 'Giọng trình duyệt (' + (chosenVoice ? chosenVoice.name : session.lang) + ') không phát được âm thanh.',
          });
        }
      }, 3200);

      watchdog = setTimeout(() => {
        try {
          window.speechSynthesis.cancel();
        } catch (_e) {}
        finish({
          available: false,
          error: 'Web SpeechSynthesis quá thời gian phát 22 giây.',
        });
      }, 22000);

      const triggerSpeak = () => {
        if (finished || runId !== playRunId || abortedForPause) {
          return finish({ available: true });
        }
        try {
          window.speechSynthesis.resume();
          window.speechSynthesis.speak(utter);
        } catch (err) {
          finish({
            available: false,
            error: err && err.message ? err.message : 'Lỗi gọi speechSynthesis.speak.',
          });
        }
      };

      // Avoid Chromium/Edge race bug where synchronous cancel() kills subsequent speak()
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
        activeSpeechTimer = setTimeout(triggerSpeak, 65);
      } else {
        triggerSpeak();
      }
    });
  }

  async function speakWithBrowserPinned(text, runId, session, onStarted) {
    // If chunk 0 already locked to a sub-provider, stay on that exact sub-provider across all chunks
    if (session.lockedBrowserSubProvider !== 'chrome_tts') {
      const webRes = await speakWithWebSpeech(text, runId, session, onStarted);
      if (runId !== playRunId || abortedForPause) return;
      if (webRes.available) {
        session.lockedBrowserSubProvider = 'webspeech';
        activeModeLabel = webRes.voiceName || session.lang;
        return;
      }
      if (session.lockedBrowserSubProvider === 'webspeech') {
        throw new Error(webRes.error || 'Giọng trình duyệt đã khóa bị gián đoạn.');
      }
    }

    const chromeRes = await speakWithChromeTts(text, runId, session, onStarted);
    if (runId !== playRunId || abortedForPause) return;
    if (chromeRes.available) {
      session.lockedBrowserSubProvider = 'chrome_tts';
      activeModeLabel = chromeRes.voiceName || session.lang;
      return;
    }

    throw new Error(chromeRes.error || 'Không tìm thấy giọng ' + session.lang + ' trên trình duyệt.');
  }

  function playBase64AudioInDom(base64, mimeType, myToken, runId, session, onStarted, modeName) {
    return new Promise((resolve, reject) => {
      try {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
        const objUrl = URL.createObjectURL(blob);
        activeAudioUrl = objUrl;
        const audio = new Audio(objUrl);
        audio.playbackRate = Math.max(0.5, Math.min(2.5, Number(session.rate) || 1.0));
        activeAudio = audio;

        const finishAudio = () => {
          cleanupDomAudio();
          if (myToken === chunkToken) activeChunkResolve = null;
          resolve();
        };
        activeChunkResolve = finishAudio;
        audio.onended = finishAudio;
        audio.onerror = () => {
          const code = audio.error ? audio.error.code : 0;
          cleanupDomAudio();
          if (myToken === chunkToken) activeChunkResolve = null;
          reject(new Error('Trang web chặn phát âm thanh hoặc lỗi giải mã audio (mã ' + code + ').'));
        };
        audio
          .play()
          .then(() => {
            if (onStarted) onStarted(modeName || 'Audio');
          })
          .catch((err) => {
            cleanupDomAudio();
            if (myToken === chunkToken) activeChunkResolve = null;
            reject(
              new Error(
                'Trình duyệt trên trang chặn tự phát âm thanh: ' +
                  (err && err.message ? err.message : 'NotAllowedError')
              )
            );
          });
      } catch (err) {
        cleanupDomAudio();
        reject(err);
      }
    });
  }

  function playViaOffscreen(audioBase64, mimeType, myToken, runId, session, onStarted, modeName) {
    return new Promise((resolve, reject) => {
      const playId = 'vv-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      activeOffscreenPlayId = playId;
      offscreenWaiters.set(playId, { resolve, reject });

      chrome.runtime.sendMessage(
        {
          type: 'VOICE_VN_PLAY_AUDIO',
          playId,
          audioBase64,
          mimeType,
          rate: session.rate,
        },
        (res) => {
          const runtimeErr = chrome.runtime.lastError ? chrome.runtime.lastError.message : '';
          if (myToken !== chunkToken || runId !== playRunId || abortedForPause) {
            offscreenWaiters.delete(playId);
            if (activeOffscreenPlayId === playId) activeOffscreenPlayId = null;
            return resolve();
          }
          if (!res || !res.ok) {
            offscreenWaiters.delete(playId);
            if (activeOffscreenPlayId === playId) activeOffscreenPlayId = null;
            if (res && res.fallbackDom) {
              playBase64AudioInDom(audioBase64, mimeType, myToken, runId, session, onStarted, modeName).then(
                resolve,
                reject
              );
            } else {
              reject(new Error((res && res.error) || runtimeErr || 'Không phát được âm thanh offscreen.'));
            }
            return;
          }
          if (onStarted) onStarted(modeName || 'AI Gemini');
        }
      );
    });
  }

  function speakViaBackgroundAudio(messageType, text, runId, session, onStarted) {
    return new Promise((resolve, reject) => {
      const myToken = ++chunkToken;
      activeChunkResolve = resolve;
      chrome.runtime.sendMessage(
        {
          type: messageType,
          text,
          voiceId: session.voiceId,
          lang: session.lang,
          preferredModel: session.lockedGeminiModel || '',
          lockedCloudProvider: session.lockedCloudProvider || '',
          allowCloudFallback: false,
        },
        (res) => {
          const runtimeErr = chrome.runtime.lastError ? chrome.runtime.lastError.message : '';
          if (myToken !== chunkToken || runId !== playRunId || abortedForPause) {
            if (myToken === chunkToken) activeChunkResolve = null;
            return resolve();
          }
          if (!res || !res.ok || !res.audioBase64) {
            activeChunkResolve = null;
            return reject(
              new Error((res && res.error) || runtimeErr || 'Không kết nối được máy chủ phát giọng đọc.')
            );
          }
          if (res.modelUsed && !session.lockedGeminiModel) {
            session.lockedGeminiModel = res.modelUsed;
          }
          if (res.provider && !session.lockedCloudProvider) {
            session.lockedCloudProvider = res.provider;
          }
          const modeName = res.mode || 'AI Gemini';
          activeModeLabel = modeName;
          playViaOffscreen(
            res.audioBase64,
            res.mimeType || 'audio/wav',
            myToken,
            runId,
            session,
            onStarted,
            modeName
          ).then(resolve, reject);
        }
      );
    });
  }

  async function speakAutoSmart(text, runId, session, onStarted) {
    // Once chunk 0 pins a provider ('browser' vs 'cloud'), stay strictly on that same provider & voice for all chunks
    if (session.lockedAutoProvider === 'cloud') {
      await speakViaBackgroundAudio('VOICE_VN_FETCH_CLOUD_TTS', text, runId, session, onStarted);
      return;
    }

    try {
      await speakWithBrowserPinned(text, runId, session, onStarted);
      if (runId !== playRunId || abortedForPause) return;
      session.lockedAutoProvider = 'browser';
      return;
    } catch (localErr) {
      if (runId !== playRunId || abortedForPause) return;
      if (session.lockedAutoProvider === 'browser') {
        throw localErr;
      }
      if (navigator.onLine === false) {
        throw new Error(
          '[Ngoại tuyến] ' +
            (localErr && localErr.message ? localErr.message : 'Chưa có giọng ' + session.lang + ' cục bộ') +
            ' Hãy bấm "Mở đọc bằng Clone Offline (@Voice VN)" để dùng giọng cài sẵn.'
        );
      }
      activeModeLabel = 'Đám mây ' + session.lang;
      syncPlayerUI();
      try {
        await speakViaBackgroundAudio('VOICE_VN_FETCH_CLOUD_TTS', text, runId, session, onStarted);
        session.lockedAutoProvider = 'cloud';
        return;
      } catch (cloudErr) {
        const lMsg = localErr && localErr.message ? localErr.message : '';
        const cMsg = cloudErr && cloudErr.message ? cloudErr.message : '';
        throw new Error(
          'Không phát được giọng đọc trên trình duyệt: ' +
            [lMsg, cMsg].filter(Boolean).join(' | ')
        );
      }
    }
  }

  async function runQueue(startIndex, lockOptions) {
    await settingsReadyPromise;
    stopPlayback();
    if (!sentences.length) {
      reportExtStatus('error', 'Không có đoạn văn bản nào để đọc.');
      return;
    }

    const lockedVoiceId = normalizeVoiceVal(
      lockOptions && lockOptions.voiceId ? lockOptions.voiceId : settings.voiceId
    );
    const lockedEngine = normalizeEngineVal(
      lockOptions && lockOptions.engine ? lockOptions.engine : settings.engine
    );
    const lockedRate =
      lockOptions && typeof lockOptions.rate === 'number' && !Number.isNaN(lockOptions.rate)
        ? lockOptions.rate
        : settings.rate;
    const lockedMeta = VOICES.find((v) => v.id === lockedVoiceId) || VOICES[0];

    const session = {
      voiceId: lockedVoiceId,
      engine: lockedEngine,
      rate: lockedRate,
      lang: lockedMeta.lang || 'vi-VN',
      lockedAutoProvider: null,
      lockedBrowserSubProvider: null,
      lockedWebVoice: null,
      lockedChromeVoiceName: null,
      lockedGeminiModel: null,
      lockedCloudProvider: null,
    };

    activeSessionLock = session;
    currentIndex = Math.max(0, Math.min(startIndex, sentences.length - 1));
    isPlaying = true;
    isPaused = false;
    abortedForPause = false;
    showWarning('');
    const myRun = playRunId;
    syncPlayerUI();

    while (myRun === playRunId && currentIndex < sentences.length) {
      await waitIfPaused(myRun);
      if (myRun !== playRunId) break;

      abortedForPause = false;
      syncPlayerUI();
      const text = sentences[currentIndex];
      const onStarted = (modeName) => {
        activeModeLabel = modeName || activeModeLabel;
        syncPlayerUI();
        reportExtStatus(
          'ok',
          'Đang đọc [' + lockedMeta.name + '] · Đoạn ' + (currentIndex + 1) + '/' + sentences.length
        );
      };

      try {
        if (session.engine === 'gemini' && navigator.onLine !== false) {
          activeModeLabel = 'AI Gemini';
          statusEl.textContent = 'Đang tạo giọng ' + lockedMeta.name + '... · Đoạn ' + (currentIndex + 1) + '/' + sentences.length;
          reportExtStatus('info', 'Đang tải giọng AI [' + lockedMeta.name + '] (đoạn ' + (currentIndex + 1) + '/' + sentences.length + ')...');
          await speakViaBackgroundAudio('VOICE_VN_FETCH_TTS', text, myRun, session, onStarted);
        } else if (session.engine === 'browser') {
          reportExtStatus('info', 'Đang dùng giọng ' + lockedMeta.name + ' (đoạn ' + (currentIndex + 1) + '/' + sentences.length + ')...');
          await speakWithBrowserPinned(text, myRun, session, onStarted);
        } else {
          reportExtStatus('info', 'Đang phát giọng ' + lockedMeta.name + ' (đoạn ' + (currentIndex + 1) + '/' + sentences.length + ')...');
          await speakAutoSmart(text, myRun, session, onStarted);
        }
      } catch (err) {
        if (myRun !== playRunId) break;
        if (abortedForPause) continue;
        const primaryErr = err && err.message ? err.message : 'Lỗi phát âm thanh.';
        // Never silently jump to a completely different speaker on chunk 2+; surface error cleanly if locked AI stream fails
        showWarning(primaryErr, true);
        reportExtStatus('error', primaryErr);
        stopPlayback();
        return;
      }

      if (myRun !== playRunId) break;
      if (abortedForPause) continue;
      currentIndex += 1;
    }

    if (myRun === playRunId) {
      isPlaying = false;
      isPaused = false;
      currentIndex = 0;
      activeSessionLock = null;
      syncPlayerUI();
      reportExtStatus('ok', 'Đã đọc xong bài viết [' + lockedMeta.name + '] (' + sentences.length + ' đoạn).');
    }
  }

  function togglePausePlayback() {
    if (!sentences.length) return;
    if (!isPlaying) {
      runQueue(currentIndex, activeSessionLock || undefined);
      return;
    }

    if (isPaused) {
      isPaused = false;
      abortedForPause = false;
      if (activeOffscreenPlayId) {
        chrome.runtime.sendMessage({ type: 'VOICE_VN_OFFSCREEN_CONTROL', action: 'resume' });
      }
      if (activeAudio) {
        activeAudio.play().catch(() => {});
      }
      if (pauseResolve) {
        const pr = pauseResolve;
        pauseResolve = null;
        pr();
      }
      reportExtStatus('info', 'Đang tiếp tục đọc đoạn ' + (currentIndex + 1) + '/' + sentences.length + '.');
      syncPlayerUI();
    } else {
      chunkToken += 1;
      isPaused = true;
      abortedForPause = true;
      if (activeOffscreenPlayId) {
        chrome.runtime.sendMessage({ type: 'VOICE_VN_OFFSCREEN_CONTROL', action: 'pause' });
      } else if (activeAudio) {
        activeAudio.pause();
      } else {
        try {
          chrome.runtime.sendMessage({ type: 'VOICE_VN_TTS_STOP' });
        } catch (_e) {}
        if (window.speechSynthesis) {
          window.speechSynthesis.resume();
          window.speechSynthesis.cancel();
        }
        if (activeChunkResolve) {
          const r = activeChunkResolve;
          activeChunkResolve = null;
          r();
        }
      }
      reportExtStatus('info', 'Đã tạm dừng ở đoạn ' + (currentIndex + 1) + '/' + sentences.length + '.');
      syncPlayerUI();
    }
  }

  function startReadingText(rawText, sendReply, overrideOptions) {
    const clean = (rawText || '').replace(/\\s+/g, ' ').trim();
    if (!clean) {
      const errMsg =
        'Không trích xuất được nội dung văn bản trên trang này (' +
        window.location.hostname +
        '). Hãy thử bôi đen 1 đoạn chữ rồi bấm "Đọc tiếng Việt".';
      player.style.display = 'flex';
      showWarning(errMsg, false);
      reportExtStatus('error', errMsg);
      if (sendReply) sendReply({ ok: false, error: errMsg });
      return;
    }

    lastSelectedText = clean;
    sentences = splitSentences(clean);
    if (!sentences.length) {
      const errMsg = 'Đoạn văn bản chọn quá ngắn hoặc không hợp lệ để đọc.';
      player.style.display = 'flex';
      showWarning(errMsg, false);
      reportExtStatus('error', errMsg);
      if (sendReply) sendReply({ ok: false, error: errMsg });
      return;
    }

    if (overrideOptions) {
      if (overrideOptions.voiceId) settings.voiceId = normalizeVoiceVal(overrideOptions.voiceId);
      if (overrideOptions.engine) settings.engine = normalizeEngineVal(overrideOptions.engine);
      if (typeof overrideOptions.rate === 'number' && !Number.isNaN(overrideOptions.rate)) {
        settings.rate = overrideOptions.rate;
      }
    }

    player.style.display = 'flex';
    selBtn.style.display = 'none';

    // Acknowledge immediately so popup never hits MV3 message port timeout; live status flows via storage.local
    if (sendReply) {
      sendReply({
        ok: true,
        count: sentences.length,
        voiceId: settings.voiceId,
        mode: settings.engine,
      });
    }
    runQueue(0, overrideOptions);
  }

  function cleanNodeText(str) {
    return (str || '').replace(/\\s+/g, ' ').trim();
  }

  function isExcludedElement(el) {
    if (!el || !el.closest) return false;
    return Boolean(
      el.closest(
        'nav, footer, aside, header, form, script, style, noscript, ' +
          '.box-comment, #box_comment_vne, .comment_vne, .box-tinlienquan, .related_news, ' +
          '.list-news-subfolder, .box_tinxemnhieu, .tags, .social, .btn-share, ' +
          '.footer-content, .header-content, [class*="banner"], [id*="ads"]'
      )
    );
  }

  function extractPageContent() {
    const parts = [];
    const seen = new Set();
    const pushText = (t) => {
      const c = cleanNodeText(t);
      if (c.length < 4 || seen.has(c)) return;
      seen.add(c);
      parts.push(c);
    };

    const titleEl = document.querySelector(
      'h1.title-detail, h1.title-page, h1.detail-title, h1.article-title, article.fck_detail h1, main h1, h1'
    );
    if (titleEl && !isExcludedElement(titleEl)) {
      pushText(titleEl.innerText || titleEl.textContent);
    }

    const leadEl = document.querySelector(
      'p.description, .detail-sapo, .singular-sapo, .article-sapo, h2.sapo, [itemprop="description"]'
    );
    if (leadEl && !isExcludedElement(leadEl)) {
      pushText(leadEl.innerText || leadEl.textContent);
    }

    const prioritySelectors = [
      'article.fck_detail',
      '.fck_detail',
      '[itemprop="articleBody"]',
      '.detail-content',
      '.singular-content',
      '#main-detail .detail-cmain',
      '.content-news-detail',
      '.article-body',
      '.entry-content',
      '.post-content',
    ];

    let bodyRoot = null;
    for (const sel of prioritySelectors) {
      const candidate = document.querySelector(sel);
      if (candidate && cleanNodeText(candidate.innerText || candidate.textContent).length >= 40) {
        bodyRoot = candidate;
        break;
      }
    }

    if (!bodyRoot) {
      let bestScore = 0;
      const candidates = document.querySelectorAll('article, main, [role="main"], section.page-detail');
      candidates.forEach((cand) => {
        if (isExcludedElement(cand)) return;
        const pLen = Array.from(cand.querySelectorAll('p'))
          .filter((p) => !isExcludedElement(p))
          .reduce((sum, p) => sum + cleanNodeText(p.innerText || p.textContent).length, 0);
        if (pLen > bestScore) {
          bestScore = pLen;
          bodyRoot = cand;
        }
      });
    }

    if (bodyRoot) {
      const nodes = bodyRoot.querySelectorAll('p, h2, h3, h4, blockquote, li');
      nodes.forEach((el) => {
        if (isExcludedElement(el)) return;
        if (el.closest('figcaption')) return;
        const txt = cleanNodeText(el.innerText || el.textContent);
        if (txt.length >= 8) {
          pushText(txt);
        }
      });
    }

    if (parts.length <= 2) {
      document.querySelectorAll('p').forEach((p) => {
        if (isExcludedElement(p)) return;
        const txt = cleanNodeText(p.innerText || p.textContent);
        if (txt.length >= 20) pushText(txt);
      });
    }

    if (parts.length > 0) {
      return parts.join(' ').slice(0, 15000);
    }
    return cleanNodeText(document.body ? document.body.innerText || document.body.textContent : '').slice(0, 12000);
  }

  function updateSelectionButton() {
    if (!settings.showSelectionButton) {
      selBtn.style.display = 'none';
      return;
    }
    const sel = window.getSelection();
    const text = sel ? sel.toString().trim() : '';
    if (text.length >= 2 && sel && sel.rangeCount > 0) {
      lastSelectedText = text;
      const range = sel.getRangeAt(0);
      let rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        const rects = range.getClientRects();
        if (rects && rects.length > 0) rect = rects[0];
      }
      if (rect && (rect.width > 0 || rect.height > 0 || rect.top > 0 || rect.left > 0)) {
        const placeBelow = rect.top < 54;
        const top = placeBelow
          ? Math.min(window.innerHeight - 48, rect.bottom + 8)
          : Math.max(10, rect.top - 42);
        const left = Math.min(window.innerWidth - 170, Math.max(10, rect.left || 16));
        selBtn.style.top = top + 'px';
        selBtn.style.left = left + 'px';
        selBtn.style.display = 'inline-flex';
        return;
      }
    }
    selBtn.style.display = 'none';
  }

  let selDebounce = null;
  const onDocMouseUp = () => setTimeout(updateSelectionButton, 25);
  const onDocKeyUp = (e) => {
    if (e.shiftKey || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      setTimeout(updateSelectionButton, 30);
    }
  };
  const onSelectionChange = () => {
    clearTimeout(selDebounce);
    selDebounce = setTimeout(() => {
      const sel = window.getSelection();
      const text = sel ? sel.toString().trim() : '';
      if (text.length >= 2) {
        lastSelectedText = text;
      } else if (!text) {
        selBtn.style.display = 'none';
      }
    }, 80);
  };

  document.addEventListener('mouseup', onDocMouseUp);
  document.addEventListener('keyup', onDocKeyUp);
  document.addEventListener('selectionchange', onSelectionChange);

  selBtn.addEventListener('mousedown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });

  selBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const sel = window.getSelection();
    const text = (sel && sel.toString().trim()) || lastSelectedText;
    startReadingText(text);
  });

  playBtn.addEventListener('click', togglePausePlayback);

  prevBtn.addEventListener('click', () => {
    if (!sentences.length) return;
    runQueue(Math.max(0, currentIndex - 1));
  });

  nextBtn.addEventListener('click', () => {
    if (!sentences.length) return;
    runQueue(Math.min(sentences.length - 1, currentIndex + 1));
  });

  stopBtn.addEventListener('click', () => {
    stopPlayback();
    reportExtStatus('info', 'Đã dừng phát âm thanh.');
  });

  closeBtn.addEventListener('click', () => {
    stopPlayback();
    player.style.display = 'none';
  });

  voiceSelect.addEventListener('change', () => {
    settings.voiceId = voiceSelect.value;
    saveSettingPatch({ voiceId: settings.voiceId });
    if (isPlaying) runQueue(currentIndex);
  });

  engineSelect.addEventListener('change', () => {
    settings.engine = engineSelect.value;
    saveSettingPatch({ engine: settings.engine });
    if (isPlaying) runQueue(currentIndex);
  });

  rateInput.addEventListener('input', () => {
    settings.rate = parseFloat(rateInput.value) || 1.0;
    saveSettingPatch({ rate: settings.rate });
    if (activeAudio) activeAudio.playbackRate = settings.rate;
    if (activeOffscreenPlayId) {
      chrome.runtime.sendMessage({
        type: 'VOICE_VN_OFFSCREEN_CONTROL',
        action: 'rate',
        rate: settings.rate,
      });
    }
    syncPlayerUI();
  });

  timerSelect.addEventListener('change', () => {
    if (sleepTimeout) clearTimeout(sleepTimeout);
    const mins = Number(timerSelect.value);
    if (mins > 0) {
      sleepTimeout = setTimeout(() => {
        stopPlayback();
        timerSelect.value = '0';
      }, mins * 60 * 1000);
    }
  });

  readPageBtn.addEventListener('click', () => {
    startReadingText(extractPageContent());
  });

  openAppBtn.addEventListener('click', () => {
    openAppWithMode(settings.engine === 'offline-clone');
  });

  const onRuntimeMessage = (msg, _sender, sendResponse) => {
    if (!msg) return false;

    if (msg.type === 'VOICE_VN_OFFSCREEN_EVENT') {
      const waiter = offscreenWaiters.get(msg.playId);
      if (waiter) {
        offscreenWaiters.delete(msg.playId);
        if (activeOffscreenPlayId === msg.playId) activeOffscreenPlayId = null;
        if (msg.event === 'error') {
          waiter.reject(new Error(msg.error || 'Lỗi phát âm thanh offscreen.'));
        } else {
          waiter.resolve();
        }
      }
      return false;
    }

    if (msg.type === 'VOICE_VN_READ_SELECTION') {
      const sel = window.getSelection();
      const text = (msg.text || (sel ? sel.toString() : '') || lastSelectedText).trim();
      if (!text) {
        const errMsg = 'Chưa bôi đen đoạn văn bản nào trên trang để đọc.';
        reportExtStatus('error', errMsg);
        sendResponse({ ok: false, error: errMsg });
        return false;
      }
      startReadingText(text, sendResponse, {
        voiceId: msg.voiceId,
        engine: msg.engine,
        rate: msg.rate,
      });
      return false;
    }

    if (msg.type === 'VOICE_VN_READ_PAGE') {
      startReadingText(extractPageContent(), sendResponse, {
        voiceId: msg.voiceId,
        engine: msg.engine,
        rate: msg.rate,
      });
      return false;
    }

    if (msg.type === 'VOICE_VN_PAUSE_TOGGLE') {
      togglePausePlayback();
      sendResponse({ ok: true, paused: isPaused, isPlaying });
      return false;
    }

    if (msg.type === 'VOICE_VN_STOP') {
      stopPlayback();
      reportExtStatus('info', 'Đã dừng phát âm thanh.');
      sendResponse({ ok: true });
      return false;
    }

    return false;
  };
  chrome.runtime.onMessage.addListener(onRuntimeMessage);

  window.__voiceVnTeardown = () => {
    stopPlayback();
    clearTimeout(selDebounce);
    if (sleepTimeout) clearTimeout(sleepTimeout);
    document.removeEventListener('mouseup', onDocMouseUp);
    document.removeEventListener('keyup', onDocKeyUp);
    document.removeEventListener('selectionchange', onSelectionChange);
    try {
      chrome.storage.onChanged.removeListener(onStorageChanged);
      chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    } catch (_e) {}
    if (host && host.parentNode) host.parentNode.removeChild(host);
  };
})();
`;

  const popupHtml = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>@Voice VN Extension</title>
  <style>
    :root { color-scheme: light; }
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      width: 356px;
      max-width: 356px;
      margin: 0;
      padding: 0;
      overflow-x: hidden;
      background: #f8fafc;
      color: #0f172a;
      font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    }
    .wrap {
      width: 100%;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    h1 { font-size: 15px; margin: 0; color: #0F766E; line-height: 1.25; }
    .ver { font-size: 10.5px; font-weight: 700; color: #0F766E; background: #ccfbf1; padding: 2px 7px; border-radius: 999px; flex-shrink: 0; }
    p.sub { font-size: 11.5px; color: #64748b; margin: 0; line-height: 1.4; }
    .field { min-width: 0; }
    label.lbl { display: flex; align-items: center; justify-content: space-between; font-size: 11.5px; font-weight: 600; margin: 0 0 4px; color: #334155; }
    select, input[type="text"] {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      padding: 6px 8px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 12px;
      background: #ffffff;
      color: #0f172a;
      height: 32px;
    }
    input[type="range"] {
      width: 100%;
      max-width: 100%;
      height: 32px;
      margin: 0;
      accent-color: #0F766E;
      cursor: pointer;
    }
    .row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; align-items: end; }
    .row > * { min-width: 0; }
    .check { display: flex; align-items: center; gap: 8px; font-size: 12px; color: #1e293b; cursor: pointer; }
    .check input { margin: 0; accent-color: #0F766E; width: 15px; height: 15px; flex-shrink: 0; }
    .actions { display: flex; flex-direction: column; gap: 6px; margin-top: 2px; }
    .btn {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid transparent;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      line-height: 1.25;
      text-align: center;
      transition: background 0.15s ease;
    }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-primary { background: #0F766E; color: #ffffff; }
    .btn-primary:hover:not(:disabled) { background: #115E59; }
    .btn-secondary { background: #e2e8f0; color: #0f172a; }
    .btn-secondary:hover:not(:disabled) { background: #cbd5e1; }
    .btn-danger { background: #fee2e2; color: #b91c1c; border-color: #fecaca; }
    .btn-danger:hover:not(:disabled) { background: #fecaca; }
    .status {
      padding: 8px 10px;
      border-radius: 8px;
      font-size: 11.5px;
      line-height: 1.42;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: #334155;
      word-break: break-word;
      white-space: pre-wrap;
      min-height: 36px;
      max-height: 108px;
      overflow-y: auto;
    }
    .status.is-ok { border-color: #99f6e4; background: #f0fdfa; color: #0f766e; }
    .status.is-info { border-color: #cbd5e1; background: #ffffff; color: #334155; }
    .status.is-error { border-color: #fecaca; background: #fef2f2; color: #b91c1c; font-weight: 500; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hdr">
      <h1>@Voice VN — Tiếng Việt & Tiếng Anh</h1>
      <span class="ver">v1.7</span>
    </div>
    <p class="sub">Quét chuột chọn đoạn bất kỳ trên báo/web. Giọng đã chọn sẽ giữ cố định cho toàn bộ bài.</p>

    <div class="field">
      <label class="lbl" for="voiceId">14 Giọng đọc (Tiếng Việt & Tiếng Anh)</label>
      <select id="voiceId">
        <optgroup label="Tiếng Việt (8 giọng)">
          <option value="mai-linh">1. Mai Linh (Nữ miền Bắc · Truyền cảm)</option>
          <option value="ngoc-ha">2. Ngọc Hà (Nữ miền Nam · Dịu dàng)</option>
          <option value="minh-quan">3. Minh Quân (Nam miền Bắc · Tin tức)</option>
          <option value="gia-bao">4. Gia Bảo (Nam miền Nam · Kể chuyện)</option>
          <option value="hoang-dung">5. Hoàng Dũng (Nam trầm · Sách nói)</option>
          <option value="nam-minh">6. Nam Minh (Nam Neural · Chuẩn mực)</option>
          <option value="minh-quang">7. Minh Quang (Nam Neural · Trầm ấm)</option>
          <option value="hoai-my">8. Hoài My (Nữ Neural · Dịu dàng)</option>
        </optgroup>
        <optgroup label="Tiếng Anh (6 giọng)">
          <option value="us-female">9. Emily (Anh Mỹ) · Nữ</option>
          <option value="us-male">10. Ryan (Anh Mỹ) · Nam</option>
          <option value="gb-female">11. Charlotte (Anh Anh) · Nữ</option>
          <option value="gb-male">12. Oliver (Anh Anh) · Nam</option>
          <option value="us-boy">13. Leo (Bé Trai Mỹ)</option>
          <option value="us-girl">14. Lily (Bé Gái Mỹ)</option>
        </optgroup>
      </select>
    </div>

    <div class="row">
      <div class="field">
        <label class="lbl" for="engine">Động cơ đọc</label>
        <select id="engine">
          <option value="offline-clone">Tự động (Ổn định)</option>
          <option value="gemini">AI Gemini (Cố định)</option>
          <option value="browser">Trình duyệt (Việt / Anh)</option>
        </select>
      </div>
      <div class="field">
        <label class="lbl" for="rate"><span>Tốc độ</span><span id="rateLabel">1.0x</span></label>
        <input id="rate" type="range" min="0.6" max="2.5" step="0.05" value="1.0" />
      </div>
    </div>

    <label class="check">
      <input type="checkbox" id="showSelectionButton" checked />
      <span>Hiện nút "Đọc tiếng Việt" khi quét chuột</span>
    </label>

    <div class="field">
      <label class="lbl" for="appUrl">Địa chỉ máy chủ @Voice VN</label>
      <input id="appUrl" type="text" value="${cleanUrl}" />
    </div>

    <div class="actions">
      <button id="readPageBtn" class="btn btn-primary" type="button">Đọc toàn bộ trang web hiện tại</button>
      <button id="readSelBtn" class="btn btn-secondary" type="button">Đọc đoạn đang bôi đen trên trang</button>
      <div class="row">
        <button id="pauseBtn" class="btn btn-secondary" type="button">Tạm dừng / Tiếp tục</button>
        <button id="stopBtn" class="btn btn-danger" type="button">Dừng đọc ngay</button>
      </div>
      <button id="openAppBtn" class="btn btn-secondary" type="button">Mở trong @Voice VN</button>
    </div>

    <div id="status" class="status is-info" role="status" aria-live="polite">Đang tải cài đặt giọng cố định...</div>
  </div>

  <script src="popup.js"></script>
</body>
</html>
`;

  const popupJs = `const voiceEl = document.getElementById('voiceId');
const engineEl = document.getElementById('engine');
const rateEl = document.getElementById('rate');
const rateLabel = document.getElementById('rateLabel');
const showSelEl = document.getElementById('showSelectionButton');
const appUrlEl = document.getElementById('appUrl');
const statusEl = document.getElementById('status');

function renderStatus(level, text) {
  const mode = level === 'error' ? 'is-error' : level === 'ok' ? 'is-ok' : 'is-info';
  statusEl.className = 'status ' + mode;
  statusEl.textContent = text || 'Sẵn sàng.';
}

function setPersistedStatus(level, text) {
  renderStatus(level, text);
  if (chrome.storage && chrome.storage.local) {
    try {
      chrome.storage.local.set(
        {
          lastStatus: {
            level: level || 'info',
            text: String(text || ''),
            source: 'popup',
            timestamp: Date.now(),
          },
        },
        () => {
          void chrome.runtime.lastError;
        }
      );
    } catch (_e) {}
  }
}

function normalizePopupEngine(val) {
  if (val === 'gemini' || val === 'browser' || val === 'offline-clone') return val;
  return 'offline-clone';
}

function applySavedSettings(saved) {
  if (!saved) return;
  if (saved.voiceId) {
    voiceEl.value = saved.voiceId;
    if (voiceEl.selectedIndex === -1) voiceEl.value = 'mai-linh';
  }
  if (saved.engine) {
    engineEl.value = normalizePopupEngine(saved.engine);
    if (engineEl.selectedIndex === -1) engineEl.value = 'offline-clone';
  }
  if (saved.rate) {
    rateEl.value = String(saved.rate);
    rateLabel.textContent = Number(saved.rate).toFixed(2).replace(/\\.00$/, '.0') + 'x';
  }
  if (typeof saved.showSelectionButton === 'boolean') {
    showSelEl.checked = saved.showSelectionButton;
  }
  if (saved.appUrl) appUrlEl.value = saved.appUrl;
}

let resolvePopupReady = null;
const popupReadyPromise = new Promise((resolve) => {
  resolvePopupReady = resolve;
});
setTimeout(() => {
  if (resolvePopupReady) resolvePopupReady();
}, 350);

if (chrome.storage) {
  const keys = ['voiceId', 'engine', 'rate', 'showSelectionButton', 'appUrl'];
  chrome.storage.sync.get(keys, (syncSaved) => {
    if (!chrome.runtime.lastError && syncSaved) applySavedSettings(syncSaved);
    chrome.storage.local.get(keys, (localSaved) => {
      if (!chrome.runtime.lastError && localSaved) applySavedSettings(localSaved);
      if (resolvePopupReady) resolvePopupReady();
    });
  });

  if (chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && changes.lastStatus && changes.lastStatus.newValue) {
        const next = changes.lastStatus.newValue;
        renderStatus(next.level, next.text);
      }
    });
  }
} else if (resolvePopupReady) {
  resolvePopupReady();
}

function refreshDiagnostics() {
  let diagResolved = false;
  const fallbackTimer = setTimeout(() => {
    if (!diagResolved) {
      renderStatus('info', 'Sẵn sàng đọc trang web với giọng đã chọn cố định.');
    }
  }, 1500);

  try {
    chrome.runtime.sendMessage({ type: 'VOICE_VN_GET_DIAGNOSTICS' }, (diag) => {
      diagResolved = true;
      clearTimeout(fallbackTimer);
      if (chrome.runtime.lastError || !diag) {
        renderStatus('info', 'Sẵn sàng đọc trang web trên Chrome & Edge.');
        return;
      }
      const netLabel = diag.onLine ? 'Trực tuyến' : 'Ngoại tuyến';
      const voiceSummary =
        diag.viCount + ' giọng Việt · ' + (diag.enCount || 0) + ' giọng Tiếng Anh';
      renderStatus('info', 'Trạng thái: ' + netLabel + ' · ' + voiceSummary);
    });
  } catch (_e) {
    diagResolved = true;
    clearTimeout(fallbackTimer);
    renderStatus('info', 'Sẵn sàng đọc trang web.');
  }
}

if (chrome.storage && chrome.storage.local) {
  chrome.storage.local.get(['lastStatus'], (res) => {
    const last = !chrome.runtime.lastError && res ? res.lastStatus : null;
    if (last && last.text && last.level === 'error' && Date.now() - (last.timestamp || 0) < 60 * 1000) {
      renderStatus(last.level, last.text);
      return;
    }
    refreshDiagnostics();
  });
} else {
  refreshDiagnostics();
}

function save(patch) {
  if (chrome.storage && chrome.storage.local) {
    chrome.storage.local.set(patch, () => {
      void chrome.runtime.lastError;
    });
  }
  if (chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.set(patch, () => {
      void chrome.runtime.lastError;
      setPersistedStatus('ok', 'Đã khóa & lưu cài đặt giọng mới.');
    });
  } else {
    setPersistedStatus('ok', 'Đã khóa & lưu cài đặt giọng mới.');
  }
}

voiceEl.addEventListener('change', () => save({ voiceId: voiceEl.value }));
engineEl.addEventListener('change', () => save({ engine: engineEl.value }));
rateEl.addEventListener('input', () => {
  const val = parseFloat(rateEl.value) || 1.0;
  rateLabel.textContent = val.toFixed(2).replace(/\\.00$/, '.0') + 'x';
  save({ rate: val });
});
showSelEl.addEventListener('change', () => save({ showSelectionButton: showSelEl.checked }));
appUrlEl.addEventListener('change', () => save({ appUrl: appUrlEl.value.trim() }));

function isRestrictedUrl(url) {
  if (!url) return false;
  return (
    url.startsWith('chrome://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('devtools://') ||
    url.startsWith('view-source:') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('extension://') ||
    url.startsWith('https://chromewebstore.google.com') ||
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://microsoftedge.microsoft.com')
  );
}

function dispatchToTab(tabId, message) {
  const handleContentReply = (res) => {
    if (chrome.runtime.lastError) {
      setPersistedStatus(
        'error',
        'Lỗi kết nối trang web: ' + chrome.runtime.lastError.message + '. Hãy bấm F5 tải lại trang.'
      );
      return;
    }
    if (!res) {
      setPersistedStatus('error', 'Trang web không phản hồi lệnh đọc. Hãy bấm F5 tải lại trang.');
      return;
    }
    if (res.ok === false) {
      setPersistedStatus('error', res.error || 'Không thể phát âm thanh trên trang này.');
      return;
    }
    if (message.type === 'VOICE_VN_PAUSE_TOGGLE') {
      if (!res.isPlaying) {
        setPersistedStatus('info', 'Chưa có bài viết nào đang phát trên trang.');
      } else {
        setPersistedStatus('ok', res.paused ? 'Đã tạm dừng phát âm thanh.' : 'Đang tiếp tục đọc.');
      }
      return;
    }
    if (res.count) {
      const selectedName =
        voiceEl.selectedOptions && voiceEl.selectedOptions[0]
          ? voiceEl.selectedOptions[0].textContent
          : res.voiceId || voiceEl.value;
      setPersistedStatus(
        'ok',
        'Đang đọc ' + res.count + ' đoạn · Cố định giọng: ' + selectedName
      );
    }
  };

  chrome.tabs.sendMessage(tabId, message, (res) => {
    if (!chrome.runtime.lastError && res) {
      handleContentReply(res);
      return;
    }
    if (!chrome.scripting) {
      setPersistedStatus(
        'error',
        'Lỗi kết nối tab: ' + (chrome.runtime.lastError ? chrome.runtime.lastError.message : 'không phản hồi')
      );
      return;
    }
    chrome.scripting.executeScript(
      { target: { tabId }, files: ['content.js'] },
      () => {
        if (chrome.runtime.lastError) {
          const rawErr = chrome.runtime.lastError.message || '';
          const msg = rawErr.includes('file://')
            ? 'Để đọc tệp cục bộ (file://), hãy vào Quản lý tiện ích và bật "Cho phép truy cập vào URL tệp".'
            : 'Không tiêm được script vào trang (' + rawErr + '). Hãy bấm F5 tải lại trang web.';
          setPersistedStatus('error', msg);
          return;
        }
        setTimeout(() => {
          chrome.tabs.sendMessage(tabId, message, handleContentReply);
        }, 90);
      }
    );
  });
}

async function sendActiveTabMessage(message, label) {
  await popupReadyPromise;
  const lockedPayload =
    message.type === 'VOICE_VN_READ_PAGE' || message.type === 'VOICE_VN_READ_SELECTION'
      ? {
          ...message,
          voiceId: voiceEl.value,
          engine: engineEl.value,
          rate: parseFloat(rateEl.value) || 1.0,
        }
      : message;

  setPersistedStatus('info', label || 'Đang xử lý...');
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || !tab.id) {
      setPersistedStatus('error', 'Lỗi: Không tìm thấy tab trình duyệt đang mở.');
      return;
    }
    if (isRestrictedUrl(tab.url || '')) {
      setPersistedStatus(
        'error',
        'Lỗi: Trình duyệt chặn tiện ích đọc trên trang hệ thống (' + tab.url + '). Hãy mở bài báo hoặc trang web thông thường.'
      );
      return;
    }

    if (lockedPayload.type === 'VOICE_VN_READ_SELECTION' && !lockedPayload.text && chrome.scripting) {
      chrome.scripting.executeScript(
        {
          target: { tabId: tab.id, allFrames: true },
          func: () => (window.getSelection ? window.getSelection().toString().trim() : ''),
        },
        (results) => {
          let picked = '';
          if (!chrome.runtime.lastError && Array.isArray(results)) {
            for (const r of results) {
              if (r && typeof r.result === 'string' && r.result.trim()) {
                picked = r.result.trim();
                break;
              }
            }
          }
          dispatchToTab(tab.id, picked ? { ...lockedPayload, text: picked } : lockedPayload);
        }
      );
      return;
    }

    dispatchToTab(tab.id, lockedPayload);
  });
}

document.getElementById('readPageBtn').addEventListener('click', () => {
  sendActiveTabMessage({ type: 'VOICE_VN_READ_PAGE' }, 'Đang trích xuất nội dung bài viết và phát...');
});

document.getElementById('readSelBtn').addEventListener('click', () => {
  sendActiveTabMessage({ type: 'VOICE_VN_READ_SELECTION' }, 'Đang đọc đoạn văn bản đang bôi đen...');
});

document.getElementById('pauseBtn').addEventListener('click', () => {
  sendActiveTabMessage({ type: 'VOICE_VN_PAUSE_TOGGLE' }, 'Đang đổi trạng thái tạm dừng / tiếp tục...');
});

document.getElementById('stopBtn').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: 'VOICE_VN_TTS_STOP' }, () => {
    void chrome.runtime.lastError;
  });
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (tab && tab.id && !isRestrictedUrl(tab.url || '')) {
      chrome.tabs.sendMessage(tab.id, { type: 'VOICE_VN_STOP' }, () => {
        void chrome.runtime.lastError;
      });
    }
  });
  setPersistedStatus('info', 'Đã dừng phát âm thanh.');
});

document.getElementById('openAppBtn').addEventListener('click', () => {
  const query =
    'voiceId=' +
    encodeURIComponent(voiceEl.value || 'mai-linh') +
    '&engine=' +
    encodeURIComponent(engineEl.value || 'offline-clone');
  const fallbackBase = ${JSON.stringify(cleanUrl)};
  const fallbackUrl = fallbackBase + '/?' + query;
  setPersistedStatus('info', 'Đang kiểm tra phần mềm @Voice VN Portable trên PC...');
  try {
    chrome.runtime.sendMessage({ type: 'VOICE_VN_OPEN_APP', query }, (res) => {
      if (chrome.runtime.lastError || !res || !res.ok) {
        chrome.tabs.create({ url: fallbackUrl });
        setPersistedStatus('ok', 'Đã mở @Voice VN tại ' + fallbackBase + '.');
        return;
      }
      if (res.targetType === 'portable') {
        setPersistedStatus('ok', 'Đã chuyển sang phần mềm @Voice VN Portable trên PC (' + res.url + ').');
      } else {
        setPersistedStatus('ok', 'Không thấy bản Portable đang chạy, đã mở ' + (res.url || fallbackBase) + '.');
      }
    });
  } catch (_e) {
    chrome.tabs.create({ url: fallbackUrl });
  }
});
`;

  const readmeTxt = `@Voice VN — Extension Đọc Tiếng Việt & Tiếng Anh v1.8.0 (Chrome / Edge / Brave / Cốc Cốc)
======================================================================================

HƯỚNG DẪN CÀI ĐẶT NHANH:
1. Giải nén file .zip này ra một thư mục (ví dụ: C:\\Extensions\\voice-vn).
2. Mở trình duyệt Chrome hoặc Microsoft Edge, gõ vào thanh địa chỉ:
   - Chrome: chrome://extensions
   - Edge:   edge://extensions
3. Bật công tắc "Chế độ dành cho nhà phát triển" (Developer mode) ở góc trên bên phải.
4. Nhấn "Tải tiện ích đã giải nén" (Load unpacked) và chọn thư mục vừa giải nén.
   (Nếu đã cài bản cũ, bấm nút Reload ↻ trên thẻ tiện ích.)

CẢI TIẾN Ở PHIÊN BẢN 1.8.0:
- Mở rộng thành 14 giọng đọc (8 Tiếng Việt + 6 Tiếng Anh): Emily (Anh Mỹ), Ryan (Anh Mỹ), Charlotte (Anh Anh), Oliver (Anh Anh), Leo (Bé Trai Mỹ), Lily (Bé Gái Mỹ).
- Hỗ trợ đọc chuẩn Anh-Mỹ (en-US) và Anh-Anh (en-GB) cả trên Offline Neural (Piper) lẫn Trình duyệt / AI Gemini.
- Khóa cố định giọng đọc & động cơ (Session Voice Lock) cho toàn bộ đoạn văn đang chọn, không tự ý đổi giọng AI giữa chừng.
- Nút "Mở trong @Voice VN" tự động ưu tiên mở phần mềm @Voice VN Portable đang chạy trên PC; nếu chưa bật Portable sẽ mở link ${cleanUrl}.
- Link Web App cho điện thoại (chế độ Online tự động): ${cleanUrl}/?mode=online
`;

  const icon16 = buildSolidPngIcon(16);
  const icon48 = buildSolidPngIcon(48);
  const icon128 = buildSolidPngIcon(128);

  const entries: ZipEntryInput[] = [
    { name: 'manifest.json', data: manifestJson },
    { name: 'background.js', data: backgroundJs },
    { name: 'offscreen.html', data: offscreenHtml },
    { name: 'offscreen.js', data: offscreenJs },
    { name: 'content.js', data: contentJs },
    { name: 'popup.html', data: popupHtml },
    { name: 'popup.js', data: popupJs },
    { name: 'README.txt', data: readmeTxt },
    { name: 'icons/icon16.png', data: icon16 },
    { name: 'icons/icon48.png', data: icon48 },
    { name: 'icons/icon128.png', data: icon128 },
  ];

  const previews: ExtensionFilePreview[] = [
    { name: 'manifest.json', language: 'json', content: manifestJson },
    { name: 'content.js', language: 'javascript', content: contentJs },
    { name: 'background.js', language: 'javascript', content: backgroundJs },
    { name: 'offscreen.html', language: 'html', content: offscreenHtml },
    { name: 'offscreen.js', language: 'javascript', content: offscreenJs },
    { name: 'popup.html', language: 'html', content: popupHtml },
    { name: 'popup.js', language: 'javascript', content: popupJs },
    { name: 'README.txt', language: 'text', content: readmeTxt },
  ];

  const binaryAssets = [
    { name: 'icons/icon16.png', base64: Buffer.from(icon16).toString('base64') },
    { name: 'icons/icon48.png', base64: Buffer.from(icon48).toString('base64') },
    { name: 'icons/icon128.png', base64: Buffer.from(icon128).toString('base64') },
  ];

  return { entries, previews, binaryAssets };
}
