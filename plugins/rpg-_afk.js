import { canonicalUserJid } from '../src/libraries/lid.js';

export function before(m, { conn }) {
 const datas = global
 const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
 const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
 const tradutor = _translate.plugins.afk__afk

 // Resolver la clave canónica del remitente: si puso AFK como PN y vuelve
 // como LID (o al revés), su registro es el mismo y el AFK sí se limpia.
 const user = global.db.data.users[canonicalUserJid(conn, m.sender)] || global.db.data.users[m.sender];
 if (user && user.afk > -1) {
 m.reply(`${tradutor.texto2[0]} ${user.afkReason ? `${tradutor.texto2[1]}` + user.afkReason : ''}*\n\n*${tradutor.texto2[2]} ${new Date(new Date - user.afk).toTimeString()}*`.trim());
   user.afk = -1;
   user.afkReason = '';
 }
const getQuotedSender = async () => {
    try {
      return m.quoted ? await m.quoted?.sender : null;
    } catch {
      return null;
    }
  };
  (async () => {
    const quotedSender = await getQuotedSender();
    const jids = [...new Set([...(await m.mentionedJid || []), ...(quotedSender ? [quotedSender] : [])])];
 for (const jid of jids) {
 // Resolver cada JID mencionado/citado antes del lookup: si el AFK se
 // guardó bajo el teléfono y la mención llega como LID (o al revés),
 // la clave exacta no existe y el aviso no salta.
 const user = global.db.data.users[canonicalUserJid(conn, jid)];
 if (!user) {
   continue;
 }
 const afkTime = user.afk;
 if (!afkTime || afkTime < 0) {
   continue;
 }
 const reason = user.afkReason || '';
 m.reply(`${tradutor.texto1[0]}\n\n*—◉ ${tradutor.texto1[1]}*\n*—◉ ${reason ? `${tradutor.texto1[2]}` + reason : `${tradutor.texto1[3]}`}*\n*—◉ ${tradutor.texto1[4]} ${new Date(new Date - afkTime).toTimeString()}*`.trim());
 }
 })();  
 return true;
}
