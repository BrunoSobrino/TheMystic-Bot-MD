// Política global de botones de comando (quick_reply):
// - Privado: botones quick normales (buttonsMessage clásico), SIN
//   interactiveMessage/CTA. La cita va forzada en el código
//   (contextInfo con stanzaId/participant/quotedMessage) aunque el
//   cliente no la dibuje en este formato.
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

// contextInfo de cita: en grupo se dibuja sobre la tarjeta CTA; en
// privado va forzado en el código aunque no se dibuje.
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

// Contenido quick clásico (privado): buttonsMessage con cita forzada
// en contextInfo. headerType 4 = imagen, 5 = video, 1 = texto.
export function buildClassicQuickContent({ body = '', footer = '', imageMessage = null, videoMessage = null, buttons = [], m = null } = {}) {
  return {
    viewOnceMessage: {
      message: {
        buttonsMessage: {
          ...(imageMessage ? { imageMessage } : {}),
          ...(videoMessage ? { videoMessage } : {}),
          contentText: body,
          footerText: footer,
          buttons: cleanPairs(buttons).slice(0, 3).map(([displayText, id]) => ({
            buttonId: id,
            buttonText: { displayText },
            type: 1
          })),
          headerType: imageMessage ? 4 : videoMessage ? 5 : 1,
          contextInfo: quotedContextInfo(m)
        }
      }
    }
  };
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
// privado quick clásico con cita en código, grupo CTA normal citado,
// iOS texto plano (con imagen si hay).
// buttons: [[etiqueta, id], ...]; image: Buffer opcional de cabecera.
export async function sendButtonCard(conn, m, { body = '', footer = '', headerTitle = '', image = null, buttons = [] } = {}) {
  const mode = getButtonMode(m);
  if (mode === 'text') {
    const plain = renderReplyButtonsAsText(body, buttons, footer);
    if (image) await conn.sendMessage(m.chat, { image, caption: plain }, { quoted: m });
    else await conn.sendMessage(m.chat, { text: plain }, { quoted: m });
    return mode;
  }
  const media = image
    ? await prepareWAMessageMedia({ image }, { upload: conn.waUploadToServer }).catch(() => null)
    : null;
  const content = mode === 'quick'
    ? buildClassicQuickContent({ body, footer, imageMessage: media?.imageMessage || null, buttons, m })
    : buildCtaCardContent({ body, footer, headerTitle, imageMessage: media?.imageMessage || null, buttons, m });
  const msg = generateWAMessageFromContent(m.chat, content, { quoted: m, userJid: conn.user.id });
  await conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
  return mode;
}

export default { isGroupChat, getButtonMode, quotedContextInfo, buildReplyButtons, applyButtonPolicy, classicQuickPairs, buildClassicQuickContent, buildCtaCardContent, renderReplyButtonsAsText, sendButtonCard };
