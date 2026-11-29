// Número limpio para mostrar y comparar: quita el dominio y el sufijo LID (:5).
// Sin esto, un JID LID (5219833079450:5@lid) se muestra como @5219833079450:5
// y la comparación con el número de teléfono falla.
const num = (j) => String(j ?? '').split('@')[0].split(':')[0];
const sameUser = (a, b) => { const n = num(a); return n !== '' && n === num(b); };

const timeout = 60000;
const poin = 500;
const poin_lose = -100;
const poin_bot = 200;


const handler = async (m, { conn, usedPrefix, text }) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.game_suitpvp

  conn.suit = conn.suit ? conn.suit : {};
  if (Object.values(conn.suit).find((room) => room.id.startsWith('suit') && [room.p, room.p2].some((p) => sameUser(p, m.sender)))) throw tradutor.texto1;
  const textquien = `${tradutor.texto2}\n${usedPrefix}suit @${global.suittag}`;
  const testi = (await m.mentionedJid)[0];
  if (!testi) return m.reply(textquien, m.chat, { mentions: conn.parseMention(textquien) });
  if (Object.values(conn.suit).find((room) => room.id.startsWith('suit') && [room.p, room.p2].some((p) => sameUser(p, testi)))) throw tradutor.texto4;
  const id = 'suit_' + new Date() * 1;
  const caption = `${tradutor.texto3[0]} @${num(m.sender)} ${tradutor.texto3[1]} @${num(testi)} ${tradutor.texto3[1]}`;
  const imgplaygame = `https://www.merca2.es/wp-content/uploads/2020/05/Piedra-papel-o-tijera-0003318_1584-825x259.jpeg`;
  conn.suit[id] = {
    chat: await conn.sendMessage(m.chat, { text: caption }, { mentions: await conn.parseMention(caption) }),
    id: id,
    p: m.sender,
    p2: testi,
    status: 'wait',
    waktu: setTimeout(() => {
      if (conn.suit[id]) conn.reply(m.chat, tradutor.texto5, m);

      delete conn.suit[id];
    }, timeout), poin, poin_lose, poin_bot, timeout,
  };
};
handler.command = /^(pvp|suit(pvp)?)$/i;
handler.group = true;
handler.game = true;
handler.help = ['pvp', 'suitpvp', 'suit'];
handler.tags = ['game'];
export default handler;
