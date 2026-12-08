
import { canonicalUserJid } from '../src/libraries/lid.js';
import { bumpMissionCounter } from '../src/libraries/guild.js';

const handler = async (m, { conn, isPrems }) => {
  const datas = global
  // Clave canónica (LID -> teléfono): en master se leía
  // `users[m.sender]` directo y con LID el registro no se encontraba
  // (cooldown y EXP partidos). Igual que el resto de plugins RPG.
  const who = canonicalUserJid(conn, m.sender);
  const user = datas.db.data.users[who];
  const idioma = user?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.rpg_work

  global.work = tradutor.texto1;


  let enviando;
  if (enviando) return
  enviando = true
  const hasil = Math.floor(Math.random() * 5000);
  const time = user.lastwork + 600000;
  if (new Date - user.lastwork < 600000) throw `${tradutor.texto2[0]}${msToTime(time - new Date(), tradutor)}${tradutor.texto2[1]}`;
  conn.sendMessage(m.chat, { text: `${tradutor.texto3[0]}${pickRandom(global.work)}${tradutor.texto3[1]}${hasil}${tradutor.texto3[2]}` }, { quoted: m });
  user.exp += hasil;
  user.lastwork = new Date() * 1;
  // Fase 4: misiones del gremio — usar .work cuenta para la misión 2
  // ("usa .work 3 veces hoy"). El helper reinicia el día si cambió.
  try { bumpMissionCounter(user, 'missionsWork'); } catch {}
  enviando = false
};
handler.help = ['work'];
handler.tags = ['xp'];
handler.command = /^(work|trabajar|chambear)$/i
handler.fail = null;
export default handler;

function msToTime(duration, tradutor) {
  const milliseconds = parseInt((duration % 1000) / 100);
  let seconds = Math.floor((duration / 1000) % 60);
  let minutes = Math.floor((duration / (1000 * 60)) % 60);
  let hours = Math.floor((duration / (1000 * 60 * 60)) % 24);
  hours = (hours < 10) ? '0' + hours : hours;
  minutes = (minutes < 10) ? '0' + minutes : minutes;
  seconds = (seconds < 10) ? '0' + seconds : seconds;
  return minutes + tradutor.texto4[0] + seconds + tradutor.texto4[1];
}

function pickRandom(list) {
  return list[Math.floor(list.length * Math.random())];
}


