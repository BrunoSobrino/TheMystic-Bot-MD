// Número limpio para comparar: quita el dominio y el sufijo LID (:5).
// Sin esto, un jugador que entró como LID no se reconoce como el mismo
// que entró como teléfono y .delttt no encuentra su partida.
const num = (j) => String(j ?? '').split('@')[0].split(':')[0];
const sameUser = (a, b) => { const n = num(a); return n !== '' && n === num(b); };

const handler = async (m, {conn, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.game_delttt

  const room = Object.values(conn.game || {}).find((room) => room.id && room.game && [room.game.playerX, room.game.playerO].some((p) => sameUser(p, m.sender)) && room.id.startsWith('tictactoe'));
  if (room == undefined) return conn.sendButton(m.chat, tradutor.texto1, wm, null, [[tradutor.texto2, `${usedPrefix}ttt ${tradutor.texto3}`]], m);
  delete conn.game[room.id];
  await m.reply(tradutor.texto4);
};
handler.command = /^(delttt|deltt|delxo|deltictactoe)$/i;
handler.fail = null;
handler.help = ['delttt', 'deltt', 'delxo', 'deltictactoe'];
handler.tags = ['game'];
export default handler;
