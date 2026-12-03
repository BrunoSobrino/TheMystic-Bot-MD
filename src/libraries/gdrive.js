/**
 * gdrive.js — Descarga de archivos públicos de Google Drive.
 *
 * Método principal: endpoint público de Listnr
 *   POST https://bff.listnr.tech/backend/user/getInfoYT
 *   body { url, platform: 'googledrive', type: 'file' }
 * Devuelve metadatos (nombre, mime) + URL directa `uc?export=download`.
 * No pide ni envía credenciales, tokens ni cookies: solo la URL pública
 * del archivo. Sin dependencias nuevas (usa el `fetch` global).
 *
 * Método de respaldo: el truco `uc?id=...&export=download` que ya usaba
 * `plugins/downloader-gdrive.js` (POST directo a drive.google.com).
 *
 * Verificado en vivo desde la VM el 2026-12-03:
 * - Listnr: HTTP 200 con el archivo de ejemplo del gist
 *   (64BitExambrowserClient_26.0222.rar); 1ª llamada tardó >30 s,
 *   2ª respondió en ~1 s (servicio lento/intermitente → timeout 60 s).
 * - La URL `uc?export=download` sola NO da los bytes de este .rar
 *   (64 MB): Google devuelve la página "Virus scan warning" y exige
 *   `confirm=t&uuid=...`; `resolveDriveDownloadUrl()` construye esa
 *   URL confirmada y con ella el GET por rangos devuelve bytes RAR.
 * - El POST directo `uc` devolvió HTTP 411 (Length Required) desde la
 *   VM con fetch global y con curl; se mantiene como respaldo porque en
 *   el bot corre con node-fetch (que sí fija Content-Length: 0).
 */

const LISTNR_API_URL = 'https://bff.listnr.tech/backend/user/getInfoYT';
const LISTNR_TIMEOUT_MS = 60000;

/** Límite de envío como documento (igual que video en ytmusic.js). */
export const MAX_GDRIVE_BYTES = 200 * 1024 * 1024;

const DRIVE_URL_RE = /drive\.google\.com/i;

/**
 * Extrae el ID de archivo de una URL de Google Drive.
 * Acepta `https://drive.google.com/file/d/<id>/view...` y `?id=<id>`.
 * @returns {string|null}
 */
export function extractGdriveId(url) {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!DRIVE_URL_RE.test(trimmed)) return null;
  const byPath = trimmed.match(/\/d\/([^/?#]+)/i);
  if (byPath) return byPath[1];
  try {
    const id = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`).searchParams.get('id');
    if (id) return id;
  } catch {}
  return null;
}

/**
 * Metadatos del archivo vía Listnr.
 * @returns {Promise<{fileId: string, fileName: string, mimeType: string, fileExtension: string, downloadUrl: string}>}
 */
export async function getGdriveInfoListnr(url) {
  const fileId = extractGdriveId(url);
  if (!fileId) throw new Error('URL de Google Drive no válida');
  const response = await fetch(LISTNR_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/plain, */*',
      Origin: 'https://listnr.ai',
      Referer: 'https://listnr.ai/',
    },
    body: JSON.stringify({ url, platform: 'googledrive', type: 'file' }),
    signal: AbortSignal.timeout(LISTNR_TIMEOUT_MS),
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Listnr respondió HTTP ${response.status} sin JSON`);
  }
  if (!response.ok || !data?.success || !data?.data) {
    throw new Error(`Listnr HTTP ${response.status}: ${text.slice(0, 200)}`);
  }
  const { fileId: id, fileName, mimeType, fileExtension } = data.data;
  const downloadUrl = data.url || `https://drive.google.com/uc?export=download&id=${id || fileId}`;
  if (!fileName || !downloadUrl) throw new Error('Listnr no devolvió nombre ni enlace de descarga');
  return { fileId: id || fileId, fileName, mimeType: mimeType || 'application/octet-stream', fileExtension: fileExtension || '', downloadUrl };
}

/**
 * Método directo legacy (el que ya usaba el plugin): POST a
 * `drive.google.com/uc?id=<id>&export=download`. Devuelve nombre,
 * tamaño (si Google lo informa) y URL de descarga.
 */
export async function getGdriveInfoDirect(url) {
  const fileId = extractGdriveId(url);
  if (!fileId) throw new Error('URL de Google Drive no válida');
  const response = await fetch(`https://drive.google.com/uc?id=${fileId}&authuser=0&export=download`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      origin: 'https://drive.google.com',
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/65.0.3325.181 Safari/537.36',
      'x-drive-first-party': 'DriveWebUi',
      'x-json-requested': 'true',
    },
    body: '',
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(text.slice(4));
  } catch {
    throw new Error(`Drive directo HTTP ${response.status}: ${text.slice(0, 200)}`);
  }
  const { fileName, sizeBytes, downloadUrl } = parsed;
  if (!downloadUrl) throw new Error('Drive directo no devolvió enlace (posible límite de descarga)');
  return {
    fileId,
    fileName: fileName || `gdrive-${fileId}`,
    mimeType: '',
    fileExtension: '',
    downloadUrl,
    fileSize: sizeBytes ? Number(sizeBytes) : null,
  };
}

/**
 * Tamaño del archivo (bytes) siguiendo redirecciones, o null si el
 * servidor no lo informa. No descarga el cuerpo.
 */
export async function getGdriveFileSize(downloadUrl) {
  try {
    const response = await fetch(downloadUrl, {
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    });
    const length = response.headers.get('content-length');
    if (length && /^\d+$/.test(length) && Number(length) > 0) return Number(length);
    return null;
  } catch {
    return null;
  }
}

const DRIVE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/65.0.3325.181 Safari/537.36';

/** Extrae el tamaño ("(64M)") que muestra la página de aviso de virus. */
function parseDriveSizeHint(html) {
  const match = html.match(/\((\d+(?:\.\d+)?)\s*([KMG])\)/);
  if (!match) return null;
  const mult = { K: 1024, M: 1024 * 1024, G: 1024 * 1024 * 1024 }[match[2]];
  return Math.round(Number(match[1]) * mult);
}

/**
 * Google muestra una página intermedia "Virus scan warning" para los
 * archivos que no puede analizar (p. ej. .rar/.exe grandes): la URL
 * `uc?export=download` sola devuelve HTML, no el archivo. Esta función
 * sondea la URL (solo los primeros 8 KB) y, si es esa página, construye
 * la URL confirmada del formulario (`confirm=t&uuid=...`), que sí
 * descarga el archivo. Si la URL ya sirve el archivo, la devuelve tal
 * cual. Nunca descarga el cuerpo completo.
 * @returns {Promise<{url: string, fileSize: number|null}>}
 */
export async function resolveDriveDownloadUrl(downloadUrl) {
  try {
    const response = await fetch(downloadUrl, {
      headers: { Range: 'bytes=0-8191', 'user-agent': DRIVE_UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(30000),
    });
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html')) return { url: downloadUrl, fileSize: null };
    const html = await response.text();
    const fileSize = parseDriveSizeHint(html);
    const formAction = html.match(/<form[^>]*id="download-form"[^>]*action="([^"]+)"/i)?.[1];
    if (!formAction) return { url: downloadUrl, fileSize };
    const params = new URLSearchParams();
    for (const input of html.matchAll(/<input[^>]*type="hidden"[^>]*>/gi)) {
      const name = input[0].match(/\bname="([^"]+)"/i)?.[1];
      const value = input[0].match(/\bvalue="([^"]*)"/i)?.[1];
      if (name) params.set(name, value ?? '');
    }
    if (!params.get('confirm')) return { url: downloadUrl, fileSize };
    const separator = formAction.includes('?') ? '&' : '?';
    return { url: `${formAction}${separator}${params.toString()}`, fileSize };
  } catch {
    return { url: downloadUrl, fileSize: null };
  }
}

/**
 * Resuelve un archivo de Drive: Listnr primero, directo como respaldo.
 * @returns {Promise<{fileId, fileName, mimeType, fileExtension, downloadUrl, fileSize: number|null, source: 'listnr'|'direct'}>}
 */
export async function resolveGdrive(url) {
  let lastError = null;
  try {
    const info = await getGdriveInfoListnr(url);
    const confirmed = await resolveDriveDownloadUrl(info.downloadUrl);
    const fileSize = confirmed.fileSize ?? (await getGdriveFileSize(confirmed.url));
    return { ...info, downloadUrl: confirmed.url, fileSize, source: 'listnr' };
  } catch (e) {
    lastError = e;
  }
  try {
    const info = await getGdriveInfoDirect(url);
    const confirmed = await resolveDriveDownloadUrl(info.downloadUrl);
    const fileSize = info.fileSize ?? confirmed.fileSize ?? (await getGdriveFileSize(confirmed.url));
    return { ...info, downloadUrl: confirmed.url, fileSize, source: 'direct' };
  } catch (e) {
    lastError = e;
  }
  throw lastError || new Error('No se pudo resolver el archivo de Google Drive');
}
