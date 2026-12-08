import { canonicalUserJid } from '../src/libraries/lid.js';
import { grantTextGameReward } from '../src/libraries/gameReward.js';

const toM = (a) => '@' + String(a).split('@')[0].split(':')[0];
function handler(m, {groupMetadata, conn}) {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.fun_formarpareja

  const ps = groupMetadata.participants.map((v) => v.id);
  const a = ps.getRandom();
  let b;
  do b = ps.getRandom();
  while (b === a);
  m.reply(`*${toM(a)}, ${tradutor.texto1[0]} ${toM(b)}, ${tradutor.texto1[1]}`, null, {
    mentions: [a, b],
  });
  // Fase 2: jugar da +10 mysticcoins (con cooldown de 60 s por usuario).
  grantTextGameReward(conn, m.sender);
}
handler.help = ['formarpareja'];
handler.tags = ['game'];
handler.command = ['formarpareja', 'formarparejas'];
handler.group = true;
export default handler;
