

import { phoneOf } from '../src/libraries/lid.js';

const linkRegex = /chat.whatsapp.com\/([0-9A-Za-z]{20,24})/i;
let enviando;
const handler = async (m, {conn, text, isMods, isOwner, isPrems}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_join

 if (enviando) return;
     enviando = true 
  try {
    const link = text //(m.quoted ? m.quoted.text ? m.quoted.text : text : text) || text;
    if (!link || !link.match(linkRegex)) throw tradutor.texto1;
    const [_, code] = link.match(linkRegex) || [];
    if ( isPrems || isMods || isOwner || m.fromMe) {
      const res = await conn.groupAcceptInvite(code);
      await conn.sendMessage(m.chat, {text: tradutor.texto2}, {quoted: m})
      enviando = false 
    } else {
      conn.sendMessage(m.chat, {text: tradutor.texto3}, {quoted: m});
      const ownerIds = global.owner.map(([id]) => id).filter(Boolean);
      for (const entry of ownerIds) {
        // Normalizar la entrada a número pelado antes de construir el JID:
        // una entrada guardada como JID completo (bug A3) daría
        // '...@lid@s.whatsapp.net' y el aviso nunca llegaría.
        const entryNumber = phoneOf(entry);
        if (!entryNumber) continue;
        // Mostrar el remitente como teléfono si se puede resolver; si es
        // un LID sin resolver, solo los últimos dígitos.
        const senderPn = conn.resolveUser?.(m.sender)?.jid || m.sender;
        const senderDisplay = String(senderPn).endsWith('@s.whatsapp.net')
          ? '@' + phoneOf(senderPn)
          : 'LID ••••' + phoneOf(m.sender).slice(-6);
        await conn.sendMessage(entryNumber + '@s.whatsapp.net', {text: tradutor.texto4 + senderDisplay + '\n*—◉ Link del grupo:* ' + link, mentions: [m.sender], contextInfo: {forwardingScore: 9999999, isForwarded: true, mentionedJid: [m.sender], "externalAdReply": {"showAdAttribution": true, "containsAutoReply": true, "renderLargerThumbnail": true, "title": global.titulowm2, "containsAutoReply": true, "mediaType": 1, "thumbnail": global.imagen1, "mediaUrl": `${link}`, "sourceUrl": `${link}`}}}, {quoted: m});
      }
      enviando = false 
    }
  } catch {
    enviando = false 
    throw tradutor.texto5;
  }
};
handler.help = ['join [chat.whatsapp.com]'];
handler.tags = ['owner'];
handler.command = /^(join|nuevogrupo)$/i;
handler.private = true;
handler.help = ['join', 'nuevogrupo'];
export default handler;
