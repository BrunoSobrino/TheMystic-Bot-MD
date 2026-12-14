/**
 * tiktok-download.js — Descarga TikTok sin marca de agua vía tikwm.
 *
 * `POST https://www.tikwm.com/api/` (url + hd=1): HTTP 200 sin login,
 * captcha ni apikey; devuelve `hdplay`/`play` (video MP4 sin marca),
 * `music` (audio MP3) e `images` (presentaciones de fotos).
 * Verificado en vivo 2026-12-13 en el panel. Las vías que no
 * funcionaron (omdown sin evidencia en esta saga, snaptik, ssstik,
 * musicaldown, lovetik, tikdown, tiktokio, savefrom) se eliminaron.
 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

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
  if (buffer.length > maxBytes) throw new Error('archivo demasiado grande');
  return buffer;
}

/**
 * Descarga el link en el formato pedido.
 * Devuelve { buffer?, slides, title }.
 */
export async function downloadTikTok(link, isAudio) {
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
