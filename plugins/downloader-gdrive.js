import fs from 'fs';
import {resolveGdrive, MAX_GDRIVE_BYTES} from '../src/libraries/gdrive.js';

const handler = async (m, {conn, args, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.descargas_gdrive

  if (!args[0]) throw `${tradutor.texto1} _${usedPrefix + command} https://drive.google.com/file/d/1dmHlx1WTbH5yZoNa_ln325q5dxLn1QHU/view_`;
  try {
    const res = await resolveGdrive(args[0]);
    if (res.fileSize && res.fileSize > MAX_GDRIVE_BYTES) {
      return m.reply(`${tradutor.texto4}\n\n*[ 📁 ] Archivo:* ${res.fileName}`);
    }
    conn.reply(m.chat, tradutor.texto2, m);
    await conn.sendFile(m.chat, res.downloadUrl, res.fileName, '', m, null, {mimetype: res.mimetype || undefined, asDocument: true});
  } catch (e) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, e)).catch(() => {});
    m.reply(tradutor.texto3);
    console.log(e);
  }
};
handler.command = /^(gdrive)$/i;
handler.help = ['gdrive'];
handler.tags = ['downloader'];
export default handler;
