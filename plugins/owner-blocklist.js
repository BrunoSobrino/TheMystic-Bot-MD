/* Creado por https://github.com/FG98F */

import { phoneOf } from '../src/libraries/lid.js';

const handler = async (m, {conn}) => {
 await conn.fetchBlocklist().then(async (data) => {
 const datas = global
 const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
 const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
 const tradutor = _translate.plugins.owner_blocklist

 let txt = `${tradutor.texto1} ${data.length}\n\n┌─⊷\n`;
 for (const i of data) {
   // Resolver a teléfono antes de mostrar: un LID sin resolver no es un
   // teléfono; mostrar solo los últimos dígitos (sin '@', para que
   // parseMention no fabrique una mención a un teléfono fantasma).
   const resolved = conn.resolveUser?.(i)?.jid || conn.decodeJid?.(i) || i;
   txt += String(resolved).endsWith('@s.whatsapp.net')
     ? `▢ @${phoneOf(resolved)}\n`
     : `▢ LID ••••${phoneOf(i).slice(-6)}\n`;
 }
   txt += '└───────────';
 return conn.reply(m.chat, txt, m, {mentions: await conn.parseMention(txt)});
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
