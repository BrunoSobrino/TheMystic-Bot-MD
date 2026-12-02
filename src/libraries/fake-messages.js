// Mensajes falsos (fakes): citas falsas y envío como otro participante.
// Replicado del Baileys modificado (@dnuzi/baileys), adaptado al Baileys
// oficial. No depende del fork: usa solo la API pública de Baileys
// (generateWAMessageFromContent, generateMessageIDV2, relayMessage).
import { generateWAMessageFromContent, generateMessageIDV2 } from 'baileys';

/**
 * Crea una cita falsa para responder o simular contexto sin necesidad
 * de un mensaje original real. Se pasa como `quoted` a sendMessage.
 * @param {string|object} content - texto para conversation, u objeto de mensaje proto
 * @param {object} options - remoteJid, fromMe, id, participant
 * @returns {object} objeto de mensaje citado falso (key + message)
 */
export function createFakeQuoted(content, options = {}) {
  const text = typeof content === 'string' ? content : content?.text;
  const message = typeof content === 'object' && !content?.text ? content : { conversation: text || 'Fake quoted message' };
  return {
    key: {
      remoteJid: options.remoteJid || 'status@broadcast',
      fromMe: options.fromMe ?? false,
      id: options.id || 'FAKE_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      participant: options.participant || (options.fromMe ? undefined : '0@s.whatsapp.net'),
    },
    message,
  };
}

/**
 * Manda un mensaje como si viniera de otro usuario (mimic). Solo para
 * administradores: exige options.admin o options.mimicPermission.
 * @param {object} conn - socket de Baileys (conn)
 * @param {string} jid - chat destino
 * @param {object} content - contenido del mensaje (proto)
 * @param {string} mimicJid - JID del usuario al que se imita
 * @param {object} options - admin / mimicPermission / additionalAttributes
 * @returns {object} el mensaje generado (WebMessageInfo)
 */
export async function sendAsMimic(conn, jid, content, mimicJid, options = {}) {
  if (!options.admin && !options.mimicPermission) throw new Error('sendAsMimic requires admin: true');
  const msgId = generateMessageIDV2(conn.user?.id);
  const full = await generateWAMessageFromContent(jid, content, { userJid: conn.user?.id, ...options });
  full.key = { remoteJid: jid, fromMe: false, id: msgId, participant: mimicJid };
  await conn.relayMessage(jid, full.message, { messageId: msgId, ...(options.additionalAttributes ? { additionalAttributes: options.additionalAttributes } : {}) });
  return full;
}
