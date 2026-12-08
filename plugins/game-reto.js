import { canonicalUserJid } from '../src/libraries/lid.js';
import { grantTextGameReward } from '../src/libraries/gameReward.js';

const handler = async (m, {conn}) => {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.fun_reto

  global.bucin = tradutor.texto1;

  conn.reply(m.chat, `${tradutor.texto2[0]}\n*“${pickRandom(global.bucin)}”*\n${tradutor.texto2[1]}`, m);
  // Fase 2: jugar da +10 mysticcoins (con cooldown de 60 s por usuario).
  grantTextGameReward(conn, m.sender);
};
handler.help = ['reto'];
handler.tags = ['game'];
handler.command = /^reto/i;
export default handler;

function pickRandom(list) {
  return list[Math.floor(list.length * Math.random())];
}


