import {webSearch, renderSearchImage, SEARCH_LOCALES} from '../src/libraries/web-search.js';
import {reportError} from '../src/libraries/errorReport.js';

let handler = async (m, {conn, args}) => {
  // Idioma configurado: el del grupo en grupos, el del usuario en
  // privado (con respaldo al otro). Manda en textos y en la
  // región de búsqueda.
  const userLang = global.db.data.users[m.sender]?.language;
  const chatLang = global.db.data.chats?.[m.chat]?.language;
  const configured = m.isGroup ? chatLang || userLang : userLang || chatLang;
  const idioma = SEARCH_LOCALES[configured] ? configured : global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.buscador_google;

  const text = args.join(' ');
  if (!text) {
    const ejemplos = tradutor.texto4 ? `\n\n${tradutor.texto4}` : '';
    return conn.reply(m.chat, `${tradutor.texto1}${ejemplos}`, m);
  }

  const {results, label, locale} = await webSearch(text, idioma);
  if (!results.length) return conn.reply(m.chat, `${tradutor.texto3 || tradutor.texto1}`, m);

  let teks = `*${tradutor.texto2} _${text}_*\n`;
  results.forEach((g, i) => {
    teks += `\n*${i + 1}. ${g.title}*\n${g.url}\n`;
    if (g.description) teks += `_${g.description}_\n`;
  });

  // Imagen generada desde estos mismos resultados (mismo orden y
  // enlaces que la lista de abajo), no una captura de otro buscador.
  // Si sharp falla, queda solo la lista y el fallo va al panel
  // (Errores), sin logs extra en consola.
  try {
    const image = await renderSearchImage(text, results, {
      heading: tradutor.texto2.replace(/\s*:\s*$/, ''),
      footer: label ? `${label} · ${locale}` : locale,
    });
    await conn.sendMessage(
      m.chat,
      {image, caption: `*${tradutor.texto2} ${text}*`},
      {quoted: m}
    );
  } catch (e) {
    reportError({
      plugin: 'search-google.js',
      command: '.google',
      user: m.sender,
      chat: m.chat,
      message: `[google] imagen de resultados: ${e?.message || e}`,
      stack: e?.stack || null,
    });
  }
  await conn.reply(m.chat, teks.trim(), m);
};
handler.help = ['google', 'googlef'].map((v) => v + ' <texto>');
handler.tags = ['internet'];
handler.command = /^googlef?$/i;
export default handler;
