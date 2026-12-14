import { saveRestartNotice } from '../src/libraries/restart-notice.js'

const handler = async (m, { conn, isROwner, text }) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_restart

  if (!process.send) throw tradutor.texto1;
  // conn.readMessages([m.key])
  const aviso = await conn.sendMessage(m.chat, { text: tradutor.texto2 }, { quoted: m });
  // Guardar la clave del aviso: al volver a conectar, main.js
  // edita este mismo mensaje a "reinicio terminado" (texto3).
  saveRestartNotice({ chat: m.chat, id: aviso?.key?.id, language: idioma });
  process.send('reset');
};
handler.help = ['restart'];
handler.tags = ['owner'];
handler.command = ['restart', 'reiniciar'];
handler.rowner = true;
export default handler;
