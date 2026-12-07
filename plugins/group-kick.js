import {numOf, sameUserJid} from '../src/libraries/lid.js';

// Busca al participante en los metadatos del grupo aceptando JID, LID o número.
const findParticipant = (participants, jid, conn) => {
  const resolved = conn?.resolveUser?.(jid) || {};
  const ids = [...new Set([jid, resolved.jid, resolved.lid, resolved.pn ? resolved.pn + '@s.whatsapp.net' : null].filter(Boolean))];
  return (participants || []).find((p) => ids.includes(p.id) || ids.includes(p.phoneNumber) || ids.includes(p.lid));
};

const groupMetadataCache = new Map();
const lidCache = new Map();

const handler = async (m, {conn, participants, command, usedPrefix, text}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.grupos_eliminar

  // Los ajustes del bot viven bajo conn.user.id (así los crean handler.js y
  // #enable restrict); conn.user.jid es ese id decodificado y difiere
  // cuando trae sufijo de dispositivo (:N@). Leer de ambas claves para
  // no reventar con "Cannot read properties of undefined (reading 'restrict')".
  const restrict = global.db.data.settings[conn.user.jid]?.restrict || global.db.data.settings[conn.user.id]?.restrict;
  if (!restrict) throw `${tradutor.texto1[0]} (*_restrict_*), ${tradutor.texto1[1]}`;
  
  const kicktext = `${tradutor.texto2} _${usedPrefix + command} @${global.suittag}_`;
  
  const getMentionedUserAndReason = async () => {
    let mentionedJid = null;
    let reason = null;
    const mentionedJids = await m.mentionedJid;
    
    if (mentionedJids && mentionedJids.length > 0) {
      mentionedJid = mentionedJids[0];
      if (text) {
        const textAfterMention = text.replace(/@\d+/g, '').trim();
        if (textAfterMention) {
          reason = textAfterMention;
        }
      }
    } else if (m.quoted && m.quoted.sender) {
      // El remitente citado puede venir como LID y su getter devuelve
      // una promesa: hay que esperarla, si no se intentaría expulsar
      // a "[object Promise]@s.whatsapp.net".
      mentionedJid = await m.quoted.sender;
      if (text && text.trim()) {
        reason = text.trim();
      }
    } else if (m.message?.extendedTextMessage?.contextInfo) {
      const contextInfo = m.message.extendedTextMessage.contextInfo;
      if (contextInfo.mentionedJid && contextInfo.mentionedJid.length > 0) {
        mentionedJid = contextInfo.mentionedJid[0];
        if (text) {
          const textAfterMention = text.replace(/@\d+/g, '').trim();
          if (textAfterMention) {
            reason = textAfterMention;
          }
        }
      } else if (contextInfo.participant) {
        mentionedJid = contextInfo.participant;
        if (text && text.trim()) {
          reason = text.trim();
        }
      }
    }
    
    if (!mentionedJid) return { user: null, reason: null };
    const resolvedJid = await resolveLidToRealJid(mentionedJid, conn, m.chat);
    return { user: resolvedJid, reason: reason };
  };
  
  const { user: mentionedUser, reason: kickReason } = await getMentionedUserAndReason();
  if (!mentionedUser) return m.reply(kicktext, m.chat, {mentions: conn.parseMention(kicktext)});
  // M4 (LID): la guarda anti-autokick usaba .includes() entre JIDs de
  // dominios distintos ('521...@s.whatsapp.net'.includes('521...:5@lid')
  // es falso) y un admin podía expulsar al propio bot mencionándolo
  // por LID. Comparar por usuario (areJidsSameUser) en todas las
  // formas conocidas del id del bot.
  if (sameUserJid(conn.user.jid, mentionedUser) || sameUserJid(conn.user.lid, mentionedUser) || sameUserJid(conn.user.id, mentionedUser)) return m.reply(tradutor.texto4);
  // Si la persona ya no está en el grupo, avisar y no intentar expulsarla de nuevo.
  if (!findParticipant(participants, mentionedUser, conn)) {
    const userTag = numOf(mentionedUser);
    const error2 = `${tradutor.texto7[0]} @${userTag} ${tradutor.texto7[1]}`;
    return m.reply(error2, m.chat, {mentions: conn.parseMention(error2)});
  }
  
  if (kickReason) {
    const userTag = numOf(mentionedUser);
    const reasonMessage = `╭─⬣「 🚫 *ADVERTENCIA* 🚫 」⬣\n│\n├❯ *Usuario:* @${userTag}\n├❯ *Acción:* Expulsión del grupo\n├❯ *Motivo:* ${kickReason}\n├❯ *Admin:* @${m.sender.split('@')[0]}\n│\n╰─⬣ *¡Hasta luego!* ⬣`;
    
    await conn.sendMessage(m.chat, {
      text: reasonMessage,
      mentions: [mentionedUser, m.sender]
    });
    
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  
  try {
    const response = await conn.groupParticipantsUpdate(m.chat, [mentionedUser], 'remove');
    const userTag = numOf(mentionedUser);
    const exitoso1 = `${tradutor.texto5[0]} @${userTag} ${tradutor.texto5[1]}`;
    const error1 = `${tradutor.texto6[0]} @${userTag} ${tradutor.texto6[1]}`;
    const error2 = `${tradutor.texto7[0]} @${userTag} ${tradutor.texto7[1]}`;
    
    if (response[0]?.status === '200') {
      m.reply(exitoso1, m.chat, {mentions: conn.parseMention(exitoso1)});
    } else if (response[0]?.status === '406') {
      m.reply(error1, m.chat, {mentions: conn.parseMention(error1)});
    } else if (response[0]?.status === '404') {
      m.reply(error2, m.chat, {mentions: conn.parseMention(error2)});
    } else {
      conn.sendMessage(m.chat, {text: `${tradutor.texto8}`, mentions: [m.sender], contextInfo: {forwardingScore: 999, isForwarded: true}}, {quoted: m});
    }
  } catch (error) {
    conn.sendMessage(m.chat, {text: `${tradutor.texto8}`, mentions: [m.sender], contextInfo: {forwardingScore: 999, isForwarded: true}}, {quoted: m});
  }
};

handler.help = ['kick'];
handler.tags = ['group'];
handler.command = /^(kick|expulsar|eliminar|echar|sacar)$/i;
handler.admin = handler.group = handler.botAdmin = true;

export default handler;

async function resolveLidToRealJid(lid, conn, groupChatId, maxRetries = 3, retryDelay = 1000) {
    const inputJid = lid?.toString();
    
    if (!inputJid || !inputJid.endsWith("@lid") || !groupChatId?.endsWith("@g.us")) {
        return inputJid?.includes("@") ? inputJid : `${inputJid}@s.whatsapp.net`;
    }
    
    if (lidCache.has(inputJid)) return lidCache.get(inputJid);
    
    // M3 (LID): split('@')[0] conservaba el sufijo ':N'
    // ('5219833079450:5'), pero participant.lid y el lid que devuelve
    // onWhatsApp() vienen SIN sufijo ('5219833079450'), así que la
    // comparación nunca casaba y el LID se devolvía sin resolver.
    // Quitar ':N' en ambos lados antes de comparar.
    const lidToFind = inputJid.split('@')[0].split(':')[0];
    let attempts = 0;
    
    while (attempts < maxRetries) {
        try {
            let metadata;
            if (groupMetadataCache.has(groupChatId)) {
                metadata = groupMetadataCache.get(groupChatId);
            } else {
                metadata = await conn?.groupMetadata(groupChatId);
                if (metadata) {
                    groupMetadataCache.set(groupChatId, metadata);
                    setTimeout(() => groupMetadataCache.delete(groupChatId), 300000);
                }
            }
            
            if (!metadata?.participants) throw new Error("No se obtuvieron participantes");
            
            for (const participant of metadata.participants) {
                try {
                    // Baileys 7: los participantes son { id, phoneNumber, lid, admin };
                    // NO existe `.jid`. Se usa phoneNumber (o id si ya es @s.whatsapp.net).
                    const participantJid = participant?.phoneNumber || (participant?.id?.endsWith('@s.whatsapp.net') ? participant.id : null);
                    const participantLid = (participant?.lid || participant?.id || '').split('@')[0].split(':')[0];
                    if (participantLid === lidToFind && participantJid) {
                        lidCache.set(inputJid, participantJid);
                        return participantJid;
                    }
                    if (!participantJid) continue;
                    const contactDetails = await conn?.onWhatsApp(participantJid);
                    if (!contactDetails?.[0]?.lid) continue;
                    const possibleLid = contactDetails[0].lid.split('@')[0].split(':')[0];
                    if (possibleLid === lidToFind) {
                        lidCache.set(inputJid, participantJid);
                        return participantJid;
                    }
                } catch (e) { continue }
            }
            
            lidCache.set(inputJid, inputJid);
            return inputJid;
            
        } catch (error) {
            if (++attempts >= maxRetries) {
                lidCache.set(inputJid, inputJid);
                return inputJid;
            }
            await new Promise((resolve) => setTimeout(resolve, retryDelay));
        }
    }
    
    return inputJid;
}
