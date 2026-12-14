import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';
const handler = async (m, {conn, isOwner}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_listwarn

  const adv = Object.entries(global.db.data.users).filter((user) => user[1].warn);
  const warns = global.db.data.users.warn;
  const user = global.db.data.users;
  const imagewarn = './src/assets/images/menu/main/warn.png';
  const caption = `${tradutor.texto1}\n 
*╔═══════════════════·•*
║ ${tradutor.texto2[0]} ${adv.length} ${tradutor.texto2[1]} ${adv ? '\n' + adv.map(([jid, user], i) => {
i++
return `
║
║ ${i}.- ${isOwner ? '@' + jid.split`@`[0].split(':')[0] : jid} *(${user.warn}/3)*\n║\n║ - - - - - - - - -`.trim()}).join('\n') : ''}
*╚══════════════════·•*`;
  // Fase 5 estilos: Android tabla AIRich (mismo dato que el texto);
  // Web/iOS (y lista vacía) el texto plano de siempre, con menciones.
  await sendRichOrText(conn, m, {
    rich: () => adv.length ? sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto1));
      rich.addText(`${cleanRichLabel(tradutor.texto2[0])} ${adv.length} ${cleanRichLabel(tradutor.texto2[1])}`);
      rich.addTable([['#', '👤', '⚠️'],
        ...adv.map(([jid, user], i) => [String(i + 1), isOwner ? '@' + jid.split('@')[0].split(':')[0] : jid, `${user.warn}/3`])]);
    }) : false,
    text: caption,
    mentions: await conn.parseMention(caption)
  });
};

handler.help = ['listwarn'];
handler.tags = ['group'];
handler.command = /^(listwarn)$/i;
handler.group = true;
handler.admin = true;
export default handler;
