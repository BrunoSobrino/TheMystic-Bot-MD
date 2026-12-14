// Política global de botones de comando (quick_reply):
// - Privado: botones quick normales (buttonsMessage clásico), SIN
//   interactiveMessage/CTA y SIN cita. La cita forzada en código
//   (contextInfo + quoted en generateWAMessageFromContent) hacía que
//   el cliente dibujara la tarjeta como CTA citada; fuera. La imagen
//   va como miniatura en cabecera de ubicación (headerType 6, la
//   receta de .probar botones que sí se ve clásica), no como
//   imageMessage (headerType 4 se dibuja como tarjeta grande tipo CTA).
// - Grupo: CTA normal con cita: interactiveMessage con botones
//   quick_reply normales en nativeFlow (NO single_select ni
//   listMessage) y contextInfo de cita, que sí se dibuja.
// - iOS (o botones desactivados / dispositivo no detectado): texto
//   plano con las opciones escritas. En Web los botones ya se ven.
//
// Los botones CTA ya existentes (cta_copy, cta_url, listas de verdad
// como .ytsearch) conservan su función; la política nunca convierte
// quick_reply a single_select.
import { generateWAMessageFromContent, prepareWAMessageMedia } from 'baileys';
import { buttonsEnabled, getSenderDevice } from './device-detect.js';

export function isGroupChat(chat, m) {
  if (typeof m?.isGroup === 'boolean') return m.isGroup;
  return typeof chat === 'string' && chat.endsWith('@g.us');
}

// 'cta' | 'quick' | 'text'
export function getButtonMode(m, chat = m?.chat) {
  if (!buttonsEnabled()) return 'text';
  const device = getSenderDevice(m);
  if (device === 'ios' || device === 'unknown') return 'text';
  return isGroupChat(chat, m) ? 'cta' : 'quick';
}

// contextInfo de cita: solo para grupo (tarjeta CTA, donde sí se
// dibuja). En privado quick NO se manda cita de ningún tipo.
export function quotedContextInfo(m) {
  if (!m?.key?.id) return undefined;
  return {
    stanzaId: m.key.id,
    participant: m.sender || m.key.participant,
    quotedMessage: m.message
  };
}

const cleanPairs = (buttons) => (Array.isArray(buttons) ? buttons : []).filter((b) => Array.isArray(b) && b[0] !== undefined && b[1] !== undefined);

const pairToQuick = ([displayText, id]) => ({
  name: 'quick_reply',
  buttonParamsJson: JSON.stringify({ display_text: displayText, id })
});

// buttons: [[etiqueta, id], ...] de comando. En grupo y en privado
// son botones normales quick_reply con el mismo ID; nunca lista.
export function buildReplyButtons(buttons) {
  return cleanPairs(buttons).map(pairToQuick);
}

// Botones nativos ya armados ({name, buttonParamsJson}): pasan tal
// cual en grupo y privado. Nada se convierte a single_select.
export function applyButtonPolicy(nativeButtons) {
  return (Array.isArray(nativeButtons) ? nativeButtons : []).filter(Boolean);
}

// ¿Estos botones nativos caben como quick clásico de privado?
// Solo quick_reply y máximo 3 (límite del buttonsMessage).
export function classicQuickPairs(nativeButtons) {
  const buttons = applyButtonPolicy(nativeButtons);
  if (!buttons.length || buttons.length > 3) return null;
  const pairs = [];
  for (const btn of buttons) {
    if (btn?.name !== 'quick_reply') return null;
    try {
      const params = JSON.parse(btn.buttonParamsJson || '{}');
      if (params.id === undefined) return null;
      pairs.push([params.display_text || params.id, params.id]);
    } catch {
      return null;
    }
  }
  return pairs;
}

// Contenido quick clásico (privado): buttonsMessage SIN cita y sin
// contextInfo. La imagen no va como imageMessage (headerType 4: el
// cliente lo dibuja como tarjeta grande tipo CTA); va como
// jpegThumbnail en cabecera de ubicación (headerType 6), la receta
// de .probar botones verificada en panel como clásica. Sin
// miniatura, headerType 1 (solo texto).
export function buildClassicQuickContent({ body = '', footer = '', imageMessage = null, videoMessage = null, thumbnail = null, buttons = [] } = {}) {
  const thumb = thumbnail || imageMessage?.jpegThumbnail || videoMessage?.jpegThumbnail || null;
  return {
    viewOnceMessage: {
      message: {
        buttonsMessage: {
          ...(thumb
            ? {
                locationMessage: {
                  degreesLatitude: 0,
                  degreesLongitude: 0,
                  name: footer || 'The Mystic - Bot',
                  address: 'TheMystic-Bot-MD',
                  jpegThumbnail: thumb
                }
              }
            : {}),
          contentText: body,
          footerText: footer,
          buttons: cleanPairs(buttons).slice(0, 3).map(([displayText, id]) => ({
            buttonId: id,
            buttonText: { displayText },
            type: 1
          })),
          headerType: thumb ? 6 : 1
        }
      }
    }
  };
}

// Miniatura para la cabecera de ubicación del quick clásico: debe
// ser un JPEG chico (la receta verificada de .probar botones:
// sharp 300x300 fit inside, jpeg q90). Si se pasa la imagen
// completa tal cual (p. ej. la miniatura de YouTube sin
// redimensionar), Android no la dibuja y muestra el pin verde de
// ubicación. Sin sharp solo se acepta un JPEG ya chico; si no,
// null y la tarjeta sale sin cabecera de imagen (headerType 1)
// en vez de con el pin.
export async function normalizeQuickThumbnail(image) {
  if (!Buffer.isBuffer(image) || !image.length) return null;
  try {
    const sharpMod = await import('sharp');
    const sharp = sharpMod.default || sharpMod;
    return await sharp(image).resize(300, 300, { fit: 'inside' }).jpeg({ quality: 90 }).toBuffer();
  } catch {
    const isJpeg = image[0] === 0xff && image[1] === 0xd8;
    return isJpeg && image.length <= 100 * 1024 ? image : null;
  }
}

// Contenido CTA normal (grupo): interactiveMessage con botones
// quick_reply normales y contextInfo de cita. Sin single_select.
export function buildCtaCardContent({ body = '', footer = '', headerTitle = '', imageMessage = null, videoMessage = null, buttons = [], m = null } = {}) {
  return {
    viewOnceMessage: {
      message: {
        interactiveMessage: {
          body: { text: body },
          footer: { text: footer },
          header: {
            title: headerTitle ? String(headerTitle).slice(0, 60) : undefined,
            hasMediaAttachment: !!(imageMessage || videoMessage),
            imageMessage: imageMessage || undefined,
            videoMessage: videoMessage || undefined
          },
          nativeFlowMessage: {
            buttons: buildReplyButtons(buttons),
            messageParamsJson: ''
          },
          contextInfo: quotedContextInfo(m)
        }
      }
    }
  };
}

export function renderReplyButtonsAsText(body, buttons, footer) {
  const lines = [];
  if (body) lines.push(String(body));
  for (const [label, id] of cleanPairs(buttons)) {
    lines.push(`• ${label}: responde con\n${id}`);
  }
  if (footer) lines.push(String(footer));
  return lines.join('\n\n');
}

// Manda una tarjeta con botones de comando aplicando la política:
// privado quick clásico sin cita, grupo CTA normal citado, iOS texto
// plano (con imagen si hay).
// buttons: [[etiqueta, id], ...]; image: Buffer opcional de cabecera.
// Devuelve el mensaje enviado (con .key.id, para juegos que guardan la
// tarjeta como pregunta citable, Fase 6); el modo va en sent.mode.
export async function sendButtonCard(conn, m, { body = '', footer = '', headerTitle = '', image = null, buttons = [] } = {}) {
  const mode = getButtonMode(m);
  if (mode === 'text') {
    const plain = renderReplyButtonsAsText(body, buttons, footer);
    const sent = image
      ? await conn.sendMessage(m.chat, { image, caption: plain }, { quoted: m })
      : await conn.sendMessage(m.chat, { text: plain }, { quoted: m });
    if (sent && typeof sent === 'object') sent.mode = mode;
    return sent;
  }
  if (mode === 'quick') {
    // Sin quoted en generateWAMessageFromContent: con cita, la
    // librería inyecta contextInfo y el cliente dibuja CTA citada.
    const thumbnail = await normalizeQuickThumbnail(image);
    const content = buildClassicQuickContent({ body, footer, thumbnail, buttons });
    const msg = generateWAMessageFromContent(m.chat, content, { userJid: conn.user.id });
    await conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
    msg.mode = mode;
    return msg;
  }
  const media = image
    ? await prepareWAMessageMedia({ image }, { upload: conn.waUploadToServer }).catch(() => null)
    : null;
  const content = buildCtaCardContent({ body, footer, headerTitle, imageMessage: media?.imageMessage || null, buttons, m });
  const msg = generateWAMessageFromContent(m.chat, content, { quoted: m, userJid: conn.user.id });
  await conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
  msg.mode = mode;
  return msg;
}

export default { isGroupChat, getButtonMode, quotedContextInfo, buildReplyButtons, applyButtonPolicy, classicQuickPairs, buildClassicQuickContent, normalizeQuickThumbnail, buildCtaCardContent, renderReplyButtonsAsText, sendButtonCard };
