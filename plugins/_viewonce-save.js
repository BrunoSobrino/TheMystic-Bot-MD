// Guarda el medio de los mensajes view-once en cuanto llegan, para que
// .readviewonce (.rvo) pueda mandarlo aunque el original ya no esté en
// el store del bot. La cita de un view-once no trae mediaKey/directPath
// (WhatsApp las quita de la copia citada), así que si el original no
// está guardado no hay forma de bajarlo después. Al llegar sí trae las
// claves, por eso se descarga aquí mismo.
// Los archivos van a ./src/tmp/viewonce/<messageId>.<ext> y se borran
// los de más de 24 h para no llenar el disco. No manda ningún mensaje,
// solo guarda en silencio; el usuario lo revela con .rvo.
import fs from 'fs';
import path from 'path';
import { downloadContentFromMessage } from 'baileys';

const DIR = './src/tmp/viewonce';
const MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 h

const VIEW_ONCE_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];
// Envoltorios que también hay que atravesar para llegar al medio: un
// view-once puede venir dentro de un mensaje efímero.
const EXTRA_WRAPPERS = ['ephemeralMessage', 'documentWithCaptionMessage'];
const MEDIA_TYPES = {
  imageMessage: 'jpg',
  videoMessage: 'mp4',
  audioMessage: 'ogg',
  documentMessage: 'bin',
  stickerMessage: 'webp',
};

// Desenvuelve viewOnce/ephemeral y dice si el mensaje era view-once
// (por envoltorio o por el flag `viewOnce: true` del propio medio).
function unwrapViewOnce(message) {
  let content = message;
  let sawViewOnce = false;
  for (let depth = 0; content && typeof content === 'object' && depth < 8; depth++) {
    const key = Object.keys(content).find((k) => VIEW_ONCE_WRAPPERS.includes(k) || EXTRA_WRAPPERS.includes(k));
    if (!key) break;
    if (VIEW_ONCE_WRAPPERS.includes(key)) sawViewOnce = true;
    content = content[key]?.message;
  }
  return { content, sawViewOnce };
}

function pickMedia(content) {
  if (!content || typeof content !== 'object') return null;
  const type = Object.keys(content).find((k) => MEDIA_TYPES[k]);
  if (!type) return null;
  return { type, body: content[type] };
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

export async function before(m) {
  try {
    if (!m?.message || m.messageStubType) return;
    const { content, sawViewOnce } = unwrapViewOnce(m.message);
    const media = pickMedia(content);
    if (!media) return;
    const { type, body } = media;
    // Solo se guarda si es view-once (por envoltorio o por el flag del
    // medio). Sin esto, un medio efímero normal también se guardaría.
    if (!sawViewOnce && body?.viewOnce !== true) return;
    if (!(body?.directPath || body?.url)) {
      console.log(`[viewonce-save] ${m.key?.id || '?'} sin directPath/url, no se puede descargar al llegar`);
      return;
    }
    const id = m.key?.id;
    if (!id) return;
    const ext = MEDIA_TYPES[type];
    const file = path.join(DIR, `${id}.${ext}`);
    if (fs.existsSync(file)) return;
    fs.mkdirSync(DIR, { recursive: true });
    let buffer = Buffer.from([]);
    try {
      const stream = await downloadContentFromMessage(body, type.replace('Message', ''));
      for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
    } catch (e) {
      console.log(`[viewonce-save] no se pudo descargar ${id}:`, e?.message || e);
      return;
    }
    if (!buffer?.length) {
      console.log(`[viewonce-save] descarga vacía para ${id}`);
      return;
    }
    fs.writeFileSync(file, buffer);
    console.log(`[viewonce-save] guardado ${id}.${ext} (${buffer.length} bytes)`);
    cleanup();
  } catch (e) {
    console.log('[viewonce-save] error:', e?.message || e);
  }
}
