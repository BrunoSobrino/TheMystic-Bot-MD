// Nodo `biz` para mensajes interactivos (botones).
// El fork @dnuzi/baileys añade este nodo al enviar un mensaje con
// botones/lista/plantilla (shouldIncludeBizBinaryNode + getBizBinaryNode):
// es lo que hace que WhatsApp muestre la nota "Actualmente, esta empresa
// está usando un servicio seguro de Meta para administrar este chat" al
// llegar un mensaje con botones. El Baileys oficial NO lo añade, así que
// lo ponemos nosotros: se pasa como `additionalNodes` en relayMessage.
//
// La nota NO va en cada mensaje con botones: como lo hace WhatsApp de
// forma natural, sale solo UNA vez por chat (al iniciar el chat). Por eso
// `getBizAdditionalNodes(chatId, mensaje)` devuelve el nodo solo la
// primera vez que el bot manda botones a ese chat y después devuelve [].
// Los chats que ya vieron la nota se guardan en ./src/assets/biz-notice.json.
// Uso: conn.relayMessage(jid, msg.message, { messageId: msg.key.id, additionalNodes: getBizAdditionalNodes(jid, msg.message) })
import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const STORE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'biz-notice.json');

let seenChats = null;
function loadSeenChats() {
  if (seenChats) return seenChats;
  seenChats = new Set();
  try {
    const data = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    for (const chatId of Object.keys(data || {})) seenChats.add(chatId);
  } catch {}
  return seenChats;
}
function markChatSeen(chatId) {
  const seen = loadSeenChats();
  seen.add(chatId);
  try {
    fs.mkdirSync(path.dirname(STORE_PATH), { recursive: true });
    const data = {};
    for (const id of seen) data[id] = true;
    fs.writeFileSync(STORE_PATH, JSON.stringify(data));
  } catch {}
}

// Quita un chat del registro de "ya vio la nota". Se usa al enviar la
// bienvenida de main.js: el registro se llenó con los botones (que ya no
// llevan biz), y la bienvenida es ahora el primer mensaje con biz, así
// que el chat debe contar como "no visto" para que la nota salga ahí.
// Sin esto, getBizAdditionalNodes devolvería [] y la bienvenida no
// llevaría la nota de Meta.
export function resetBizNotice(chatId) {
  if (!chatId) return;
  const seen = loadSeenChats();
  if (!seen.delete(chatId)) return;
  try {
    const data = {};
    for (const id of seen) data[id] = true;
    fs.writeFileSync(STORE_PATH, JSON.stringify(data));
  } catch {}
}

// Devuelve [nodo biz] solo la primera vez por chat; [] en las siguientes.
// Así la nota de Meta sale una sola vez al iniciar el chat, no en cada botón.
export function getBizAdditionalNodes(chatId, message) {
  if (!chatId) return [getBizNode(message)];
  const seen = loadSeenChats();
  if (seen.has(chatId)) return [];
  markChatSeen(chatId);
  return [getBizNode(message)];
}

const FLOWS_MAP = {
  mpm: true,
  cta_catalog: true,
  send_location: true,
  call_permission_request: true,
  wa_payment_transaction_details: true,
  automated_greeting_message_view_catalog: true,
};
const DECISION_SOURCE_CONTENT = [{ tag: 'decision_source', attrs: { value: 'df' } }];
const LIST_TYPE_CONTENT = { tag: 'list', attrs: { v: '2', type: 'product_list' } };
const NATIVE_FLOW_ATTRIBUTE = { type: 'native_flow', v: '1' };
const MIXED_NATIVE_FLOW = {
  tag: 'interactive',
  attrs: NATIVE_FLOW_ATTRIBUTE,
  content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
};

function unwrap(message) {
  let content = message;
  for (let depth = 0; content && typeof content === 'object' && depth < 8; depth++) {
    const key = Object.keys(content).find((k) =>
      ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'ephemeralMessage', 'documentWithCaptionMessage'].includes(k));
    if (!key) break;
    content = content[key]?.message;
  }
  return content;
}

export function getBizNode(message) {
  const content = unwrap(message) || {};
  const flowMsg = content.interactiveMessage?.nativeFlowMessage;
  const firstButtonName = flowMsg?.buttons?.[0]?.name;
  const qualityContent = {
    tag: 'quality_control',
    attrs: {
      decision_id: randomBytes(20).toString('hex'),
      source_type: 'third_party',
    },
    content: DECISION_SOURCE_CONTENT,
  };
  const bizAttributes = {
    actual_actors: '2',
    host_storage: '2',
    privacy_mode_ts: `${(Date.now() / 1_000) | 0}`,
  };

  if (firstButtonName === 'review_and_pay' || firstButtonName === 'payment_info') {
    bizAttributes.native_flow_name = firstButtonName === 'review_and_pay' ? 'order_details' : firstButtonName;
    return { tag: 'biz', attrs: bizAttributes, content: [qualityContent] };
  }

  if (firstButtonName && FLOWS_MAP[firstButtonName]) {
    return {
      tag: 'biz',
      attrs: bizAttributes,
      content: [
        {
          tag: 'interactive',
          attrs: NATIVE_FLOW_ATTRIBUTE,
          content: [{ tag: 'native_flow', attrs: { v: '2', name: firstButtonName } }],
        },
        qualityContent,
      ],
    };
  }

  if (flowMsg || content.interactiveMessage?.carouselMessage || content.buttonsMessage || content.templateMessage) {
    return { tag: 'biz', attrs: bizAttributes, content: [MIXED_NATIVE_FLOW, qualityContent] };
  }

  if (content.listMessage) {
    return { tag: 'biz', attrs: bizAttributes, content: [LIST_TYPE_CONTENT, qualityContent] };
  }

  return { tag: 'biz', attrs: bizAttributes, content: [qualityContent] };
}

export default getBizNode;
