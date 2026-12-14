import fetch from 'node-fetch';
import { translate } from '@vitalets/google-translate-api';
import { answerAkinator, sendAkinatorQuestion } from './game-akinator_ans.js';

// Número limpio para mostrar: quita el dominio y el sufijo LID (:5).
// Sin esto, un JID LID con sufijo de dispositivo se muestra mal.
const num = (j) => String(j ?? '').split('@')[0].split(':')[0];

const handler = async (m, {conn, usedPrefix, command, text}) => {
  const datas = global
  const idioma = datas.db.data.users[m.sender].language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.game_akinator

  if (m.isGroup) return;
  const aki = global.db.data.users[m.sender].akinator;
  // Fase 6 estilos: botón Sí/No/No sé. El ID del botón es este mismo
  // comando (`.akinator <0-5> <step>`), así el clic sintético de
  // _templateResponse entra aquí y delega en la lógica de respuesta
  // de siempre; en iOS el ID se escribe a mano igual. Step distinto
  // al actual = botón de una pregunta vieja: no responde la actual.
  const ansMatch = String(text || '').trim().match(/^([0-5])(?:\s+(\d+))?$/);
  if (ansMatch) {
    if (!aki.sesi) return m.reply(tradutor.texto1);
    if (ansMatch[2] !== undefined && String(aki.step) !== ansMatch[2]) return conn.reply(m.chat, tradutor.texto3, aki.soal);
    const tradutorAns = _translate.plugins.game_akinator_ans;
    return answerAkinator(conn, m, ansMatch[1], tradutorAns);
  }
  if (text == 'end') {
    if (!aki.sesi) return m.reply(tradutor.texto1);
    aki.sesi = false;
    aki.soal = null;
    m.reply(tradutor.texto2);
  } else {
    if (aki.sesi) return conn.reply(m.chat, tradutor.texto3, aki.soal);
    try {
      const res = await fetch(`https://api.lolhuman.xyz/api/akinator/start?apikey=${lolkeysapi}`);
      const anu = await res.json();
      if (anu.status !== 200) throw tradutor.texto4;
      const {server, frontaddr, session, signature, question, progression, step} = anu.result;
      aki.sesi = true;
      aki.server = server;
      aki.frontaddr = frontaddr;
      aki.session = session;
      aki.signature = signature;
      aki.question = question;
      aki.progression = progression;
      aki.step = step;
      const resultes2 = await translate(question, {to: 'es', autoCorrect: false});
      let txt = `${tradutor.texto5[0]} @${num(m.sender)}*\n${tradutor.texto5[1]} ${resultes2.text}*\n\n`;
      txt += tradutor.texto5[2] 
      txt += tradutor.texto5[3] 
      txt += tradutor.texto5[4]
      txt += tradutor.texto5[5] 
      txt += tradutor.texto5[6] 
      txt += `${tradutor.texto5[7]}  ${usedPrefix + command} ${tradutor.texto5[8]}`;
      // Botones Sí/No/No sé (privado quick; iOS texto con IDs). El
      // cuerpo conserva la lista 0-4 y el `.akinator end` de siempre.
      const tradutorAns = _translate.plugins.game_akinator_ans;
      const soal = await sendAkinatorQuestion(conn, m, txt, tradutorAns, step, usedPrefix);
      aki.soal = soal;
    } catch {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, null)).catch(() => {});
      m.reply(tradutor.texto6);
    }
  }
};
handler.menu = ['akinator'];
handler.tags = ['game'];
handler.command = /^(akinator)$/i;
handler.help = ['akinator'];
export default handler;
