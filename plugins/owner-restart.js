import { saveRestartNotice, flushRestartSessions } from '../src/libraries/restart-notice.js'

const handler = async (m, { conn, isROwner, text }) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_restart

  if (!process.send) throw tradutor.texto1;
  const aviso = await conn.sendMessage(m.chat, { text: tradutor.texto2 }, { quoted: m });
  // Guardar la clave COMPLETA del aviso: al volver a conectar se
  // edita este mismo mensaje a "reinicio terminado" (texto3). En
  // grupo la edición necesita el participant en la forma canónica
  // del grupo (Baileys2027 lo devuelve dentro de aviso.key, con
  // participantAlt y addressingMode; aviso.participant es el
  // espejo por compatibilidad) y saber qué bot lo mandó
  // (principal o sub-bot); sin eso WhatsApp descarta la edición
  // en grupo y solo funcionaba en privado.
  saveRestartNotice({
    chat: m.chat,
    id: aviso?.key?.id,
    language: idioma,
    key: aviso?.key,
    participant: aviso?.key?.participant || aviso?.participant,
    participantAlt: aviso?.key?.participantAlt,
    addressingMode: aviso?.key?.addressingMode,
    bot: [conn.user?.id, conn.user?.lid],
    quoted: { key: m.key, text: typeof m.text === 'string' ? m.text : '' },
  });
  // Flush REAL de la sesión antes del reset: el auth single-file
  // persiste diferido (3 s) y el aviso de grupo acaba de crear/
  // rotar la sender-key; si el SIGTERM del reset mata el proceso
  // antes del flush, al volver la edición reutiliza la iteración
  // y WhatsApp la descarta como duplicada. Se espera la
  // persistencia (principal y sub-bots, acotado) y recién ahí se
  // pide el reset. En privado/Termux es igual de inocuo.
  await flushRestartSessions(conn);
  process.send('reset');
};
handler.help = ['restart'];
handler.tags = ['owner'];
handler.command = ['restart', 'reiniciar'];
handler.rowner = true;
export default handler;
