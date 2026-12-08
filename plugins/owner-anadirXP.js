import fs from 'fs';

const handler = async (m, {conn, text}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.onwer_anadirXP

  let who;
  if (m.isGroup) who = (await m.mentionedJid)[0];
  else who = m.chat;
  if (!who) throw tradutor.texto1;
  const txt = text.replace('@' + who.split`@`[0], '').trim();
  if (!txt) throw tradutor.texto2;
  if (isNaN(txt)) throw tradutor.texto3;
  const xp = parseInt(txt);
  // Sin impuesto: el owner añade la cantidad completa. Antes aquí se
  // calculaba `Math.ceil(xp * pajak)` con `pajak` sin definir en
  // ningún lado, lo que rompía el comando con ReferenceError (además
  // el resultado ni se usaba: se sumaba `xp`, no `exp`).
  if (xp < 1) throw tradutor.texto4;
  const users = global.db.data.users;
  if (!users[who]) users[who] = {};
  if (typeof users[who].exp !== 'number') users[who].exp = 0;
  users[who].exp += xp;
  m.reply(`≡ ${tradutor.texto5[0]}
┌──────────────
▢  ${tradutor.texto5[1]} ${xp}
└──────────────`);
};
handler.command = ['añadirxp', 'addexp'];
handler.rowner = true;
handler.help = ['añadirxp', 'addexp'];
handler.tags = ['owner'];
export default handler;
