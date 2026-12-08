// Anti-viewonce: cuando en un chat está activado (chat.antiviewonce,
// comando .enable antiviewonce) y llega un mensaje view-once, el bot
// lo descarga y lo vuelve a mandar al chat para que no se pueda ocultar.
// (2026-12-08: ya no se guarda copia en disco; .rvo baja el medio del
// original en el store en memoria, que trae las claves con el fix de
// Android. Ver plugins/tools-readviewonce.js.)
//
// Fix spam (2026-12-07): el handler procesaba CUALQUIER medio (no solo
// view-once) y no saltaba los mensajes del propio bot, así que revelaba
// su propio mensaje revelado una y otra vez, sumando el aviso al caption
// en cada vuelta (bucle infinito). Ahora solo actúa si el mensaje es
// view-once de verdad (envoltorio viewOnce* o flag viewOnce) y nunca
// sobre mensajes propios (fromMe).
// Fix setprimary (2026-12-07): los handlers `before` corren antes del
// chequeo de primario del handler principal, así que el antiviewonce
// revelaba aunque otro bot fuera el primario del grupo. Ahora respeta
// setPrimaryBot con la misma lógica que el handler (si el primario está
// activo y este bot no es el primario, no revela; si el primario no está
// activo, revela este bot).
import fs from 'fs';
import { downloadContentFromMessage, jidNormalizedUser, areJidsSameUser } from 'baileys';

const VIEW_ONCE_WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension'];
const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];

// Evita procesar dos veces el mismo mensaje
const processed = new Set();
setInterval(() => {
  if (processed.size > 1000) processed.clear();
}, 300000);

function unwrapViewOnce(message) {
  let content = message;
  let isViewOnce = false;
  for (let depth = 0; content && typeof content === 'object' && depth < 8; depth++) {
    const key = Object.keys(content).find((k) => VIEW_ONCE_WRAPPERS.includes(k));
    if (!key) break;
    isViewOnce = true;
    content = content[key]?.message;
  }
  return { content, isViewOnce };
}

// Igual que botIs/isActiveBot en handler.js (entiende LID): compara el JID
// guardado con las identidades del bot, resolviendo LID->teléfono si hace falta.
function botIs(conn, jid) {
  const target = jidNormalizedUser(jid || '');
  const me = [conn?.user?.id, conn?.user?.lid, conn?.user?.jid]
    .filter(Boolean).map((j) => jidNormalizedUser(j));
  if (me.includes(target)) return true;
  // Comparar también por número (igual que en handler.js): el primario se
  // guarda con el JID LID de la mención y el user.jid del bot puede ser el
  // de teléfono; sin esto, botIs devolvía false y el chequeo fallaba en
  // abierto (ambos bots revelaban).
  if (me.some((x) => areJidsSameUser(x, jid))) return true;
  try {
    const resolved = conn?.resolveUser?.(target) || {};
    return [resolved.jid, resolved.lid].filter(Boolean)
      .some((x) => me.includes(jidNormalizedUser(x)));
  } catch { return false; }
}

function isActiveBot(jid) {
  return botIs(global.conn, jid) ||
    (global.conns || []).some((bot) => botIs(bot, jid));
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
    // Nunca procesar los mensajes del propio bot: si no, el bot revela su
    // propio mensaje revelado y entra en bucle (spam).
    if (m.key?.fromMe) return;
    // No interceptar el propio comando .readviewonce/.rvo (y sus alias)
    if (typeof m.text === 'string' && /^[.~#/$](readviewonce|readvo|rvo|read|revelar)\b/i.test(m.text)) return;
    const chat = global.db?.data?.chats?.[m.chat];
    if (!chat?.antiviewonce || chat?.isBanned) return;
    // Respetar el bot primario del grupo (igual que el handler principal):
    // si hay un primario activo y este bot no es el primario, no revelar.
    // Si el primario no está activo, revela este bot (fail-open).
    const primary = chat?.setPrimaryBot;
    if (primary && isActiveBot(primary) && !botIs(conn, primary)) return;
    const id = m.key?.id;
    if (!id || processed.has(id)) return;
    processed.add(id);

    const { content, isViewOnce } = unwrapViewOnce(m.message);
    const media = pickMedia(content);
    if (!media) return;
    // Solo view-once de verdad: sin envoltorio viewOnce* ni flag viewOnce,
    // es un medio normal (o un reenvío del propio bot) y no se toca.
    if (!isViewOnce && media.body?.viewOnce !== true) return;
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
