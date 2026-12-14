import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';
const handler = async (m, {conn}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_listmsg

  const msgs = global.db.data.msgs;
  const names = Object.keys(msgs);
  const text = `
${tradutor.texto1[0]}

${tradutor.texto1[1]}
${names.map((v) => '*👉🏻 ' + v).join('*\n*')}*
`.trim();
  // Fase 5 estilos: Android tabla AIRich; Web/iOS (y lista vacía) el
  // texto plano de siempre.
  await sendRichOrText(conn, m, {
    rich: () => names.length ? sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(cleanRichLabel(tradutor.texto1[0]));
      rich.addText(cleanRichLabel(tradutor.texto1[1]));
      rich.addTable([['#', '👉🏻'], ...names.map((v, i) => [String(i + 1), v])]);
    }) : false,
    text
  });
};
handler.help = ['vn', 'msg', 'video', 'audio', 'img', 'sticker'].map((v) => 'list' + v);
handler.tags = ['database'];
handler.command = /^list(vn|msg|video|audio|img|sticker)$/;
export default handler;
