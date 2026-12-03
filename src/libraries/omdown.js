/**
 * omdown.js — All-in-one media resolver via omdown.site
 *
 * Adaptado (con limpieza) de:
 *   https://raw.githubusercontent.com/XZEERH/KumpulanScraper/main/scrape-omdown.js
 *   ("omdown-fixed", por Razeerh, canal de WhatsApp 0029VbCN4sQLo4hhDCkOHX1m)
 *
 * Qué hace: llama al server action de Next.js de https://www.omdown.site
 * (POST con `Next-Action`, descubre el actionId si cambia), parsea la
 * respuesta Flight y devuelve los formatos con su `downloadUrl` directo.
 * El stream directo usa la cookie de sesión de esa misma respuesta
 * (expira ~15 min y está atada a la red del que pide), por eso la
 * descarga debe hacerse en el mismo proceso, justo después de resolver.
 *
 * Seguridad (revisado 2026-12-03): solo hace fetch a omdown.site y al
 * `downloadUrl` que ese servidor devuelve. No lee variables de entorno,
 * no toca archivos, no ejecuta código, no hay nada ofuscado ni
 * credenciales: lo único que se envía es la URL que pegó el usuario
 * y el locale `id`. Sin dependencias nuevas (solo `fetch` global).
 *
 * Límites conocidos (del lado del servidor omdown, no de este código):
 * fallan douyin, rednote, snackvideo, mangadex y pinedrama. YouTube
 * puede tardar >30 s en resolver la primera vez; el timeout de
 * resolución es de 60 s por eso.
 */

const BASE_URL = 'https://www.omdown.site';
const LOCALE = 'id';
const ACTION_FALLBACK = '70516a7ceba440173e417c61be9db79a38ee7b121d';
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const RESOLVE_TIMEOUT = 60000;
const DOWNLOAD_TIMEOUT = 300000;

export const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

let actionId = ACTION_FALLBACK;

function fail(message, status = 500) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function statusFromMessage(message = '') {
  if (/batas permintaan|rate.?limit|too many|terlalu banyak|coba lagi dalam/i.test(message)) return 429;
  if (/akses ditolak|access forbidden|forbidden|origin tidak valid/i.test(message)) return 403;
  if (/tidak ditemukan|tidak ada|dihapus|not found|404/i.test(message)) return 404;
  if (/tidak didukung|tidak valid|format tautan|wajib diisi|belum berupa|invalid|unsupported/i.test(message)) return 400;
  if (/timeout|terlalu lama|timed out/i.test(message)) return 504;
  return 500;
}

async function request(url, options = {}, timeout = RESOLVE_TIMEOUT) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
}

function readCookies(response) {
  const list = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')] : []);
  const jar = new Map();
  for (const item of list) {
    const pair = item.split(';')[0];
    const index = pair.indexOf('=');
    if (index > 0) jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  return [...jar].map(([key, value]) => `${key}=${value}`).join('; ');
}

async function discoverAction() {
  const page = await request(`${BASE_URL}/${LOCALE}`, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
  });
  if (!page.ok) throw fail(`Gagal membuka halaman omdown (HTTP ${page.status}).`, page.status);
  const html = await page.text();
  const chunks = [...new Set([...html.matchAll(/\/_next\/static\/chunks\/[A-Za-z0-9_.-]+\.js/g)].map((match) => match[0]))];
  const results = await Promise.all(chunks.map(async (chunk) => {
    try {
      const response = await request(BASE_URL + chunk, { headers: { 'User-Agent': USER_AGENT } });
      return response.ok ? await response.text() : '';
    } catch {
      return '';
    }
  }));
  for (const script of results) {
    const match = script.match(/createServerReference\)\("([0-9a-f]{42})"[^)]*resolveMediaAction/);
    if (match) {
      actionId = match[1];
      return actionId;
    }
  }
  return null;
}

function parseFlight(body) {
  const rows = {};
  let position = 0;
  while (position < body.length) {
    if (body[position] === ':') {
      const lineEnd = body.indexOf('\n', position);
      position = lineEnd === -1 ? body.length : lineEnd + 1;
      continue;
    }
    const row = /^([0-9a-f]+):/.exec(body.slice(position));
    if (!row) break;
    const id = row[1];
    const tag = body[position + row[0].length];
    if (tag === 'T') {
      const comma = body.indexOf(',', position + row[0].length);
      const length = parseInt(body.slice(position + row[0].length + 1, comma), 16);
      rows[id] = body.slice(comma + 1, comma + 1 + length);
      position = comma + 1 + length;
    } else {
      const lineEnd = body.indexOf('\n', position);
      const end = lineEnd === -1 ? body.length : lineEnd;
      rows[id] = body.slice(position + row[0].length, end);
      position = end + 1;
    }
  }

  const resultId = Object.keys(rows).find((id) => rows[id].startsWith('{"success"'));
  if (!resultId) return null;
  const raw = JSON.parse(rows[resultId]);

  const resolve = (value) => {
    if (typeof value === 'string') {
      if (value === '$undefined' || value === '$null') return null;
      if (/^\$[0-9a-f]+$/.test(value)) return rows[value.slice(1)] ?? value;
      return value;
    }
    if (Array.isArray(value)) return value.map(resolve);
    if (value && typeof value === 'object') {
      for (const key of Object.keys(value)) value[key] = resolve(value[key]);
      return value;
    }
    return value;
  };
  return resolve(raw);
}

function absoluteUrl(value) {
  if (typeof value !== 'string' || !value) return value;
  if (value.startsWith('/')) return BASE_URL + value;
  return value;
}

function normalizeUrls(value) {
  if (Array.isArray(value)) return value.map(normalizeUrls);
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === 'string' && (key === 'url' || key === 'authorAvatar' || /Url$/.test(key))) {
        value[key] = absoluteUrl(child);
      } else {
        value[key] = normalizeUrls(child);
      }
    }
  }
  return value;
}

function expandArchives(data) {
  const formats = Array.isArray(data.formats) ? data.formats : [];
  data.formats = formats;
  const slides = Array.isArray(data.slides) ? data.slides : [];
  data.slides = slides;

  for (const format of formats) {
    format.direct = Boolean(format.downloadUrl && /^https?:\/\//i.test(format.downloadUrl));
  }
  for (const format of formats) {
    if (format.id === 'all-slides' || format.downloadUrl === 'all-slides') {
      format.archive = 'slides';
      format.downloadUrl = null;
      format.files = slides
        .map((slide, index) => ({
          url: slide.url || slide.previewUrl || slide.thumbnailUrl,
          type: slide.type || 'image',
          index: slide.index ?? index,
        }))
        .filter((file) => file.url);
      const audioCount = Number((format.description || '').match(/(\d+)\s*(?:lagu|audio|mp3|musik|music)/i)?.[1] || 0);
      if (audioCount > 0) {
        const audio = formats
          .filter((item) => item !== format && item.kind === 'audio' && item.direct)
          .slice(0, audioCount);
        for (const track of audio) {
          format.files.push({
            url: track.downloadUrl,
            id: track.id,
            label: track.label,
            type: 'audio',
            ext: track.ext || 'mp3',
            index: format.files.length,
          });
        }
      }
    } else if (format.id === 'all-playlist' || format.downloadUrl === 'all-playlist') {
      format.archive = 'playlist';
      format.downloadUrl = null;
      format.files = formats
        .filter((item) => item !== format && item.kind === 'audio' && /^https?:\/\//i.test(item.downloadUrl || ''))
        .map((item) => ({
          url: item.downloadUrl,
          id: item.id,
          label: item.label,
        }));
    }
  }
  return data;
}

/**
 * Resuelve una URL pública y devuelve `{ data, cookie }`.
 * `data`: { platform, title, author, formats: [{id, kind, label, ext,
 *   downloadUrl, direct, archive, files}], slides: [...] }
 * `cookie`: cookie de sesión de omdown, necesaria para descargar el
 * stream directo (expira ~15 min). Lanza Error con `.status` HTTP.
 */
export async function resolveMedia(input = '') {
  let url = String(input).trim();
  const found = url.match(/https?:\/\/[^\s]+/i);
  if (found) url = found[0];
  else if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`;

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw fail('URL tidak valid. Tempel tautan publik yang lengkap.', 400);
  }
  if (!/^https?:$/.test(parsed.protocol)) throw fail('URL harus memakai http atau https.', 400);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await request(`${BASE_URL}/${LOCALE}`, {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        'Content-Type': 'text/plain;charset=UTF-8',
        Accept: 'text/x-component',
        'Accept-Language': 'id-ID,id;q=0.9,en;q=0.8',
        'Next-Action': actionId,
        Origin: BASE_URL,
        Referer: `${BASE_URL}/${LOCALE}`,
      },
      body: JSON.stringify([url, '', LOCALE]),
    });

    const body = await response.text();
    const actionMissing = response.headers.get('x-nextjs-action-not-found') === '1' || /Server action not found/i.test(body);
    if (actionMissing && attempt === 0) {
      const discovered = await discoverAction();
      if (discovered) continue;
      throw fail('Server action omdown tidak ditemukan. Website mungkin sedang diperbarui.', 500);
    }
    if (response.status >= 400 && !body.includes('"success"')) {
      throw fail(`Omdown membalas HTTP ${response.status}.`, response.status);
    }

    const flight = parseFlight(body);
    if (!flight) throw fail('Respons mesin omdown tidak dapat dibaca. Coba lagi.', 500);
    if (!flight.success) throw fail(flight.error || 'Gagal mengambil media.', statusFromMessage(flight.error));
    if (!flight.data || (!Array.isArray(flight.data.formats) && !Array.isArray(flight.data.slides))) {
      throw fail('Media tidak ditemukan atau tidak memiliki data unduhan.', 404);
    }

    const data = expandArchives(normalizeUrls(flight.data));
    if (data.formats.length === 0 && data.slides.length === 0) {
      throw fail('Media tidak memiliki format yang bisa diunduh.', 404);
    }
    return { data, cookie: readCookies(response) };
  }
  throw fail('Gagal memanggil mesin omdown.', 500);
}

/**
 * Elige el mejor formato directo para `kind` ('video' | 'audio').
 * Video: prefiere 720p, luego 480p, 360p y por último cualquier video
 * directo (evita 1080p/4K, que casi siempre superan el límite de 200 MB
 * de WhatsApp). Audio: primer audio directo (MP3).
 * Devuelve el formato o `null`.
 */
export function pickFormat(data, kind = 'video') {
  const formats = (data?.formats || []).filter((f) => f.direct && !f.archive);
  if (kind === 'audio') {
    return formats.find((f) => f.kind === 'audio') || null;
  }
  const videos = formats.filter((f) => f.kind === 'video');
  if (!videos.length) return null;
  const preferred = ['720p', '480p', '360p'];
  for (const quality of preferred) {
    const hit = videos.find((f) => (f.label || f.id || '').includes(quality));
    if (hit) return hit;
  }
  return videos[0];
}

/**
 * Descarga un formato directo a Buffer, con límite de tamaño.
 * `resolved` es lo que devuelve `resolveMedia` (reutiliza su cookie).
 * Lanza Error si supera `maxBytes` o si la descarga falla.
 */
export async function downloadToBuffer(resolved, format, maxBytes) {
  if (!format || !format.direct) throw fail('Format ini tidak tersedia sebagai unduhan langsung.', 400);
  const response = await request(format.downloadUrl, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: '*/*',
      Origin: BASE_URL,
      Referer: `${BASE_URL}/${LOCALE}`,
      Cookie: resolved.cookie || '',
    },
  }, DOWNLOAD_TIMEOUT);
  if (!response.ok || !response.body) throw fail(`Gagal mengunduh media (HTTP ${response.status}).`, response.status);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch {}
      const error = new Error(`Archivo demasiado grande (>${Math.round(maxBytes / 1048576)} MB)`);
      error.status = 413;
      error.tooLarge = true;
      throw error;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
