/*

- Agradecimiento a la comunidad de "WSApp • Developers"
 * https://chat.whatsapp.com/FaQunmlp9BmDRk6lEEc9FJ
- Agradecimiento especial a Carlos (PT) por los codigos de interactiveMessage (botones)
- Agradecimiento a Darlyn1234 por la estructura de uso en este codigo y quoted
 * https://github.com/darlyn1234
- Adaptacion de imagen en tipo lista, codigo y funcionamiento por BrunoSobrino
 * https://github.com/BrunoSobrino

*/
import { prepareWAMessageMedia, generateWAMessageFromContent } from "baileys"
import { searchMusicList } from '../src/libraries/ytmusic.js';
import { getBizAdditionalNodes } from '../src/libraries/biz-node.js';
import { supportsButtons } from '../src/libraries/device-detect.js';
import fs from 'fs';

const handler = async (m, { conn, text, usedPrefix: prefijo }) => {
    const datas = global;
    const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje;
    const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
    const traductor = _translate.plugins.buscador_yts;

  if (!text) throw `⚠️ *${traductor.texto1}*`;

  // BUG: la condición era `device !== 'desktop' || device !== 'web'`,
  // que siempre es verdadera (un dispositivo no puede ser los dos a la
  // vez), así que la rama de texto plano nunca se ejecutaba. Además no
  // contemplaba iOS, donde los botones tampoco se ven. Ahora se usa el
  // helper: botones solo en Android, texto plano en iOS/Web/escritorio
  // y cuando no se puede detectar el dispositivo.
  if (supportsButtons(m)) {

  const videos = await searchMusicList(text, 'videos', 20);
  if (!videos || !videos.length) return m.reply(traductor.texto3)
  const randomIndex = Math.floor(Math.random() * videos.length);
  const randomVideo = videos[randomIndex];

  var messa = await prepareWAMessageMedia({ image: {url: randomVideo.thumbnail}}, { upload: conn.waUploadToServer })
  const interactiveMessage = {
    body: { text: `${traductor.texto4[0]}${videos.length}${traductor.texto4[1]}${randomVideo.title}${traductor.texto4[2]}${randomVideo.author.name}${traductor.texto4[3]}${randomVideo.views}\n*-› ${traductor.texto2[0]}:* ${randomVideo.url}${traductor.texto4[4]}${randomVideo.thumbnail}`.trim() },
    footer: { text: `${global.wm}`.trim() },
      header: {
          title: `*< YouTube Search />*\n`,
          hasMediaAttachment: true,
          imageMessage: messa.imageMessage,
      },
    nativeFlowMessage: {
      buttons: [
        {
          name: 'single_select',
          buttonParamsJson: JSON.stringify({
            title: traductor.texto5,
            sections: videos.map((video) => ({
              title: video.title,
              rows: [
                {
                  header: video.title,
                  title: video.author.name,
                  description: traductor.texto6[0],
                  id: `${prefijo}ytmp3 ${video.url}`
                },
                {
                  header: video.title,
                  title: video.author.name,
                  description: traductor.texto6[1],
                  id: `${prefijo}ytmp4 ${video.url}`
                }
              ]
            }))
          })
        }
      ],
      messageParamsJson: ''
    }
  };

        let msg = generateWAMessageFromContent(m.chat, {
            viewOnceMessage: {
                message: {
                    interactiveMessage,
                },
            },
        }, { userJid: conn.user.id, quoted: m })
      // Nodo `biz`: nota "servicio seguro de Meta" al llegar el mensaje
      // con botones (mismo mecanismo que el fork @dnuzi/baileys). Solo
      // sale una vez por chat, no en cada mensaje con botones.
      conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id, additionalNodes: getBizAdditionalNodes(m.chat, msg.message) });

  } else {
  const datas = global;
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const traductor = _translate.plugins.buscador_yts;
  const tes = await searchMusicList(text, 'videos', 20);
  const teks = tes.map((v) => {
    switch (v.type) {
      case 'video': return `
° *_${v.title}_*
↳ 🫐 *_${traductor.texto2[0]}_* ${v.url}
↳ 🕒 *_${traductor.texto2[1]}_* ${v.timestamp}
↳ 📥 *_${traductor.texto2[2]}_* ${v.ago}
↳ 👁 *_${traductor.texto2[3]}_* ${v.views}`;
    }
  }).filter((v) => v).join('\n\n◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦◦\n\n');
  // En texto plano se listan los videos y se indica cómo bajarlos: los
  // botones usaban `.ytmp3 <url>` (audio) y `.ytmp4 <url>` (video).
  const opciones = `\n\n*${tradutor.texto5}:*\n🎵 ${tradutor.texto6[0]}: ${prefijo}ytmp3 <url>\n🎬 ${tradutor.texto6[1]}: ${prefijo}ytmp4 <url>`;
  conn.sendFile(m.chat, tes[0].thumbnail, 'error.jpg', (teks.trim() + opciones), m);
  }
};
handler.help = ['ytsearch <texto>'];
handler.tags = ['search'];
handler.command = /^(ytsearch|yts|searchyt|buscaryt|videosearch|audiosearch)$/i;
export default handler;
