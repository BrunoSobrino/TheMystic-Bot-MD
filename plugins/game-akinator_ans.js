import fetch from 'node-fetch';
import { canonicalUserJid } from '../src/libraries/lid.js';
import { grantTextGameReward } from '../src/libraries/gameReward.js';
import { sendButtonCard } from '../src/libraries/buttons-policy.js';
import { translate } from '@vitalets/google-translate-api';

// Fase 6 estilos: botones Sí/No/No sé en cada pregunta (Akinator es
// solo privado: quick clásico sin cita, máx. 3; en iOS/desconocido
// sendButtonCard cae a texto con los IDs escritos). El ID es un
// comando real `.akinator <n> <step>`: el clic llega como mensaje
// sintético de _templateResponse y lo resuelve game-akinator.js
// delegando aquí; el step evita que un botón de una pregunta vieja
// responda la actual. Las opciones 3/4/5 siguen en el texto de la
// tarjeta y se responden citando con el número, como siempre.
// Etiquetas desde el idioma del usuario (texto1: "0 - Sí" etc.).
export function akinatorButtons(tradutor, step, prefix = '.') {
  const labels = String(tradutor?.texto1 || '').split('\n').slice(0, 3)
    .map((line) => line.replace(/\*/g, '').replace(/^\s*\d+\s*-\s*/, '').trim());
  const icons = ['✅', '❌', '🤔'];
  return [0, 1, 2].map((n) => [`${icons[n]} ${labels[n] || n}`, `${prefix}akinator ${n} ${step}`]);
}

// Manda la pregunta como tarjeta con botones y devuelve el mensaje
// enviado (soal, para el flujo citado de siempre). Si la tarjeta
// falla, texto plano citado como antes.
export async function sendAkinatorQuestion(conn, m, body, tradutor, step, prefix = '.') {
  try {
    return await sendButtonCard(conn, m, {
      body,
      footer: 'The Mystic - Bot',
      buttons: akinatorButtons(tradutor, step, prefix)
    });
  } catch {
    return conn.sendMessage(m.chat, { text: body, mentions: [m.sender] }, { quoted: m });
  }
}


// Número limpio para mostrar: quita el dominio y el sufijo LID (:5).
// Sin esto, un JID LID con sufijo de dispositivo se muestra mal.
const num = (j) => String(j ?? '').split('@')[0].split(':')[0];

export async function before(m, { conn }) {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn || this, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.game_akinator_ans
  const teks = tradutor.texto1;


  if (global.db.data.users[m.sender].banned) return;
  if (!m.quoted || !m.quoted.fromMe || !m.quoted.isBaileys || !m.text) return !0;
  const aki = global.db.data.users[m.sender].akinator;
  if (!aki.sesi || m.quoted.id != aki.soal.key.id) return;
  if (!somematch(['0', '1', '2', '3', '4', '5'], m.text)) return this.sendMessage(m.chat, {text: `${tradutor.texto2} \n\n${teks}`}, {quoted: aki.soal});
  return answerAkinator(conn || this, m, m.text, tradutor);
}

// Resuelve una respuesta 0-5 de la sesión activa: la usa el flujo
// citado de siempre (before) y el botón `.akinator <n> <step>`
// (game-akinator.js). No valida cita: quien llama ya validó sesión.
export async function answerAkinator(conn, m, answer, tradutor) {
  const teks = tradutor.texto1;
  const aki = global.db.data.users[m.sender].akinator;
  const {server, frontaddr, session, signature, question, progression, step} = aki;
  if (step == '0' && answer == '5') return m.reply(tradutor.texto3);
  let res; let anu; let soal;
  try {
    if (answer == '5') res = await fetch(`https://api.lolhuman.xyz/api/akinator/back?apikey=${lolkeysapi}&server=${server}&session=${session}&signature=${signature}&step=${step}`);
    else res = await fetch(`https://api.lolhuman.xyz/api/akinator/answer?apikey=${lolkeysapi}&server=${server}&frontaddr=${frontaddr}&session=${session}&signature=${signature}&step=${step}&answer=${answer}`);
    anu = await res.json();
    if (anu.status != '200') {
      aki.sesi = false;
      aki.soal = null;
      return m.reply(tradutor.texto4);
    }
    anu = anu.result;
    if (anu.name) {
      await conn.sendMessage(m.chat, {image: {url: anu.image}, caption: `${tradutor.texto5} ${anu.name}*\n_${anu.description}_`, mentions: [m.sender]}, {quoted: m});
      aki.sesi = false;
      aki.soal = null;
      // Fase 2: al completarse (Akinator adivina), +10 mysticcoins
      // (con cooldown de 60 s por usuario). Al invocarse no se premia.
      grantTextGameReward(conn, m.sender);
    } else {
      const resultes = await translate(`${anu.question}`, {to: 'es', autoCorrect: true});
      soal = await sendAkinatorQuestion(conn, m, `${tradutor.texto6[0]} ${anu.step} (${anu.progression.toFixed(2)} %)*\n\n${tradutor.texto6[1]} @${num(m.sender)}*\n${tradutor.texto6[2]} ${resultes.text}*\n\n${teks}`, tradutor, anu.step);
      aki.soal = soal;
      aki.step = anu.step;
      aki.progression = anu.progression;
    }
  } catch (e) {
    import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, e)).catch(() => {});
    aki.sesi = false;
    aki.soal = null;
    m.reply(tradutor.texto7);
  }
  return !0;
}

function somematch( data, id ) {
  const res = data.find((el) => el === id );
  return res ? true : false;
}
