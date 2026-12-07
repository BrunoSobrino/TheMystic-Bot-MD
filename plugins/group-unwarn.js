import {canonicalUserJid, numOf, sameUserJid} from '../src/libraries/lid.js';

const handler = async (m, {conn, text, command, usedPrefix}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_unwarn

  const pp = './src/assets/images/menu/main/warn.png';
  let who;
  if (m.isGroup) who = conn.parseMention(text).length > 0 ? conn.parseMention(text)[0] : m.quoted ? await m?.quoted?.sender : text;
  else who = m.chat;
  const warntext = `${tradutor.texto1}\n*${usedPrefix + command} @${global.suittag}*`;
  if (!who) throw m.reply(warntext, m.chat, {mentions: conn.parseMention(warntext)});
  // M4 (LID): la guarda anti-autounwarn solo miraba parseMention con
  // igualdad exacta; el citado LID del bot no se detectaba. Revisar
  // todas las vías (mención y citado) por usuario.
  const targets = [...conn.parseMention(text), ...(m.quoted ? [await m?.quoted?.sender] : [])].filter(Boolean);
  const botIds = [conn.user.jid, conn.user.lid, conn.user.id].filter(Boolean);
  if (targets.some((j) => botIds.some((b) => sameUserJid(b, j)))) return;
  // A5 (LID): canonizar who igual que en group-warn.js, para decrementar
  // la MISMA clave que warn incrementó (si no, unwarn restaba de otra
  // clave distinta y el contador nunca bajaba).
  if (!String(who).includes('@')) who = String(who).replace(/[^0-9]/g, '') + '@s.whatsapp.net';
  who = canonicalUserJid(conn, who);
  const user = global.db.data.users[who];
  if (!user || (user.warn || 0) == 0) throw tradutor.texto2;
  user.warn -= 1;
  await m.reply(`${user.warn == 1 ? `*@${numOf(who)}*` : `♻️ *@${numOf(who)}*`}${tradutor.texto3} ${user.warn}/3*`, null, {mentions: [who]});
};
handler.tags = ['group'];
handler.help = ['unwarn'];
handler.command = /^(unwarn|delwarn|deladvertir|deladvertencia|delwarning)$/i;
handler.group = true;
handler.admin = true;
handler.botAdmin = true;
export default handler;
