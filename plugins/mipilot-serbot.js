/*
 * SerBot / JadiBot — convierte un número en un sub-bot del bot principal.
 *
 * Código original de Aiden_NotLogic (https://github.com/ferhacks),
 * creado para TheMystic-Bot-MD (https://github.com/BrunoSobrino/TheMystic-Bot-MD),
 * con parches de ReyEndymion (https://github.com/ReyEndymion)
 * y BrunoSobrino (https://github.com/BrunoSobrino).
 *
 * El motor de conexión vive en src/libraries/subbot.js (lo usa también
 * el panel web); este plugin solo traduce los eventos del motor a
 * mensajes de WhatsApp, con los textos en src/languages/*.json
 * (clave plugins.mipilot_serbot).
 */

import qrcode from 'qrcode';
import { connectSubBot } from '../src/libraries/subbot.js';

let handler = async (m, { conn, args, usedPrefix, command }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.mipilot_serbot;

  // Hora HH:MM en la zona horaria del servidor (la misma que la
  // consola del panel) para los avisos de enfriamiento (P3).
  const fmtHour = (ts) => {
    try {
      return new Date(ts).toLocaleTimeString(idioma, { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  // M21: los ajustes se escriben bajo user.id (config-funciones.js),
  // pero user.jid puede traer otra forma (:N): se leen ambas claves,
  // con id ganando, como group-warn.js y group-listanum_kicknum.js.
  // (botSetting de handler.js no se exporta, así que no se puede usar.)
  const settings = { ...(global.db.data.settings[conn.user.jid] || {}), ...(global.db.data.settings[conn.user.id] || {}) };
  if (settings.modejadibot === false) throw tradutor.texto1;

  const parentw = conn;
  if (conn.user.jid !== global.conn.user.jid) {
    const phone = global.conn.user.jid.split('@')[0];
    return parentw.reply(m.chat, tradutor.texto2[0] + phone + tradutor.texto2[1] + usedPrefix + command + tradutor.texto2[2], m);
  }

  const who = m.mentionedJid?.[0] || (m.fromMe ? parentw.user.jid : m.sender);
  // B11: quitar el :N antes de sacar dígitos: una mención LID cruda
  // (521...:5@lid) daba '521...:5' y connectSubBot pedía código/QR
  // para un número inválido. Patrón de mipilot-subbotconfig.js:34.
  const uniqid = String(who || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');

  // `.code` sin --code equivale a `.serbot --code`.
  if (command === 'code' && !args.some((a) => a?.includes('--code'))) args.unshift('--code');
  const useCode = args.some((a) => a?.includes('--code'));
  if (useCode) {
    args[0] = args[0]?.replace('--code', '').trim() || undefined;
    if (args[1]) args[1] = args[1].replace('--code', '').trim();
  }

  // Clave del último QR enviado: cada QR nuevo borra el anterior
  // (ya expiró y no sirve), para no llenar el chat de QR viejos.
  let lastQRKey = null;
  const deleteLastQR = async () => {
    if (!lastQRKey) return;
    try {
      await parentw.sendMessage(m.chat, { delete: lastQRKey });
    } catch {}
    lastQRKey = null;
  };

  await connectSubBot({
    number: uniqid,
    useCode,
    token: args[0] || null,
    emit: async (event) => {
      switch (event.type) {
        case 'qr': {
          await deleteLastQR();
          const sent = await parentw.sendMessage(m.chat, {
            image: await qrcode.toBuffer(event.qr, { scale: 8 }),
            caption: tradutor.texto3 + tradutor.texto5,
          }, { quoted: m });
          lastQRKey = sent?.key || null;
          break;
        }
        case 'code-requested':
          await parentw.sendMessage(m.chat, { text: tradutor.texto4 + tradutor.texto5 }, { quoted: m });
          break;
        case 'code':
          await parentw.sendMessage(m.chat, { text: event.code }, { quoted: m });
          break;
        case 'version-error':
          await parentw.reply(m.chat, tradutor.texto6, m);
          break;
        case 'invalid-token':
          await parentw.reply(m.chat, tradutor.texto7, m);
          break;
        case 'connected':
          // Al conectar se borra el último QR del chat: ya no sirve y
          // si alguien lo escanea después crearía una segunda sesión.
          await deleteLastQR();
          await parentw.sendMessage(m.chat, { text: event.viaToken ? tradutor.texto17 : tradutor.texto18[0] + usedPrefix + command + tradutor.texto18[1] }, { quoted: m });
          await parentw.sendMessage(m.chat, { text: tradutor.texto19 + usedPrefix + command }, { quoted: m });
          break;
        case 'closed': {
          const retries = event.retries || 0;
          let text = null;
          if (event.kind === 'qr-expired') {
            // Se acabó el tiempo del QR: el último QR también expiró,
            // se borra para no dejar un QR inservible en el chat.
            await deleteLastQR();
            text = tradutor.texto20;
          } else if (event.kind === 'retries-exhausted') text = tradutor.texto8;
          else if (event.kind === 'bad-session') text = tradutor.texto9;
          else if (event.kind === 'logged-out') text = tradutor.texto14;
          // P3: 2 401 seguidos (posible restricción de WhatsApp) y
          // enfriamiento activo: el texto lleva la hora hasta la que
          // no se debe re-vincular (event.until, timestamp en ms).
          else if (event.kind === 'logged-out-repeated') text = tradutor.texto23[0] + fmtHour(event.until) + tradutor.texto23[1];
          else if (event.kind === 'restricted') text = tradutor.texto24[0] + fmtHour(event.until) + tradutor.texto24[1];
          // P1: el sub-bot ya está conectado, no se crea otro socket.
          else if (event.kind === 'already-connected') text = tradutor.texto21;
          // P2: ya se envió un código hace menos de 60 s, sigue valiendo.
          else if (event.kind === 'code-already-sent') text = tradutor.texto22;
          else if (event.kind === 'replaced') text = tradutor.texto13 + usedPrefix + command;
          else if (event.kind === 'stopped') text = tradutor.texto10;
          else if (event.kind === 'closed') text = tradutor.texto11[0] + retries + tradutor.texto11[1];
          else if (event.kind === 'lost') text = tradutor.texto12[0] + retries + tradutor.texto12[1];
          else if (event.kind === 'timeout') text = tradutor.texto15[0] + retries + tradutor.texto15[1];
          else if (event.kind === 'unknown') text = tradutor.texto16[0] + (event.statusCode || '') + tradutor.texto16[1] + (event.connection || '') + tradutor.texto16[2];
          if (text) await parentw.sendMessage(m.chat, { text }, { quoted: m });
          break;
        }
      }
    },
  });
};

handler.help = ['jadibot', 'serbot', 'getcode', 'rentbot'];
handler.tags = ['jadibot'];
handler.command = /^(jadibot|serbot|getcode|rentbot|code)$/i;
handler.private = true;
export default handler;
