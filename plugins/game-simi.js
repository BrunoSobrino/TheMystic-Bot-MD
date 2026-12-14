import fs from 'fs';
import { translate } from '@vitalets/google-translate-api';
import axios from 'axios';
import fetch from 'node-fetch';
import { simsimiChat } from '../src/libraries/simsimi.js';
import { canonicalUserJid } from '../src/libraries/lid.js';
import { grantTextGameReward } from '../src/libraries/gameReward.js';

const handler = async (m, {conn, text, command, args, usedPrefix}) => {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.fun_simi
  
  if (!text) throw `${tradutor.texto1} ${usedPrefix + command} Hola Bot*`;
  try {
      const resSimi = await simitalk(text, undefined, undefined, tradutor);
      conn.sendMessage(m.chat, { text: resSimi.resultado.simsimi }, { quoted: m });
      // Fase 2: jugar da +10 mysticcoins (con cooldown de 60 s por usuario).
      grantTextGameReward(conn, m.sender);
  } catch {
      throw tradutor.texto2;
  }
};
handler.help = ['simi', 'bot'].map((v) => v + ' <teks>');
handler.tags = ['game'];
handler.command = /^((sim)?simi|bot|alexa|cortana)$/i;
export default handler;

async function simitalk(ask, apikeyyy = "iJ6FxuA9vxlvz5cKQCt3", language = "es", tradutor) {
    if (!ask) return { status: false, resultado: { msg: (tradutor || {}).texto4 }};
    try {
        let texto = await simsimiChat(ask, language);
        if (!texto || texto == 'indefinida') texto = XD // Se usa "XD" para causar error y usar otra opción.
        return { status: true, resultado: { simsimi: texto }};
    } catch (error1) {  
    try {
        const response1 = await axios.get(`${global.BASE_API_DELIRIUS}/tools/simi?text=${encodeURIComponent(ask)}`);
        const trad1 = await translate(`${response1.data.data.message}`, {to: language, autoCorrect: true});
        if (trad1.text == 'indefinida' || response1 == '' || !response1.data) trad1 = XD // Se usa "XD" para causar error y usar otra opción.  
        return { status: true, resultado: { simsimi: trad1.text }};        
    } catch {
        try {
            const response2 = await axios.get(`https://api.anbusec.xyz/api/v1/simitalk?apikey=${apikeyyy}&ask=${ask}&lc=${language}`);
            return { status: true, resultado: { simsimi: response2.data.message }};       
        } catch (error2) {
            return { status: false, resultado: { msg: (tradutor || {}).texto5, error: error2.message }};
        }
    }
}}

