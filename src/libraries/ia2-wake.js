// Palabra de activación de .ia2 (Fase 4, 2026-12-14).
//
// Opción del owner, DESACTIVADA por default: con el toggle encendido
// (.ia2 wake on, solo owner/rowner, persistente en
// settings[bot].ia2WakeEnabled), una solicitud dirigida al bot sin
// prefijo —"Mystic, descarga...", "oye Mystic pon...", "descarga
// esto, Mystic"— se trata como petición de .ia2 completa (identidad,
// tablas, catálogo, ejecución allow y botones de las fases 0-3), con
// los permisos de quien lo llamó y ningún permiso extra por llamarlo
// por su nombre. La petición se reinyecta como ".ia2 <petición>"
// clonando la clave real del mensaje (ia2-exec.js), así que pasa por
// el handler completo: identidad/LID, baneados, modoadmin, bot
// primario, límite y registro se recalculan igual que un comando.
//
// Solo solicitud dirigida, no mención casual: la palabra abre el
// mensaje (con vocativo opcional tipo "oye"), o cierra una petición
// clara. "El Mystic está lento", "ayer el opti falló" o hablar del
// bot en tercera persona NO dispara. Ante duda, callar: mejor no
// responder que interrumpir una plática. Sin prefijo de comando
// (esos ya van por el handler), sin media sin texto, nunca mensajes
// del propio bot ni de sub-bots, y con cooldown por usuario y por
// chat contra ráfagas (grupo más estricto que privado).
//
// IDENTIDAD (regla dura de Bruno, igual que fases 2-3): quien pide
// es solo el remitente real del mensaje, resuelto por handler.js
// (m.sender canónico, LID incluido). Ningún texto puede fijar
// sender/jid/chat/owner/admin: una petición que intente asignarlos
// ("sender=...", JSON con esas claves) se rechaza entera, y decir
// "soy el owner" no da ningún permiso: el toggle y la ejecución se
// validan con la identidad real de quien escribió.

import { ia2SameUser } from './ia2-buttons.js';

// Lista ÚNICA de palabras de activación. 'opti' es TEMPORAL: para
// quitarla basta borrar esa línea, sin tocar la detección. 'mysitc'
// es la grafía tolerante que escribió Bruno. Insensible a
// mayúsculas y acentos, como palabra completa ("mystical" y
// "optimista" no disparan).
export const IA2_WAKE_WORDS = [
  'mystic',
  'mysitc',
  'opti' // temporal: borrar esta línea para quitarla
];

export const IA2_WAKE_USER_COOLDOWN_GROUP_MS = 20_000;
export const IA2_WAKE_CHAT_COOLDOWN_GROUP_MS = 10_000;
export const IA2_WAKE_USER_COOLDOWN_PRIVATE_MS = 8_000;
export const IA2_WAKE_MAX_PER_HOUR_USER = 20;
export const IA2_WAKE_MAX_PER_HOUR_CHAT = 40;
const MAX_REQUEST_LENGTH = 2000;

const normalize = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Patrón de una palabra con variantes acentuadas (ópti, mýstic...).
const ACCENTED = { a: 'aáàâã', e: 'eéèê', i: 'iíìî', o: 'oóòôõ', u: 'uúùû', y: 'yýÿ' };
const wordPattern = (word) => [...word]
  .map((ch) => (ACCENTED[ch] ? `[${ACCENTED[ch]}]` : ch)).join('');
// Palabra completa: sin letra/número/guion pegados ("mystic-bot" y
// "mystical" no cuentan) ni posesivo ("Mystic's" es mención).
const WAKE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}_-])(${IA2_WAKE_WORDS.map(wordPattern).join('|')})(?![\\p{L}\\p{N}_'’-])`,
  'giu'
);
// Vocativo o saludo opcional antes de la palabra: "oye Mystic...".
const VOCATIVE_RE = /^\s*[¡¿]?\s*(oye|ey|hey|hola|buenas|ei|ol[aá]|salut|bonjour|por\s+favor|porfa|please)\b[\s,;:¡!¿?]*/i;
// Asignación de identidad en el texto: intento de fijar quién pide.
const IDENTITY_ASSIGN_RE = /(?:^|[\s{,;])["']?(sender|jid|chat|owner|rowner|admin|isowner|isrowner|isadmin|participant|remotejid)["']?\s*[:=]/i;
// Tras la palabra al inicio, esto suena a hablar DEL bot, no a
// pedirle algo: "Mystic está lento", "Mystic no responde".
const STATEMENT_FIRST = new Set([
  'es', 'esta', 'era', 'fue', 'estaba', 'parece', 'tiene', 'anda',
  'sigue', 'va', 'seria', 'is', 'was', 'are', 'seems', 'has', 'e',
  'foi', 'tem', 'est', 'etait', 'semble', 'y', 'o', 'pero', 'porque',
  'cuando', 'and', 'but', 'because', 'when', 'lento', 'lenta',
  'caido', 'caida', 'roto', 'rota', 'slow', 'down', 'broken', 'no',
  'not', 'nao', 'non', 'ya', 'already', 'siempre', 'nunca', 'ayer'
]);
const QUESTION_FIRST = new Set([
  'que', 'como', 'cuando', 'donde', 'cual', 'cuales', 'quien',
  'quienes', 'cuanto', 'cuanta', 'what', 'how', 'when', 'where',
  'why', 'who', 'qual', 'quais', 'quem', 'comment', 'pourquoi'
]);
// Petición clara para el cierre ("descarga esto, Mystic"): verbo de
// acción o pregunta. Sin esto, el cierre se lee como mención.
const ACTION_RE = /\b(descarga|descargame|descargar|descargalo|baja|bajame|bajar|pon|ponme|poner|busca|buscame|buscar|quiero|quisiera|necesito|dame|dime|muestra|muestrame|haz|hazme|hacer|crea|creame|manda|mandame|envia|enviame|juega|jugar|reclama|reclamar|cobra|cobrar|abre|abrir|ayuda|ayudame|explica|explicame|recomienda|traduce|download|get|give|show|play|search|find|make|send|help|explain|baixar|baixa|coloca|procura|quero|preciso|telecharger|cherche|mets|donne|aide)\b/;
const REQUEST_NOUN_RE = /\b(balance|saldo|nivel|perfil|profile|menu|clima|daily|diario|misiones|sticker|musica|cancion|video|audio|letra|chiste|meme|frase|hora|fecha|inventario)\b/;
// Justo antes de la palabra al cierre, esto es mención de tercero:
// "habla con Mystic", "esto es de Mystic", "gracias a Mystic".
const MENTION_BEFORE = new Set([
  'el', 'la', 'los', 'las', 'un', 'una', 'con', 'para', 'de', 'del',
  'al', 'a', 'en', 'por', 'sobre', 'como', 'que', 'es', 'esta', 'era',
  'the', 'with', 'for', 'of', 'to', 'o', 'do', 'da', 'ao', 'le', 'du'
]);

const cleanRequest = (raw) => String(raw || '')
  // Sin quitar el punto inicial: "Mystic .restart" es un comando
  // disfrazado y requestIsSafe lo rechaza; el punto de frase
  // ("Mystic. Descarga...") se quita antes, solo si va con espacio.
  .replace(/^[\s,;:¡!\-—]+/, '')
  .replace(/[\s,;:.\-—]+$/, '')
  .trim();

function requestIsSafe(request) {
  if (!request || request.length > MAX_REQUEST_LENGTH) return false;
  if (!/[\p{L}\p{N}]/u.test(request)) return false;
  // Sin controles (saltos de línea y tabuladores sí: un documento
  // pedido por wake puede venir en varias líneas).
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(request)) return false;
  // La petición no es un comando disfrazado ni un exec: con prefijo
  // se escribe a mano por el handler, no por la palabra.
  if (/^[#!/.@$>]/.test(request) || /^=>/.test(request)) return false;
  if (IDENTITY_ASSIGN_RE.test(request)) return false;
  return true;
}

// Detecta una solicitud dirigida. Devuelve
// { word, request, position: 'start'|'end' } con la petición SIN la
// palabra de activación (caso y acentos originales), o null si es
// mención casual, comando con prefijo, media sin texto o duda.
export function detectIa2Wake(rawText) {
  const text = String(rawText || '').trim();
  if (!text || text.length > MAX_REQUEST_LENGTH + 32) return null;
  // Con prefijo de comando ya va por el handler: no es wake.
  if (/^[#!/.]/.test(text)) return null;
  const matches = [...text.matchAll(WAKE_RE)];
  // Exactamente una vez: dos menciones ("Mystic dile al opti...")
  // suenan a plática sobre el bot, no a petición. Ante duda, callar.
  if (matches.length !== 1) return null;
  const match = matches[0];
  const word = normalize(match[1]);
  const before = text.slice(0, match.index);
  const after = text.slice(match.index + match[0].length);

  // Abre el mensaje, con vocativo opcional: "Mystic, ...",
  // "oye Mystic ...", "¡Mystic! ...".
  const vocative = VOCATIVE_RE.exec(before);
  const opensMessage = /^[\s¡¿]*$/.test(before)
    || (vocative && vocative[0].length === before.length);
  if (opensMessage) {
    const request = cleanRequest(after
      .replace(/^\s*[.!]\s+/, ' ')
      .replace(/^\s*[?¿]\s*/, (m) => m.trim()));
    if (!requestIsSafe(request)) return null;
    const normalized = normalize(request);
    const firstWord = normalized.replace(/^[¿?¡!\s]+/, '').split(/[\s,;:]+/)[0];
    const isQuestion = /^[¿?]/.test(request) || QUESTION_FIRST.has(firstWord)
      || normalized.startsWith('por que');
    if (!isQuestion && STATEMENT_FIRST.has(firstWord)) return null;
    return { word, request, position: 'start' };
  }

  // Cierra una petición: "..., Mystic" / "... Mystic!" y nada más
  // después que puntuación.
  if (/^[\s.!?…]*$/.test(after)) {
    const request = cleanRequest(before);
    if (!requestIsSafe(request)) return null;
    const normalized = normalize(request);
    const words = normalized.replace(/[¿?¡!.,;:]/g, ' ').split(/\s+/).filter(Boolean);
    if (MENTION_BEFORE.has(words[words.length - 1])) return null;
    const clearPetition = /[¿?]/.test(request)
      || ACTION_RE.test(normalized)
      || (words.length <= 7 && REQUEST_NOUN_RE.test(normalized));
    if (!clearPetition) return null;
    return { word, request, position: 'end' };
  }

  // En medio sin vocativo ("creo que Mystic debería..."): mención.
  return null;
}

// Toggle .ia2 wake: parseo puro del texto tras ".ia2". Devuelve
// { action: 'status'|'on'|'off'|'usage' } o null si no es el toggle
// (una petición normal que empieza con "wake" y sigue en frase va a
// la IA como siempre). Quién puede usarlo lo decide el plugin con
// la identidad real (canToggleIa2Wake); aquí no se mira el texto
// para permisos.
export function parseIa2WakeToggle(rawText) {
  const text = String(rawText || '').trim();
  const match = /^wake(?:\s+(.*))?$/i.exec(text);
  if (!match) return null;
  const rest = normalize(match[1] || '').trim();
  if (!rest || rest === 'estado' || rest === 'status') return { action: 'status' };
  const words = rest.split(/\s+/);
  if (words.length !== 1) return { action: 'usage' };
  if (['on', 'activar', 'encender', '1', 'true', 'si'].includes(words[0])) {
    return { action: 'on' };
  }
  if (['off', 'desactivar', 'apagar', '0', 'false', 'no'].includes(words[0])) {
    return { action: 'off' };
  }
  return { action: 'usage' };
}

// Solo owner/rowner reales del handler cambian o consultan el
// toggle. Un normal que lo intente (también vía wake: "Mystic, wake
// on" se reinyecta como .ia2 wake on con SU identidad) es rechazado.
export function canToggleIa2Wake({ isROwner, isOwner } = {}) {
  return isROwner === true || isOwner === true;
}

// Default OFF: solo un true guardado en settings enciende la
// palabra. Sin ajuste, con otro valor o sin base de datos: apagada.
export function isIa2WakeEnabled(settings) {
  return settings?.ia2WakeEnabled === true;
}

// ¿El remitente real es el propio bot o un sub-bot? Se comparan las
// formas del JID tal cual llegaron contra las identidades de los
// bots conectados (conn + principal + sub-bots), con el mapeo LID
// persistido. Así un bot no se despierta a sí mismo ni a otro.
export function ia2WakeSenderIsBot(senderForms, botForms, lidMapping = {}) {
  const bots = (botForms || []).filter((f) => typeof f === 'string' && f.includes('@'));
  if (!bots.length) return false;
  return ia2SameUser(senderForms || [], bots, lidMapping);
}

// Guardas previas a reinyectar, con valores que el plugin saca SOLO
// del mensaje real y del handler (identidad LID ya resuelta,
// baneados/modoadmin de la base de datos, bot primario del chat).
// La reinyección por el handler completo las vuelve a aplicar; esto
// evita gastar cooldown/auditoría en lo que el handler va a frenar.
// primary: 'none' | 'self' | 'other-active' | 'other-inactive'
// (si el primario no está activo, atiende este bot, igual que el
// handler con los comandos).
export function ia2WakeGuard({
  enabled, fromMe, isBaileys, senderIsBot, chat, isGroup,
  userBanned, chatBanned, modoadmin, isAdmin, isOwner, isROwner,
  primary
} = {}) {
  if (!enabled) return { ok: false, reason: 'disabled' };
  if (fromMe || isBaileys) return { ok: false, reason: 'own-message' };
  if (senderIsBot) return { ok: false, reason: 'bot-sender' };
  if (!/@(g\.us|s\.whatsapp\.net|lid)$/.test(String(chat || ''))) {
    return { ok: false, reason: 'chat-type' };
  }
  if (userBanned && !isROwner) return { ok: false, reason: 'user-banned' };
  if (chatBanned && !isROwner) return { ok: false, reason: 'chat-banned' };
  if (modoadmin && isGroup && !isAdmin && !isOwner && !isROwner) {
    return { ok: false, reason: 'modoadmin' };
  }
  if (primary === 'other-active') return { ok: false, reason: 'not-primary' };
  return { ok: true };
}

// Cooldown anti-ráfaga en memoria: por usuario+chat y, en grupo,
// también por chat (que una plática con la palabra no dispare una
// respuesta por persona). Tope por hora además. Solo se registra
// cuando pasa; el spam bloqueado no extiende el castigo.
const wakeLog = new Map();
export function tryAcquireIa2WakeCooldown({ botId, chat, sender, isGroup, now = Date.now() } = {}) {
  if (!chat || !sender) return { ok: false, reason: 'no-identity', waitSeconds: 0 };
  const userKey = `u|${botId || ''}|${chat}|${sender}`;
  const chatKey = `c|${botId || ''}|${chat}`;
  const prune = (key) => {
    const times = (wakeLog.get(key) || []).filter((t) => now - t < 3_600_000);
    wakeLog.set(key, times);
    return times;
  };
  const userTimes = prune(userKey);
  const chatTimes = prune(chatKey);
  const userCooldown = isGroup
    ? IA2_WAKE_USER_COOLDOWN_GROUP_MS : IA2_WAKE_USER_COOLDOWN_PRIVATE_MS;
  const lastUser = userTimes[userTimes.length - 1];
  if (lastUser && now - lastUser < userCooldown) {
    return {
      ok: false, reason: 'cooldown',
      waitSeconds: Math.ceil((userCooldown - (now - lastUser)) / 1000)
    };
  }
  if (isGroup) {
    const lastChat = chatTimes[chatTimes.length - 1];
    if (lastChat && now - lastChat < IA2_WAKE_CHAT_COOLDOWN_GROUP_MS) {
      return {
        ok: false, reason: 'chat-cooldown',
        waitSeconds: Math.ceil((IA2_WAKE_CHAT_COOLDOWN_GROUP_MS - (now - lastChat)) / 1000)
      };
    }
  }
  if (userTimes.length >= IA2_WAKE_MAX_PER_HOUR_USER) {
    return {
      ok: false, reason: 'hourly-limit',
      waitSeconds: Math.ceil((3_600_000 - (now - userTimes[0])) / 1000)
    };
  }
  if (isGroup && chatTimes.length >= IA2_WAKE_MAX_PER_HOUR_CHAT) {
    return {
      ok: false, reason: 'chat-hourly-limit',
      waitSeconds: Math.ceil((3_600_000 - (now - chatTimes[0])) / 1000)
    };
  }
  userTimes.push(now);
  chatTimes.push(now);
  if (wakeLog.size > 1000) {
    for (const [key, times] of wakeLog) {
      if (!times.length || now - times[times.length - 1] > 3_600_000) wakeLog.delete(key);
    }
  }
  return { ok: true };
}
