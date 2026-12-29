import {phoneOf, phoneJidFor, mentionJidFor, sameUserJid, resolveDisplayUser} from '../src/libraries/lid.js';

// .kick unificado (2026-12-29): una sola persona por uso (cita, @tag o
// número), motivo opcional, cooldown entre kicks por admin+grupo y
// cooldown por destino que CRECE con cada error (sin reintentos: un
// solo intento por uso). Filtros LID completos: el participante se
// busca por id/phoneNumber/lid, teléfono resuelto (caché + mapeo
// persistido) y se expulsa por su id real en el grupo. Protegidos: el
// bot, el owner del bot, el superadmin del grupo y los admins (salvo
// que quien lo pide sea el owner del bot). .kick2 es el mismo handler
// en modo silencioso (sin aviso de motivo ni de éxito).
const ADMIN_COOLDOWN_MS = 60 * 1000;
const TARGET_BASE_MS = 5 * 60 * 1000;
const TARGET_MAX_MS = 60 * 60 * 1000;
const state = global.__kickState || (global.__kickState = {admin: new Map(), target: new Map()});
const isUserJid = (jid) => /@(s\.whatsapp\.net|c\.us|lid)$/.test(String(jid || ''));
const bareJid = (jid) => String(jid || '').replace(/:\d+@/, '@');

const handler = async (m, {conn, participants, command, usedPrefix, text}) => {
  const idioma = global.db.data.users[m.sender].language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.grupos_eliminar;
  const silent = /2$/.test(command || '');

  const restrict = global.db.data.settings[conn.user.jid]?.restrict || global.db.data.settings[conn.user.id]?.restrict;
  if (!restrict) throw `${tradutor.texto1[0]} (*_restrict_*), ${tradutor.texto1[1]}`;

  // Una sola persona: @tag, cita o número tecleado. Cita + @tag de la
  // misma persona cuenta como una; dos personas se rechazan. Con
  // @tag/cita el resto del texto es el motivo; con número, el primer
  // token es el número y el resto el motivo.
  const mentioned = [...new Set((m.mentionedJid || []).filter(isUserJid))];
  let quotedSender = null;
  try {
    quotedSender = m.quoted ? await m.quoted.sender : null;
  } catch { /* cita sin remitente resoluble */ }
  if (quotedSender && !isUserJid(quotedSender)) quotedSender = null;
  const candidates = [];
  for (const jid of [...mentioned, ...(quotedSender ? [quotedSender] : [])]) {
    const phone = phoneJidFor(conn, jid);
    const dup = candidates.some((c) => sameUserJid(c, jid) || (phone && phoneJidFor(conn, c) === phone));
    if (!dup) candidates.push(jid);
  }
  if (candidates.length > 1) throw tradutor.texto10;

  let candidateJid = candidates[0] ? bareJid(candidates[0]) : null;
  let number = '';
  let reason = '';
  const rawText = String(text || '').trim();
  if (candidateJid) {
    let rest = rawText;
    for (const jid of mentioned) rest = rest.split('@' + phoneOf(jid)).join(' ');
    reason = rest.replace(/\s+/g, ' ').trim();
    number = phoneOf(phoneJidFor(conn, candidateJid) || '');
    if (!/^\d{7,15}$/.test(number)) number = '';
  } else {
    const match = rawText.match(/^\+?([\d][\d\s().-]*\d|\d)(?:\s+([\s\S]*))?$/);
    if (!match) {
      const kicktext = `${tradutor.texto2} _${usedPrefix + command} @${global.suittag}_`;
      return m.reply(kicktext, m.chat, {mentions: conn.parseMention(kicktext)});
    }
    number = match[1].replace(/[^0-9]/g, '');
    reason = (match[2] || '').trim();
    if (!/^\d{7,15}$/.test(number)) throw tradutor.texto13;
    candidateJid = number + '@s.whatsapp.net';
  }

  // Participante real en el grupo, por todas sus formas. Nunca por los
  // dígitos de un LID opaco como si fueran teléfono.
  const memberForms = (participants || []).map((p) => ({
    p,
    phone: phoneJidFor(conn, p),
    mention: mentionJidFor(conn, p),
    forms: [p.id, p.phoneNumber, p.lid].filter(Boolean),
  }));
  const member = memberForms.find((x) =>
    x.forms.some((f) => sameUserJid(f, candidateJid)) ||
    (number && x.phone && phoneOf(x.phone) === number));

  const display = member && !number
    ? await resolveDisplayUser(conn, member.p).catch(() => null)
    : null;
  const label = number ? '@' + number : (display?.label || '@usuario');
  const labelMention = member?.mention || display?.mentionJid || candidateJid;

  if (!member) {
    const msg = `${tradutor.texto7[0]} ${label} ${tradutor.texto7[1]}`;
    return m.reply(msg, m.chat, {mentions: [labelMention]});
  }

  // Protecciones: bot, uno mismo, owner del bot, superadmin y admins.
  const targetForms = [...member.forms, member.phone].filter(Boolean);
  const isBot = targetForms.some((f) =>
    sameUserJid(f, conn.user.jid) || sameUserJid(f, conn.user.lid) || sameUserJid(f, conn.user.id));
  if (isBot) return m.reply(tradutor.texto4);
  const ownerNumbers = (global.owner || []).map((o) => phoneOf(Array.isArray(o) ? o[0] : o)).filter(Boolean);
  const targetNumber = number || phoneOf(member.phone || '');
  const senderNumber = phoneOf(phoneJidFor(conn, m.sender) || '');
  const senderIsOwner = ownerNumbers.includes(senderNumber);
  const targetIsOwner = ownerNumbers.includes(targetNumber);
  const isSelf = targetForms.some((f) => sameUserJid(f, m.sender));
  if (isSelf || targetIsOwner || member.p.admin === 'superadmin' || (member.p.admin && !senderIsOwner)) {
    const msg = tradutor.texto11.replace('@user', label);
    return m.reply(msg, m.chat, {mentions: [labelMention]});
  }

  // Cooldowns: entre kicks del admin y por destino tras errores.
  const now = Date.now();
  const botKey = conn.user.jid || conn.user.id || '';
  const adminKey = `${botKey}|${m.chat}|${m.sender}`;
  const targetKey = `${botKey}|${m.chat}|${bareJid(member.p.id)}`;
  const lastAdmin = state.admin.get(adminKey) || 0;
  if (now - lastAdmin < ADMIN_COOLDOWN_MS) {
    throw tradutor.texto9.replace('@seg', Math.ceil((ADMIN_COOLDOWN_MS - (now - lastAdmin)) / 1000));
  }
  const targetState = state.target.get(targetKey);
  if (targetState && now < targetState.until) {
    throw tradutor.texto12.replace('@seg', Math.ceil((targetState.until - now) / 1000));
  }
  if (state.admin.size > 500) {
    for (const [k, v] of state.admin) if (now - v > ADMIN_COOLDOWN_MS) state.admin.delete(k);
  }
  if (state.target.size > 500) {
    for (const [k, v] of state.target) if (now > v.until) state.target.delete(k);
  }
  state.admin.set(adminKey, now);

  if (reason && !silent) {
    const t = tradutor.texto14;
    const adminLabel = senderNumber ? '@' + senderNumber : '@admin';
    const reasonMessage = `╭─⬣「 🚫 *${t[0]}* 🚫 」⬣\n│\n├❯ *${t[1]}:* ${label}\n├❯ *${t[2]}:* ${t[3]}\n├❯ *${t[4]}:* ${reason}\n├❯ *Admin:* ${adminLabel}\n│\n╰─⬣ *${t[5]}* ⬣`;
    await conn.sendMessage(m.chat, {text: reasonMessage, mentions: [labelMention, m.sender]});
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  // Un solo intento: ante cualquier error no se reintenta y el
  // cooldown de ese destino crece (5, 10, 20, 40, 60 min máx).
  const fail = (status) => {
    const errors = (targetState?.errors || 0) + 1;
    const wait = Math.min(TARGET_BASE_MS * 2 ** (errors - 1), TARGET_MAX_MS);
    state.target.set(targetKey, {errors, until: Date.now() + wait});
    const msg = tradutor.texto12.replace('@seg', Math.ceil(wait / 1000));
    return m.reply(`${tradutor.texto8}\n${msg}`, m.chat, {mentions: [labelMention]});
  };

  try {
    const response = await conn.groupParticipantsUpdate(m.chat, [bareJid(member.p.id)], 'remove');
    const status = String(response?.[0]?.status || '');
    if (status === '200') {
      state.target.delete(targetKey);
      if (silent) return;
      const msg = `${tradutor.texto5[0]} ${label} ${tradutor.texto5[1]}`;
      return m.reply(msg, m.chat, {mentions: [labelMention]});
    }
    if (status === '404') {
      const msg = `${tradutor.texto7[0]} ${label} ${tradutor.texto7[1]}`;
      return m.reply(msg, m.chat, {mentions: [labelMention]});
    }
    return fail(status);
  } catch {
    return fail('error');
  }
};

handler.help = ['kick', 'kick2'];
handler.tags = ['group'];
handler.command = /^(kick2?|expulsar|eliminar|echar2?|hechar2|sacar2?)$/i;
handler.admin = handler.group = handler.botAdmin = true;

export default handler;
