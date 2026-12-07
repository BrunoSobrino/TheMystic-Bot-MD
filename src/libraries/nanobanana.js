/**
 * Edición de imágenes (img2img) — reemplazo de nanobanana.ai (MUERTO).
 *
 * nanobanana.ai dejó de existir (DNS roto: getaddrinfo EAI_AGAIN), así que
 * el cliente viejo (axios + cookies contra https://nanobanana.ai) ya no
 * sirve. El reemplazo es Pollinations.ai (API clásica, gratis), el mismo
 * servicio que ya usa `.dalle`:
 *
 *   GET https://image.pollinations.ai/prompt/<prompt>?image=<urlPublica>
 *       &model=flux&width=1024&height=1024&nologo=true&safe=true
 *
 * Flujo:
 *  1. La imagen del usuario se sube a Catbox (src/libraries/uploadImage.js)
 *     para tener una URL pública (Pollinations solo acepta URL, no buffer).
 *  2. Pollinations DIRECTO (IP del panel) con el mismo header Authorization
 *     que usa `.dalle`.
 *  3. Si Pollinations responde 402 (límite gratis: 1 imagen cada 45 s por
 *     IP), se reintenta UNA vez por el proxy propio en Vercel
 *     (mystic-yt-proxy), que tiene OTRA IP: así el límite sube a 2 imágenes
 *     cada 45 s (una por IP). La clave del proxy va en la env var del panel
 *     YT_PROXY_KEY (nunca en el código); si no está, se lanza el error de
 *     límite directamente.
 *
 * El plugin plugins/ia-nanobanana.js NO cambia: usa img2img(imageBuffer,
 * prompt) y recibe un Buffer. Usa el fetch global (node-fetch en el bot)
 * y res.arrayBuffer(). NUNCA res.body.getReader() (ese patrón rompió Dola).
 * Sin axios-cookiejar-support ni tough-cookie (ya no se usan).
 */
import uploadImage from './uploadImage.js';
import fs from 'fs';

const POLLINATIONS_BASE = 'https://image.pollinations.ai';
const PROXY_BASE = 'https://mystic-yt-proxy.vercel.app';

// Mismo header Authorization que usa `.dalle` (plugins/ia-dalle.js).
// Clave hardcodeada como en `.dalle` (decisión de Bruno: las claves no se tocan).
const POLLINATIONS_AUTH = 'Bearer Vxbsp6f84MqPzLgK';

const DIRECT_HEADERS = {
  'user-agent': 'NB Android/1.0.0',
  accept: 'image/jpeg',
  Authorization: POLLINATIONS_AUTH,
  referer: 'https://image.pollinations.ai/',
};

export const RATE_LIMIT_MESSAGE =
  'Límite de imágenes alcanzado (1 cada 45 s). Espera un poco e inténtalo de nuevo.';

function buildPollinationsUrl(prompt, imageUrl) {
  return (
    `${POLLINATIONS_BASE}/prompt/${encodeURIComponent(prompt)}` +
    `?image=${encodeURIComponent(imageUrl)}` +
    '&model=flux&width=1024&height=1024&nologo=true&safe=true'
  );
}

function parseRetryAfter(text) {
  const m = /Retry after (\d+)s/i.exec(text || '');
  return m ? parseInt(m[1], 10) : null;
}

class RateLimitError extends Error {
  constructor(retryAfter) {
    super(RATE_LIMIT_MESSAGE);
    this.name = 'RateLimitError';
    this.code = 'RATE_LIMIT';
    this.retryAfter = retryAfter;
  }
}

// Pollinations directo (IP del panel). Lanza RateLimitError si da 402
// (límite gratis por IP) o 503 (límite global de la API clásica, mismo
// mensaje de "Retry after Ns"): en ambos casos vale reintentar por el proxy.
async function fetchPollinationsDirect(prompt, imageUrl) {
  const res = await fetch(buildPollinationsUrl(prompt, imageUrl), {
    headers: DIRECT_HEADERS,
    signal: AbortSignal.timeout(60000),
  });
  if (res.status === 402 || res.status === 503) {
    const text = await res.text().catch(() => '');
    throw new RateLimitError(parseRetryAfter(text));
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Pollinations HTTP ${res.status}${text ? ': ' + text.slice(0, 200) : ''}`,
    );
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error('Pollinations devolvió una imagen vacía');
  return buf;
}

// Proxy Vercel (otra IP). Lanza RateLimitError si el proxy da 402 o si no
// hay clave configurada (en ese caso no hay segundo intento posible).
async function fetchViaProxy(prompt, imageUrl) {
  const key = process.env.YT_PROXY_KEY;
  if (!key) throw new RateLimitError(null);
  const base = (process.env.YT_PROXY_URL || PROXY_BASE).replace(/\/+$/, '');
  const url =
    `${base}/api/img?prompt=${encodeURIComponent(prompt)}` +
    `&image=${encodeURIComponent(imageUrl)}&key=${encodeURIComponent(key)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (res.status === 402 || res.status === 503) throw new RateLimitError(null);
  if (res.status === 401) {
    throw new Error('El proxy Vercel rechazó la clave (YT_PROXY_KEY)');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Proxy Vercel HTTP ${res.status}${text ? ': ' + text.slice(0, 200) : ''}`,
    );
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length) throw new Error('El proxy devolvió una imagen vacía');
  return buf;
}

// Función principal: misma firma que antes, el plugin no cambia.
export async function img2img(imageBuffer, prompt) {
  if (!imageBuffer || !imageBuffer.length) throw new Error('Imagen vacía');
  if (!prompt || !String(prompt).trim()) throw new Error('Prompt vacío');

  let imageUrl;
  try {
    imageUrl = await uploadImage(imageBuffer);
  } catch (e) {
    throw new Error(
      'No se pudo subir la imagen para editarla: ' + (e?.message || e),
    );
  }

  try {
    return await fetchPollinationsDirect(prompt, imageUrl);
  } catch (e) {
    if (e?.code !== 'RATE_LIMIT') throw e;
    // 402 directo: reintento único por el proxy (otra IP).
    return await fetchViaProxy(prompt, imageUrl);
  }
}

// Función auxiliar para usar con archivos (opcional).
export async function img2imgFromFile(filePath, prompt) {
  const imageBuffer = fs.readFileSync(filePath);
  return img2img(imageBuffer, prompt);
}
