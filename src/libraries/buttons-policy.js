// Política global de botones de respuesta (quick_reply):
// - Grupo: CTA single_select + contextInfo de cita dentro del
//   interactiveMessage. El quick_reply no dibuja la cita y en grupo se
//   pierde a quién responde el bot; el CTA sí la muestra.
// - Privado: quick_reply, sin contextInfo de cita (no hace falta).
// - iOS (o botones desactivados / dispositivo no detectado): texto
//   plano con las opciones escritas. En Web los botones ya se ven.
//
// Los botones CTA ya existentes (cta_copy, cta_url, single_select...)
// no se convierten: conservan su función en grupo y privado. Solo los
// quick_reply de comando pasan a single_select en grupo, con el mismo
// ID, para que el toque resuelva igual que antes.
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

// contextInfo que hace que el cliente dibuje la cita sobre la tarjeta
// interactiva en grupo (mismo patrón que el carrusel de tiktoksearch).
export function quotedContextInfo(m) {
  if (!m?.key?.id) return undefined;
  return {
    stanzaId: m.key.id,
    participant: m.sender || m.key.participant,
    quotedMessage: m.message
  };
}

const pairToQuick = ([displayText, id]) => ({
  name: 'quick_reply',
  buttonParamsJson: JSON.stringify({ display_text: displayText, id })
});

const pairsToSingleSelect = (pairs, title) => ({
  name: 'single_select',
  buttonParamsJson: JSON.stringify({
    title,
    sections: [{
      title,
      rows: pairs.map(([displayText, id]) => ({ title: displayText, id }))
    }]
  })
});

// buttons: [[etiqueta, id], ...] de comando. En grupo salen como un
// solo CTA single_select con una fila por opción (mismos IDs); en
// privado, quick_reply uno por opción.
export function buildReplyButtons(buttons, mode, { title = 'Opciones' } = {}) {
  const pairs = (Array.isArray(buttons) ? buttons : []).filter((b) => Array.isArray(b) && b[0] !== undefined && b[1] !== undefined);
  if (!pairs.length) return [];
  if (mode === 'cta') return [pairsToSingleSelect(pairs, title)];
  return pairs.map(pairToQuick);
}

// Botones nativos ya armados ({name, buttonParamsJson}): en grupo los
// quick_reply se agrupan en un CTA single_select; el resto (cta_copy,
// cta_url, single_select...) pasa tal cual. En privado no se toca nada.
export function applyButtonPolicy(nativeButtons, mode, { title = 'Opciones' } = {}) {
  const buttons = (Array.isArray(nativeButtons) ? nativeButtons : []).filter(Boolean);
  if (mode !== 'cta') return buttons;
  const pairs = [];
  const rest = [];
  for (const btn of buttons) {
    if (btn?.name === 'quick_reply') {
      try {
        const params = JSON.parse(btn.buttonParamsJson || '{}');
        if (params.id !== undefined) {
          pairs.push([params.display_text || params.id, params.id]);
          continue;
        }
      } catch {}
    }
    rest.push(btn);
  }
  return pairs.length ? [pairsToSingleSelect(pairs, title), ...rest] : rest;
}

export function renderReplyButtonsAsText(body, buttons, footer) {
  const lines = [];
  if (body) lines.push(String(body));
  for (const [label, id] of (Array.isArray(buttons) ? buttons : [])) {
    if (label !== undefined && id !== undefined) lines.push(`• ${label}: responde con\n${id}`);
  }
  if (footer) lines.push(String(footer));
  return lines.join('\n\n');
}

// Manda una tarjeta con botones de comando aplicando la política:
// grupo CTA citado, privado quick, iOS texto plano (con imagen si hay).
// buttons: [[etiqueta, id], ...]; image: Buffer opcional de cabecera.
export async function sendButtonCard(conn, m, { body = '', footer = '', headerTitle = '', image = null, buttons = [], buttonTitle = 'Opciones' } = {}) {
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
  const msg = generateWAMessageFromContent(m.chat, {
    viewOnceMessage: {
      message: {
        interactiveMessage: {
          body: { text: body },
          footer: { text: footer },
          header: {
            title: headerTitle ? String(headerTitle).slice(0, 60) : undefined,
            hasMediaAttachment: !!media?.imageMessage,
            imageMessage: media?.imageMessage
          },
          nativeFlowMessage: {
            buttons: buildReplyButtons(buttons, mode, { title: buttonTitle }),
            messageParamsJson: ''
          },
          ...(mode === 'cta' ? { contextInfo: quotedContextInfo(m) } : {})
        }
      }
    }
  }, { quoted: m, userJid: conn.user.id });
  await conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id });
  return mode;
}

export default { isGroupChat, getButtonMode, quotedContextInfo, buildReplyButtons, applyButtonPolicy, renderReplyButtonsAsText, sendButtonCard };
