import axios from 'axios';
import * as cheerio from 'cheerio';

// Antes venía de @bochilteam/scraper (scraper-sosmed), que importa el
// default de cheerio sin declararlo: con cheerio 1.x eso revienta al cargar.
async function googleIt(query) {
  const {data} = await axios.get('https://www.google.com/search', {
    params: {q: query},
    headers: {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/96.0.4664.110 Safari/537.36'},
  });
  const $ = cheerio.load(data);
  const articles = [];
  $('div.tF2Cxc').each(function() {
    const el = $(this);
    const title = el.find('div.yuRUbf > a > h3').text();
    const url = el.find('div.yuRUbf > a[href]').attr('href');
    const description = el.find('div.VwiC3b > span').text() || el.find('div.VwiC3b').text();
    if (url) articles.push({title, url, description});
  });
  return {articles};
}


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

