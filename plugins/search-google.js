import {googleIt} from '@bochilteam/scraper';
import axios from 'axios';


let handler = async (m, { conn, command, args, usedPrefix }) => {

  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.buscador_google

  const fetch = (await import('node-fetch')).default;
  const text = args.join` `;
  if (!text) return conn.reply(m.chat, `${tradutor.texto1}`, m);
const url = 'https://google.com/search?q=' + encodeURIComponent(text);
try {
const search = await googleIt(text);
let teks = `*${tradutor.texto2} _${text}_*\n\n${url}\n\n`
for (let g of (search.articles || [])) {
teks += `_*${g.title}*_\n_${g.url}_\n_${g.description}_\n\n`
}
const ss = `https://image.thum.io/get/fullpage/${url}`
await conn.sendFile(m.chat, ss, 'error.png', teks, m)
} catch {
conn.reply(m.chat, url, m)
}
} 
handler.help = ['google', 'googlef'].map((v) => v + ' <pencarian>');
handler.tags = ['internet'];
handler.command = /^googlef?$/i;
export default handler;

