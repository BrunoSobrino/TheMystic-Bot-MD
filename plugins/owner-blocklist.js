/* Creado por https://github.com/FG98F */

import { phoneOf } from '../src/libraries/lid.js';
import { cleanRichLabel, sendAIRichCard, sendRichOrText } from '../src/libraries/rich-style.js';

const handler = async (m, {conn}) => {
 await conn.fetchBlocklist().then(async (data) => {
 const datas = global
 const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
 const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
 const tradutor = _translate.plugins.owner_blocklist

 let txt = `${tradutor.texto1} ${data.length}\n\n┌─⊷\n`;
 const rows = [];
 for (const i of data) {
   // Resolver a teléfono antes de mostrar: un LID sin resolver no es un
   // teléfono; mostrar solo los últimos dígitos (sin '@', para que
   // parseMention no fabrique una mención a un teléfono fantasma).
   const resolved = conn.resolveUser?.(i)?.jid || conn.decodeJid?.(i) || i;
   const shown = String(resolved).endsWith('@s.whatsapp.net')
     ? `@${phoneOf(resolved)}`
     : `LID ••••${phoneOf(i).slice(-6)}`;
   rows.push([String(rows.length + 1), shown]);
   txt += `▢ ${shown}\n`;
 }
   txt += '└───────────';
 // Fase 5 estilos: Android tabla AIRich con el mismo enmascarado;
   // Web/iOS el texto plano de siempre, con sus menciones.
   return sendRichOrText(conn, m, {
     rich: () => rows.length ? sendAIRichCard(conn, m, (rich) => {
       rich.setTitle(cleanRichLabel(tradutor.texto1.split('\n')[0]));
       rich.addText(`${cleanRichLabel(tradutor.texto1.split('\n').pop())} ${data.length}`);
       rich.addTable([['#', '👤'], ...rows]);
     }) : false,
     text: txt,
     mentions: await conn.parseMention(txt)
   });
 }).catch((err) => {
   console.log(err);
   throw tradutor.texto2;  
 });
};

handler.help = ['blocklist'];
handler.tags = ['owner'];
handler.command = ['blocklist', 'listblock'];
handler.rowner = true;

export default handler;
