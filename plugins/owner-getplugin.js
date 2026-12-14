import fs from 'fs';
import { sendRichOrText, sendAIRichCard } from '../src/libraries/rich-style.js';

// Tope del bloque de código en la tarjeta AIRich: los plugins más
// grandes (decenas de KB) se recortan en la tarjeta y el archivo
// completo sigue llegando como documento, igual que antes.
const MAX_RICH_CODE = 20000;

const handler = async (m, {conn, isROwner, usedPrefix, command, text}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_getplugin

  const ar = Object.keys(plugins);
  const ar1 = ar.map((v) => v.replace('.js', ''));
  if (!text) throw `${tradutor.texto1[0]} ${usedPrefix + command}* info-infobot\n\n${tradutor.texto1[1]} ${ar1.map((v) => ' ' + v).join`\n*◉*`}`;
  if (!ar1.includes(text)) return m.reply(`${tradutor.texto2[0]} "${text}", ${tradutor.texto2[1]} ${ar1.map((v) => ' ' + v).join`\n*◉*`}`);

  const file = fs.readFileSync(`./plugins/${text}.js`);
  const code = file.toString();
  const size = file.length >= 1024 ? `${(file.length / 1024).toFixed(1)} KB` : `${file.length} B`;
  const author = global.author || 'BrunoSobrino';

  // Android: tarjeta AIRich (título, tabla plugin/autor/tamaño, código
  // e imagen Buffer global.imagen1). Web/iOS: el código en texto plano,
  // como antes. En ambos casos el documento .js llega después.
  const sent = await sendRichOrText(conn, m, {
    rich: () => sendAIRichCard(conn, m, (rich) => {
      rich.setTitle(`${text}.js`);
      rich.addTable([
        ['Plugin', 'Autor', 'Tamaño'],
        [`${text}.js`, author, size]
      ]);
      rich.addCode('javascript', code.length > MAX_RICH_CODE ? code.slice(0, MAX_RICH_CODE) : code);
      if (code.length > MAX_RICH_CODE) rich.addText(`… (${size}, código completo en el documento adjunto)`);
      if (Buffer.isBuffer(global.imagen1) && global.imagen1.length) rich.addImage(global.imagen1);
    }),
    text: code
  });
  await conn.sendMessage(m.chat, {document: file, mimetype: 'application/javascript', fileName: `${text}.js`}, {quoted: sent?.key ? sent : m});
};
handler.help = ['getplugin'].map((v) => v + ' *<nombre>*');
handler.tags = ['owner'];
handler.command = /^(getplugin|gp)$/i;
handler.rowner = true;
export default handler;
