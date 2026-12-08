import { canonicalUserJid } from '../src/libraries/lid.js';
import { grantTextGameReward } from '../src/libraries/gameReward.js';

const handler = async (m, {conn}) => {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.fun_verdad

  global.verdad = tradutor.texto3;

  conn.reply(m.chat, `${tradutor.texto4[0]}\n*“${pickRandom(global.verdad)}”*\n${tradutor.texto4[1]}`, m);
  // Fase 2: jugar da +10 mysticcoins (con cooldown de 60 s por usuario).
  grantTextGameReward(conn, m.sender);
};
handler.help = ['verdad'];
handler.tags = ['game'];
handler.command = /^verdad/i;
export default handler;

function pickRandom(list) {
  return list[Math.floor(list.length * Math.random())];
}


