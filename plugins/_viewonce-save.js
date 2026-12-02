// Guarda el medio de los mensajes view-once en cuanto llegan, para que
// .readviewonce (.rvo) pueda mandarlo aunque el original ya no esté en
// el store del bot. La cita de un view-once no trae mediaKey/directPath
// (WhatsApp las quita de la copia citada), así que si el original no
// está guardado no hay forma de bajarlo después. Al llegar sí trae las
// claves, por eso se descarga aquí mismo.
// Los archivos van a ./src/tmp/viewonce/<messageId>.<ext> y se borran
// los de más de 24 h para no llenar el disco. No manda ningún mensaje,
// solo guarda en silencio; el usuario lo revela con .rvo.
//
// Reescritura de la detección (2026-12-02): el guardado al llegar no
// dejaba el archivo y .rvo fallaba con "[rvo] sin archivo guardado"
// aunque el panel ya corría el código nuevo. La detección anterior solo
// deshacía los envoltorios conocidos en el primer nivel; ahora el medio
// view-once se busca a cualquier profundidad del mensaje (por el flag
// `viewOnce: true` o dentro de un envoltorio viewOnce*) y la descarga
// prueba primero downloadContentFromMessage y luego conn.downloadM.
import fs from 'fs';
import path from 'path';
import { downloadContentFromMessage } from 'baileys';

const DIR = './src/tmp/viewonce';
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 h

const VIEW_ONCE_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];
const MEDIA_TYPES = {
  imageMessage: 'jpg',
  videoMessage: 'mp4',
  audioMessage: 'ogg',
  documentMessage: 'bin',
  stickerMessage: 'webp',
};

// Busca el medio de un view-once a cualquier profundidad del mensaje.
// Devuelve { body, type, ext } o null. Un medio solo cuenta si viene
// dentro de un envoltorio viewOnce* o si trae el flag `viewOnce: true`;
// así un medio normal (aunque esté anidado) nunca se guarda. No se
// desciende dentro de messageContextInfo/contextInfo (ahí vive la cita,
// que puede traer otro medio que no es el de este mensaje) ni dentro de
// buffers (mediaKey, fileSha256).
function findViewOnceMedia(node, depth = 0, inViewOnce = false) {
  if (!node || typeof node !== 'object' || depth > 10) return null;
  if (Buffer.isBuffer(node) || node instanceof Uint8Array) return null;
  for (const key of Object.keys(node)) {
    if (key === 'messageContextInfo' || key === 'contextInfo') continue;
    const child = node[key];
    if (!child || typeof child !== 'object') continue;
    if (Buffer.isBuffer(child) || child instanceof Uint8Array) continue;
    if (MEDIA_TYPES[key] && (inViewOnce || child.viewOnce === true)) {
      return { body: child, type: key, ext: MEDIA_TYPES[key] };
    }
    const next = inViewOnce || VIEW_ONCE_WRAPPERS.includes(key);
    const found = findViewOnceMedia(child, depth + 1, next);
    if (found) return found;
  }
  return null;
}

function cleanup() {
  try {
    if (!fs.existsSync(DIR)) return;
    const now = Date.now();
    for (const f of fs.readdirSync(DIR)) {
      const p = path.join(DIR, f);
      try {
        if (now - fs.statSync(p).mtimeMs > MAX_AGE_MS) fs.unlinkSync(p);
      } catch {}
    }
  } catch {}
}

async function downloadMedia(conn, body, type) {
  const mediaType = type.replace('Message', '');
  // Vía 1: downloadContentFromMessage directo sobre el medio.
  try {
    const stream = await downloadContentFromMessage(body, mediaType);
    let buffer = Buffer.from([]);
    for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
    if (buffer?.length) return buffer;
  } catch {}
  // Vía 2: el helper del bot (conn.downloadM), que resuelve el medio
  // desde el mensaje y a veces funciona cuando la vía directa no.
  try {
    if (typeof conn?.downloadM === 'function') {
      const buffer = await conn.downloadM(body, mediaType);
      if (buffer?.length) return buffer;
    }
  } catch {}
  return null;
}

export async function before(m, { conn } = {}) {
  try {
    if (!m?.message || m.messageStubType) return;
    const found = findViewOnceMedia(m.message);
    if (!found) return;
    const { body, type, ext } = found;
    const id = m.key?.id;
    if (!id) return;
    if (!(body?.directPath || body?.url)) {
      console.log(`[viewonce-save] ${id} es view-once (${type}) pero sin directPath/url, no se puede descargar al llegar`);
      return;
    }
    const file = path.join(DIR, `${id}.${ext}`);
    if (fs.existsSync(file)) return;
    fs.mkdirSync(DIR, { recursive: true });
    const buffer = await downloadMedia(conn, body, type);
    if (!buffer?.length) {
      console.log(`[viewonce-save] no se pudo descargar el view-once ${id} (${type}) al llegar`);
      return;
    }
    fs.writeFileSync(file, buffer);
    console.log(`[viewonce-save] guardado ${id}.${ext} (${buffer.length} bytes)`);
    cleanup();
  } catch (e) {
    console.log('[viewonce-save] error:', e?.message || e);
  }
}
