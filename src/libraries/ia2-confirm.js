// Comandos de grupo/admin y economía con confirmación por .ia2
// (Fase 5, 2026-12-14).
//
// La IA (Dola) sigue sin ejecutar nada: solo propone la intención
// estricta de la Fase 2 (bloque ia2-action, claves accion/comando/
// args; cualquier sender/jid/chat/owner/admin/target extra rechaza
// todo en parseIa2Intent). Si el comando es clase 'confirm' del
// catálogo (Fase 1: admin/botAdmin/grupo o destructivo/economía) y
// está en la lista segura de esta fase, el bot NO lo ejecuta: muestra
// una secuencia de dos mensajes (resumen claro de acción + objetivo
// y botones Confirmar/Cancelar generados por el bot, Fase 3) que
// expira en ~5 minutos. Solo el mismo usuario que pidió puede
// confirmar; cancelar, vencer, texto libre u otro usuario tocando no
// ejecuta nada. Al confirmar se REVALIDA todo con la identidad real
// de quien tocó (permisos admin/botAdmin/grupo/premium/etc. del
// handler en ese momento, objetivo protegido, objetivo sigue en el
// grupo, args estrictos, cooldown) y se reinyecta por el handler
// completo clonando la clave REAL del mensaje original.
//
// OBJETIVO (regla dura): solo sale de la mención real o del citado
// real del mensaje original, leídos del contextInfo crudo de
// WhatsApp. Jamás de la IA, del JSON, de los args ni del texto:
// m.mentionedJid NO se usa porque su getter parsea "@número" del
// texto (eso sería un objetivo inventado por texto). Un número
// pelado en args (promote lo aceptaría a mano) se rechaza aquí.
// Objetivo = bot siempre rechazado; objetivo = owner rechazado en
// kick/warn/demote/rob; objetivo = uno mismo rechazado. Denegados
// absolutos y todo owner/rowner/mods siguen fuera también con
// confirmación, aunque confirme el owner.
//
// No todo 'confirm' entra: masivos o de terceros (kicknum por
// prefijo, add por números, nowa enumerando números, inspect con
// código de invitación, unreg con número de serie, request al
// owner) quedan fuera de la IA aunque sean clase confirm; se
// escriben a mano. Fallar cerrado en todo.
//
// Auditoría al panel (Errores, [IA2-AUDIT]) confirm-shown /
// confirm-confirmed / confirm-cancelled / confirm-rejected con
// comando, motivo y longitud de args: sin objetivo, sin teléfonos,
// sin args, sin logs en consola. Cooldown propio más estricto que
// el allow: 60 s entre confirmaciones ejecutadas y tope 5/hora por
// usuario+chat, además del cooldown general de la Fase 2.

import { ia2UserCanUse, IA2_ABSOLUTE_DENY_NAMES } from './ia2-catalog.js';
import {
  buildIa2ReinjectedMessage,
  checkIa2Cooldown,
  recordIa2Execution,
  sanitizeIa2Args,
  userAsksIa2Action
} from './ia2-exec.js';
import { ia2SameUser } from './ia2-buttons.js';

export const IA2_CONFIRM_COOLDOWN_MS = 60_000;
export const IA2_CONFIRM_MAX_PER_HOUR = 5;
const COMMAND_RE = /^[a-z0-9][a-z0-9_+-]{0,31}$/;
const HARD_DENY = new Set([
  ...IA2_ABSOLUTE_DENY_NAMES,
  'ia', 'ia2', 'gemini', 'ask', 'openai', 'chatgpt', 'mystic',
  'mysticbot', 'exec', '=>', '>', '$', 'spamwa', 'spam', 'fake',
  'rvo', 'readvo', 'readviewonce', 'exploit', 'delmemoryia', 'dla',
  'calc', 'enable', 'disable', 'setprimary', 'delprimary',
  // Confirm en el catálogo pero nunca por IA (masivo/terceros/
  // sensible): solo a mano.
  'kicknum', 'listnum', 'listanum', 'add', 'agregar', 'nowa',
  'inspect', 'unreg', 'unregister', 'request', 'solicitud',
  'reportes', 'reporte', 'sugerencia', 'reports', 'report',
  'suggest', 'resetuser', 'deletedatauser', 'restablecerdatos'
]);

// Objetivo obligatorio: mención real o citado real del original.
const TARGET_COMMANDS = new Set([
  'kick', 'expulsar', 'eliminar', 'echar', 'sacar',
  'kick2', 'echar2', 'hechar2', 'sacar2',
  'promote', 'daradmin', 'darpoder',
  'demote', 'quitarpoder', 'quitaradmin',
  'warn', 'advertir', 'advertencia', 'warning',
  'unwarn', 'delwarn', 'deladvertir', 'deladvertencia', 'delwarning',
  'transfer', 'payxp', 'darxp', 'transferir',
  'rob', 'robar',
  'pvp', 'suit', 'suitpvp'
]);
// Citado obligatorio: el mensaje citado ES el objeto de la acción.
const QUOTED_COMMANDS = new Set([
  'del', 'delete',
  'setimagen', 'setppgc', 'setppgrup', 'setppgroup'
]);
// Sin objetivo: grupo/economía propia, args estrictos por comando.
const NO_TARGET_COMMANDS = new Set([
  'group', 'grupo', 'revoke', 'resetlink',
  'setname', 'setdesc', 'setwelcome', 'setbye',
  'hidetag', 'notificar', 'notify', 'tag',
  'tagall', 'invocar', 'invocacion', 'todos',
  'fantasmas', 'verfantasmas', 'sider', 'listwarn',
  'admins', 'staff', 'infogrup', 'infogrupo', 'groupinfo',
  'grupinfo', 'infogroup', 'infogc', 'link', 'linkgroup',
  'buy', 'buyall', 'shop', 'tienda',
  'vender', 'sell', 'inventario', 'inv',
  'depositar', 'deposit', 'retirar', 'withdraw', 'banco', 'bank',
  'slot', 'crime', 'delttt', 'deltt', 'delxo', 'deltictactoe',
  'lang', 'langgroup', 'verificar', 'verify', 'register', 'reg',
  'registrar', 'afk', 'cofregrupal', 'cofregrupo', 'guildchest',
  'topgremio', 'topguild', 'gitclone', 'ss', 'ssf', 'ssweb',
  'sswebf', 'dropmail'
]);
// Objetivo owner protegido (además del bot, protegido siempre).
const OWNER_PROTECTED = new Set([
  'kick', 'expulsar', 'eliminar', 'echar', 'sacar',
  'kick2', 'echar2', 'hechar2', 'sacar2',
  'warn', 'advertir', 'advertencia', 'warning',
  'demote', 'quitarpoder', 'quitaradmin',
  'rob', 'robar'
]);
// En grupo, al confirmar el objetivo debe seguir siendo participante.
const PARTICIPANT_REQUIRED = new Set([
  'kick', 'expulsar', 'eliminar', 'echar', 'sacar',
  'kick2', 'echar2', 'hechar2', 'sacar2',
  'promote', 'daradmin', 'darpoder',
  'demote', 'quitarpoder', 'quitaradmin',
  'warn', 'advertir', 'advertencia', 'warning',
  'unwarn', 'delwarn', 'deladvertir', 'deladvertencia', 'delwarning',
  'rob', 'robar', 'pvp', 'suit', 'suitpvp'
]);

export function ia2ConfirmKind(command) {
  const name = String(command || '').toLowerCase();
  if (TARGET_COMMANDS.has(name)) return 'target';
  if (QUOTED_COMMANDS.has(name)) return 'quoted';
  if (NO_TARGET_COMMANDS.has(name)) return 'none';
  return null;
}

const USER_JID_RE = /^(\d{5,20})(?::\d+)?@(s\.whatsapp\.net|lid|c\.us)$/;
export function normalizeIa2UserJid(jid) {
  const match = USER_JID_RE.exec(String(jid || '').trim());
  if (!match) return null;
  return `${match[1]}@${match[2] === 'c.us' ? 's.whatsapp.net' : match[2]}`;
}

// Contextos crudos del mensaje real (m.message.*.contextInfo). Solo
// de ahí salen menciones y citado: nunca de m.mentionedJid (parsea
// el texto) ni de m.quoted.sender sin stanza (puede caer al chat).
function rawContextInfos(m) {
  const contexts = [];
  const msg = m?.message || {};
  for (const value of Object.values(msg)) {
    const ctx = value && typeof value === 'object' ? value.contextInfo : null;
    if (ctx && typeof ctx === 'object') contexts.push(ctx);
  }
  return contexts;
}

// Objetivo real del mensaje original o rechazo. Devuelve
// { target, source, quoted } con quoted saneado (stanza/participant/
// remoteJid/quotedMessage) para reinyectar, o { error }.
export function extractIa2RealTarget(m, lidMapping = {}) {
  const chat = m?.chat || m?.key?.remoteJid || '';
  const mentioned = [];
  let quoted = null;
  let quotedParticipant = null;
  for (const ctx of rawContextInfos(m)) {
    if (Array.isArray(ctx.mentionedJid)) {
      for (const jid of ctx.mentionedJid) {
        const normalized = normalizeIa2UserJid(jid);
        if (normalized) mentioned.push(normalized);
      }
    }
    if (ctx.quotedMessage && ctx.stanzaId) {
      // Citado de otro chat no vale como objetivo aquí.
      if (ctx.remoteJid && chat && ctx.remoteJid !== chat) {
        return { error: 'quoted-other-chat' };
      }
      quoted = {
        stanzaId: String(ctx.stanzaId),
        ...(ctx.participant ? { participant: String(ctx.participant) } : {}),
        remoteJid: ctx.remoteJid || chat,
        quotedMessage: ctx.quotedMessage
      };
      quotedParticipant = normalizeIa2UserJid(ctx.participant);
    }
  }
  // Menciones distintas entre sí (formas LID/PN del mismo usuario se
  // funden): más de un objetivo = ambiguo, no se adivina.
  const distinct = [];
  for (const jid of mentioned) {
    if (!distinct.some((d) => ia2SameUser([d], [jid], lidMapping))) {
      distinct.push(jid);
    }
  }
  if (distinct.length > 1) return { error: 'ambiguous-target' };
  const mentionTarget = distinct[0] || null;
  if (mentionTarget && quotedParticipant &&
      !ia2SameUser([mentionTarget], [quotedParticipant], lidMapping)) {
    return { error: 'ambiguous-target' };
  }
  const target = mentionTarget || quotedParticipant;
  if (!target) return { error: 'no-real-target', quoted };
  return {
    target,
    source: mentionTarget ? 'mention' : 'quoted',
    quoted
  };
}

// Args estrictos por comando confirm. Además del saneo general de la
// Fase 2 (sin JID/menciones/prefijos/saltos), aquí: nada de números
// pelados largos que un plugin pudiera tomar como objetivo (promote
// acepta número a mano; por IA el objetivo solo es mención/citado),
// y formas cerradas donde el comando mueve economía o cambia estado.
export function validateIa2ConfirmArgs(command, rawArgs) {
  const name = String(command || '').toLowerCase();
  const check = sanitizeIa2Args(rawArgs || '');
  if (!check.ok) return check;
  const args = check.args;
  const bad = { ok: false, reason: 'bad-confirm-args' };
  if (/\d{7,}/.test(args)) return bad;
  const kind = ia2ConfirmKind(name);
  if (kind === 'target') {
    if (['transfer', 'payxp', 'darxp', 'transferir'].includes(name)) {
      // Solo tipo + cantidad; el destinatario es la mención/citado.
      if (!/^(limit|exp) [1-9]\d{0,8}$/i.test(args)) return bad;
      return { ok: true, args: args.toLowerCase() };
    }
    if (['rob', 'robar', 'pvp', 'suit', 'suitpvp'].includes(name)) {
      if (args) return bad;
      return { ok: true, args: '' };
    }
    // kick/promote/demote/warn/unwarn: args = motivo libre corto o
    // nada (promote/demote lo ignoran; el bot pone su propio texto
    // interno al reinyectar si hace falta, nunca un número).
    if (args.length > 120) return bad;
    return { ok: true, args };
  }
  if (kind === 'quoted') {
    if (args) return bad;
    return { ok: true, args: '' };
  }
  switch (name) {
    case 'group': case 'grupo':
      if (!/^(abrir|cerrar|open|close|abierto|cerrado)$/i.test(args)) return bad;
      return { ok: true, args: args.toLowerCase() };
    case 'revoke': case 'resetlink':
    case 'fantasmas': case 'verfantasmas': case 'sider':
    case 'listwarn': case 'admins': case 'staff':
    case 'infogrup': case 'infogrupo': case 'groupinfo':
    case 'grupinfo': case 'infogroup': case 'infogc':
    case 'link': case 'linkgroup':
    case 'buyall': case 'shop': case 'tienda':
    case 'inventario': case 'inv': case 'banco': case 'bank':
    case 'crime': case 'delttt': case 'deltt': case 'delxo':
    case 'deltictactoe': case 'verificar': case 'verify':
    case 'register': case 'reg': case 'registrar':
    case 'cofregrupal': case 'cofregrupo': case 'guildchest':
    case 'topgremio': case 'topguild': case 'dropmail':
      if (args) return bad;
      return { ok: true, args: '' };
    case 'setname': case 'setdesc': case 'setwelcome': case 'setbye':
      if (!args || args.length > 200) return bad;
      return { ok: true, args };
    case 'hidetag': case 'notificar': case 'notify': case 'tag':
    case 'tagall': case 'invocar': case 'invocacion': case 'todos':
    case 'afk':
      if (args.length > 300) return bad;
      return { ok: true, args };
    case 'buy':
      if (!/^((limit|limite|limites|diamante|diamantes|potion|pocion|pociones|potions|boost|impulso|expboost|boostexp|boostxp)( [1-9]\d{0,5})?|[1-9]\d{0,5})$/i.test(args)) return bad;
      return { ok: true, args: args.toLowerCase() };
    case 'vender': case 'sell':
      if (!/^[a-z][a-z0-9_-]{1,30}( [1-9]\d{0,5})?$/i.test(args)) return bad;
      return { ok: true, args: args.toLowerCase() };
    case 'depositar': case 'deposit': case 'retirar': case 'withdraw':
      if (!/^(all|[1-9]\d{0,9})$/i.test(args)) return bad;
      return { ok: true, args: args.toLowerCase() };
    case 'slot':
      if (!/^[1-9]\d{2,8}$/.test(args)) return bad;
      return { ok: true, args };
    case 'lang': case 'langgroup':
      if (!/^(es|en|pt-br|fr|ar|ru)$/i.test(args)) return bad;
      return { ok: true, args: args.toLowerCase() };
    case 'gitclone':
      if (!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+(\.git)?$/i.test(args)) return bad;
      return { ok: true, args };
    case 'ss': case 'ssf': case 'ssweb': case 'sswebf':
      if (!/^https?:\/\/[^\s]+$/i.test(args) || args.length > 300) return bad;
      return { ok: true, args };
    default:
      return bad;
  }
}

// Puerta de intención para confirm: además de la de la Fase 2,
// verbos de grupo/admin/economía. Preguntas de cómo/qué comandos
// siguen sin ejecutar (userAsksIa2Action ya las corta).
const CONFIRM_ACTION_RE = /\b(expulsa|expulsar|echa|echar|saca|sacar|elimina|eliminar|promueve|promover|degrada|degradar|quita|quitar|advierte|advertir|advertencia|cierra|cerrar|abre|abrir|revoca|revocar|cambia|cambiar|transfiere|transferir|roba|robar|compra|comprar|vende|vender|deposita|depositar|retira|retirar|apuesta|apostar|borra|borrar|notifica|notificar|invoca|invocar|kick|promote|demote|warn|unwarn|close|open|transfer|buy|sell|deposit|withdraw|remove|expel|ban)\b/;
export function userAsksIa2ConfirmAction(userText, command) {
  if (userAsksIa2Action(userText, command)) return true;
  const text = String(userText || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!text) return false;
  if (/\b(que comandos|cuales comandos|como se usa|como uso|como funciona|para que sirve|que es|explica|explicame|recomienda|what commands|how do i use|how does|explain|recommend)\b/.test(text)) {
    return false;
  }
  return CONFIRM_ACTION_RE.test(text);
}

// Valida una intención confirm ANTES de mostrar la confirmación (y
// otra vez al confirmar, con fromConfirm y el objetivo ya extraído
// del mensaje original guardado en el registro). ctx y senderForms/
// botForms/ownerForms salen SOLO del handler y del mensaje real.
export function validateIa2ConfirmCommand({
  command, args, entries, ctx, userText, targetInfo,
  senderForms = [], botForms = [], ownerForms = [],
  lidMapping = {}, fromConfirm = false
} = {}) {
  const name = String(command || '').toLowerCase();
  if (!COMMAND_RE.test(name)) return { ok: false, reason: 'bad-command-name' };
  if (HARD_DENY.has(name)) return { ok: false, reason: 'hard-deny', command: name };
  const kind = ia2ConfirmKind(name);
  if (!kind) return { ok: false, reason: 'confirm-not-allowed', command: name };
  const argsCheck = validateIa2ConfirmArgs(name, args || '');
  if (!argsCheck.ok) return { ok: false, reason: argsCheck.reason, command: name };
  const matches = (entries || []).filter((e) => (e.names || []).includes(name));
  if (!matches.length) return { ok: false, reason: 'unknown-command', command: name };
  for (const entry of matches) {
    if (entry.absoluteDeny) return { ok: false, reason: 'hard-deny', command: name };
    if (entry.aiClass !== 'confirm') {
      return { ok: false, reason: `class-${entry.aiClass}`, command: name };
    }
    if (entry.owner || entry.rowner || entry.mods || entry.customPrefix) {
      return { ok: false, reason: 'hard-deny', command: name };
    }
    if (!ia2UserCanUse(entry, ctx || {})) {
      return { ok: false, reason: 'not-usable', command: name };
    }
  }
  // langgroup no declara admin en el plugin pero lo exige dentro:
  // por IA se exige igual antes de mostrar confirmación.
  if (name === 'langgroup' && !(ctx?.isGroup && ctx?.isAdmin)) {
    return { ok: false, reason: 'not-usable', command: name };
  }
  if (!fromConfirm && !userAsksIa2ConfirmAction(userText, name)) {
    return { ok: false, reason: 'no-action-intent', command: name };
  }
  let target = null;
  let quoted = targetInfo?.quoted || null;
  if (kind === 'target') {
    if (!targetInfo?.target) {
      return { ok: false, reason: targetInfo?.error || 'no-real-target', command: name };
    }
    target = normalizeIa2UserJid(targetInfo.target);
    if (!target) return { ok: false, reason: 'no-real-target', command: name };
    if (ia2SameUser([target], senderForms, lidMapping)) {
      return { ok: false, reason: 'target-self', command: name };
    }
    if (botForms.length && ia2SameUser([target], botForms, lidMapping)) {
      return { ok: false, reason: 'target-bot', command: name };
    }
    if (OWNER_PROTECTED.has(name) && ownerForms.length &&
        ia2SameUser([target], ownerForms, lidMapping)) {
      return { ok: false, reason: 'target-owner', command: name };
    }
  }
  if (kind === 'quoted') {
    if (!quoted?.stanzaId || !quoted?.quotedMessage) {
      return { ok: false, reason: 'no-quoted-message', command: name };
    }
    const quotedParticipant = normalizeIa2UserJid(quoted.participant);
    // Borrar/cambiar foto citando al bot: el plugin manda; pero el
    // objetivo protegido bot no se toca por IA en del.
    if (name === 'del' || name === 'delete') {
      if (quotedParticipant && botForms.length &&
          ia2SameUser([quotedParticipant], botForms, lidMapping)) {
        return { ok: false, reason: 'target-bot', command: name };
      }
    }
    target = quotedParticipant;
  }
  return {
    ok: true, command: name, args: argsCheck.args, kind, target,
    source: targetInfo?.source || null, quoted, entry: matches[0]
  };
}

// Cooldown confirm propio (60 s, 5/hora por usuario+chat), en
// memoria, además del general allow de la Fase 2 al ejecutar.
const confirmLog = new Map();
export function checkIa2ConfirmCooldown(key, now = Date.now()) {
  const times = (confirmLog.get(key) || []).filter((t) => now - t < 3_600_000);
  confirmLog.set(key, times);
  const last = times[times.length - 1];
  if (last && now - last < IA2_CONFIRM_COOLDOWN_MS) {
    return { ok: false, reason: 'confirm-cooldown', waitSeconds: Math.ceil((IA2_CONFIRM_COOLDOWN_MS - (now - last)) / 1000) };
  }
  if (times.length >= IA2_CONFIRM_MAX_PER_HOUR) {
    return { ok: false, reason: 'confirm-hourly-limit', waitSeconds: Math.ceil((3_600_000 - (now - times[0])) / 1000) };
  }
  return { ok: true };
}
export function recordIa2ConfirmExecution(key, now = Date.now()) {
  const times = (confirmLog.get(key) || []).filter((t) => now - t < 3_600_000);
  times.push(now);
  confirmLog.set(key, times);
  if (confirmLog.size > 500) {
    for (const [k, v] of confirmLog) if (!v.length) confirmLog.delete(k);
  }
}

// ¿Sigue el objetivo en el grupo? participants viene del handler
// (groupMetadata real). Sin lista (privado o metadata caída) solo
// se exige donde el comando es de grupo con objetivo: ahí sin
// participantes no se puede revalidar y se falla cerrado si el
// llamador pasa participants explícitamente vacío en grupo.
export function ia2TargetStillParticipant(command, target, participants, lidMapping = {}) {
  if (!PARTICIPANT_REQUIRED.has(String(command || '').toLowerCase())) return true;
  if (!Array.isArray(participants)) return true;
  const forms = (participants || []).flatMap((p) =>
    [p?.id, p?.phoneNumber, p?.lid].filter(Boolean));
  return forms.some((f) => ia2SameUser([target], [f], lidMapping));
}

// Texto reinyectado: comando + args validados. promote/demote
// necesitan texto no vacío para no caer en su uso (el objetivo va
// en mentionedJid del contextInfo, no en el texto); unwarn solo
// lee parseMention(text) o citado, así que lleva la mención del
// objetivo ya validado en el texto interno reinyectado, igual que
// si el usuario lo hubiera escrito a mano mencionándolo.
export function ia2ConfirmCommandText({ command, args, target }) {
  let suffix = args || '';
  if (['promote', 'daradmin', 'darpoder', 'demote', 'quitarpoder', 'quitaradmin'].includes(command) && !suffix) {
    suffix = 'admin';
  }
  if (['unwarn', 'delwarn', 'deladvertir', 'deladvertencia', 'delwarning'].includes(command) && target) {
    suffix = `@${String(target).split('@')[0].split(':')[0]}${suffix ? ` ${suffix}` : ''}`;
  }
  return `.${command}${suffix ? ` ${suffix}` : ''}`;
}

// Ejecuta tras confirmación válida: revalida clase/permisos/
// objetivo/args con quien confirmó, cooldowns (confirm + general)
// y reinyecta clonando la clave real del mensaje ORIGINAL guardada
// en el registro (identidad de quien pidió = quien confirmó, ya
// comprobado por el registro de botones), con mentionedJid solo
// del objetivo validado y el citado real si lo había.
export async function executeIa2ConfirmedCommand({
  conn, m, original, intent, entries, ctx, audit, beforeEmit,
  senderForms = [], botForms = [], ownerForms = [], lidMapping = {},
  participants, now = Date.now()
} = {}) {
  const doAudit = (event, command, reason, argsLength = 0) => {
    try { audit?.({ event, command: command || null, reason: reason || null, argsLength }); } catch {}
  };
  const validation = validateIa2ConfirmCommand({
    command: intent?.command, args: intent?.args, entries, ctx,
    targetInfo: { target: intent?.target, source: intent?.source, quoted: intent?.quoted },
    senderForms, botForms, ownerForms, lidMapping, fromConfirm: true
  });
  if (!validation.ok) {
    doAudit('confirm-rejected', validation.command, validation.reason);
    return validation;
  }
  const { command, args, target, quoted } = validation;
  if (ctx?.isGroup && !ia2TargetStillParticipant(command, target, participants, lidMapping)) {
    doAudit('confirm-rejected', command, 'target-gone');
    return { ok: false, reason: 'target-gone', command };
  }
  const cooldownKey = `${m?.sender || ''}|${m?.chat || ''}`;
  if (!m?.sender || !m?.chat || !original?.key?.remoteJid) {
    doAudit('confirm-rejected', command, 'no-identity');
    return { ok: false, reason: 'no-identity', command };
  }
  const confirmCooldown = checkIa2ConfirmCooldown(cooldownKey, now);
  if (!confirmCooldown.ok) {
    doAudit('confirm-rejected', command, confirmCooldown.reason);
    return { ...confirmCooldown, command };
  }
  const generalCooldown = checkIa2Cooldown(cooldownKey, now);
  if (!generalCooldown.ok) {
    doAudit('confirm-rejected', command, generalCooldown.reason);
    return { ...generalCooldown, command };
  }
  const commandText = ia2ConfirmCommandText({ command, args, target });
  const contextInfo = {
    ...(quoted ? {
      stanzaId: quoted.stanzaId,
      ...(quoted.participant ? { participant: quoted.participant } : {}),
      remoteJid: quoted.remoteJid,
      quotedMessage: quoted.quotedMessage
    } : {}),
    ...(target ? { mentionedJid: [target] } : {})
  };
  const reinjected = buildIa2ReinjectedMessage(
    original, commandText, now,
    Object.keys(contextInfo).length ? contextInfo : undefined
  );
  if (!reinjected || !conn?.ev?.emit) {
    doAudit('confirm-rejected', command, 'reinject-failed');
    return { ok: false, reason: 'reinject-failed', command };
  }
  recordIa2ConfirmExecution(cooldownKey, now);
  recordIa2Execution(cooldownKey, now);
  doAudit('confirm-confirmed', command, null, args.length);
  try { await beforeEmit?.(commandText); } catch {}
  conn.ev.emit('messages.upsert', { messages: [reinjected], type: 'append' });
  return { ok: true, command, args, target, commandText, message: reinjected };
}
