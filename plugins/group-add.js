const {generateWAMessageFromContent, proto, getBinaryNodeChild, getBinaryNodeChildren} = await import('baileys');
import fetch from 'node-fetch';
import {phoneOf, phoneJidFor, mentionJidFor, sameUserJid} from '../src/libraries/lid.js';

// .add endurecido (2026-12-29): un solo número por uso, cooldown por
// admin+grupo y por destino, verificación de miembro con LID persistido,
// JID real de onWhatsApp e invitación privada solo si WhatsApp entrega
// add_request (privacidad) y el destino no está bloqueado por el bot.
const COOLDOWN_MS = 60 * 1000;
const TARGET_COOLDOWN_MS = 5 * 60 * 1000;
const cooldowns = global.__addCooldowns || (global.__addCooldowns = new Map());

const handler = async (m, {conn, text, participants, args}) => {
  const idioma = global.db.data.users[m.sender].language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.gc_add;

  const restrict = global.db.data.settings[conn.user.jid]?.restrict || global.db.data.settings[conn.user.id]?.restrict;
  if (!restrict) throw tradutor.texto1;
  if (!args[0] && !m.mentionedJid?.length) throw tradutor.texto2;

  // Un solo número: comas o varios grupos de dígitos se rechazan.
  const mentioned = (m.mentionedJid || []).filter(Boolean);
  const digitGroups = String(text || '').match(/\+?\d[\d\s().-]*\d|\d/g) || [];
  if (mentioned.length > 1 || digitGroups.length > 1 || String(text || '').includes(',')) {
    throw tradutor.texto7;
  }
  const number = mentioned.length ? phoneOf(phoneJidFor(conn, mentioned[0]) || '') : String(text || '').replace(/[^0-9]/g, '');
  if (!/^\d{7,15}$/.test(number)) throw tradutor.texto8;

  const now = Date.now();
  const botKey = conn.user.jid || conn.user.id || '';
  const adminKey = `${botKey}|${m.chat}|${m.sender}`;
  const targetKey = `${botKey}|${m.chat}|target|${number}`;
  for (const [key, wait] of [[adminKey, COOLDOWN_MS], [targetKey, TARGET_COOLDOWN_MS]]) {
    const last = cooldowns.get(key) || 0;
    if (now - last < wait) {
      const secs = Math.ceil((wait - (now - last)) / 1000);
      throw tradutor.texto12.replace('@seg', secs);
    }
  }
  if (cooldowns.size > 500) {
    for (const [k, v] of cooldowns) if (now - v > TARGET_COOLDOWN_MS) cooldowns.delete(k);
  }

  // ¿Ya está en el grupo? Por teléfono resuelto (phoneNumber, caché
  // resolveUser y mapeo LID persistido vía phoneJidFor), nunca por los
  // dígitos de un LID opaco.
  const memberForms = (participants || []).map((p) => ({
    phone: phoneJidFor(conn, p),
    mention: mentionJidFor(conn, p),
    forms: [p.id, p.phoneNumber, p.lid].filter(Boolean),
  }));
  const already = memberForms.find((x) => x.phone && phoneOf(x.phone) === number);
  if (already) {
    return m.reply(tradutor.texto6.replace('@user', '@' + number), null, {mentions: [already.mention || already.phone]});
  }

  cooldowns.set(adminKey, now);
  cooldowns.set(targetKey, now);

  try {
    const [info] = await conn.onWhatsApp(number + '@s.whatsapp.net');
    if (!info?.exists) throw tradutor.texto8;
    // JID real que devuelve WhatsApp (puede ser LID), no @c.us construido.
    const targetJid = info.jid || info.lid || (number + '@s.whatsapp.net');
    const targetPhone = phoneJidFor(conn, targetJid) || (number + '@s.whatsapp.net');

    // Re-verificar con el JID/LID real: cubre al miembro solo-LID cuyo
    // teléfono no se pudo resolver antes.
    const alreadyReal = memberForms.find((x) =>
      x.forms.some((f) => sameUserJid(f, targetJid) || (info.lid && sameUserJid(f, info.lid))));
    if (alreadyReal) {
      return m.reply(tradutor.texto6.replace('@user', '@' + number), null, {mentions: [alreadyReal.mention || targetPhone]});
    }

    const response = await conn.query({
      tag: 'iq',
      attrs: {type: 'set', xmlns: 'w:g2', to: m.chat},
      content: [{tag: 'add', attrs: {}, content: [{tag: 'participant', attrs: {jid: targetJid}}]}],
    });
    const add = getBinaryNodeChild(response, 'add');
    const [participant] = getBinaryNodeChildren(add, 'participant') || [];
    const error = participant?.attrs?.error;

    if (!error) {
      return m.reply(tradutor.texto9.replace('@user', '@' + number), null, {mentions: [targetPhone]});
    }

    if (String(error) === '403') {
      const request = getBinaryNodeChild(participant, 'add_request');
      // Sin add_request no hay invitación válida (bloqueo/privacidad
      // dura): no se manda nada al privado.
      let blocked = false;
      try {
        const blocklist = await conn.fetchBlocklist?.();
        blocked = (blocklist || []).some((j) => sameUserJid(j, targetJid) || sameUserJid(j, targetPhone));
      } catch { /* sin blocklist: seguir con add_request */ }
      if (!request?.attrs?.code || blocked) {
        return m.reply(tradutor.texto10.replace('@user', '@' + number), null, {mentions: [targetPhone]});
      }
      // Invitación privada. Sin subir la foto a los servidores
      // (prepareWAMessageMedia era tráfico inútil): miniatura acotada.
      let jpegThumbnail = Buffer.alloc(0);
      try {
        const pp = await conn.profilePictureUrl(m.chat).catch(() => null);
        if (pp) {
          const res = await fetch(pp, {signal: AbortSignal.timeout(8000)});
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length <= 100 * 1024) jpegThumbnail = buf;
        }
      } catch { /* sin miniatura */ }
      const inviteJid = participant.attrs.jid || targetJid;
      const groupInvite = generateWAMessageFromContent(m.chat, proto.Message.fromObject({
        groupInviteMessage: {
          groupJid: m.chat,
          inviteCode: request.attrs.code,
          inviteExpiration: request.attrs.expiration,
          groupName: await conn.getName(m.chat),
          caption: tradutor.texto4,
          jpegThumbnail,
        },
      }), {userJid: inviteJid});
      try {
        await conn.relayMessage(inviteJid, groupInvite.message, {messageId: groupInvite.key.id});
      } catch {
        return m.reply(tradutor.texto10.replace('@user', '@' + number), null, {mentions: [targetPhone]});
      }
      const teks = `${tradutor.texto3[0]} @${number}, ${tradutor.texto3[1]}`;
      return m.reply(teks, null, {mentions: [targetPhone]});
    }

    const msg = tradutor.texto11.replace('@user', '@' + number).replace('@error', String(error));
    return m.reply(msg, null, {mentions: [targetPhone]});
  } catch (e) {
    if (typeof e === 'string') throw e;
    throw tradutor.texto5;
  }
};
handler.help = ['add'].map((v) => v + ' número');
handler.tags = ['group'];
handler.command = ['add', 'agregar'];
handler.admin = handler.group = handler.botAdmin = true;
export default handler;
