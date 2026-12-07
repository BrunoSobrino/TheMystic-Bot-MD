import {numOf, sameUserJid} from '../src/libraries/lid.js';

// Busca al participante en los metadatos del grupo aceptando JID, LID o número.
const findParticipant = (participants, jid, conn) => {
  const resolved = conn?.resolveUser?.(jid) || {};
  const ids = [...new Set([jid, resolved.jid, resolved.lid, resolved.pn ? resolved.pn + '@s.whatsapp.net' : null].filter(Boolean))];
  return (participants || []).find((p) => ids.includes(p.id) || ids.includes(p.phoneNumber) || ids.includes(p.lid));
};

const handler = async (m, {conn, participants, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_kick2

  // Los ajustes del bot viven bajo conn.user.id (así los crean handler.js y
  // #enable restrict); conn.user.jid es ese id decodificado y difiere
  // cuando trae sufijo de dispositivo (:N@). Leer de ambas claves para
  // no reventar con "Cannot read properties of undefined (reading 'restrict')".
  const restrict = global.db.data.settings[conn.user.jid]?.restrict || global.db.data.settings[conn.user.id]?.restrict;
  if (!restrict) throw`${tradutor.texto1[0]} (𝚎𝚗𝚊𝚋𝚕𝚎 𝚛𝚎𝚜𝚝𝚛𝚒𝚌𝚝 / 𝚍𝚒𝚜𝚊𝚋𝚕𝚎 𝚛𝚎𝚜𝚝𝚛𝚒𝚌𝚝) ${tradutor.texto1[1]}`;
  const kicktext = `${tradutor.texto2} \n*${usedPrefix + command} @${global.suittag}*`;
  const testi = (await m.mentionedJid)[0];

  console.log(testi)
  
  if (!testi && !m.quoted) return m.reply(kicktext, m.chat, {mentions: conn.parseMention(kicktext)});
  // M4 (LID): la guarda anti-autokick usaba .includes() al revés
  // (testi.includes(conn.user.jid)): con mención LID el JID teléfono
  // del bot no es subcadena del LID y un admin podía expulsar al
  // propio bot. Además el mencionado se pasaba crudo al remove sin
  // resolver el LID (a diferencia de group-kick.js). Resolver primero
  // y comparar por usuario en todas las formas del id del bot.
  const userRaw = testi || await m.quoted?.sender;
  const user = await resolveLidToRealJid(userRaw, conn, m.chat);
  if (sameUserJid(conn.user.jid, user) || sameUserJid(conn.user.lid, user) || sameUserJid(conn.user.id, user)) return;
  // Si la persona ya no está en el grupo, avisar y no intentar expulsarla de nuevo.
  if (!findParticipant(participants, user, conn)) {
    const msg = tradutor.texto3.replace('@user', '@' + numOf(user));
    return m.reply(msg, m.chat, { mentions: [user] });
  }
  const owr = m.chat.split`-`[0];
  await conn.groupParticipantsUpdate(m.chat, [user], 'remove');
};
handler.tags = ['group'];
handler.help = ['kick2'];
handler.command = /^(kick2|echar2|hechar2|sacar2)$/i;
handler.admin = true;
handler.group = true;
handler.botAdmin = true;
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
