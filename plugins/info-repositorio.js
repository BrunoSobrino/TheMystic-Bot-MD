import fs from 'fs';
import moment from 'moment-timezone';
import fetch from 'node-fetch';
import { sendLinkCardOrText } from '../src/libraries/rich-style.js';


const handler = async (m, { conn, args, usedPrefix }) => {
   const datas = global
   const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
   const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
   const tradutor = _translate.plugins.info_repositorio

   const res = await fetch('https://api.github.com/repos/BrunoSobrino/TheMystic-Bot-MD');
   const json = await res.json();
   const repoUrl = json?.html_url || 'https://github.com/BrunoSobrino/TheMystic-Bot-MD';
   const stats = `${json?.forks_count || '-'} ${tradutor.texto1[8]} ${json?.stargazers_count || '-'} ${tradutor.texto1[9]} ${json?.open_issues_count || '-'} ${tradutor.texto1[10]}`.trim();
   // Texto plano completo (Web/iOS): con la URL y el comando .gitclone,
   // como antes.
   let txt = `${tradutor.texto1[0]}\n\n`;
   txt += `${tradutor.texto1[1]} ${json?.name || tradutor.texto1[2]}\n\n`;
   txt += `${tradutor.texto1[3]} ${json?.watchers_count || '-'}\n\n`;
   txt += `${tradutor.texto1[4]} ${(json?.size / 1024).toFixed(2) || '-'} MB\n\n`;
   txt += `${tradutor.texto1[5]} ${moment(json?.updated_at).format('DD/MM/YY - HH:mm:ss') || '-'}\n\n`;
   txt += `${tradutor.texto1[6]} ${repoUrl}\n\n`;
   txt += `${stats}\n`;
   txt += `${tradutor.texto1[11]}\n_${usedPrefix}gitclone ${repoUrl}_`;
   // Android: tarjeta de enlace externalAdReply (forma confirmada del
   // fix #622: texto sin URL, solo sourceUrl, sin quoted). El cuerpo de
   // la tarjeta no lleva URL ni el .gitclone con URL, o WhatsApp normal
   // descarta la tarjeta; tocándola se abre el repositorio.
   let richTxt = `${tradutor.texto1[0]}\n\n`;
   richTxt += `${tradutor.texto1[1]} ${json?.name || tradutor.texto1[2]}\n\n`;
   richTxt += `${tradutor.texto1[3]} ${json?.watchers_count || '-'}\n\n`;
   richTxt += `${tradutor.texto1[4]} ${(json?.size / 1024).toFixed(2) || '-'} MB\n\n`;
   richTxt += `${tradutor.texto1[5]} ${moment(json?.updated_at).format('DD/MM/YY - HH:mm:ss') || '-'}\n\n`;
   richTxt += stats;
   await sendLinkCardOrText(conn, m, {
      title: json?.name || tradutor.texto1[2],
      body: richTxt.trim(),
      cardBody: stats,
      sourceUrl: repoUrl,
      text: txt.trim()
   });
};
handler.command = ['script', 'repositorio', 'repo']
handler.help = ['script', 'repositorio', 'repo'];
handler.tags = ['info'];
export default handler;
