import {webSearch, searchScreenshot} from '../src/libraries/web-search.js';

let handler = async (m, {conn, args}) => {
  const idioma = global.db.data.users[m.sender].language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.buscador_google;

  const text = args.join(' ');
  if (!text) return conn.reply(m.chat, `${tradutor.texto1}`, m);

  // Captura de resultados en paralelo, como la ss de antes; si
  // falla o tarda, se responde solo la lista de texto.
  const [{results}, shot] = await Promise.all([
    webSearch(text),
    searchScreenshot(text).catch(() => null),
  ]);
  if (!results.length) return conn.reply(m.chat, `${tradutor.texto3 || tradutor.texto1}`, m);

  let teks = `*${tradutor.texto2} _${text}_*\n`;
  results.forEach((g, i) => {
    teks += `\n*${i + 1}. ${g.title}*\n${g.url}\n`;
    if (g.description) teks += `_${g.description}_\n`;
  });
  if (shot) {
    try {
      await conn.sendMessage(
        m.chat,
        {image: shot, caption: `*${tradutor.texto2} ${text}*`},
        {quoted: m}
      );
    } catch {
      // Sin captura: queda la lista de texto.
    }
  }
  await conn.reply(m.chat, teks.trim(), m);
};
handler.help = ['google', 'googlef'].map((v) => v + ' <pencarian>');
handler.tags = ['internet'];
handler.command = /^googlef?$/i;
export default handler;
