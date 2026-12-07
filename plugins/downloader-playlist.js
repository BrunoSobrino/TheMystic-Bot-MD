import { searchMusicList } from '../src/libraries/ytmusic.js';
import { canonicalUserJid } from '../src/libraries/lid.js';
import fs from 'fs';



const handler = async (m, {conn, text, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.downloader_playlist


  if (!text) throw `${tradutor.texto1} \n*${usedPrefix + command} Begin you*`;
  try {
    const vids_ = {
      // B8: se guarda el JID canónico; .yta/.ytv buscan por JID canónico,
      // así la lista no se pierde si el remitente cambia de LID a PN.
      from: canonicalUserJid(conn, m.sender),
      urls: [],
    };
    if (!global.videoList) {
      global.videoList = [];
    }
    if (global.videoList[0] && canonicalUserJid(conn, global.videoList[0].from) === canonicalUserJid(conn, m.sender)) {
      global.videoList.splice(0, global.videoList.length);
    }
    const results = { all: await searchMusicList(text, 'videos', 20) };
    const textoInfo = `${tradutor.texto2[0]}
◉ ${usedPrefix}audio <numero>
◉ ${usedPrefix}video <numero>

${tradutor.texto2[1]}
*◉ ${usedPrefix}audio 5*
*◉ ${usedPrefix}video 8*`.trim();
    const teks = results.all.map((v, i) => {
      const link = v.url;
      vids_.urls.push(link);
      return `[${i + 1}] ${v.title}
↳ ${tradutor.texto2[2]} ${v.url}
↳ ${tradutor.texto2[3]}* ${v.timestamp}
↳ ${tradutor.texto2[4]} ${v.ago}
↳ ${tradutor.texto2[5]} ${v.views}`;
    }).join('\n\n◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦\n\n');
    conn.sendFile(m.chat, results.all[0].thumbnail, 'yts.jpeg', textoInfo + '\n\n' + teks, m);
    global.videoList.push(vids_);
  } catch {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, null)).catch(() => {});
    await m.reply(`${tradutor.texto3}`);
  }
};
handler.help = ['playlist *<texto>*'];
handler.tags = ['search'];
handler.command = /^(playlist|playlist2)$/i;
export default handler;
