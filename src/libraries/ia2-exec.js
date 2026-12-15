// Ejecución de comandos por .ia2 (Fase 2, 2026-12-14).
//
// La IA (Dola) NO ejecuta nada: solo puede proponer una intención
// estructurada en un bloque ```ia2-action con JSON estricto. El bot
// valida esa intención contra el catálogo de la Fase 1
// (src/libraries/ia2-catalog.js) y SOLO ejecuta comandos de la clase
// 'allow' (lista blanca) que ese usuario ya podría ejecutar a mano en
// ese chat. La clase 'confirm' (grupo/admin/destructivo/economía)
// va por ia2-confirm.js (Fase 5: confirmación con botones del mismo
// usuario antes de reinyectar). Todo lo demás —'manual' y 'never'
// (todo owner/rowner/mods,
// customPrefix exec/=>/$, recursión .ia/.ia2/.gemini y los denegados
// absolutos restart/update/code/serbot/deletebot/panel/stop/token...)—
// se rechaza por esta vía, aunque lo pida el owner y aunque la IA lo
// proponga. Fallar cerrado: ante cualquier duda no se ejecuta.
//
// IDENTIDAD (regla dura de Bruno): la identidad ejecutora sale SOLO
// del mensaje real de WhatsApp que llegó al handler (m.key con su
// remoteJid/participant/participantAlt/remoteJidAlt y m.sender
// canónico con LID ya resuelto por handler.js). Ningún texto del
// usuario, salida de la IA, JSON, argumento, mención o quoted puede
// fijar sender/jid/owner/admin/chat destino: el JSON con claves
// extra (sender, jid, chat, owner, admin...) se rechaza entero, los
// argumentos con JID o menciones @número se rechazan, y la
// reinyección clona la clave real del mensaje cambiando solo el
// texto y el ID. El comando reinyectado pasa por conn.handler
// completo (vía messages.upsert, como _templateResponse.js), así que
// handler.js recalcula identidad/permisos (owner/admin/LID, grupo o
// privado, baneados, modoadmin, bot primario, límite, registro) y
// aplica todos los filtros igual que si el usuario lo hubiera
// escrito a mano. Sin eval, sin encadenados, sin prefijos extra, sin
// saltos de línea: un solo comando por pedido.
//
// Auditoría: cada ejecución y cada rechazo se registran en el panel
// (sección Errores, vía errorReport) con la etiqueta [IA2-AUDIT],
// sin logs adicionales en consola y sin guardar los argumentos (solo
// nombre del comando, motivo y longitud de args). Cooldown por
// usuario+chat y tope por hora, en memoria.

import { ia2UserCanUse, IA2_ABSOLUTE_DENY_NAMES } from './ia2-catalog.js';

export const IA2_EXEC_COOLDOWN_MS = 20_000;
export const IA2_EXEC_MAX_PER_HOUR = 10;
const MAX_ARGS_LENGTH = 500;
const MAX_QUESTION_LENGTH = 300;
const COMMAND_RE = /^[a-z0-9][a-z0-9_+-]{0,31}$/;
// Recursión y sensibles: jamás por esta vía, doble candado además de
// la clase 'never' del catálogo.
const HARD_DENY = new Set([
  ...IA2_ABSOLUTE_DENY_NAMES,
  'ia', 'ia2', 'gemini', 'ask', 'openai', 'chatgpt', 'mystic',
  'mysticbot', 'exec', '=>', '>', '$', 'spamwa', 'spam', 'fake',
  'rvo', 'readvo', 'readviewonce', 'exploit', 'delmemoryia', 'dla',
  'calc', 'enable', 'disable', 'setprimary', 'delprimary'
]);

const BLOCK_RE = /```ia2-action\s*\n?([\s\S]*?)```/g;

// Parsea la respuesta de la IA. Devuelve:
//   { kind: 'text', text }                    -> respuesta normal
//   { kind: 'question', question }            -> pedir aclaración
//   { kind: 'command', command, args, reply } -> intención a validar;
//     reply es el anuncio en primera persona de la IA ("Claro,
//     ahora descargo...") que el bot muestra antes de ejecutar.
//   { kind: 'options', text, options }        -> Fase 3: mensaje 1 +
//     botones (máx. 3) de elección cerrada; cada opción es
//     {label, command, args} o {label, cancel:true}. La IA NO pone
//     IDs: los genera el bot (ia2-buttons.js) y valida cada comando
//     allow/permisos antes de mostrar el botón.
//   { kind: 'reject', reason, command? }      -> bloque inválido
// El bloque de acción debe ser TODA la respuesta: si hay texto fuera
// del bloque o más de un bloque, no se ejecuta nada (se muestra el
// texto sin el bloque o se rechaza, según el caso).
export function parseIa2Intent(aiText) {
  const raw = String(aiText || '').trim();
  const blocks = [...raw.matchAll(BLOCK_RE)];
  if (!blocks.length) return { kind: 'text', text: raw };
  if (blocks.length > 1) return { kind: 'reject', reason: 'multiple-blocks' };
  const outside = raw.replace(blocks[0][0], '').trim();
  if (outside) {
    // Texto + bloque: se muestra el texto, jamás se ejecuta.
    return { kind: 'text', text: outside };
  }
  let data;
  try {
    data = JSON.parse(blocks[0][1].trim());
  } catch {
    return { kind: 'reject', reason: 'bad-json' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { kind: 'reject', reason: 'bad-json' };
  }
  const keys = Object.keys(data);
  if (data.accion === 'preguntar') {
    if (keys.some((k) => !['accion', 'pregunta'].includes(k))) {
      return { kind: 'reject', reason: 'extra-keys' };
    }
    const question = sanitizeIa2Question(data.pregunta);
    if (!question) return { kind: 'reject', reason: 'bad-question' };
    return { kind: 'question', question };
  }
  if (data.accion === 'opciones') {
    // Fase 3: claves estrictas igual que comando; cualquier
    // sender/jid/chat/owner/admin/id en el bloque o en una opción
    // rechaza todo (la IA no inventa IDs ni identidad).
    if (keys.some((k) => !['accion', 'texto', 'opciones'].includes(k))) {
      return { kind: 'reject', reason: 'extra-keys' };
    }
    const text = sanitizeIa2AnswerText(data.texto);
    if (!text) return { kind: 'reject', reason: 'bad-question' };
    if (!Array.isArray(data.opciones) || data.opciones.length < 1 || data.opciones.length > 3) {
      return { kind: 'reject', reason: 'bad-options' };
    }
    const options = [];
    const seenLabels = new Set();
    for (const rawOption of data.opciones) {
      if (!rawOption || typeof rawOption !== 'object' || Array.isArray(rawOption)) {
        return { kind: 'reject', reason: 'bad-options' };
      }
      const optionKeys = Object.keys(rawOption);
      const label = sanitizeIa2ButtonLabel(rawOption.texto);
      if (!label || seenLabels.has(label.toLowerCase())) {
        return { kind: 'reject', reason: 'bad-options' };
      }
      seenLabels.add(label.toLowerCase());
      if (rawOption.cancelar === true) {
        if (optionKeys.some((k) => !['texto', 'cancelar'].includes(k))) {
          return { kind: 'reject', reason: 'extra-keys' };
        }
        options.push({ label, cancel: true });
        continue;
      }
      if (optionKeys.some((k) => !['texto', 'comando', 'args'].includes(k))) {
        return { kind: 'reject', reason: 'extra-keys' };
      }
      const command = typeof rawOption.comando === 'string'
        ? rawOption.comando.trim().toLowerCase() : '';
      if (!COMMAND_RE.test(command)) {
        return { kind: 'reject', reason: 'bad-command-name', command };
      }
      if (rawOption.args !== undefined && typeof rawOption.args !== 'string') {
        return { kind: 'reject', reason: 'bad-args', command };
      }
      const argsCheck = sanitizeIa2Args(rawOption.args || '');
      if (!argsCheck.ok) return { kind: 'reject', reason: argsCheck.reason, command };
      options.push({ label, command, args: argsCheck.args });
    }
    if (!options.some((o) => o.command)) {
      return { kind: 'reject', reason: 'bad-options' };
    }
    return { kind: 'options', text, options };
  }
  if (data.accion !== 'comando') return { kind: 'reject', reason: 'bad-action' };
  // Claves estrictas: cualquier sender/jid/chat/owner/admin/mentions
  // (o lo que sea) fuera de accion/comando/args/respuesta rechaza
  // todo. respuesta es solo texto de anuncio en primera persona:
  // se sanea igual que el mensaje 1 de botones y jamás fija
  // identidad, destino ni permisos.
  if (keys.some((k) => !['accion', 'comando', 'args', 'respuesta'].includes(k))) {
    return { kind: 'reject', reason: 'extra-keys' };
  }
  const command = typeof data.comando === 'string'
    ? data.comando.trim().toLowerCase() : '';
  if (!COMMAND_RE.test(command)) {
    return { kind: 'reject', reason: 'bad-command-name' };
  }
  if (data.args !== undefined && typeof data.args !== 'string') {
    return { kind: 'reject', reason: 'bad-args', command };
  }
  const argsCheck = sanitizeIa2Args(data.args || '');
  if (!argsCheck.ok) return { kind: 'reject', reason: argsCheck.reason, command };
  let reply = '';
  if (data.respuesta !== undefined) {
    reply = sanitizeIa2AnswerText(data.respuesta);
    if (!reply || reply.length > 300) return { kind: 'reject', reason: 'bad-reply', command };
  }
  return { kind: 'command', command, args: argsCheck.args, reply };
}

// Argumentos saneados o rechazo. Sin saltos de línea ni controles,
// sin prefijo de comando al inicio ni encadenado " .comando", sin
// JID (@s.whatsapp.net/@lid/@g.us) ni menciones @número (nadie
// ejecuta "como" ni "sobre" otro usuario por esta vía), sin =>/$
// de exec y con longitud máxima. Las URL normales sí pasan.
export function sanitizeIa2Args(rawArgs) {
  const args = String(rawArgs || '').trim().replace(/\s+/g, ' ');
  if (args.length > MAX_ARGS_LENGTH) return { ok: false, reason: 'args-too-long' };
  if (/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufeff]/.test(String(rawArgs || ''))) {
    return { ok: false, reason: 'args-control-chars' };
  }
  if (/[\r\n]/.test(String(rawArgs || ''))) return { ok: false, reason: 'args-newline' };
  if (/^[.#/!$>]/.test(args)) return { ok: false, reason: 'args-prefix' };
  if (/(^|\s)[.#/!][a-záéíóúñ]/i.test(args)) return { ok: false, reason: 'args-chained' };
  if (/=>/.test(args)) return { ok: false, reason: 'args-exec' };
  if (/@(?:s\.whatsapp\.net|lid|g\.us|broadcast|newsletter)\b/i.test(args)) {
    return { ok: false, reason: 'args-jid' };
  }
  if (/@\d{7,}/.test(args)) return { ok: false, reason: 'args-mention' };
  if (/`/.test(args)) return { ok: false, reason: 'args-backtick' };
  return { ok: true, args };
}

export function sanitizeIa2Question(raw) {
  const q = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!q || q.length > MAX_QUESTION_LENGTH) return '';
  if (/[\u0000-\u001f\u007f]/.test(q)) return '';
  if (/```|ia2-action/.test(q)) return '';
  return q;
}

// Mensaje 1 de la secuencia de botones (Fase 3): respuesta normal de
// la IA, con saltos de línea pero sin controles ni bloques de acción
// incrustados, y con longitud máxima.
export function sanitizeIa2AnswerText(raw) {
  const text = String(raw || '').trim();
  if (!text || text.length > 1000) return '';
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) return '';
  if (/```|ia2-action/.test(text)) return '';
  return text;
}

// Etiqueta de botón: corta, una línea, sin prefijo de comando (que
// nadie disfrace un ".kick" de botón inofensivo) ni controles.
export function sanitizeIa2ButtonLabel(raw) {
  const label = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!label || label.length > 25) return '';
  if (/[\u0000-\u001f\u007f`]/.test(label)) return '';
  if (/^[.#/!$>]/.test(label)) return '';
  return label;
}

const normalize = (s) => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

// Puerta de intención del usuario (no de la IA): solo se ejecuta si
// el pedido real suena a acción. Preguntas sobre comandos/uso o
// pedidos de explicación nunca ejecutan, aunque Dola proponga un
// bloque (su memoria es compartida y puede alucinar la intención).
const INFO_ASK_RE = /\b(que comandos|cuales comandos|como se usa|como uso|como funciona|para que sirve|que es|explica|explicame|recomienda|recomiendame|what commands|how do i use|how does|explain|recommend|quais comandos|como uso|comment utiliser|explique)\b/;
const ACTION_RE = /\b(descarga|descargame|descargarme|descargar|descargalo|descargarlo|baja|bajame|bajarme|bajar|bajalo|bajarlo|pon|ponme|poner|busca|buscame|buscar|quiero|quisiera|dame|dime|muestra|muestrame|haz|hazme|hazlo|hacer|crea|creame|manda|mandame|envia|enviame|juega|jugar|reclama|reclamar|cobra|cobrar|abre|abrir|convierte|convertir|convierteme|conviertelo|pasalo|pasala|saca|sacame|extrae|extraeme|extraer|roba|robame|download|get me|give me|show me|play|search|find|make|convert|extract|send me|baixar|baixa|coloca|procura|quero|converte|transforma|telecharger|cherche|mets|donne|convertis|transforme)\b/;
const ACTION_NOUN_RE = /\b(balance|saldo|nivel|perfil|profile|menu|clima|daily|diario|misiones|sticker|musica|cancion|video|audio|mp3|gif|letra|chiste|meme|frase|hora|fecha|inventa|inventario)\b/;

export function userAsksIa2Action(userText, command) {
  const text = normalize(userText);
  if (!text) return false;
  if (INFO_ASK_RE.test(text)) return false;
  if (command && new RegExp(`\\b${command}\\b`).test(text)) return true;
  if (ACTION_RE.test(text)) return true;
  // Pedido corto tipo "mi balance" / "el clima en Mérida".
  if (text.split(/\s+/).length <= 6 && ACTION_NOUN_RE.test(text)) return true;
  return false;
}

// Valida la intención contra el catálogo y los permisos reales del
// mensaje. ctx viene del handler (isROwner/isOwner/isMods/isPrems/
// isAdmin/isBotAdmin/isGroup/registered/level/restrict), nunca de la
// IA ni del texto. Solo clase 'allow' ejecuta en esta fase.
export function validateIa2Command({ command, args, entries, ctx, userText, fromButton = false } = {}) {
  const name = String(command || '').toLowerCase();
  if (!COMMAND_RE.test(name)) return { ok: false, reason: 'bad-command-name' };
  if (HARD_DENY.has(name)) return { ok: false, reason: 'hard-deny', command: name };
  const argsCheck = sanitizeIa2Args(args || '');
  if (!argsCheck.ok) return { ok: false, reason: argsCheck.reason, command: name };
  const matches = (entries || []).filter((e) => (e.names || []).includes(name));
  if (!matches.length) return { ok: false, reason: 'unknown-command', command: name };
  // Nombre compartido por varios plugins: solo pasa si TODOS son
  // allow y usables; si alguno no, ambiguo = no ejecutar.
  for (const entry of matches) {
    if (entry.absoluteDeny) return { ok: false, reason: 'hard-deny', command: name };
    if (entry.aiClass !== 'allow') {
      return { ok: false, reason: `class-${entry.aiClass}`, command: name };
    }
    if (entry.owner || entry.rowner || entry.mods || entry.customPrefix) {
      return { ok: false, reason: 'hard-deny', command: name };
    }
    if (!ia2UserCanUse(entry, ctx || {})) {
      return { ok: false, reason: 'not-usable', command: name };
    }
  }
  // Desde un botón (Fase 3) la puerta de intención ya la pasó el
  // pedido original al mostrarse la opción validada, y el toque del
  // mismo usuario es la confirmación explícita; todo lo demás
  // (clase allow, permisos de quien tocó, args, hard-deny) se
  // revalida igual aquí.
  if (!fromButton && !userAsksIa2Action(userText, name)) {
    return { ok: false, reason: 'no-action-intent', command: name };
  }
  return { ok: true, command: name, args: argsCheck.args, entry: matches[0] };
}

// Cooldown + tope por hora por usuario+chat (identidad real del
// mensaje). En memoria: un reinicio lo limpia, sin persistir nada.
const execLog = new Map();
export function checkIa2Cooldown(key, now = Date.now()) {
  const times = (execLog.get(key) || []).filter((t) => now - t < 3_600_000);
  execLog.set(key, times);
  const last = times[times.length - 1];
  if (last && now - last < IA2_EXEC_COOLDOWN_MS) {
    return { ok: false, reason: 'cooldown', waitSeconds: Math.ceil((IA2_EXEC_COOLDOWN_MS - (now - last)) / 1000) };
  }
  if (times.length >= IA2_EXEC_MAX_PER_HOUR) {
    return { ok: false, reason: 'hourly-limit', waitSeconds: Math.ceil((3_600_000 - (now - times[0])) / 1000) };
  }
  return { ok: true };
}
export function recordIa2Execution(key, now = Date.now()) {
  const times = (execLog.get(key) || []).filter((t) => now - t < 3_600_000);
  times.push(now);
  execLog.set(key, times);
  if (execLog.size > 500) {
    for (const [k, v] of execLog) if (!v.length) execLog.delete(k);
  }
}

// Contexto citado saneado: se conserva la cita real del mensaje
// (para .sticker citando imagen, etc.) pero se quitan menciones y
// groupMentions: nadie inyecta mencionados por esta vía.
function sanitizedContextInfo(m) {
  try {
    const msg = m?.message || {};
    for (const value of Object.values(msg)) {
      const ctx = value && typeof value === 'object' ? value.contextInfo : null;
      if (ctx && (ctx.quotedMessage || ctx.stanzaId)) {
        const clean = {};
        if (ctx.stanzaId) clean.stanzaId = ctx.stanzaId;
        if (ctx.participant) clean.participant = ctx.participant;
        if (ctx.remoteJid) clean.remoteJid = ctx.remoteJid;
        if (ctx.quotedMessage) clean.quotedMessage = ctx.quotedMessage;
        return Object.keys(clean).length ? clean : undefined;
      }
    }
  } catch {}
  return undefined;
}

let idCounter = 0;
// Mensaje reinyectado: clave clonada del mensaje REAL (chat,
// participante y formas Alt LID/PN tal cual llegaron), solo cambian
// el ID (nuevo, sin prefijos que el handler descarta) y el texto.
// Nada de la intención de la IA toca la identidad.
export function buildIa2ReinjectedMessage(m, commandText, now = Date.now(), explicitContextInfo = undefined) {
  const key = m?.key || {};
  if (!key.remoteJid || typeof key.remoteJid !== 'string') return null;
  if (m.chat && key.remoteJid !== m.chat) return null;
  const isGroup = key.remoteJid.endsWith('@g.us');
  if (isGroup && !key.participant) return null;
  idCounter = (idCounter + 1) % 1_000_000;
  const id = `IA2${now.toString(36).toUpperCase()}${idCounter.toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const newKey = { remoteJid: key.remoteJid, fromMe: Boolean(key.fromMe), id };
  if (key.participant) newKey.participant = key.participant;
  if (key.participantAlt) newKey.participantAlt = key.participantAlt;
  if (key.remoteJidAlt) newKey.remoteJidAlt = key.remoteJidAlt;
  // Fase 5: explicitContextInfo solo lo pasa ia2-confirm.js con el
  // objetivo ya validado de la mención/citado real (mentionedJid de
  // ese objetivo y citado real). Sin él, el citado se sanea y las
  // menciones se quitan como siempre (Fases 2-4).
  const contextInfo = explicitContextInfo || sanitizedContextInfo(m);
  return {
    key: newKey,
    pushName: m.pushName || m.name || undefined,
    messageTimestamp: Math.floor(now / 1000),
    message: {
      extendedTextMessage: {
        text: commandText,
        ...(contextInfo ? { contextInfo } : {})
      }
    }
  };
}

// Ejecuta (reinyecta) o rechaza. `audit` recibe {event, command,
// reason, argsLength} y el plugin lo manda al panel (Errores); aquí
// no se escribe en consola. La identidad y el chat salen solo de m.
export async function executeIa2Command({ conn, m, intent, entries, ctx, userText, audit, beforeEmit, now = Date.now(), fromButton = false } = {}) {
  const doAudit = (event, command, reason, argsLength = 0) => {
    try { audit?.({ event, command: command || null, reason: reason || null, argsLength }); } catch {}
  };
  const validation = validateIa2Command({
    command: intent?.command, args: intent?.args, entries, ctx, userText, fromButton
  });
  if (!validation.ok) {
    doAudit('rejected', validation.command, validation.reason);
    return validation;
  }
  const { command, args } = validation;
  const cooldownKey = `${m?.sender || ''}|${m?.chat || ''}`;
  if (!m?.sender || !m?.chat) {
    doAudit('rejected', command, 'no-identity');
    return { ok: false, reason: 'no-identity', command };
  }
  const cooldown = checkIa2Cooldown(cooldownKey, now);
  if (!cooldown.ok) {
    doAudit('rejected', command, cooldown.reason);
    return { ...cooldown, command };
  }
  const commandText = `.${command}${args ? ` ${args}` : ''}`;
  const reinjected = buildIa2ReinjectedMessage(m, commandText, now);
  if (!reinjected || !conn?.ev?.emit) {
    doAudit('rejected', command, 'reinject-failed');
    return { ok: false, reason: 'reinject-failed', command };
  }
  recordIa2Execution(cooldownKey, now);
  doAudit('executed', command, null, args.length);
  // Aviso visible al usuario antes de reinyectar (transparencia: que
  // se vea qué comando puso la IA en su nombre). Si el aviso falla,
  // se ejecuta igual: el comando ya quedó auditado.
  try { await beforeEmit?.(commandText); } catch {}
  conn.ev.emit('messages.upsert', { messages: [reinjected], type: 'append' });
  return { ok: true, command, args, commandText, message: reinjected };
}
