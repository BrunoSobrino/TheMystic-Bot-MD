// Comandos owner seguros por .ia2 con confirmación reforzada
// (Fase 6 opcional, 2026-12-14).
//
// Lista blanca explícita y pequeña (IA2_OWNER_SAFE en
// ia2-catalog.js, nombre + archivo exactos): solo informativos o
// reversibles que el owner ya podría escribir a mano.
//   .actualizacion / .actualizaciones  último commit público (info)
//   .cajafuerte                        menú de la caja fuerte (info)
//   .botones estado|on|off             interruptor UI, reversible
//   .limit estado|on|off               cobro de límite, reversible
// Todo lo demás owner/rowner/mods sigue fuera por IA: exec/=>/$,
// restart, update/actualizar/gitpull, code/serbot/jadibot/
// deletebot, stop, panel, token, setvar, getplugin, probar, fetch,
// addowner/delowner, ban/block, broadcast, leavegc/join, setppbot,
// setprefix, cleartmp, economía owner (addprem/addd/addexp/chetar),
// grouplist/banlist/blocklist (enlaces de invitación y teléfonos),
// enable/disable y cualquier control de servidor/sesión/claves.
// Esos ni entran al catálogo de Dola (denegados absolutos) o van
// marcados [solo manual, nunca por IA], y aquí se rechazan otra vez
// aunque la IA los proponga o el texto diga "soy el owner".
//
// IDENTIDAD REFORZADA: solo isROwner REAL del handler (número owner
// de config, LID resuelto por handler.js). isOwner a secas no basta
// (incluye fromMe), ni mods, ni admin, ni la palabra de activación,
// ni texto/JSON/botón fijando sender/jid/chat/owner: el JSON con
// claves extra ya lo rechaza parseIa2Intent (Fase 2) y aquí no se
// lee ninguna identidad del pedido. La confirmación es la secuencia
// de botones de la Fase 3/5 (resumen generado por el bot, IDs del
// bot, expira ~5 min, solo el mismo usuario; otro usuario, vencido,
// cancelar o texto libre no ejecuta nada) y al confirmar se
// REVALIDA todo: isROwner de quien tocó, lista blanca nombre+
// archivo, args cerrados, permisos del plugin y cooldown estricto
// propio (120 s, máx. 3/hora por usuario+chat) además del general.
// La reinyección clona la clave REAL del mensaje original, sin
// menciones ni citado, y pasa por el handler completo.
//
// Auditoría al panel (Errores, [IA2-AUDIT]) owner-shown /
// owner-confirmed / owner-cancelled / owner-rejected con comando,
// motivo y longitud de args: sin args, sin teléfonos/claves, sin
// logs en consola. Fallar cerrado en todo.

import {
  ia2UserCanUse,
  IA2_ABSOLUTE_DENY_NAMES,
  IA2_OWNER_SAFE
} from './ia2-catalog.js';
import {
  buildIa2ReinjectedMessage,
  checkIa2Cooldown,
  recordIa2Execution,
  sanitizeIa2Args,
  userAsksIa2Action
} from './ia2-exec.js';

export const IA2_OWNER_COOLDOWN_MS = 120_000;
export const IA2_OWNER_MAX_PER_HOUR = 3;
const COMMAND_RE = /^[a-z0-9][a-z0-9_+-]{0,31}$/;
// Denegados absolutos siempre, también con confirmación reforzada y
// aunque confirme el owner real. Incluye los de la Fase 1 (sin
// botones/limit, que son la lista blanca de esta fase con args
// cerrados) y la recursión.
const HARD_DENY = new Set([
  ...IA2_ABSOLUTE_DENY_NAMES,
  'ia', 'ia2', 'gemini', 'ask', 'openai', 'chatgpt', 'mystic',
  'mysticbot', 'exec', 'exec2', '=>', '>', '$', 'restart',
  'reiniciar', 'update', 'actualizar', 'gitpull', 'code', 'getcode',
  'serbot', 'jadibot', 'rentbot', 'deletebot', 'aa2', 'stop',
  'byebot', 'panel', 'token', 'gettoken', 'serbottoken', 'enable',
  'disable', 'setprimary', 'delprimary', 'spamwa', 'spam', 'fake',
  'rvo', 'readvo', 'readviewonce', 'exploit', 'delmemoryia', 'dla',
  'calc'
]);

export function ia2OwnerKind(command) {
  const name = String(command || '').toLowerCase();
  return IA2_OWNER_SAFE[name] ? name : null;
}

// Args cerrados por comando de la lista blanca. Nada libre: los
// informativos sin args y los interruptores solo estado|on|off
// (sin args = estado). Cualquier otra forma se rechaza.
export function validateIa2OwnerArgs(command, rawArgs) {
  const name = String(command || '').toLowerCase();
  const check = sanitizeIa2Args(rawArgs || '');
  if (!check.ok) return check;
  const args = check.args.toLowerCase();
  const bad = { ok: false, reason: 'bad-owner-args' };
  if (name === 'actualizacion' || name === 'actualizaciones' ||
      name === 'cajafuerte') {
    return args ? bad : { ok: true, args: '' };
  }
  if (name === 'botones' || name === 'limit') {
    if (!args || args === 'estado' || args === 'status') {
      return { ok: true, args: 'estado' };
    }
    if (args === 'on' || args === 'off') return { ok: true, args };
    return bad;
  }
  return bad;
}

// Puerta de intención owner: además de la de la Fase 2, verbos de
// interruptor/estado. Preguntas de cómo/qué comandos no ejecutan
// (userAsksIa2Action ya las corta y aquí se repite el corte).
const OWNER_ACTION_RE = /\b(enciende|encender|apaga|apagar|activa|activar|desactiva|desactivar|estado|revisa|revisar|checa|checar|muestra|mostrar|ver|hay|turn on|turn off|enable|disable|status|check|show|liga|desliga|ativar|desativar|allume|eteins|activer|desactiver|etat)\b/;
export function userAsksIa2OwnerAction(userText, command) {
  if (userAsksIa2Action(userText, command)) return true;
  const text = String(userText || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!text) return false;
  if (/\b(que comandos|cuales comandos|como se usa|como uso|como funciona|para que sirve|que es|explica|explicame|recomienda|what commands|how do i use|how does|explain|recommend)\b/.test(text)) {
    return false;
  }
  return OWNER_ACTION_RE.test(text);
}

// Valida una intención owner ANTES de mostrar la confirmación
// reforzada (y otra vez al confirmar, con fromConfirm). ctx sale
// SOLO del handler y del mensaje real: isROwner es obligatorio.
export function validateIa2OwnerCommand({
  command, args, entries, ctx, userText, fromConfirm = false
} = {}) {
  const name = String(command || '').toLowerCase();
  if (!COMMAND_RE.test(name)) return { ok: false, reason: 'bad-command-name' };
  if (HARD_DENY.has(name)) return { ok: false, reason: 'hard-deny', command: name };
  const safeFile = IA2_OWNER_SAFE[name];
  if (!safeFile) return { ok: false, reason: 'owner-not-allowed', command: name };
  // Identidad reforzada: solo el owner real (isROwner del handler,
  // LID resuelto). isOwner/fromMe, mods o admin no bastan, y ningún
  // texto/JSON/wake puede fijar esta identidad.
  if (!ctx?.isROwner) return { ok: false, reason: 'not-rowner', command: name };
  const argsCheck = validateIa2OwnerArgs(name, args || '');
  if (!argsCheck.ok) return { ok: false, reason: argsCheck.reason, command: name };
  const matches = (entries || []).filter((e) => (e.names || []).includes(name));
  if (!matches.length) return { ok: false, reason: 'unknown-command', command: name };
  for (const entry of matches) {
    // Nombre compartido con otro plugin o archivo distinto al de la
    // lista blanca: ambiguo = no ejecutar.
    if (entry.file !== safeFile || entry.aiClass !== 'owner' ||
        entry.absoluteDeny || entry.customPrefix) {
      return { ok: false, reason: 'hard-deny', command: name };
    }
    if (!ia2UserCanUse(entry, ctx || {})) {
      return { ok: false, reason: 'not-usable', command: name };
    }
  }
  if (!fromConfirm && !userAsksIa2OwnerAction(userText, name)) {
    return { ok: false, reason: 'no-action-intent', command: name };
  }
  return { ok: true, command: name, args: argsCheck.args, entry: matches[0] };
}

// Cooldown owner propio, más estricto que confirm (120 s, 3/hora
// por usuario+chat), en memoria, además del general al ejecutar.
const ownerLog = new Map();
export function checkIa2OwnerCooldown(key, now = Date.now()) {
  const times = (ownerLog.get(key) || []).filter((t) => now - t < 3_600_000);
  ownerLog.set(key, times);
  const last = times[times.length - 1];
  if (last && now - last < IA2_OWNER_COOLDOWN_MS) {
    return { ok: false, reason: 'owner-cooldown', waitSeconds: Math.ceil((IA2_OWNER_COOLDOWN_MS - (now - last)) / 1000) };
  }
  if (times.length >= IA2_OWNER_MAX_PER_HOUR) {
    return { ok: false, reason: 'owner-hourly-limit', waitSeconds: Math.ceil((3_600_000 - (now - times[0])) / 1000) };
  }
  return { ok: true };
}
export function recordIa2OwnerExecution(key, now = Date.now()) {
  const times = (ownerLog.get(key) || []).filter((t) => now - t < 3_600_000);
  times.push(now);
  ownerLog.set(key, times);
  if (ownerLog.size > 500) {
    for (const [k, v] of ownerLog) if (!v.length) ownerLog.delete(k);
  }
}

// Ejecuta tras confirmación reforzada válida: revalida isROwner,
// lista blanca, args y permisos con quien confirmó, cooldowns
// (owner + general) y reinyecta clonando la clave real del mensaje
// ORIGINAL guardada en el registro (quien pidió = quien confirmó,
// ya comprobado por el registro de botones), sin menciones ni
// citado: ningún objetivo viaja por esta vía.
export async function executeIa2OwnerCommand({
  conn, m, original, intent, entries, ctx, audit, beforeEmit,
  now = Date.now()
} = {}) {
  const doAudit = (event, command, reason, argsLength = 0) => {
    try { audit?.({ event, command: command || null, reason: reason || null, argsLength }); } catch {}
  };
  const validation = validateIa2OwnerCommand({
    command: intent?.command, args: intent?.args, entries, ctx,
    fromConfirm: true
  });
  if (!validation.ok) {
    doAudit('owner-rejected', validation.command, validation.reason);
    return validation;
  }
  const { command, args } = validation;
  const cooldownKey = `${m?.sender || ''}|${m?.chat || ''}`;
  if (!m?.sender || !m?.chat || !original?.key?.remoteJid) {
    doAudit('owner-rejected', command, 'no-identity');
    return { ok: false, reason: 'no-identity', command };
  }
  const ownerCooldown = checkIa2OwnerCooldown(cooldownKey, now);
  if (!ownerCooldown.ok) {
    doAudit('owner-rejected', command, ownerCooldown.reason);
    return { ...ownerCooldown, command };
  }
  const generalCooldown = checkIa2Cooldown(cooldownKey, now);
  if (!generalCooldown.ok) {
    doAudit('owner-rejected', command, generalCooldown.reason);
    return { ...generalCooldown, command };
  }
  const commandText = `.${command}${args ? ` ${args}` : ''}`;
  // contextInfo vacío explícito: sin menciones y sin citado, aunque
  // el mensaje original citara a alguien.
  const reinjected = buildIa2ReinjectedMessage(original, commandText, now, {});
  if (!reinjected || !conn?.ev?.emit) {
    doAudit('owner-rejected', command, 'reinject-failed');
    return { ok: false, reason: 'reinject-failed', command };
  }
  recordIa2OwnerExecution(cooldownKey, now);
  recordIa2Execution(cooldownKey, now);
  doAudit('owner-confirmed', command, null, args.length);
  try { await beforeEmit?.(commandText); } catch {}
  conn.ev.emit('messages.upsert', { messages: [reinjected], type: 'append' });
  return { ok: true, command, args, commandText, message: reinjected };
}
