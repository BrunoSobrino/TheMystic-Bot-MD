// Pedidos naturales de .ia2 sobre el mensaje CITADO (2026-12-14).
//
// Caso real: en grupo, citando un video, ".ia2 convierte eso en
// sticker con audio" respondía el error crudo de invitado de Dola en
// otro idioma en vez de ejecutar .sa sobre el citado. Causa: el
// pedido dependía entero de Dola, a la que nunca se le decía que
// había un mensaje citado ni de qué tipo era, y su respuesta de
// servicio (límite guest) llegaba como texto normal y se reenviaba
// tal cual. Igual que la descarga natural de YouTube
// (ia2-buttons.js), estos pedidos se resuelven SIN Dola: detector
// determinista -> comando de la lista blanca -> executeIa2Command
// (ia2-exec.js), que revalida clase allow/permisos de quien pide y
// reinyecta por el handler completo clonando la clave real y el
// citado saneado (stanza/participant/remoteJid/quotedMessage, sin
// menciones). El comando reinyectado recibe m.quoted igual que si el
// usuario lo hubiera escrito a mano citando el mismo mensaje.
//
// Seguridad (reglas duras de Bruno, igual que Fases 2-6): la
// identidad y el objetivo salen SOLO del mensaje real. El citado se
// lee del contextInfo crudo (quotedMessage + stanzaId, mismo chat);
// una mención o un JID escritos en el texto no fijan objetivo ni
// secuestran el citado (los args van siempre vacíos y la reinyección
// quita menciones), y sin citado real no se ejecuta nada: se pide
// citar. Preguntas de cómo se usa / qué es y negaciones no ejecutan.
// Sin recursión .ia2 y sin tocar denegados: solo se mapean los
// comandos cerrados de abajo, y aun así pasan por la validación
// completa de la lista blanca antes de reinyectar.

const normalize = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Desenvuelve el citado: ephemeral/viewOnce/documentWithCaption y
// similares traen el mensaje real dentro de .message.
function unwrapQuoted(quotedMessage) {
  let node = quotedMessage;
  for (let depth = 0; depth < 4 && node && typeof node === 'object'; depth++) {
    const type = Object.keys(node)[0];
    const inner = node[type];
    if (!type || !inner || typeof inner !== 'object') return { type: type || '', inner: inner || {} };
    if (/(ephemeral|viewOnce|documentWithCaption|edited)/i.test(type) && inner.message) {
      node = inner.message;
      continue;
    }
    return { type, inner };
  }
  return { type: '', inner: {} };
}

const KIND_BY_TYPE = {
  videoMessage: 'video',
  imageMessage: 'image',
  stickerMessage: 'sticker',
  audioMessage: 'audio',
  documentMessage: 'document',
  conversation: 'text',
  extendedTextMessage: 'text'
};

// Citado real del mensaje: { kind, mime, stanzaId } o null. Solo del
// contextInfo crudo con quotedMessage + stanzaId y del mismo chat;
// m.quoted a secas no basta (sin contextInfo crudo la reinyección
// perdería la media, y un citado de otro chat no vale aquí).
export function extractIa2QuotedMedia(m) {
  const chat = m?.chat || m?.key?.remoteJid || '';
  const msg = m?.message || {};
  for (const value of Object.values(msg)) {
    const ctx = value && typeof value === 'object' ? value.contextInfo : null;
    if (!ctx?.quotedMessage || !ctx?.stanzaId) continue;
    if (ctx.remoteJid && chat && ctx.remoteJid !== chat) {
      return { kind: 'other-chat', mime: '', stanzaId: String(ctx.stanzaId) };
    }
    const { type, inner } = unwrapQuoted(ctx.quotedMessage);
    const mime = String(inner?.mimetype || '').toLowerCase();
    let kind = KIND_BY_TYPE[type] || 'unknown';
    if (kind === 'unknown' && mime) {
      if (/^video\//.test(mime)) kind = 'video';
      else if (mime === 'image/webp') kind = 'sticker';
      else if (/^image\//.test(mime)) kind = 'image';
      else if (/^audio\//.test(mime)) kind = 'audio';
    }
    if (kind === 'image' && mime === 'image/webp') kind = 'sticker';
    return { kind, mime, stanzaId: String(ctx.stanzaId) };
  }
  return null;
}

// Pregunta de información o negación: no ejecutar aunque haya citado
// y suene a sticker/audio ("¿cómo se hace un sticker con audio?",
// "no lo conviertas en sticker").
const INFO_ASK_RE = /\b(como se (hace|usa|crea|convierte)|como (hago|uso|creo|convierto)|que es|para que sirve|que comandos|how (do|to|does)|what is|comment (faire|utiliser)|como (faco|uso|crio)|o que e)\b/;
const NEGATION_RE = /\b(no lo|no la|no quiero|no conviertas|no convierta|no hagas|no haga|no me hagas|nunca|dont|do not|nao converta|nao faca|ne convertis pas)\b/;
// Otro comando encadenado o denegado en el mismo pedido: no se
// ejecuta a medias; que lo resuelva la vía normal (que lo rechaza).
const CHAINED_RE = /(^|\s)[.#/!][a-z]|=>|\b(restart|reinicia|reiniciar|exec|serbot|deletebot|panel|token|actualiza el bot|update)\b/;

const VERB_RE = /\b(convierte|convertirlo|convertirla|convertir|convierteme|conviertelo|conviertela|haz|hazme|hazlo|hazla|hacer|hacerlo|crea|creame|crear|pasalo|pasala|pasame|ponlo|ponla|ponme|quiero|quisiera|dame|damelo|saca|sacame|sacar|extrae|extraeme|extraer|descarga|descargame|baja|bajame|manda|mandame|envia|enviame|roba|robame|robar|cambia|cambiame|convert|make|turn|create|give me|get me|extract|download|send me|converte|transforma|faca|faz|quero|extrai|baixa|convertis|transforme|fais|donne|extrais|сделай|конвертируй|преврати|извлеки|дай|حول|اصنع|استخرج)\b/;
const DEICTIC_RE = /\b(eso|esto|ese|esa|este|esta|el citado|la citada|citado|citada|mensaje citado|that|this|the quoted|quoted|isso|esse|essa|citado|citada|ca|celui|celle|это|этот|эту|هذا|هذه)\b/;

const STICKER_RE = /\b(sticker|stickers|stiker|pegatina|figurinha|autocollant|стикер|ملصق)\b/;
const AUDIO_RE = /\b(audio|sonido|sound|som|son|mp3|аудио|звук|صوت)\b/;
const FULL_RE = /\b(full|completo|completa|sin recorte|sin recortar|proporcion completa|tamaño completo|inteiro|inteira|complet|complete|полный|полностью|كامل)\b/;
const VOICE_RE = /\b(nota de voz|mensaje de voz|voice note|ptt|tovn|toptt|nota de audio|mensagem de voz|note vocale|голосовое|رسالة صوتية)\b/;
const IMAGE_RE = /\b(imagen|foto|jpg|jpeg|png|image|photo|imagem|foto|картинку|картинка|фото|صورة)\b/;
const VIDEO_RE = /\b(video|mp4|видео|فيديو)\b/;
const GIF_RE = /\bgif\b/;
const WM_RE = /\b(wm|take|roba|robame|robar)\b/;

// Intención cerrada sobre el citado. Cada una mapea a UN comando de
// la lista blanca y a los tipos de citado que ese comando acepta a
// mano; fuera de esta tabla no hay mapeo determinista.
function quotedIntent(text) {
  const explicit = (name) => new RegExp(`(^|\\s)\\.?${name}(\\s|$)`).test(text);
  if (explicit('safull') || explicit('audiostickerfull') || explicit('stickerconsonidofull') ||
      (STICKER_RE.test(text) && AUDIO_RE.test(text) && FULL_RE.test(text))) {
    return { kind: 'sticker-audio-full', command: 'safull', accepts: ['video', 'image', 'sticker', 'audio'] };
  }
  if (explicit('sa') || explicit('audiosticker') || explicit('stickerconsonido') || explicit('saud') ||
      (STICKER_RE.test(text) && AUDIO_RE.test(text))) {
    return { kind: 'sticker-audio', command: 'sa', accepts: ['video', 'image', 'sticker', 'audio'] };
  }
  if (explicit('tomp3') || explicit('toaudio') ||
      (AUDIO_RE.test(text) && !STICKER_RE.test(text) &&
       /\b(extrae|extraer|saca|sacar|convierte|convertir|dame|descarga|baja|solo|solamente|extract|convert|give|download|only|extrai|converte|baixa|extrais|convertis|извлеки|استخرج)\b/.test(text))) {
    return { kind: 'audio', command: 'tomp3', accepts: ['video', 'audio'] };
  }
  if (VOICE_RE.test(text)) {
    return { kind: 'voice', command: 'tovn', accepts: ['video', 'audio'] };
  }
  if (explicit('togifaud') || (GIF_RE.test(text) && AUDIO_RE.test(text))) {
    return { kind: 'gif', command: 'togifaud', accepts: ['video'] };
  }
  if (explicit('toimg') || (IMAGE_RE.test(text) && /\b(convierte|convertir|pasa|pasalo|haz|dame|convert|make|converte|transforma|convertis)\b/.test(text))) {
    return { kind: 'image', command: 'toimg', accepts: ['sticker'] };
  }
  if (explicit('tovideo') || explicit('tomp4') ||
      ((VIDEO_RE.test(text) || GIF_RE.test(text)) &&
       /\b(convierte|convertir|pasa|pasalo|haz|dame|convert|make|converte|transforma|convertis)\b/.test(text))) {
    return { kind: 'video', command: 'tomp4', accepts: ['sticker'] };
  }
  if (WM_RE.test(text) && (STICKER_RE.test(text) || /\bwm\b/.test(text))) {
    return { kind: 'wm', command: 'wm', accepts: ['sticker'] };
  }
  if (STICKER_RE.test(text)) {
    return { kind: 'sticker', command: 's', accepts: ['video', 'image', 'sticker'] };
  }
  return null;
}

// Detector principal. Devuelve:
//   { command, args: '', kind, quotedKind }  -> ejecutar (validando
//     lista blanca/permisos en executeIa2Command, citado real)
//   { error: 'need-quoted'|'wrong-type', kind } -> pedir citar /
//     avisar que ese citado no sirve, sin pasar por Dola
//   null -> no es un pedido citado cerrado; vía normal de .ia2
// `entries` (catálogo) solo confirma que el comando existe; la
// clase allow y los permisos se validan después igual que siempre.
export function detectIa2QuotedRequest(userText, quoted, entries) {
  const raw = String(userText || '').trim();
  const text = normalize(raw);
  if (!text) return null;
  if (INFO_ASK_RE.test(text) || NEGATION_RE.test(text)) return null;
  // Un comando explícito suelto (".sa") ya lo atiende el handler a
  // mano; aquí solo pedidos naturales dentro de .ia2. El encadenado
  // con otro comando/denegado tampoco se ejecuta a medias.
  const withoutTarget = text.replace(/(^|\s)\.?(safull|sa|audiosticker|stickerconsonido|tomp3|toaudio|tovn|toptt|toimg|tovideo|tomp4|togifaud|wm)(\s|$)/g, ' ');
  if (CHAINED_RE.test(withoutTarget)) return null;
  const intent = quotedIntent(text);
  if (!intent) return null;
  const words = text.split(/\s+/).filter(Boolean);
  const explicitCommand = /(^|\s)\.?(safull|sa|audiosticker|stickerconsonido|tomp3|toaudio|tovn|toptt|toimg|tovideo|tomp4|togifaud|wm)(\s|$)/.test(text);
  // Sin verbo de acción ni comando explícito, un pedido muy corto
  // ("sticker con audio porfa") sí es petición; un comentario
  // ("ese sticker con audio está bueno") no ejecuta nada.
  if (!VERB_RE.test(text) && !explicitCommand && words.length > 5) return null;
  if (entries?.length && !entries.some((e) => (e.names || []).includes(intent.command))) {
    return null;
  }
  const deictic = DEICTIC_RE.test(text) || explicitCommand;
  if (!quoted || quoted.kind === 'other-chat') {
    // Sin citado: solo se pide citar si el pedido apunta a algo
    // ("convierte eso...") o no trae otro tema ("hazme un sticker
    // con audio"); con tema propio ("sticker de un gato", "audio de
    // tal canción") manda la vía normal de la IA. Tema propio = lo
    // que queda al quitar verbos, formato y palabras vacías.
    const stop = new Set(('convierte convertir convierteme conviertelo haz hazme hazlo hazla hacer crea creame crear ' +
      'pasalo pasala pasame ponlo ponla ponme quiero quisiera dame damelo saca sacame sacar extrae extraeme extraer ' +
      'descarga descargame baja bajame manda mandame envia enviame roba robame robar cambia cambiame convert make turn ' +
      'create give get extract download send converte transforma faca faz quero extrai baixa convertis transforme fais ' +
      'donne extrais sticker stickers stiker pegatina figurinha audio sonido sound som son mp3 video imagen foto image ' +
      'photo imagem gif nota voz voice completo completa full sin recorte recortar proporcion wm take toimg tomp4 tomp3 ' +
      'toaudio tovn toptt togifaud sa safull audiosticker stickerconsonido eso esto ese esa este esta citado citada ' +
      'mensaje el la los las un una uno unos unas de del con en a al por para porfa porfavor favor please plis solo ' +
      'solamente that this it the quoted isso esse essa ca celui celle me lo la le les').split(/\s+/));
    const subject = words.filter((w) => !stop.has(w) && !/^\d+$/.test(w) && !w.startsWith('@'));
    if (deictic || !subject.length) return { error: 'need-quoted', kind: intent.kind };
    return null;
  }
  if (!intent.accepts.includes(quoted.kind)) {
    return { error: 'wrong-type', kind: intent.kind, quotedKind: quoted.kind };
  }
  return { command: intent.command, args: '', kind: intent.kind, quotedKind: quoted.kind };
}
