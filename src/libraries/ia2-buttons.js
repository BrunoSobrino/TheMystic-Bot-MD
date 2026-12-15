// Botones de .ia2 como segundo mensaje de una secuencia corta
// (Fase 3, 2026-12-14).
//
// La IA solo propone una elección cerrada (intención estructurada
// validada en ia2-exec.js: accion "opciones", máx. 3, cada una un
// comando o cancelar). El bot genera los IDs de botón
// (ia2btn:<token>:<índice>, token aleatorio; la IA no inventa IDs ni
// el ID lleva el comando escrito, así _templateResponse no lo ejecuta
// por su cuenta) y valida cada comando (clase allow + permisos de
// quien pidió) ANTES de mostrarlo: lo que no pasa no se muestra.
//
// Registro mínimo y efímero, solo en memoria (sin base de datos, sin
// historial): bot, chat, usuario (m.sender canónico con LID ya
// resuelto por handler.js + formas del JID tal cual llegaron:
// participant/participantAlt/remoteJidAlt), ID del mensaje de
// botones, opciones ya validadas, modo (cta/quick/text) y hora.
// Expira a los ~5 minutos o al primer toque válido, lo que pase
// primero; una secuencia por usuario+chat (la nueva reemplaza a la
// anterior). Si el usuario responde texto libre, la secuencia se
// cancela y el texto va como petición nueva; en iOS/texto las
// opciones van numeradas y responder "1"/"2"/"3" elige.
//
// IDENTIDAD (regla dura de Bruno, igual que Fase 2): quien ejecuta es
// solo el remitente real del mensaje de toque, resuelto por el
// handler (m.sender canónico/LID). El botón de otro usuario, un ID
// vencido o inventado, o un JSON/texto que intente fijar
// sender/jid/chat no ejecuta nada y avisa (con límite de avisos para
// que no se use de spam). Al tocar el dueño de la secuencia, el
// comando se revalida con los permisos de quien tocó y se reinyecta
// por el handler completo (executeIa2Command), con cooldown y
// auditoría al panel [IA2-AUDIT] como en la Fase 2.

import { randomBytes } from 'crypto';
import { validateIa2Command, sanitizeIa2Args } from './ia2-exec.js';

export const IA2_BUTTON_TTL_MS = 5 * 60_000;
export const IA2_BUTTON_ID_RE = /^ia2btn:([a-f0-9]{16}):([0-2])$/;
const NOTICE_COOLDOWN_MS = 30_000;
const PRUNE_AFTER_MS = 30 * 60_000;

// key: `${botId}|${chat}|${sender}` -> secuencia viva o vencida
// reciente (la vencida se conserva un rato solo para poder avisar
// "ya venció" en vez de ejecutar o callar).
const sequences = new Map();
const noticeLog = new Map();

const seqKey = ({ botId, chat, sender }) => `${botId || ''}|${chat || ''}|${sender || ''}`;

// Formas del JID del remitente tal cual llegaron en el mensaje real
// (canónico + participant/Alt con LID o teléfono). Sirven para
// reconocer al mismo usuario aunque una vez llegue como LID y otra
// como teléfono; jamás salen de texto/JSON/botones.
export function ia2SenderForms(m) {
  const forms = [
    m?.sender,
    m?.key?.participant,
    m?.key?.participantAlt,
    m?.isGroup ? null : m?.key?.remoteJid,
    m?.isGroup ? null : m?.key?.remoteJidAlt
  ].filter((f) => typeof f === 'string' && f.includes('@'));
  return [...new Set(forms)];
}

const jidUserPart = (jid) => String(jid || '').split('@')[0].split(':')[0];

// Mismo usuario entre dos conjuntos de formas: igualdad exacta,
// mismo número de usuario entre @lid/@s.whatsapp.net (LID no opaco),
// o relación en el mapeo LID->teléfono persistido (LID opaco).
// `lidMapping` es el mapa de lid.js (lidMap()); se pasa para que
// esto sea puro y probable con stubs.
export function ia2SameUser(formsA, formsB, lidMapping = {}) {
  const a = (formsA || []).filter(Boolean);
  const b = (formsB || []).filter(Boolean);
  for (const x of a) {
    for (const y of b) {
      if (x === y) return true;
      const ux = jidUserPart(x);
      const uy = jidUserPart(y);
      if (ux && ux === uy && /@(lid|s\.whatsapp\.net|c\.us)$/.test(x) && /@(lid|s\.whatsapp\.net|c\.us)$/.test(y)) {
        return true;
      }
      if (lidMapping[x] === y || lidMapping[y] === x) return true;
      if (lidMapping[x] && lidMapping[x] === lidMapping[y]) return true;
    }
  }
  return false;
}

function prune(now) {
  for (const [key, seq] of sequences) {
    if (now - seq.createdAt > PRUNE_AFTER_MS) sequences.delete(key);
  }
  if (sequences.size > 500) {
    // Tope duro de memoria: fuera las más viejas.
    const sorted = [...sequences.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
    for (const [key] of sorted.slice(0, sequences.size - 500)) sequences.delete(key);
  }
  for (const [key, at] of noticeLog) {
    if (now - at > PRUNE_AFTER_MS) noticeLog.delete(key);
  }
}

// Valida las opciones propuestas ANTES de mostrarlas: cada comando
// debe ser clase allow y usable por quien pidió en ese chat (misma
// validación de la Fase 2, con la puerta de intención del pedido
// original). Lo inválido no se muestra; cancelar siempre puede ir.
// Devuelve { options } con 2-3 opciones listas, o null si no queda
// una elección cerrada útil (sin comandos válidos o una sola opción).
export function validateIa2Options({ options, entries, ctx, userText } = {}) {
  const valid = [];
  for (const option of (options || []).slice(0, 3)) {
    if (option?.cancel) {
      valid.push({ label: option.label, cancel: true });
      continue;
    }
    const check = validateIa2Command({
      command: option?.command, args: option?.args, entries, ctx, userText,
      // Sugerencia generada por el bot (jamás por la IA: el parser
      // no acepta este campo): el toque del mismo usuario es la
      // intención explícita; clase allow/permisos/args se validan
      // igual antes de mostrar y al tocar.
      fromButton: option?.suggested === true
    });
    if (check.ok) valid.push({ label: option.label, command: check.command, args: check.args });
  }
  if (!valid.some((o) => o.command)) return null;
  if (valid.length < 2) return null;
  return { options: valid };
}

// Registra la secuencia (reemplaza la anterior del mismo
// usuario+chat) y devuelve los IDs de botón generados por el bot,
// en el mismo orden que las opciones.
export function registerIa2Sequence({ botId, chat, sender, senderForms, options, mode = 'text', now = Date.now() } = {}) {
  prune(now);
  const token = randomBytes(8).toString('hex');
  const seq = {
    token,
    botId: botId || '',
    chat,
    sender,
    senderForms: senderForms?.length ? senderForms : [sender],
    messageId: null,
    options,
    mode,
    createdAt: now,
    expiresAt: now + IA2_BUTTON_TTL_MS
  };
  sequences.set(seqKey(seq), seq);
  return { seq, buttonIds: options.map((_, i) => `ia2btn:${token}:${i}`) };
}

export function setIa2SequenceMessageId(seq, messageId, mode) {
  if (!seq) return;
  if (messageId) seq.messageId = messageId;
  if (mode) seq.mode = mode;
}

export function dropIa2Sequence(seq) {
  if (!seq) return;
  const key = seqKey(seq);
  if (sequences.get(key) === seq) sequences.delete(key);
}

// Secuencia viva de ese usuario+chat (para cancelar con texto libre
// o elegir por número en modo texto), o null si no hay o venció.
export function liveIa2Sequence({ botId, chat, sender, senderForms, lidMapping, now = Date.now() } = {}) {
  prune(now);
  const direct = sequences.get(seqKey({ botId, chat, sender }));
  const candidates = direct ? [direct] : [...sequences.values()].filter(
    (s) => s.botId === (botId || '') && s.chat === chat
  );
  for (const seq of candidates) {
    if (now > seq.expiresAt) continue;
    if (ia2SameUser(seq.senderForms, senderForms?.length ? senderForms : [sender], lidMapping)) {
      return seq;
    }
  }
  return null;
}

// Resuelve un toque de botón contra el registro. No ejecuta nada:
// devuelve el veredicto para que el plugin actúe (ejecutar por
// reinyección, avisar, etc.).
//   { status: 'ok', seq, option }        -> mismo usuario, viva
//   { status: 'cancel', seq, option }    -> eligió cancelar
//   { status: 'other-user', seq }        -> botón de otro usuario
//   { status: 'expired' }                -> vencida o ID inventado
//   { status: 'bad-index', seq }         -> índice fuera de rango
//   { status: 'not-ia2' }                -> no es un ID de .ia2
// Solo el toque válido del dueño consume la secuencia; el de otro
// usuario o con índice inventado NO la borra (nadie mata la
// secuencia ajena tocando botones).
export function resolveIa2ButtonTap({ buttonId, botId, chat, sender, senderForms, lidMapping, now = Date.now() } = {}) {
  const match = IA2_BUTTON_ID_RE.exec(String(buttonId || '').trim());
  if (!match) return { status: 'not-ia2' };
  prune(now);
  const [, token, indexRaw] = match;
  const seq = [...sequences.values()].find((s) => s.token === token);
  if (!seq) return { status: 'expired' };
  if (seq.botId !== (botId || '') || seq.chat !== chat) return { status: 'expired' };
  if (now > seq.expiresAt) {
    dropIa2Sequence(seq);
    return { status: 'expired', seq };
  }
  if (!ia2SameUser(seq.senderForms, senderForms?.length ? senderForms : [sender], lidMapping)) {
    return { status: 'other-user', seq };
  }
  const index = Number(indexRaw);
  const option = seq.options[index];
  if (!option) return { status: 'bad-index', seq };
  dropIa2Sequence(seq);
  return { status: option.cancel ? 'cancel' : 'ok', seq, option };
}

// Elección por número (iOS/texto): "1", "2" o "3" exactos con una
// secuencia viva en modo texto del mismo usuario+chat.
export function resolveIa2NumberChoice({ text, botId, chat, sender, senderForms, lidMapping, now = Date.now() } = {}) {
  const raw = String(text || '').trim();
  if (!/^[1-3]$/.test(raw)) return null;
  const seq = liveIa2Sequence({ botId, chat, sender, senderForms, lidMapping, now });
  if (!seq || seq.mode !== 'text') return null;
  const option = seq.options[Number(raw) - 1];
  if (!option) return null;
  dropIa2Sequence(seq);
  return { status: option.cancel ? 'cancel' : 'ok', seq, option };
}

// Texto libre del dueño cancela su secuencia viva (la petición nueva
// sigue su curso normal). Devuelve la secuencia cancelada o null.
export function cancelIa2SequenceByText({ botId, chat, sender, senderForms, lidMapping, now = Date.now() } = {}) {
  const seq = liveIa2Sequence({ botId, chat, sender, senderForms, lidMapping, now });
  if (!seq) return null;
  dropIa2Sequence(seq);
  return seq;
}

// Límite de avisos de botón vencido/ajeno por usuario+chat, para que
// tocar botones viejos o inventar IDs no se vuelva spam.
export function ia2NoticeAllowed(key, now = Date.now()) {
  const last = noticeLog.get(key) || 0;
  if (now - last < NOTICE_COOLDOWN_MS) return false;
  noticeLog.set(key, now);
  return true;
}

// ID de botón tocado, venga como venga: buttonsResponseMessage
// (quick clásico privado), interactiveResponseMessage (CTA grupo),
// templateButtonReplyMessage o listResponseMessage. Solo lee el ID;
// la identidad sale del mensaje real, nunca de aquí.
export function extractIa2ButtonId(m) {
  const msg = m?.message || {};
  const direct = msg.buttonsResponseMessage?.selectedButtonId
    || msg.templateButtonReplyMessage?.selectedId
    || msg.listResponseMessage?.singleSelectReply?.selectedRowId
    || m?.msg?.selectedButtonId;
  if (typeof direct === 'string' && direct) return direct;
  const paramsJson = msg.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson
    || m?.msg?.nativeFlowResponseMessage?.paramsJson;
  if (typeof paramsJson === 'string' && paramsJson) {
    try {
      const parsed = JSON.parse(paramsJson);
      if (typeof parsed?.id === 'string') return parsed.id;
    } catch {}
  }
  return null;
}

const normalizeText = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const DOWNLOAD_VERB_RE = /\b(descarga|descargame|descargarme|descargar|descargalo|descargarla|descargarlo|baja|bajame|bajarme|bajar|bajalo|bajarlo|download|baixar|baixa|telecharger|скачай|скачать)\b/;
const FORMAT_WORD_RE = /\b(audio|video|mp3|mp4|cancion|musica|song|music|musique|chanson|песню|музыку|аудио|видео)\b/;
const DOWNLOAD_COMMANDS = new Set(['play', 'play2', 'ytmp3', 'ytmp4', 'yta', 'ytv']);

// Ambiguo de descarga (audio o video): si el usuario pidió descargar
// sin decir formato y la IA iba a ejecutar play/play2/ytmp3/ytmp4
// (o preguntó audio/video), el bot ofrece botones Audio/Video con
// los mismos args ya extraídos, en vez de adivinar. Los comandos se
// eligen entre los que existen en el catálogo y luego pasan la
// validación allow/permisos de siempre antes de mostrarse.
export function ambiguousDownloadOptions({ intent, userText, entries, labels } = {}) {
  const text = normalizeText(userText);
  if (!DOWNLOAD_VERB_RE.test(text)) return null;
  if (FORMAT_WORD_RE.test(text)) return null;
  let args = '';
  if (intent?.kind === 'command' && DOWNLOAD_COMMANDS.has(intent.command)) {
    args = intent.args || '';
  } else if (intent?.kind === 'question') {
    // La IA pidió aclaración tras una descarga sin formato: en vez
    // de dejar la pregunta suelta, botones Audio/Video con el
    // título/enlace que ya pidió el usuario (si lo hay; sin args
    // queda la pregunta en texto). Texto libre cancela y precisa.
    args = extractDownloadArgs(userText);
  } else {
    return null;
  }
  const argsCheck = sanitizeIa2Args(args);
  if (!argsCheck.ok || !argsCheck.args) return null;
  const names = new Set((entries || []).flatMap((e) => e.names || []));
  const audioCommand = ['ytmp3', 'play', 'yta'].find((n) => names.has(n));
  const videoCommand = ['ytmp4', 'play2', 'ytv'].find((n) => names.has(n));
  if (!audioCommand || !videoCommand) return null;
  return [
    { label: labels?.audio || '🎵 Audio', command: audioCommand, args: argsCheck.args },
    { label: labels?.video || '🎬 Video', command: videoCommand, args: argsCheck.args }
  ];
}

// Args de descarga desde el pedido cuando la IA solo preguntó
// audio/video: fuera el verbo y el "en yt/youtube", queda el título
// o enlace que pidió el usuario (saneado después como todo args).
export function extractDownloadArgs(userText) {
  let text = String(userText || '').trim();
  text = text.replace(/^(por favor\s+)?(desc[aá]rga(me|lo|la)?|descargar(me|lo|la)?|b[aá]ja(me|lo|la)?|bajar(me|lo|la)?|download|baixa(r)?|t[eé]l[eé]charge(r)?)\s+/i, '');
  text = text.replace(/\s+(en|de|desde|in|from|no|na)\s+(yt|youtube)\s*$/i, '');
  text = text.replace(/\s+(yt|youtube)\s*$/i, '');
  if (/^(en|de|desde|in|from|no|na)\s+(yt|youtube)$/i.test(text.trim())) return '';
  if (/^(yt|youtube|en|de|desde|in|from|no|na)$/i.test(text.trim())) return '';
  return text.trim();
}

const OTHER_PLATFORM_RE = /\b(tiktok|facebook|instagram|spotify|mediafire|mega|drive|twitter|pinterest)\b/;
const YT_RE = /\b(yt|youtube)\b/;
const AUDIO_WORD_RE = /\b(audio|mp3|cancion|musica|song|music|musique|chanson|песню|музыку|аудио)\b/;
const VIDEO_WORD_RE = /\b(video|mp4|видео)\b/;

// Pedido natural de descarga de YouTube ("descargarme Beggin you en
// yt", "baja tal canción", "descarga el video de gatos"): se resuelve
// SIN pasar por Dola, porque si Dola falla en el panel (sesión/IP)
// el pedido entero moría con el error genérico. Solo detecta; la
// ejecución sigue validándose igual (clase allow + permisos de quien
// pide + reinyección por el handler) en validateIa2Options /
// executeIa2Command. Otra plataforma nombrada (tiktok, spotify...)
// no se secuestra: eso lo decide la IA con el catálogo.
export function detectNaturalDownloadRequest(userText, entries) {
  const raw = String(userText || '').trim();
  const text = normalizeText(raw);
  if (!DOWNLOAD_VERB_RE.test(text)) return null;
  if (OTHER_PLATFORM_RE.test(text)) return null;
  if (!YT_RE.test(text) && !/\b(descarga|descargame|descargarme|descargar|baja|bajame|bajarme|bajar|download)\b/.test(text)) return null;
  let args = extractDownloadArgs(raw);
  args = args.replace(/^(el|la|un|una)\s+(video|audio|cancion|musica)\s+(de\s+)?/i, '');
  args = args.replace(/\s+en\s+(audio|video|mp3|mp4)\s*$/i, '');
  if (/^(descargarme|descargame|descargar|descarga|bajarme|bajame|bajar|baja|download)$/i.test(args.trim())) return null;
  const check = sanitizeIa2Args(args);
  if (!check.ok || !check.args) return null;
  const names = new Set((entries || []).flatMap((e) => e.names || []));
  const audioCommand = ['ytmp3', 'play', 'yta'].find((n) => names.has(n));
  const videoCommand = ['ytmp4', 'play2', 'ytv'].find((n) => names.has(n));
  if (!audioCommand || !videoCommand) return null;
  const wantsAudio = AUDIO_WORD_RE.test(text);
  const wantsVideo = VIDEO_WORD_RE.test(text);
  const format = wantsAudio && !wantsVideo ? 'audio' : wantsVideo && !wantsAudio ? 'video' : null;
  return {
    args: check.args,
    format,
    command: format === 'audio' ? audioCommand : format === 'video' ? videoCommand : null,
    options: [
      { label: '🎵 Audio', command: audioCommand, args: check.args },
      { label: '🎬 Video', command: videoCommand, args: check.args }
    ]
  };
}
