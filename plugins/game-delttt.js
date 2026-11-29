const handler = async (m, {conn, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.game_delttt

  const room = Object.values(conn.game || {}).find((room) => room.id && room.game && [room.game.playerX, room.game.playerO].includes(m.sender) && room.id.startsWith('tictactoe'));
  if (room == undefined) return conn.sendButton(m.chat, tradutor.texto1, wm, null, [[tradutor.texto2, `${usedPrefix}ttt ${tradutor.texto3}`]], m);
  delete conn.game[room.id];
  await m.reply(tradutor.texto4);
};
handler.command = /^(delttt|deltt|delxo|deltictactoe)$/i;
handler.fail = null;
handler.help = ['delttt', 'deltt', 'delxo', 'deltictactoe'];
handler.tags = ['game'];
export default handler;
