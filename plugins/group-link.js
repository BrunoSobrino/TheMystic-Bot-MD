import fs from 'fs';
import { prepareWAMessageMedia, generateWAMessageFromContent } from "baileys";
import { supportsButtons } from '../src/libraries/device-detect.js';
import { getBizAdditionalNodes } from '../src/libraries/biz-node.js';

const handler = async (m, {conn, args}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.gc_link

  let ppgc;
  try {
      ppgc = await conn.profilePictureUrl(m.chat, 'image')
  } catch {
      ppgc = 'https://i.ibb.co/RBx5SQC/avatar-group-large-v2.png'
  }  
  const ppgcbuff = await conn.getFile(ppgc)    

    
    // BUG: la condición era `device !== 'desktop' || device !== 'web'`,
    // que siempre es verdadera, así que la rama de texto plano nunca se
    // ejecutaba. Además no contemplaba iOS. Ahora: botones solo en
    // Android, texto plano en iOS/Web/escritorio o si no se detecta.
    if (supportsButtons(m)) {
        const linkcode = await conn.groupInviteCode(m.chat)
        var messa = await prepareWAMessageMedia({ image: ppgcbuff.data}, { upload: conn.waUploadToServer })
        let msg = generateWAMessageFromContent(m.chat, {
            viewOnceMessage: {
                message: {
                    interactiveMessage: {
                        body: { text: 'https://chat.whatsapp.com/' + await conn.groupInviteCode(m.chat) },
                        footer: { text: `${global.wm}`.trim() },
                        header: {
                            hasMediaAttachment: true,
                            imageMessage: messa.imageMessage,
                        },
                        nativeFlowMessage: {
                            buttons: [
                                {
                                    // URL Redirect 
                                    name: 'cta_copy',
                                    buttonParamsJson: JSON.stringify({
                                        display_text: tradutor.texto2,
                                        copy_code: `https://chat.whatsapp.com/${linkcode}`,
                                        id: `https://chat.whatsapp.com/${linkcode}`
                                    })
                                },                   
                            ],
                            messageParamsJson: "",
                        },
                    },
                },
            }
        }, { userJid: conn.user.jid, quoted: m})
      // Nodo `biz`: nota "servicio seguro de Meta" al llegar el mensaje
      // con botones (mismo mecanismo que el fork @dnuzi/baileys). Solo
      // sale una vez por chat, no en cada mensaje con botones.
      conn.relayMessage(m.chat, msg.message, { messageId: msg.key.id, additionalNodes: getBizAdditionalNodes(m.chat, msg.message) });
    } else {
        // Texto plano con el enlace del grupo. Dos bugs aquí: usaba la
        // variable `group` (indefinida, reventaba) y un externalAdReply
        // cuya tarjeta hace que el mensaje no se vea en el receptor
        // (mismo problema que /host en el PR #534). Texto plano y listo.
        const linkcode = await conn.groupInviteCode(m.chat);
        await conn.reply(m.chat, 'https://chat.whatsapp.com/' + linkcode, m);
   }
};
handler.help = ['link'];
handler.tags = ['group'];
handler.command = /^(link(gro?up)?)$/i;
handler.group = true;
handler.botAdmin = true;
export default handler;
