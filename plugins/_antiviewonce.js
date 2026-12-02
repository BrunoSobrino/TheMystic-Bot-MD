// Anti-viewonce: cuando en un chat está activado (chat.antiviewonce,
// comando .enable antiviewonce) y llega un mensaje view-once, el bot
// lo descarga y lo vuelve a mandar al chat para que no se pueda ocultar.
// El medio también queda guardado por plugins/_viewonce-save.js para
// que .readviewonce (.rvo) lo pueda mandar después.
import fs from 'fs';
import { downloadContentFromMessage } from 'baileys';

const VIEW_ONCE_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];
const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];

// Evita procesar dos veces el mismo mensaje
const processed = new Set();
setInterval(() => {
  if (processed.size > 1000) processed.clear();
}, 300000);

function unwrapViewOnce(message) {
  let content = message;
  for (let depth = 0; content && typeof content === 'object' && depth < 8; depth++) {
    const key = Object.keys(content).find((k) => VIEW_ONCE_WRAPPERS.includes(k));
    if (!key) break;
    content = content[key]?.message;
  }
  return content;
}

function pickMedia(content) {
  if (!content || typeof content !== 'object') return null;
  const type = Object.keys(content).find((k) => MEDIA_TYPES.includes(k));
  if (!type) return null;
  return { type, body: content[type] };
}

function getTexto(m) {
  try {
    const idioma = global.db?.data?.users?.[m.sender]?.language || global.defaultLenguaje || 'es';
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
    return _translate.plugins?._antiviewonce?.texto1 || '*- En este grupo, no se permite ocultar nada.*';
  } catch {
    return '*- En este grupo, no se permite ocultar nada.*';
  }
}

export async function before(m, { conn }) {
  try {
    if (!m?.message || m.messageStubType) return;
    // No interceptar el propio comando .readviewonce/.rvo (y sus alias)
    if (typeof m.text === 'string' && /^[.~#/$](readviewonce|readvo|rvo|read|revelar)\b/i.test(m.text)) return;
    const chat = global.db?.data?.chats?.[m.chat];
    if (!chat?.antiviewonce || chat?.isBanned) return;
    const id = m.key?.id;
    if (!id || processed.has(id)) return;
    processed.add(id);

    const content = unwrapViewOnce(m.message);
    const media = pickMedia(content);
    if (!media) return;
    const { type, body } = media;
    if (!(body?.directPath || body?.url)) return;

    let buffer = Buffer.from([]);
    try {
      if (typeof conn?.downloadM === 'function') {
        buffer = await conn.downloadM(body, type.replace('Message', ''));
      } else {
        const stream = await downloadContentFromMessage(body, type.replace('Message', ''));
        for await (const chunk of stream) buffer = Buffer.concat([buffer, chunk]);
      }
    } catch {
      return;
    }
    if (!buffer?.length) return;

    const base = getTexto(m);
    const origCaption = body?.caption || '';
    const caption = origCaption ? `${base}\n\n${origCaption}` : base;
    const payload =
      type === 'imageMessage' ? { image: buffer, caption } :
      type === 'videoMessage' ? { video: buffer, caption, mimetype: body.mimetype || 'video/mp4' } :
      type === 'audioMessage' ? { audio: buffer, ptt: !!body.ptt, mimetype: body.mimetype || 'audio/ogg; codecs=opus' } :
      type === 'stickerMessage' ? { sticker: buffer } :
      { document: buffer, mimetype: body.mimetype || 'application/octet-stream', fileName: body.fileName || `viewonce-${id}`, caption };
    await conn.sendMessage(m.chat, payload, { quoted: m });
    return true;
  } catch (e) {
    console.error('[antiviewonce] error:', e?.message || e);
    return false;
  }
}

export const disabled = false;
