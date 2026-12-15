import { saveRestartNotice } from '../src/libraries/restart-notice.js'

const handler = async (m, { conn, isROwner, text }) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_restart

  if (!process.send) throw tradutor.texto1;
  const aviso = await conn.sendMessage(m.chat, { text: tradutor.texto2 }, { quoted: m });
  // Guardar la clave COMPLETA del aviso: al volver a conectar se
  // edita este mismo mensaje a "reinicio terminado" (texto3). En
  // grupo la edición necesita el participant (Baileys lo devuelve
  // fuera de aviso.key, en aviso.participant) y saber qué bot lo
  // mandó (principal o sub-bot); sin eso WhatsApp ignora la
  // edición en grupo y solo funcionaba en privado.
  saveRestartNotice({
    chat: m.chat,
    id: aviso?.key?.id,
    language: idioma,
    key: aviso?.key,
    participant: aviso?.participant,
    bot: [conn.user?.id, conn.user?.lid],
    quoted: { key: m.key, text: typeof m.text === 'string' ? m.text : '' },
  });
  process.send('reset');
};
handler.help = ['restart'];
handler.tags = ['owner'];
handler.command = ['restart', 'reiniciar'];
handler.rowner = true;
export default handler;
