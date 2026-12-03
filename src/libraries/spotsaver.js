// TheMystic-Bot-MD - src/libraries/spotsaver.js
// Cliente de SpotSaver (https://spotsaver.net): búsqueda de Spotify,
// resolución de enlaces (track/album/playlist/artist), vista previa de
// 30 s y conversión a MP3. Sin dependencias nuevas (fetch global).
//
// Adaptado de scrape-spotsaver.js (XZEERH/KumpulanScraper, ~16 KB):
// se eliminaron el CLI (fs/pathToFileURL, result.json) y las funciones
// de resolución masiva (enrichWithMp3); solo quedan búsqueda, resolve
// y MP3/stream para un track.
//
// Cómo funciona por dentro (verificado en vivo 2026-12-03):
// - La búsqueda y los metadatos vienen del backend de spotsaver.net
//   (GET /api/spotify/?q=... o ?url=...). La vista previa es un MP3
//   de 30 s servido por Deezer (cdnt-preview.dzcdn.net) o Spotify
//   (p.scdn.co), con URL firmada que expira.
// - El MP3 completo NO es de Spotify: spotsaver resuelve el track a
//   un videoId de YouTube (POST /api/get-id/) y lo convierte con un
//   worker dlsrv/yt1s (POST /api/download/). La URL resultante expira
//   en ~10 min, así que hay que enviarla a WhatsApp de inmediato.
// - El paso de conversión es inestable: en la prueba en vivo el
//   primer intento dio 504 (timeout) y el reintento respondió en 1.5 s.
//   Por eso se reintenta (RETRIES = 3) y el plugin tiene fallback a
//   la vista previa de 30 s si el MP3 falla.
//
// Seguridad: solo se envían al servicio la consulta de búsqueda, la
// URL de Spotify o título+artista+duración. No se envían credenciales,
// tokens ni datos del usuario/bot. Sin código ofuscado, sin eval,
// sin child_process ni escritura en disco.

const BASE_URL = 'https://spotsaver.net';
const TIMEOUT = 30000;
const RETRIES = 3;

// Límite de audio del bot (mismo que src/libraries/ytmusic.js).
export const MAX_AUDIO_BYTES = 100 * 1024 * 1024;

const DEFAULT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'application/json, text/plain, */*',
  'Accept-Language': 'en-US,en;q=0.9',
  'Origin': BASE_URL,
  'Referer': `${BASE_URL}/results/`,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const cleanQuery = (value) =>
  String(value ?? '')
    .replace(/[([{]\s*youtube(?:\.com)?\s*[)\]}]/gi, '')
    .replace(/\s*[-|_]+\s*youtube(?:\.com)?\b/gi, '')
    .replace(/\bby\s+youtube\b/gi, '')
    .replace(/\byoutube\b/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^\s*[-|_]+\s*/, '')
    .replace(/\s*[-|_]+\s*$/, '')
    .trim();

const safeName = (value) =>
  cleanQuery(value)
    .replace(/[/\\?%*:|"<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const isSpotifyInput = (value) =>
  /^(spotify:|https?:\/\/(open\.spotify\.com|spotify\.link)\/|open\.spotify\.com\/|spotify\.link\/)/i.test(String(value ?? '').trim());

export const normalizeSpotify = (value) => {
  const input = String(value ?? '').trim();
  if (/^spotify:(track|album|playlist|artist):/i.test(input)) {
    const [, type, id] = input.split(':');
    return `https://open.spotify.com/${type}/${id}`;
  }
  if (/^spotify:user:[^:]+:(track|album|playlist|artist):/i.test(input)) {
    const parts = input.split(':');
    return `https://open.spotify.com/${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  }
  if (/^spotify\.link\//i.test(input)) return `https://${input}`;
  if (/^open\.spotify\.com\//i.test(input)) return `https://${input}`;
  if (/^https?:\/\/(open\.spotify\.com|spotify\.link)\//i.test(input)) return input.replace(/^http:/i, 'https:');
  return input;
};

async function request(path, { method = 'GET', body, headers = {}, timeout = TIMEOUT } = {}) {
  const url = path.startsWith('http') ? path : BASE_URL + path;
  let lastErr = null;
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers: {
          ...DEFAULT_HEADERS,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeout),
        redirect: 'follow',
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
      if ([429, 502, 503, 504].includes(res.status) && attempt < RETRIES) {
        await sleep(1500 * attempt);
        continue;
      }
      return { status: res.status, ok: res.ok, data, text };
    } catch (err) {
      lastErr = err;
      if (attempt === RETRIES) {
        const timedOut = err?.name === 'TimeoutError';
        const error = new Error(timedOut ? 'Request timed out' : (err?.message ?? 'Network request failed'));
        error.status = timedOut ? 504 : 502;
        throw error;
      }
      await sleep(1500 * attempt);
    }
  }
  throw lastErr;
}

async function rawSpotify(params) {
  const query = new URLSearchParams(params).toString();
  const res = await request(`/api/spotify/?${query}`);
  if (!res.ok) {
    const error = new Error(res.data?.error ?? res.text ?? 'Spotify request failed');
    error.status = res.status;
    throw error;
  }
  return res.data ?? {};
}

// Busca canciones por nombre. Devuelve items [{id, title, artist,
// album, thumbnail, duration (seg), previewUrl (30 s)}].
export async function searchSpotsaver(query) {
  const value = String(query ?? '').trim();
  if (!value) throw new Error('Provide a search query');
  const data = await rawSpotify({ q: value });
  return {
    type: data.type ?? 'search',
    query: data.query ?? value,
    items: Array.isArray(data.items) ? data.items : [],
  };
}

// Resuelve una URL/URI de Spotify. Devuelve {type, meta, items}.
// type: 'track' | 'album' | 'playlist' | 'artist' | 'unknown'.
export async function resolveSpotsaver(input) {
  const data = await rawSpotify({ url: normalizeSpotify(input) });
  return {
    type: data.type ?? 'unknown',
    meta: data.meta ?? null,
    items: Array.isArray(data.items) ? data.items : [],
  };
}

async function rawVideoId(track) {
  if (track?.videoId) {
    return {
      videoId: track.videoId,
      candidateIds: Array.isArray(track.candidateIds) ? track.candidateIds : [],
    };
  }
  const title = cleanQuery(track?.title);
  const artist = cleanQuery(track?.artist);
  if (!title) throw new Error('Missing title');
  const res = await request('/api/get-id/', {
    method: 'POST',
    body: { title, artist, duration: Number(track?.duration) || undefined },
  });
  if (!res.ok || !res.data?.success || !res.data?.videoId) {
    const error = new Error(res.data?.error ?? 'Could not resolve a matching YouTube video');
    error.status = res.status || 502;
    throw error;
  }
  return {
    videoId: res.data.videoId,
    candidateIds: Array.isArray(res.data.candidateIds) ? res.data.candidateIds : [],
  };
}

// Devuelve el MP3 completo de un track (objeto track, URL de Spotify
// o texto de búsqueda; con texto se usa el primer resultado).
// Resuelve a {videoId, downloadUrl, streamUrl, filename, format,
// expiresAt (ISO o null)} además de los campos del track.
// La downloadUrl expira en ~10 min: enviarla de inmediato.
export async function getSpotsaverMp3(input, opts = {}) {
  let item;
  if (input && typeof input === 'object') {
    item = { ...input };
  } else {
    const value = String(input ?? '').trim();
    if (!value) throw new Error('Provide a search query or Spotify URL');
    if (isSpotifyInput(value)) {
      const resolved = await resolveSpotsaver(value);
      if (!resolved.items.length) throw new Error('No tracks found for this Spotify URL');
      item = { ...resolved.items[0], sourceType: resolved.type, sourceMeta: resolved.meta };
    } else {
      const search = await searchSpotsaver(value);
      if (!search.items.length) throw new Error('No tracks found for this search');
      item = { ...search.items[0], sourceType: 'search' };
    }
  }

  const format = opts.format || 'mp3';
  const video = await rawVideoId(item);
  const title = safeName([item?.title, item?.artist].filter(Boolean).join(' - ')) || 'track';
  const res = await request('/api/download/', {
    method: 'POST',
    body: { videoId: video.videoId, candidateIds: video.candidateIds, format, title, licenseKey: opts.licenseKey ?? null },
  });
  if (!res.ok) {
    const error = new Error(res.data?.error ?? 'Conversion failed');
    error.status = res.status;
    throw error;
  }
  const data = res.data ?? {};
  const rawUrl = data.downloadUrl || data.url || data.fileUrl || data.mediaUrl;
  if (!rawUrl) throw new Error(data.error ?? 'No download URL returned');
  const downloadUrl = rawUrl.startsWith('http') ? rawUrl : BASE_URL + rawUrl;
  const streamUrl = `${BASE_URL}/api/download/?url=${encodeURIComponent(downloadUrl)}&name=${encodeURIComponent(title)}&ext=${encodeURIComponent(format)}`;
  let expiresAt = null;
  try {
    const exp = Number(new URL(downloadUrl).searchParams.get('exp'));
    if (exp) expiresAt = new Date(exp).toISOString();
  } catch {
    expiresAt = null;
  }
  return {
    ...item,
    videoId: video.videoId,
    candidateIds: video.candidateIds,
    downloadUrl,
    streamUrl,
    filename: data.filename ?? `${title}.${format}`,
    format,
    expiresAt,
  };
}
