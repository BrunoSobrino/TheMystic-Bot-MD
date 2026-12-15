/**
 * Stickers con sonido para WhatsApp (formato oficial).
 *
 * El WhatsApp representa la figurinha sonora como un StickerMessage que lleva
 * un AudioMessage en el campo 26, envuelto en un FutureProofMessage en el
 * campo 134 de Message:
 *
 *   Message
 *    └─ 134 FutureProofMessage
 *         └─ 1 Message
 *              └─ 26 StickerMessage (WebP animado)
 *                   └─ 26 AudioMessage (Ogg/Opus + streamingSidecar)
 *
 * Esos dos campos no existen en el protobuf de Baileys 7, así que los bytes
 * se arman aquí y se anexan con un encoder adaptado. El formato viene de
 * ingeniería reversa de la app y puede cambiar en futuras versiones.
 *
 * Basado en https://github.com/coelhobugado/whatsapp-figurinhas-com-som
 * (MIT, Baileys oficial 7.0.0-rc14), portado a JS plano para este bot.
 * Límite oficial del formato: 10 segundos de audio.
 */
import { createCipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import {
  generateWAMessageFromContent,
  getMediaKeys,
  prepareWAMessageMedia,
  proto,
} from 'baileys';

const FIELD_STICKER = 26; // Message.stickerMessage
const FIELD_STICKER_AUDIO = 26; // StickerMessage.<audio>, ausente en el proto de Baileys
const FIELD_SOUND_WRAPPER = 134; // Message.<FutureProofMessage del sticker sonoro>
const FIELD_FUTURE_PROOF_MESSAGE = 1;
const SIDECAR_CHUNK = 64 * 1024;

/**
 * Marca el objeto Message que debe salir en formato sonoro. Es un Symbol
 * enumerable para sobrevivir a los `{ ...message }` que Baileys hace en
 * algunos caminos (grupos, reenvío). El protobufjs ignora claves Symbol,
 * así que la marca no se filtra a otros mensajes.
 */
export const SOUND_STICKER_BYTES = Symbol.for('bot-mystic.audiosticker.wrapper');

function varint(value) {
  const bytes = [];
  do {
    let byte = value % 128;
    value = Math.floor(value / 128);
    if (value) byte |= 0x80;
    bytes.push(byte);
  } while (value);
  return Buffer.from(bytes);
}

/** Campo protobuf del tipo "length-delimited" (wire type 2). */
function lengthField(field, payload) {
  return Buffer.concat([varint(field * 8 + 2), varint(payload.length), payload]);
}

/** Bytes del FutureProofMessage que va en el campo 134. */
export function buildSoundStickerWrapper(sticker, audio) {
  const stickerBytes = Buffer.concat([
    proto.Message.StickerMessage.encode(sticker).finish(),
    lengthField(FIELD_STICKER_AUDIO, proto.Message.AudioMessage.encode(audio).finish()),
  ]);
  const innerMessage = lengthField(FIELD_STICKER, stickerBytes);
  return lengthField(FIELD_FUTURE_PROOF_MESSAGE, innerMessage);
}

let encoderInstalled = false;
/**
 * Cambia `proto.Message.encode` por una versión que, para mensajes marcados,
 * envía el envelope 134 en lugar del campo 26. Los demás mensajes pasan
 * directo por el original.
 */
export function installSoundStickerEncoder() {
  if (encoderInstalled) return;
  const original = proto.Message.encode;
  const patched = function encode(message, writer) {
    const wrapper = message?.[SOUND_STICKER_BYTES];
    if (!wrapper) return original.call(proto.Message, message, writer);
    // `stickerMessage` queda en el objeto solo para que Baileys marque
    // mediatype="sticker" en la stanza.
    const { stickerMessage: _visibleOnlyToBaileys, ...rest } = message;
    const out = original.call(proto.Message, rest, writer);
    out.uint32(FIELD_SOUND_WRAPPER * 8 + 2).bytes(wrapper);
    return out;
  };
  proto.Message.encode = patched;
  encoderInstalled = true;
}

/**
 * streamingSidecar del audio: un HMAC-SHA256 truncado a 10 bytes por cada
 * bloque de 64 KiB del archivo cifrado, encadenado con los 16 bytes
 * anteriores (el IV, en el primer bloque). Recifra con la misma mediaKey
 * del upload y revisa el hash antes de confiar en el resultado.
 */
export async function createStreamingSidecar(audio, mediaKey, fileEncSha256) {
  const { iv, cipherKey, macKey } = await getMediaKeys(Buffer.from(mediaKey), 'audio');
  if (!iv || !cipherKey || !macKey) throw new Error('No se pudieron derivar las claves del audio.');
  const cipher = createCipheriv('aes-256-cbc', cipherKey, iv);
  const encrypted = Buffer.concat([cipher.update(audio), cipher.final()]);
  const mac = createHmac('sha256', macKey).update(iv).update(encrypted).digest().subarray(0, 10);
  const hash = createHash('sha256').update(encrypted).update(mac).digest();
  if (hash.length !== fileEncSha256.length || !timingSafeEqual(hash, Buffer.from(fileEncSha256))) {
    throw new Error('El audio cifrado no coincide con lo enviado al servidor.');
  }
  const parts = [];
  for (let start = 0; start < encrypted.length; start += SIDECAR_CHUNK) {
    const previous = start === 0 ? iv : encrypted.subarray(start - 16, start);
    const chunk = encrypted.subarray(start, start + SIDECAR_CHUNK);
    parts.push(createHmac('sha256', macKey).update(previous).update(chunk).digest().subarray(0, 10));
  }
  return Buffer.concat(parts);
}

const uploadOptions = (socket) => ({ upload: socket.waUploadToServer, mediaUploadTimeoutMs: 60000 });

/**
 * Dimensiones reales de un WebP (VP8X/VP8L/VP8), o null si no se puede
 * leer. Hace falta para .safull: el sticker NO es cuadrado (p. ej.
 * 512x288 en un video 16:9) y declarar 512x512 en el stickerMessage
 * haria que WhatsApp lo mostrara recortado/estirado a cuadrado. Con
 * .sa el WebP ya es 512x512 y esto devuelve lo mismo de siempre.
 */
export function webpDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 30) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WEBP') return null;
  const chunk = buffer.toString('ascii', 12, 16);
  let width = 0;
  let height = 0;
  if (chunk === 'VP8X') {
    width = 1 + buffer.readUIntLE(24, 3);
    height = 1 + buffer.readUIntLE(27, 3);
  } else if (chunk === 'VP8L') {
    if (buffer[20] !== 0x2f) return null;
    const bits = buffer.readUInt32LE(21);
    width = 1 + (bits & 0x3fff);
    height = 1 + ((bits >> 14) & 0x3fff);
  } else if (chunk === 'VP8 ') {
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    width = buffer.readUInt16LE(26) & 0x3fff;
    height = buffer.readUInt16LE(28) & 0x3fff;
  } else {
    return null;
  }
  return width > 0 && height > 0 ? { width, height } : null;
}

function stickerDimensions(input) {
  const width = Number(input?.width);
  const height = Number(input?.height);
  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  return webpDimensions(input?.sticker) || { width: 512, height: 512 };
}

/**
 * Sube el audio de la figurinha (con el streamingSidecar).
 */
export async function uploadStickerAudio(socket, audio) {
  const sound = await prepareWAMessageMedia(
    { audio, mimetype: 'audio/ogg; codecs=opus', seconds: 1 },
    uploadOptions(socket),
  );
  const audioMessage = sound.audioMessage;
  if (!audioMessage?.mediaKey || !audioMessage.fileEncSha256) {
    throw new Error('Falló preparar el audio de la figurinha.');
  }
  audioMessage.streamingSidecar = await createStreamingSidecar(
    audio,
    audioMessage.mediaKey,
    audioMessage.fileEncSha256,
  );
  return audioMessage;
}

/**
 * Sube las dos medias (a la vez), arma el mensaje sonoro y lo envía.
 * Devuelve el id del mensaje. `input.quoted` es el mensaje a citar (opcional).
 */
export async function sendSoundSticker(socket, jid, input) {
  if (!socket.user?.id) throw new Error('Socket aún no autenticado.');
  const dimensions = stickerDimensions(input);
  const [visual, audioMessage] = await Promise.all([
    prepareWAMessageMedia(
      { sticker: input.sticker, isAnimated: input.isAnimated !== false, width: dimensions.width, height: dimensions.height },
      uploadOptions(socket),
    ),
    (input.uploadedAudio ?? Promise.reject(new Error('sin upload previo'))).catch(() =>
      uploadStickerAudio(socket, input.audio),
    ),
  ]);
  if (!visual.stickerMessage) throw new Error('Falló preparar las medias de la figurinha.');
  audioMessage.seconds = Math.max(1, Math.ceil(input.durationMs / 1000));

  const message = generateWAMessageFromContent(jid, visual, {
    userJid: socket.user.id,
    quoted: input.quoted,
  });
  const content = message.message;
  if (!content?.stickerMessage || !message.key.id) throw new Error('Falló armar el mensaje.');
  content.stickerMessage.isAnimated = input.isAnimated !== false;
  content.stickerMessage.width = dimensions.width;
  content.stickerMessage.height = dimensions.height;
  content[SOUND_STICKER_BYTES] = buildSoundStickerWrapper(content.stickerMessage, audioMessage);

  installSoundStickerEncoder();
  await socket.relayMessage(jid, content, { messageId: message.key.id });
  return message.key.id;
}

/**
 * Contexto de cita para el sticker interno del payload 1.5.0.
 *
 * `generateWAMessageFromContent` pone el `contextInfo` de la cita sobre
 * la clave superior del mensaje, que aquí es `audioStickerMessage`: un
 * FutureProofMessage sin campo `contextInfo` en el proto, así que al
 * serializar la cita se descarta y el sticker salía sin citar (el
 * plugin ya pasaba `quoted: m`). El sitio válido es el
 * `stickerMessage` interno, que ya lleva su `contextInfo` con
 * `mediaDomainInfo`: ahí se fusiona la cita sin pisarlo. Si la
 * librería instalada no dejó el contexto en el payload, se arma igual
 * que lo arma Baileys (participante, stanzaId y mensaje citado sin su
 * propio contextInfo; `remoteJid` solo si la cita es de otro chat).
 * Sin cita válida no toca nada. Exportado para pruebas con stubs.
 */
export function applyAudioStickerQuote(message, payload, quoted, userJid, jid) {
  const innerSticker = message?.message?.audioStickerMessage?.message?.stickerMessage;
  if (!innerSticker || !quoted?.key?.id) return false;
  if (innerSticker.contextInfo?.stanzaId) return true; // ya viene citado
  let quoteContext = payload?.audioStickerMessage?.contextInfo;
  if (!quoteContext?.stanzaId) {
    const quotedMessage = quoted.message || {};
    const msgType = Object.keys(quotedMessage).find(
      (k) => (k === 'conversation' || k.includes('Message')) && k !== 'senderKeyDistributionMessage',
    );
    if (!msgType) return false;
    const quotedContent = quotedMessage[msgType];
    const cleanContent = quotedContent && typeof quotedContent === 'object'
      ? { ...quotedContent }
      : quotedContent;
    if (cleanContent && typeof cleanContent === 'object') delete cleanContent.contextInfo;
    const participant = quoted.key.fromMe
      ? userJid
      : quoted.participant || quoted.key.participant || quoted.key.remoteJid;
    if (!participant) return false;
    quoteContext = {
      participant: String(participant).replace(/:\d+(?=@)/, ''),
      stanzaId: quoted.key.id,
      quotedMessage: { [msgType]: cleanContent },
    };
    const quotedChat = quoted.key.remoteJid;
    const normalize = (value) => String(value || '').split(':')[0].split('@')[0];
    const sameChat = [quotedChat, quoted.key.remoteJidAlt].some(
      (chat) => chat && normalize(chat) === normalize(jid) && String(chat).split('@')[1] === String(jid || '').split('@')[1],
    );
    if (quotedChat && !sameChat) quoteContext.remoteJid = quotedChat;
  }
  innerSticker.contextInfo = { ...(innerSticker.contextInfo || {}), ...quoteContext };
  return true;
}

/**
 * Envío con el payload completo nuevo (Elaina 1.5.0 fase 2,
 * Baileys2027 PR #20): prepareAudioStickerMessage arma wrapper,
 * emoji, mediaDomainInfo E2EE y messageSecret, y reutiliza media ya
 * subida. El payload NO va por sendMessage (generateWAMessageContent
 * no conoce audioStickerMessage y caería a prepareWAMessageMedia):
 * se genera con generateWAMessageFromContent y sale por relayMessage,
 * igual que el camino viejo de arriba.
 *
 * Devuelve true si envió, false si la librería instalada aún no trae
 * el helper o la preparación falló ANTES de enviar (ahí el llamador
 * cae al encoder viejo). Si el relay falla, el error se propaga: no
 * se reintenta por el otro camino para no duplicar el mensaje.
 * `deps` permite inyectar stubs en pruebas.
 */
export async function sendSoundSticker150(socket, jid, input, deps = null) {
  const baileys = deps || await import('baileys').catch(() => ({}));
  if (typeof baileys.prepareAudioStickerMessage !== 'function'
    || typeof baileys.generateWAMessageFromContent !== 'function'
    || typeof socket?.relayMessage !== 'function'
    || typeof socket?.waUploadToServer !== 'function') {
    return false;
  }
  const dimensions = stickerDimensions(input);
  let payload;
  try {
    payload = await baileys.prepareAudioStickerMessage(
      {
        sticker: input.sticker,
        audio: input.audio,
        stickerOptions: { isAnimated: input.isAnimated !== false, width: dimensions.width, height: dimensions.height },
        audioOptions: { seconds: Math.max(1, Math.ceil((input.durationMs || 1000) / 1000)) },
      },
      uploadOptions(socket),
    );
  } catch {
    return false;
  }
  if (!payload?.audioStickerMessage?.message?.stickerMessage) return false;
  let message;
  try {
    message = baileys.generateWAMessageFromContent(jid, payload, {
      userJid: socket.user?.id,
      quoted: input.quoted,
    });
  } catch {
    // Fallo armando el mensaje (p. ej. citado sin forma de WAMessage):
    // todavía no salió nada, el llamador puede usar el camino viejo.
    return false;
  }
  // La cita va dentro del sticker interno: sobre el wrapper
  // audioStickerMessage el proto la descarta (ver applyAudioStickerQuote).
  applyAudioStickerQuote(message, payload, input.quoted, socket.user?.id, jid);
  // Ancho/alto reales (.safull no es cuadrado): si la libreria dejo
  // 512x512 por defecto, se corrige en el sticker interno antes del relay.
  const innerSticker = message.message?.audioStickerMessage?.message?.stickerMessage;
  if (innerSticker) {
    innerSticker.width = dimensions.width;
    innerSticker.height = dimensions.height;
  }
  await socket.relayMessage(jid, message.message, { messageId: message.key.id });
  return true;
}
