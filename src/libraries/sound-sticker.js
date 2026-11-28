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
  const [visual, audioMessage] = await Promise.all([
    prepareWAMessageMedia(
      { sticker: input.sticker, isAnimated: input.isAnimated !== false, width: 512, height: 512 },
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
  content[SOUND_STICKER_BYTES] = buildSoundStickerWrapper(content.stickerMessage, audioMessage);

  installSoundStickerEncoder();
  await socket.relayMessage(jid, content, { messageId: message.key.id });
  return message.key.id;
}
