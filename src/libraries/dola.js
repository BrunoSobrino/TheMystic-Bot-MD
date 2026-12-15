// Cliente de Dola AI (app com.larus.wolf) para TheMystic-Bot-MD.
//
// Basado en el scraper de terceros (snippetdock) del lote 2 de Bruno.
// Revisión de seguridad (2026-12-03, VM):
// - Solo habla con el backend oficial de la app: https://api-normal-i18n.dola.com
//   y https://ichannel-i18n.ciciai.com (registro de dispositivo, ByteDance).
// - No pide ni envía credenciales de usuario: registra un dispositivo invitado
//   con IDs aleatorios (sin datos personales) y envía únicamente el prompt.
// - Sin código ofuscado ni exfiltración a terceros.
// - Sesión solo en memoria (sin archivos): al reiniciar el bot se registra
//   un dispositivo nuevo.
// Probado en vivo desde la VM el 2026-12-03: responde en ~2 s y recuerda
// la conversación (mismo conversation_id, replies incrementa).

const APP_ID = 489823;
const APP_NAME = 'nova_ai';
const PACKAGE_NAME = 'com.larus.wolf';
const VERSION_NAME = '15.9.0';
const VERSION_CODE = 15090030;
const USER_AGENT = 'com.larus.wolf/15090030 (Linux; U; Android 14; en_US; Pixel 7; Build/UQ1A.240205.004)';
const API_BASE = 'https://api-normal-i18n.dola.com';
const DEVICE_REGISTER_URL = 'https://ichannel-i18n.ciciai.com/service/2/device_register/';
const DEFAULT_BOT_ID = '7241547611541340167';
const REQUEST_TIMEOUT = 120000;
const LIMIT_CODES = new Set([710022021, 710022020, 710022013, 710012001]);

const randHex = (len) => {
  const bytes = new Uint8Array(len);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
};
const makeId = (tag) => `${tag}-${Date.now()}-${randHex(4)}`;

function makeErr(msg, code, data) {
  const err = new Error(msg);
  if (code !== undefined) err.code = code;
  if (data !== undefined) err.data = data;
  return err;
}

// Sesión en memoria (no se guarda en disco).
const session = {
  device: null,
  bot_id: null,
  sec_user_id: null,
  tour_ab_param: null,
  conversation: null,
  stats: { replies: 0 }
};

export function resetDolaConversation() {
  session.conversation = null;
}

// Respuesta de SERVICIO de Dola disfrazada de texto normal: límite
// de invitado/guest, pide login o "inténtalo luego", a veces en
// indonesio u otro idioma que no es el del usuario (caso real
// 2026-12-14: ".ia2 convierte eso en sticker con audio" citando un
// video respondió eso tal cual). Eso jamás se reenvía al usuario:
// quien llama lo trata como fallo, reintenta con conversación nueva
// y, si sigue, responde el error corto en el idioma del usuario.
// Solo caza textos cortos de servicio (guest/tamu/login/límite y
// frases de error del backend); una respuesta normal larga que
// mencione un límite o un login no se filtra.
export function isDolaServiceErrorText(rawText) {
  const text = String(rawText || '').trim();
  if (!text || text.length > 400) return false;
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Identidad filtrada del backend ("saya Dola", "I am Dola"...).
  if (/\b(saya|aku|i am|i'm|soy|je suis|eu sou)\s+dola\b/.test(t)) return true;
  // Frases de servicio pegadas, no palabras sueltas: una respuesta
  // normal que mencione un límite y un login no se filtra.
  const guestLimit = /\b(guest|tamu|pengguna tamu|mode tamu|invitado|convidado)\b[^.]{0,40}\b(limit|batas|limite|habis|tercapai|reached|alcanz)/.test(t) ||
    /\b(limit|batas|limite)\b[^.]{0,40}\b(guest|tamu|invitado|convidado)\b/.test(t);
  const reachedLimit = /\b(reached|alcanzaste|alcanzado|tercapai|habis|exceeded|superaste)\b[^.]{0,40}\b(limit|batas|limite|quota|kuota)\b/.test(t) ||
    /\b(limit|batas|limite)\b[^.]{0,40}\b(reached|tercapai|habis|exceeded)\b/.test(t);
  const loginToContinue = /\b(silakan|please|por favor|veuillez)\s+(login|log in|sign in|masuk|daftar|inicia sesion|iniciar sesion|se connecter)\b/.test(t) ||
    /\b(login|log in|sign in|masuk|daftar|inicia sesion|iniciar sesion)\b[^.]{0,30}\b(to continue|para continuar|untuk melanjutkan|melanjutkan|pour continuer|para seguir)\b/.test(t);
  if (guestLimit || reachedLimit || loginToContinue) return true;
  if (/^(too many requests|rate limit(ed)?|service unavailable|layanan tidak tersedia)\b/.test(t)) return true;
  // Frases de error del backend en indonesio (idioma del servicio,
  // no del usuario) y equivalentes cortos en inglés.
  if (/\b(batas penggunaan|telah mencapai batas|silakan (login|masuk|daftar|coba lagi)|layanan (sedang )?tidak tersedia|terjadi kesalahan|maaf,? (saya|aku) tidak (bisa|dapat))\b/.test(t)) return true;
  if (/^(sorry|maaf|lo siento|desculpe|desole)[,.!]?\s/.test(t) &&
      /\b(service (is )?unavailable|something went wrong|unable to process|cannot process|tidak tersedia|tidak dapat memproses)\b/.test(t)) return true;
  return false;
}

function isDeviceValid(dev) {
  return Boolean(
    dev &&
    /^\d+$/.test(String(dev.device_id || '')) &&
    /^\d+$/.test(String(dev.install_id || '')) &&
    dev.ssid
  );
}

function extractBigId(raw, data, key) {
  const strVal = data?.[`${key}_str`];
  if (strVal && /^\d+$/.test(String(strVal))) return String(strVal);
  const m = raw.match(new RegExp(`"${key}"\\s*:\\s*(\\d+)`));
  if (m) return m[1];
  if (data?.[key] !== undefined && /^\d+$/.test(String(data[key]))) return String(data[key]);
  return null;
}

async function reqJson(url, opts = {}, timeout = REQUEST_TIMEOUT) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await fetch(url, { ...opts, signal: ac.signal });
    const raw = await res.text();
    let data = null;
    try { data = JSON.parse(raw); } catch { /* no es JSON */ }
    if (!res.ok) throw makeErr(`HTTP ${res.status}: ${raw.slice(0, 300)}`, res.status, data || raw);
    if (!data) throw makeErr('Invalid JSON response', res.status, raw);
    return { status: res.status, data, raw };
  } catch (err) {
    if (err.name === 'AbortError') throw makeErr(`Request timeout (${timeout}ms)`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function registerDevice() {
  const openudid = randHex(16);
  const clientudid = globalThis.crypto.randomUUID();
  const cdid = globalThis.crypto.randomUUID();

  const payload = {
    header: {
      aid: APP_ID,
      app_name: APP_NAME,
      package: PACKAGE_NAME,
      app_version: VERSION_NAME,
      app_version_minor: '',
      version_code: VERSION_CODE,
      update_version_code: VERSION_CODE,
      manifest_version_code: VERSION_CODE,
      device_platform: 'android',
      os: 'android',
      os_version: '14',
      os_api: '34',
      device_type: 'Pixel 7',
      device_brand: 'google',
      device_model: 'Pixel 7',
      device_manufacturer: 'Google',
      channel: 'googleplay',
      tweaked_channel: '',
      resolution: '1080x2400',
      dpi: 420,
      language: 'id',
      region: 'ID',
      app_language: 'id',
      app_region: 'ID',
      timezone: 7,
      access: 'wifi',
      carrier: '',
      sim_region: '',
      device_category: 'phone',
      openudid,
      clientudid,
      cdid,
      sig_hash: '',
      sdk_version: '4.1.0',
      sdk_target_version: 29,
      guest_mode: 1,
      is_guest: 1,
      not_request_sender: 1,
      release_build: '',
      user_agent: USER_AGENT,
      google_aid: '',
      gaid_limited: 0,
      custom: { real_package_name: PACKAGE_NAME }
    },
    magic_tag: 'ss_app_log',
    _gen_time: Date.now()
  };

  const { data, raw } = await reqJson(DEVICE_REGISTER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': USER_AGENT,
      'x-tt-request-tag': 't=0;n=0'
    },
    body: JSON.stringify(payload)
  });

  const deviceId = extractBigId(raw, data, 'device_id');
  const installId = extractBigId(raw, data, 'install_id');
  if (!deviceId || !installId || !data?.ssid) {
    throw makeErr('No se pudo registrar el dispositivo en Dola', data?.code, data);
  }

  return {
    device_id: deviceId,
    install_id: installId,
    ssid: String(data.ssid),
    openudid,
    clientudid,
    cdid,
    created_at: Date.now()
  };
}

function buildQuery(dev) {
  return new URLSearchParams({
    aid: String(APP_ID),
    app_name: APP_NAME,
    version_code: String(VERSION_CODE),
    version_name: VERSION_NAME,
    manifest_version_code: String(VERSION_CODE),
    update_version_code: String(VERSION_CODE),
    device_platform: 'android',
    os: 'android',
    os_version: '14',
    os_api: '34',
    device_type: 'Pixel 7',
    device_brand: 'google',
    channel: 'googleplay',
    region: 'ID',
    language: 'id',
    device_id: String(dev.device_id),
    install_id: String(dev.install_id),
    iid: String(dev.install_id),
    ssid: String(dev.ssid)
  }).toString().replace(/\+/g, '%20');
}

function buildHeaders(isStream) {
  const h = {
    'Content-Type': isStream ? 'application/json; encoding=utf-8' : 'application/json',
    'User-Agent': USER_AGENT,
    'x-tt-appid': String(APP_ID),
    'x-tt-app-name': APP_NAME
  };
  if (isStream) h.Accept = 'text/event-stream';
  return h;
}

async function fetchCore(dev) {
  const url = `${API_BASE}/alice/user/launch/core?${buildQuery(dev)}&source=local_main&has_cache=0`;
  const { data } = await reqJson(url, {
    method: 'POST',
    headers: buildHeaders(false),
    body: JSON.stringify({
      is_first_cold_start: true,
      is_first_install_cold_start: true,
      cold_start_timestamp_ms: Date.now()
    })
  });
  if (!data || Number(data.code) !== 0 || !data.data) {
    throw makeErr(data?.msg || 'Core launch falló', data?.code, data);
  }
  return data.data;
}

async function ensureDevice(opts = {}) {
  const force = Boolean(opts.force);
  if (!force && isDeviceValid(session.device)) {
    if (!session.bot_id) session.bot_id = DEFAULT_BOT_ID;
    return session.device;
  }

  session.device = await registerDevice();
  session.bot_id = null;
  session.sec_user_id = null;
  session.tour_ab_param = null;
  session.conversation = null;
  session.stats = { replies: 0 };

  try {
    const core = await fetchCore(session.device);
    session.bot_id = core.assistant_bot_id || null;
    session.sec_user_id = core.sec_user_id || null;
    session.tour_ab_param = core.tour_ab_param || null;
  } catch {
    // Sin core el bot por defecto sigue funcionando.
  }

  if (!session.bot_id) session.bot_id = DEFAULT_BOT_ID;
  return session.device;
}

function unwrapText(raw) {
  if (typeof raw !== 'string') return '';
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.text === 'string') return parsed.text;
    if (typeof parsed.content === 'string') return parsed.content;
  } catch { /* texto plano */ }
  return raw;
}

function createSseReader(onEvent) {
  let buf = '';
  const state = { done: false };

  function handleBlock(block) {
    let ev = 'message';
    const lines = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) ev = line.slice(6).trim();
      else if (line.startsWith('data:')) lines.push(line.slice(5).trim());
    }
    if (ev === 'done') {
      state.done = true;
      return;
    }
    if (lines.length) onEvent(ev, lines.join('\n'));
  }

  return {
    state,
    push(chunk) {
      buf += chunk;
      while (!state.done) {
        const m = buf.match(/\r?\n\r?\n/);
        if (!m || m.index === undefined) break;
        const block = buf.slice(0, m.index);
        buf = buf.slice(m.index + m[0].length);
        handleBlock(block);
      }
    },
    end() {
      if (buf.trim()) handleBlock(buf);
      buf = '';
    }
  };
}

async function sendOnce(prompt, opts) {
  const dev = session.device;
  if (!isDeviceValid(dev)) throw makeErr('Dispositivo Dola no listo');

  const locMsgId = makeId('loc');
  const locConvId = session.conversation?.local_id || makeId('lcid');
  const payload = {
    cmd: 100,
    sequence_id: locMsgId,
    uplink_body: {
      send_message_body: {
        conversation_id: session.conversation?.id ? String(session.conversation.id) : '',
        conversation_type: 3,
        sender_id: '0',
        content_type: 1,
        content: prompt,
        local_message_id: locMsgId,
        local_conversation_id: locConvId,
        bot_id: String(session.bot_id || DEFAULT_BOT_ID),
        bot_type: 0,
        status: 0,
        create_time: Math.floor(Date.now() / 1000)
      }
    },
    channel: 3,
    version: '1'
  };

  const timeout = Number(opts.timeout) || REQUEST_TIMEOUT;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  const url = `${API_BASE}/im/sse/send/message?flow_im_arch=v2&${buildQuery(dev)}`;

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(payload),
      signal: ac.signal
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError') throw makeErr(`Request timeout (${timeout}ms)`);
    throw err;
  }

  if (!res.ok) {
    const raw = await res.text();
    clearTimeout(timer);
    throw makeErr(`HTTP ${res.status}: ${raw.slice(0, 300)}`, res.status, raw);
  }

  let text = '';
  let replyMsgId = null;
  let ack = null;
  let streamErr = null;
  let nextSeq = null;
  const pending = new Map();

  const writeOut = (val) => { if (val) text += val; };

  const flush = (all = false) => {
    if (nextSeq === null && pending.size) nextSeq = Math.min(...pending.keys());
    while (nextSeq !== null && pending.has(nextSeq)) {
      writeOut(pending.get(nextSeq));
      pending.delete(nextSeq);
      nextSeq += 1;
    }
    if (all && pending.size) {
      for (const k of [...pending.keys()].sort((a, b) => a - b)) writeOut(pending.get(k));
      pending.clear();
    }
  };

  const sse = createSseReader((ev, raw) => {
    if (ev !== 'json' || streamErr) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    const cmd = Number(msg.cmd);
    if (cmd === 100) {
      const a = msg.downlink_body?.send_message_ack_downlink_body;
      if (a) {
        ack = {
          conversation_id: a.conversation_id || null,
          message_id: a.message_id || null,
          last_section_id: a.last_section_id || null,
          message_index: a.message_index ?? null,
          local_message_id: a.local_message_id || null
        };
      }
      if (msg.status_code && Number(msg.status_code) !== 0) {
        streamErr = makeErr(msg.status_desc || `Error Dola ${msg.status_code}`, msg.status_code, msg);
      }
    } else if (cmd === 200) {
      const item = msg.downlink_body?.new_message_notify?.message;
      if (item && Number(item.user_type) === 2 && Number(item.content_type) === 1) {
        replyMsgId = item.message_id || replyMsgId;
        writeOut(unwrapText(item.content));
      }
    } else if (cmd === 300) {
      const chunk = msg.downlink_body?.fetch_chunk_message_downlink_body;
      if (chunk) {
        replyMsgId = chunk.message_id || replyMsgId;
        const val = unwrapText(chunk.content);
        const seq = Number(chunk.seq_no);
        if (Number.isFinite(seq)) {
          if (nextSeq !== null && seq < nextSeq) return;
          pending.set(seq, val);
          flush();
        } else {
          writeOut(val);
        }
      }
    } else if (cmd === 50400) {
      const end = msg.downlink_body?.reply_end_downlink_body;
      if (end?.message_id) replyMsgId = end.message_id;
    }
  });

  try {
    if (!res.body) throw makeErr('Empty response body');
    const dec = new TextDecoder();
    // res.body puede ser un ReadableStream web (fetch nativo de Node) o un
    // stream de Node (node-fetch, que api.js pone como global.fetch): ambos
    // son async iterables, asi que se leen igual. getReader() solo existe
    // en el web stream, por eso fallaba en el panel.
    for await (const chunk of res.body) {
      if (sse.state.done || streamErr) break;
      sse.push(dec.decode(chunk, { stream: true }));
    }
    if (!streamErr) {
      sse.push(dec.decode());
      sse.end();
      flush(true);
    }
  } catch (err) {
    if (err.name === 'AbortError') throw makeErr(`Request timeout (${timeout}ms)`);
    throw err;
  } finally {
    clearTimeout(timer);
  }

  if (streamErr) {
    streamErr.partial = Boolean(text);
    throw streamErr;
  }
  if (!text.trim()) throw makeErr('Empty reply from Dola');

  const convId = ack?.conversation_id || session.conversation?.id || null;
  if (convId) {
    session.conversation = {
      id: String(convId),
      local_id: locConvId,
      last_section_id: ack?.last_section_id
        ? String(ack.last_section_id)
        : session.conversation?.last_section_id || null,
      message_index: ack?.message_index ?? session.conversation?.message_index ?? null,
      updated_at: Date.now()
    };
  }

  session.stats.replies = (Number(session.stats.replies) || 0) + 1;

  return {
    text,
    conversation_id: convId ? String(convId) : null,
    message_id: replyMsgId,
    bot_id: String(session.bot_id || DEFAULT_BOT_ID),
    device_id: String(dev.device_id),
    replies: session.stats.replies
  };
}

// Pregunta a Dola AI. Sin claves ni cookies: usa un dispositivo invitado.
// Opciones: { isNew: true } empieza una conversación nueva.
export async function askDola(prompt, opts = {}) {
  const question = String(prompt || '').trim();
  if (!question) throw new Error('prompt is required');
  if (opts.isNew) resetDolaConversation();
  await ensureDevice();
  let retried = false;
  while (true) {
    try {
      const res = await sendOnce(question, opts);
      // Error de servicio guest/límite como texto: no es respuesta.
      // Se corta la conversación (quedó en estado de límite) y se
      // lanza como fallo para que quien llama reintente con una
      // nueva o responda en el idioma del usuario; jamás se
      // devuelve crudo para reenviarlo tal cual.
      if (isDolaServiceErrorText(res?.text)) {
        resetDolaConversation();
        throw makeErr('Dola: respuesta de servicio (guest/limite)');
      }
      return res;
    } catch (err) {
      if (!retried && opts.autoReset !== false && !err.partial && LIMIT_CODES.has(Number(err.code))) {
        await ensureDevice({ force: true });
        retried = true;
        continue;
      }
      throw err;
    }
  }
}
