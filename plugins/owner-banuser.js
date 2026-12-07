

import { canonicalUserJid } from '../src/libraries/lid.js';

const handler = async (m, {conn, participants, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_banuser

  const BANtext = `${tradutor.texto1}\n*${usedPrefix + command} @${global.suittag}*`;
  if (!(await m.mentionedJid)[0] && !m.quoted) return m.reply(BANtext, m.chat, {mentions: conn.parseMention(BANtext)});
  let who;
  if (m.isGroup) who = (await m.mentionedJid)[0] || await m?.quoted?.sender;
  else who = m.chat;
  // Canonizar a la clave de DB del usuario (LID -> teléfono si se puede
  // resolver, si no la clave que ya existe): sin esto el baneo crea una
  // entrada fantasma bajo el LID y no se aplica al registro real.
  who = canonicalUserJid(conn, who);
  const users = global.db.data.users;
  if (!users[who]) users[who] = {};
  users[who].banned = true;
  m.reply(tradutor.texto2);
};
handler.command = /^banuser$/i;
handler.rowner = true;
handler.help = ['banuser'];
handler.tags = ['owner'];
export default handler;
