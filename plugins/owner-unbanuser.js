


import { canonicalUserJid } from '../src/libraries/lid.js';

const handler = async (m, {conn, text}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_unbanuser

  if (!text) throw tradutor.texto1;
  let who;
  if (m.isGroup) who = (await m.mentionedJid)[0];
  else who = m.chat;
  if (!who) throw tradutor.texto2;
  // Canonizar igual que en banuser (LID -> teléfono si se puede resolver,
  // si no la clave que ya existe) para desbanear el registro real.
  who = canonicalUserJid(conn, who);
  const users = global.db.data.users;
  if (!users[who]) users[who] = {};
  users[who].banned = false;
  conn.reply(m.chat, tradutor.texto3, m);
};
handler.help = ['unbanuser'];
handler.tags = ['owner'];
handler.command = /^unbanuser$/i;
handler.rowner = true;
export default handler;
