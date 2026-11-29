import fs from 'fs';
import fetch from 'node-fetch';

const regex = /(?:https|git)(?::\/\/|@)github\.com[\/:]([^\/:]+)\/(.+)/i;
const handler = async (m, {args, usedPrefix, command}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.descargas_gitclone

  if (!args[0]) throw `${tradutor.texto1} _${usedPrefix + command} https://github.com/BrunoSobrino/TheMystic-Bot-MD_`;
  if (!regex.test(args[0])) throw tradutor.texto2;
  let [_, user, repo] = args[0].match(regex) || [];
  repo = repo.replace(/.git$/, '');
  const url = `https://api.github.com/repos/${user}/${repo}/zipball`;
  const res = await fetch(url, {method: 'HEAD'});
  const disposition = res.headers.get('content-disposition');
  const match = disposition ? disposition.match(/attachment; filename=(.*)/) : null;
  if (!match) throw tradutor.texto2;
  const filename = match[1];
  m.reply(tradutor.texto3);
  conn.sendFile(m.chat, url, filename, null, m);
};
handler.command = /^(gitclone)$/i;
handler.help = ['gitclone'];
handler.tags = ['downloader'];
export default handler;
