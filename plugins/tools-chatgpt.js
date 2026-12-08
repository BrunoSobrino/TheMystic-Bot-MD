import fs from 'fs';
import { askDola } from '../src/libraries/dola.js';

let handler = async (m, { conn, args, usedPrefix, command, text }) => {

        const datas = global;
        const idioma = datas.db.data.users[m.sender]?.language || global.defaultLenguaje;
        const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
        const tradutor = _translate.plugins.herramientas_chatgpt;

    try {
        if (!text) return m.reply(Array.isArray(tradutor.texto1) ? tradutor.texto1.join('\n') : tradutor.texto1);

        // Reparado: el backend anterior (POST a luminai.my.id) está muerto
        // (no conecta). Ahora usa Dola AI (src/libraries/dola.js), sin
        // claves ni cookies: registra un dispositivo invitado y responde
        // en ~2 s, con memoria de conversación en el propio servicio.
        // La descripción de imágenes vía luminai se eliminó: ese
        // servicio no conecta, así que ya no se puede describir imágenes.
        const res = await askDola(text);
        const result = res?.text?.trim();
        if (!result) throw new Error('Dola: respuesta vacía');
        m.reply(result);

    } catch (error) {
      import('../src/libraries/errorReport.js').then(({ reportCaughtError }) => reportCaughtError(typeof m !== 'undefined' ? m : null, typeof conn !== 'undefined' ? conn : null, error)).catch(() => {});
        console.error('Error completo:', error);
        m.reply(tradutor?.texto4);
    }
};

handler.help = ['openai <texto>'];
handler.tags = ['ai'];
// Fase 3: con el interruptor global activado (.limit on), cada uso cuesta 1 💎.
handler.limit = 1;
handler.command = /^(openai|chatgpt|ia|mystic|mysticbot)$/i;
export default handler;
