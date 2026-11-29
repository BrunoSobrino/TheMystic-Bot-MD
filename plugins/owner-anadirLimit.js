const handler = async (m, {conn, text}) => {

  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_anadirlimit

  let who;
  if (m.isGroup) who = (await m.mentionedJid)[0];
  else who = m.chat;
  if (!who) throw tradutor.texto1;
  const txt = text.replace('@' + who.split`@`[0], '').trim();
  if (!txt) throw tradutor.texto2;
  if (isNaN(txt)) throw tradutor.texto3;
  const dmt = parseInt(txt);
  let limit = dmt;
  const pjk = Math.ceil(dmt * pajak);
  limit += pjk;
  if (limit < 1) throw tradutor.texto4;
  const users = global.db.data.users;
  if (!users[who]) users[who] = {};
  if (typeof users[who].limit !== 'number') users[who].limit = 0;
  users[who].limit += dmt;
  m.reply(`≡ ${tradutor.texto5[0]}
┌──────────────
▢ ${tradutor.texto5[1]} ${dmt}
└──────────────`);
};
handler.command = ['añadirdiamantes', 'addd', 'dard', 'dardiamantes'];
handler.rowner = true;
handler.help = ['añadirdiamantes', 'addd', 'dard', 'dardiamantes'];
handler.tags = ['owner'];
export default handler;
