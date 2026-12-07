import {numOf} from '../src/libraries/lid.js';

// Busca al participante en los metadatos del grupo aceptando JID, LID o número.
const findParticipant = (participants, jid, conn) => {
  const resolved = conn?.resolveUser?.(jid) || {};
  const ids = [...new Set([jid, resolved.jid, resolved.lid, resolved.pn ? resolved.pn + '@s.whatsapp.net' : null].filter(Boolean))];
  return (participants || []).find((p) => ids.includes(p.id) || ids.includes(p.phoneNumber) || ids.includes(p.lid));
};

const handler = async (m, {conn, usedPrefix, text, participants}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_promote

  let number;
  if (isNaN(text) && !text.match(/@/g)) {

  } else if (isNaN(text)) {
    number = text.split`@`[1];
  } else if (!isNaN(text)) {
    number = text;
  }

  if (!text && !m.quoted) return conn.reply(m.chat, `${tradutor.texto1[0]}\n\n*┯┷*\n*┠≽ ${usedPrefix}daradmin @tag*\n*┠≽ ${usedPrefix}darpoder ${tradutor.texto1[1]}\n*┷┯*`, m);
  if (number && (number.length > 13 || (number.length < 11 && number.length > 0))) return conn.reply(m.chat, tradutor.texto2, m);

  try {
    const _mentioned = await m.mentionedJid;
    let user;
    if (_mentioned && _mentioned.length > 0) {
      user = _mentioned[0];
    } else if (number) {
      user = number + '@s.whatsapp.net';
    } else if (await m?.quoted?.sender) {
      user = await m?.quoted?.sender;
    }
    if (!user) return conn.reply(m.chat, tradutor.texto2, m);
    // M5 (LID): resolver el LID a teléfono antes de la llamada a la API.
    // El pre-chequeo findParticipant tolera LID, pero groupParticipantsUpdate
    // recibía el LID crudo y el promote fallaba en silencio (el catch
    // vacío de abajo lo tragaba).
    user = await resolveLidToRealJid(user, conn, m.chat);
    // Si la persona ya es admin, avisar y no intentar la promoción de nuevo.
    if (findParticipant(participants, user, conn)?.admin) {
      const msg = tradutor.texto4.replace('@user', '@' + numOf(user));
      return m.reply(msg, m.chat, { mentions: [user] });
    }
    await conn.groupParticipantsUpdate(m.chat, [user], 'promote');
    conn.reply(m.chat, tradutor.texto3, m);
  } catch (e) {
  }
};
handler.help = ['promote'].map((v) => 'mention ' + v);
handler.tags = ['group'];
handler.command = /^(promote|daradmin|darpoder)$/i;
handler.group = true;
handler.admin = true;
handler.botAdmin = true;
handler.fail = null;
export default handler;

// Misma función que en group-kick.js: resuelve un LID a su JID teléfono
// usando los metadatos del grupo (phoneNumber/lid) o onWhatsApp().
// M3: se quita el sufijo ':N' en ambos lados antes de comparar.
const groupMetadataCache = new Map();
const lidCache = new Map();

async function resolveLidToRealJid(lid, conn, groupChatId, maxRetries = 3, retryDelay = 1000) {
    const inputJid = lid?.toString();

    if (!inputJid || !inputJid.endsWith("@lid") || !groupChatId?.endsWith("@g.us")) {
        return inputJid?.includes("@") ? inputJid : `${inputJid}@s.whatsapp.net`;
    }

    if (lidCache.has(inputJid)) return lidCache.get(inputJid);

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
