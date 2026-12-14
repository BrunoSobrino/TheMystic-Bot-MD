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
  repo = repo.replace(/\.git$/, '').split('/')[0];
  const url = `https://api.github.com/repos/${user}/${repo}/zipball`;
  const res = await fetch(url, {method: 'HEAD'});
  const disposition = res.headers.get('content-disposition');
  const match = disposition ? disposition.match(/attachment; filename=(.*)/) : null;
  if (!match) throw tradutor.texto2;
  // El nombre que devuelve GitHub a veces trae "#hidden#" en lugar del
  // dueño del repo: se corrige por el usuario correcto de la URL y, si
  // aun así no aparece, el nombre se arma como usuario-repo.zip.
  let filename = match[1].trim().replace(/^"|"$/g, '').replace(/#hidden#/gi, user);
  if (!filename.toLowerCase().includes(user.toLowerCase())) filename = `${user}-${repo}.zip`;
  m.reply(`${tradutor.texto3}\n\n▢ *${user}/${repo}*`);
  conn.sendFile(m.chat, url, filename, `▢ *${user}/${repo}*`, m);
};
handler.command = /^(gitclone)$/i;
handler.help = ['gitclone'];
handler.tags = ['downloader'];
export default handler;
