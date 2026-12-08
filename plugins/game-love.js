import { canonicalUserJid } from '../src/libraries/lid.js';
import { grantTextGameReward } from '../src/libraries/gameReward.js';

// Número limpio para mostrar: quita el dominio y el sufijo LID (:5).
// Sin esto, un JID LID (5219833079450:5@lid) se muestra como @5219833079450:5.
const num = (j) => String(j ?? '').split('@')[0].split(':')[0];

const handler = async (m, { conn, command, text }) => {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.fun_love

  const lovePercentage = Math.floor(Math.random() * 100);
  const isHighLove = lovePercentage >= 50;
  const loveMessages = tradutor.texto1;
  const notSoHighLoveMessages = tradutor.texto2;
  const loveDescription = isHighLove ? tradutor.texto3[0] : tradutor.texto3[1];
  const getRandomMessage = (messages) => messages[Math.floor(Math.random() * messages.length)];
  const loveMessage = isHighLove ? getRandomMessage(loveMessages) : getRandomMessage(notSoHighLoveMessages);
  const response =
    `━━━━━━━⬣ *LOVE* ⬣━━━━━━━\n` +
    `${tradutor.texto4[0]}, ${text} ${tradutor.texto4[1]} @${num(m.sender)} ${loveDescription} ${tradutor.texto4[2]} ${lovePercentage}% ${tradutor.texto4[3]}\n\n` +
    `*❥ ${loveMessage}*\n` +
    `━━━━━━━⬣ *LOVE* ⬣━━━━━━━`    
  
  async function loading() {
var hawemod = [
"《 █▒▒▒▒▒▒▒▒▒▒▒》10%",
"《 ████▒▒▒▒▒▒▒▒》30%",
"《 ███████▒▒▒▒▒》50%",
"《 ██████████▒▒》80%",
"《 ████████████》100%"
]
   let { key } = await conn.sendMessage(m.chat, {text: tradutor.texto5, mentions: conn.parseMention(response)}, {quoted: m})
 for (let i = 0; i < hawemod.length; i++) {
   await new Promise(resolve => setTimeout(resolve, 1000)); 
   await conn.sendMessage(m.chat, {text: hawemod[i], edit: key, mentions: conn.parseMention(response)}, {quoted: m}); 
  }
  await conn.sendMessage(m.chat, {text: response, edit: key, mentions: conn.parseMention(response)}, {quoted: m});         
 }
loading()
// Fase 2: jugar da +10 mysticcoins (con cooldown de 60 s por usuario).
grantTextGameReward(conn, m.sender);
};
handler.help = ['love'];
handler.tags = ['game'];
handler.command = /^(love|amor)$/i;
export default handler;
