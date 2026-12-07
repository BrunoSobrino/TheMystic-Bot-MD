/*
 * Cliente directo de la API oficial de SimSimi (app 9.2.6).
 *
 * Portado del gist de ZenzzXD (https://gist.github.com/ZenzzXD/556ab89e0ba80254a6145678568e1cb7,
 * cliente reverse-engineered de https://kube-appserver.simsimi.com:30443). Solo se
 * portaron las funciones que usa el bot (registro, inicio de sesión y chat); NO
 * están los 60+ endpoints del gist (puntos, tienda, perfil, amigos) ni su bloque
 * auto-ejecutable final (ese bloque registra una cuenta y manda un chat al importar:
 * esta librería NO ejecuta nada al importarse, solo exporta funciones).
 *
 * Seguridad: solo habla con kube-appserver.simsimi.com:30443, sin eval/exec/
 * child_process/process. La cuenta (uuid anónimo) se guarda en
 * src/libraries/simsimi-session.json (solo el uuid, nada del usuario ni del bot)
 * para reutilizarla y no registrar una cuenta nueva en cada mensaje.
 */

import axios from 'axios';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const BASE = 'https://kube-appserver.simsimi.com:30443';

export const session = {
  uuid: null,
  uid: null,
  fid: null,
  logUID: null,
};

function blake3(input, key) {
  const BLOCK = 64, CHUNK = 1024
  const IV = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const PERM = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8]
  const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0

  function g(s, a, b, c, d, mx, my) {
    s[a] = (s[a] + s[b] + mx) >>> 0
    s[d] = rotr(s[d] ^ s[a], 16)
    s[c] = (s[c] + s[d]) >>> 0
    s[b] = rotr(s[b] ^ s[c], 12)
    s[a] = (s[a] + s[b] + my) >>> 0
    s[d] = rotr(s[d] ^ s[a], 8)
    s[c] = (s[c] + s[d]) >>> 0
    s[b] = rotr(s[b] ^ s[c], 7)
  }

  function roundFn(s, m) {
    g(s, 0, 4, 8, 12, m[0], m[1])
    g(s, 1, 5, 9, 13, m[2], m[3])
    g(s, 2, 6, 10, 14, m[4], m[5])
    g(s, 3, 7, 11, 15, m[6], m[7])
    g(s, 0, 5, 10, 15, m[8], m[9])
    g(s, 1, 6, 11, 12, m[10], m[11])
    g(s, 2, 7, 8, 13, m[12], m[13])
    g(s, 3, 4, 9, 14, m[14], m[15])
  }

  function compress(cv, blockWords, counter, blockLen, flags) {
    const s = [
      cv[0], cv[1], cv[2], cv[3], cv[4], cv[5], cv[6], cv[7],
      IV[0], IV[1], IV[2], IV[3],
      counter >>> 0, Math.floor(counter / 0x100000000) >>> 0, blockLen, flags
    ]
    const m = blockWords
    for (let r = 0; r < 7; r++) {
      roundFn(s, m)
      const prev = m.slice()
      for (let i = 0; i < 16; i++) m[i] = prev[PERM[i]]
    }
    const out = new Array(16)
    for (let i = 0; i < 8; i++) out[i] = (s[i] ^ s[i + 8]) >>> 0
    for (let i = 0; i < 8; i++) out[i + 8] = (s[i + 8] ^ cv[i]) >>> 0
    return out
  }

  const wordsFromLE = (bytes, nWords) => {
    const w = new Array(nWords).fill(0)
    for (let i = 0; i < bytes.length && i < nWords * 4; i++) {
      w[i >> 2] |= bytes[i] << ((i & 3) * 8)
    }
    return w
  }

  const CHUNK_START = 1, CHUNK_END = 2, PARENT = 4, ROOT = 8, KEYED_HASH = 16

  input = input instanceof Uint8Array ? input : new Uint8Array(input || [])
  const outLen = 32

  let baseCv, baseFlags = 0
  if (key) {
    if (key.length !== 32) throw new Error('key must be 32 bytes')
    baseCv = wordsFromLE(key, 8)
    baseFlags = KEYED_HASH
  } else {
    baseCv = IV.slice()
  }

  const compressCv = (cv, words, counter, blockLen, flags) => compress(cv, words, counter, blockLen, flags).slice(0, 8)

  function cvBytes(cv) {
    const b = new Uint8Array(32)
    for (let i = 0; i < 8; i++) {
      b[i * 4] = cv[i] & 0xff
      b[i * 4 + 1] = (cv[i] >>> 8) & 0xff
      b[i * 4 + 2] = (cv[i] >>> 16) & 0xff
      b[i * 4 + 3] = (cv[i] >>> 24) & 0xff
    }
    return b
  }

  function hashChunk(chunk, counter) {
    let cv = baseCv.slice()
    const blocks = []
    if (chunk.length === 0) blocks.push(new Uint8Array(0))
    for (let off = 0; off < chunk.length; off += BLOCK) {
      blocks.push(chunk.subarray(off, Math.min(off + BLOCK, chunk.length)))
    }
    const nBlocks = blocks.length
    for (let i = 0; i < nBlocks; i++) {
      const last = i === nBlocks - 1
      let fl = baseFlags
      if (i === 0) fl |= CHUNK_START
      if (last) fl |= CHUNK_END
      const words = wordsFromLE(blocks[i], 16)
      if (last) {
        return { cvBefore: cv, words, counter, blockLen: blocks[i].length, flags: fl | ROOT }
      }
      cv = compressCv(cv, words, counter, blocks[i].length, fl)
    }
    return { cv }
  }

  function parentOutput(leftCv, rightCv) {
    const b = new Uint8Array(64)
    b.set(cvBytes(leftCv), 0)
    b.set(cvBytes(rightCv), 32)
    return {
      cvBefore: baseCv.slice(),
      words: wordsFromLE(b, 16),
      counter: 0,
      blockLen: BLOCK,
      flags: baseFlags | PARENT | ROOT
    }
  }

  const chunks = []
  for (let off = 0; off < input.length; off += CHUNK) {
    chunks.push(input.subarray(off, Math.min(off + CHUNK, input.length)))
  }

  let out
  if (chunks.length === 0) {
    out = hashChunk(new Uint8Array(0), 0)
  } else if (chunks.length === 1) {
    out = hashChunk(chunks[0], 0)
  } else {
    const leafCv = chunks.map((c, i) => hashChunk(c, i).cv)
    let lvl = leafCv
    let lastPair = null
    while (lvl.length > 1) {
      const next = []
      for (let i = 0; i < lvl.length; i += 2) {
        if (i + 1 < lvl.length) {
          lastPair = [lvl[i], lvl[i + 1]]
          const b = new Uint8Array(64)
          b.set(cvBytes(lvl[i]), 0)
          b.set(cvBytes(lvl[i + 1]), 32)
          next.push(compressCv(baseCv, wordsFromLE(b, 16), 0, BLOCK, baseFlags | PARENT))
        } else next.push(lvl[i])
      }
      lvl = next
    }
    out = parentOutput(lastPair[0], lastPair[1])
  }

  const result = []
  for (let i = 0; i * 32 < outLen; i++) {
    const r = compress(out.cvBefore, out.words.slice(), out.counter + i, out.blockLen, out.flags)
    for (let w = 0; w < 8; w++) {
      result.push(r[w] & 0xff, (r[w] >>> 8) & 0xff, (r[w] >>> 16) & 0xff, (r[w] >>> 24) & 0xff)
    }
  }
  return new Uint8Array(result.slice(0, outLen))
}

export function genSignature(uid, uuid) {
  const enc = new TextEncoder();
  const key = new Uint8Array(32);
  key.set(enc.encode(uuid.slice(0, 10) + '0'.repeat(22)).slice(0, 32));
  const msg = enc.encode(String(Number(uid)));
  return Buffer.from(blake3(msg, key)).toString('hex');
}

export function headers(uid, uuid = session.uuid) {
  return {
    'Accept': 'application/json, text/plain, */*',
    'Accept-Encoding': 'gzip',
    'os': 'a',
    'av': '9.2.6',
    'x-signature': genSignature(uid, uuid),
    'Content-Type': 'application/json',
    'User-Agent': 'okhttp/4.10.0',
  };
}

export function genUuid() {
  return crypto.randomBytes(8).toString('hex') + Date.now();
}

// Idioma de SimSimi a partir del código del usuario ('es', 'en', ...):
// lc en minúsculas, cc en mayúsculas; zona horaria de México para 'es'.
function langParts(lc) {
  const code = (typeof lc === 'string' && lc ? lc : 'es').toLowerCase().slice(0, 2);
  return { lc: code, cc: code.toUpperCase(), tz: code === 'es' ? 'America/Mexico_City' : 'Asia/Jakarta' };
}

export function base(uid, fid, logUID, lc = 'es') {
  const { lc: lang, cc, tz } = langParts(lc);
  return {
    av: '9.2.6',
    os: 'a',
    lc: lang,
    cc,
    tz,
    cv: '',
    uid,
    fid,
    logUID,
    reg_now_days: 0,
  };
}

export async function api(path, body) {
  const uid = body?.uid ?? session.uid ?? 0;
  const r = await axios.post(`${BASE}/${path}`, body, {
    headers: { ...headers(uid), 'Referer': `${BASE}/` },
    validateStatus: () => true,
  });
  return r.data;
}

export async function register(uuid = genUuid(), lc = 'es') {
  const { lc: lang, cc, tz } = langParts(lc);
  const body = { lc: lang, cc, os: 'a', type: 'ad', uuid, version: '9.2.6', timezone: tz };
  const r = await axios.post(`${BASE}/user/user_register`, body, {
    headers: { ...headers(0, uuid), 'Referer': `${BASE}/` },
    validateStatus: () => true,
  });
  const d = r.data;
  if (!d?.uid) return { ok: false, status: r.status, error: d };
  session.uuid = uuid;
  session.uid = Number(d.uid);
  session.fid = d.fid;
  session.logUID = String(d.uid);
  return { ok: true, uuid, uid: session.uid, fid: session.fid, logUID: session.logUID, name: d.name, regDate: d.regDate };
}

export async function init(uuid = session.uuid, lc = 'es') {
  if (!uuid) return register(undefined, lc);
  session.uuid = uuid;
  const u = await api('user/get_uid', { uuid, os: 'a' });
  if (!u?.uid) return register(uuid, lc);
  session.uid = Number(u.uid);
  session.logUID = String(u.uid);
  const my = await api('fi_profile/my_fi_list', { uid: session.uid });
  const list = my?.FI_List || my?.FI_list || [];
  if (list.length) session.fid = list[0].fid;
  return { ok: true, uuid: session.uuid, uid: session.uid, fid: session.fid, logUID: session.logUID };
}

export async function chat(message, lc = 'es') {
  const body = {
    ...base(session.uid, session.fid, session.logUID, lc),
    message,
    free_level: 4,
  };
  const r = await api('simtalk/get_talk_set', body);
  return {
    ok: true,
    reply: r?.sentence?.trim() || r?.origin_sentence?.trim() || '',
    sentenceLinkId: r?.sentenceLinkId,
    timestamp: r?.timestamp,
  };
}

// ---- Sesión persistente (solo el uuid) ----

const SESSION_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'simsimi-session.json');

function loadSavedUuid() {
  try {
    const data = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf-8'));
    return typeof data?.uuid === 'string' && data.uuid ? data.uuid : null;
  } catch {
    return null;
  }
}

function saveUuid(uuid) {
  try {
    fs.writeFileSync(SESSION_FILE, JSON.stringify({ uuid }) + '\n');
  } catch {}
}

async function ensureSession(lc = 'es') {
  if (session.uid && session.uuid) return session;
  const saved = loadSavedUuid();
  if (saved) {
    try {
      const r = await init(saved, lc);
      if (r?.ok && session.uid) return session;
    } catch {}
  }
  const r = await register(undefined, lc);
  if (r?.ok && session.uuid) {
    saveUuid(session.uuid);
    return session;
  }
  throw new Error('No se pudo iniciar sesión en SimSimi');
}

/*
 * Chat con SimSimi en el idioma del usuario ('es' por defecto).
 * Devuelve el texto de la respuesta (string) o null si falla o no hay
 * respuesta (el llamador decide el fallback).
 */
export async function simsimiChat(message, language = 'es') {
  const lc = (typeof language === 'string' && language ? language : 'es').toLowerCase().slice(0, 2);
  try {
    await ensureSession(lc);
    const r = await chat(message, lc);
    const texto = r?.reply?.trim?.() || '';
    return texto || null;
  } catch {
    return null;
  }
}
