/**
 * tiktok-download.js — Descarga TikTok sin marca de agua.
 *
 * Vías (verificadas en vivo 2026-12-13 desde VM con link real de
 * hashtag tikwm):
 *  1º tikwm `POST https://www.tikwm.com/api/` (url + hd=1): HTTP 200,
 *     devuelve `hdplay`/`play` (video MP4 sin marca) y `music`
 *     (audio MP3); ambas URLs finales respondieron 206 con tipo y
 *     tamaño correctos. Sin login, captcha ni apikey.
 *  2º omdown (src/libraries/omdown.js): respaldo anterior, también
 *     cubre presentaciones de fotos (slides) si tikwm no trae video.
 *
 * Otras páginas probadas en vivo y descartadas: snaptik (timeout/
 * JS), ssstik y tikmate (proxy corta la conexión), musicaldown y
 * lovetik (timeout en el POST), tikdown (404 en la ruta de info),
 * tiktokio (la ruta API devuelve la home), savefrom (timeout).
 */
import { resolveMedia, pickFormat, downloadToBuffer, MAX_AUDIO_BYTES, MAX_VIDEO_BYTES } from './omdown.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function fetchTimeout(url, options = {}, ms = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function downloadUrl(url, maxBytes) {
  const res = await fetchTimeout(url, { headers: { 'User-Agent': UA } }, 90000);
  if (!res.ok) throw new Error(`HTTP ${res.status} al descargar el archivo`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (!buffer.length) throw new Error('archivo vacío');
  if (buffer.length > maxBytes) throw new Error(`archivo demasiado grande (${mb(buffer.length)})`);
  return buffer;
}

async function viaTikwm(link, isAudio) {
  const body = new URLSearchParams({ url: link, hd: '1' }).toString();
  const res = await fetchTimeout('https://www.tikwm.com/api/', {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Content-Type': 'application/x-www-form-urlencoded',
      Referer: 'https://www.tikwm.com/'
    },
    body
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json().catch(() => null);
  const data = json?.data;
  if (!data || json.code !== 0) throw new Error(json?.msg || 'respuesta sin datos');
  const slides = Array.isArray(data.images) ? data.images : [];
  const url = isAudio ? data.music : (data.hdplay || data.play);
  if (!url) {
    if (slides.length && !isAudio) return { slides, title: data.title || 'TikTok' };
    throw new Error(isAudio ? 'sin audio en la respuesta' : 'sin video en la respuesta');
  }
  const buffer = await downloadUrl(url, isAudio ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES);
  return { buffer, title: data.title || 'TikTok', slides };
}

async function viaOmdown(link, isAudio) {
  const resolved = await resolveMedia(link);
  const picked = pickFormat(resolved.data, isAudio ? 'audio' : 'video');
  const slides = Array.isArray(resolved.data.slides) ? resolved.data.slides : [];
  if (!picked) {
    if (slides.length && !isAudio) return { slides, title: resolved.data.title || 'TikTok' };
    throw new Error('sin formato descargable');
  }
  const buffer = await downloadToBuffer(resolved, picked, isAudio ? MAX_AUDIO_BYTES : MAX_VIDEO_BYTES);
  return { buffer, title: resolved.data.title || 'TikTok', slides };
}

/**
 * Descarga el link en el formato pedido. `onDebug(line)` opcional:
 * recibe una línea por vía intentada (status/error, ms, tamaño),
 * para el debug en chat. Devuelve { buffer?, slides, title, via }.
 */
export async function downloadTikTok(link, isAudio, { onDebug } = {}) {
  const vias = [
    ['tikwm', viaTikwm],
    ['omdown', viaOmdown]
  ];
  const errors = [];
  for (let i = 0; i < vias.length; i++) {
    const [name, fn] = vias[i];
    const started = Date.now();
    try {
      const result = await fn(link, isAudio);
      const ms = Date.now() - started;
      const detail = result.buffer ? `${isAudio ? 'audio' : 'video'} ${mb(result.buffer.length)}` : `${result.slides?.length || 0} fotos`;
      await onDebug?.(`✅ Descarga vía ${i + 1}/${vias.length} ${name}: ${detail} en ${ms} ms`);
      return { ...result, via: name };
    } catch (error) {
      const ms = Date.now() - started;
      errors.push(`${name}: ${error.message}`);
      await onDebug?.(`❌ Descarga vía ${i + 1}/${vias.length} ${name}: ${error.message} (${ms} ms)`);
    }
  }
  throw new Error(errors.join(' | '));
}
