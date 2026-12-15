import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';
import { canonicalUserJid, resolveDisplayUsers } from '../src/libraries/lid.js';
const handler = async (m, {conn, isOwner}) => {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_listwarn

  const adv = Object.entries(global.db.data.users).filter((user) => user[1].warn);
  const imagewarn = './src/assets/images/menu/main/warn.png';
  // LID: la clave de DB puede ser el LID opaco; etiqueta legible y
  // nunca el LID/JID crudo. Sin ser owner no se muestra el teléfono
  // (username/nombre/genérico), como antes se ocultaba tras el JID.
  const rows = await resolveDisplayUsers(conn, adv.map(([jid]) => jid), { generic: tradutor.texto3, allowPhone: !!isOwner });
  const caption = `${tradutor.texto1}\n \n*╔═══════════════════·•*\n║ ${tradutor.texto2[0]} ${adv.length} ${tradutor.texto2[1]}${adv.length ? '\n' + adv.map(([, user], i) => `\n║\n║ ${i + 1}.- ${rows[i].label} *(${user.warn}/3)*\n║\n║ - - - - - - - - -`).join('\n') : ''}\n*╚══════════════════·•*`;
  // Fase 5 estilos: Android tabla AIRich (mismo dato que el texto);
  // Web/iOS (y lista vacía) el texto plano de siempre, con menciones.
  await sendRichOrText(conn, m, {
    rich: () => adv.length ? sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto1));
      rich.addText(`${cleanRichLabel(tradutor.texto2[0])} ${adv.length} ${cleanRichLabel(tradutor.texto2[1])}`);
      rich.addTable([['#', '👤', '⚠️'],
        ...adv.map(([, user], i) => [String(i + 1), rows[i].label, `${user.warn}/3`])]);
    }) : false,
    text: caption,
    mentions: rows.map((r) => r.mentionJid).filter(Boolean)
  });
};

handler.help = ['listwarn'];
handler.tags = ['group'];
handler.command = /^(listwarn)$/i;
handler.group = true;
handler.admin = true;
export default handler;
