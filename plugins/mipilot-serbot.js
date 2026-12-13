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
import { connectSubBot, normalizeMxNumber } from '../src/libraries/subbot.js';

// Número tecleado como argumento (.code <número>, .serbot <número> --web):
// mismo patrón que .deletebot (mipilot-jadibot-deletebot.js). Se juntan
// los tokens (".code +52 1 ..." con espacios llega como varios args) y se
// dejan solo dígitos; un número usable tiene de 10 a 15 dígitos (E.164).
// Mexicano sin el 1 (52 + 10) o con solo los 10 dígitos nacionales: la
// sesión se guarda con el 521 completo. Regla anti-token: cada token
// debe ser solo caracteres de teléfono (+, dígitos, espacios, paréntesis,
// guiones); un token base64 de sesión trae letras y "=" y nunca pasa
// este filtro, así que .serbot <token> sigue funcionando como antes.
// Las menciones (@<número>) no cuentan como número escrito: van por
// m.mentionedJid. Si no hay número claro se devuelve null.
function argToNumber(args) {
  if (!Array.isArray(args) || !args.length) return null;
  const tokens = args.filter((a) => typeof a === 'string' && !a.startsWith('@'));
  if (!tokens.length || !tokens.every((a) => /^\+?[\d\s().-]+$/.test(a))) return null;
  const digits = tokens.join('').replace(/[^0-9]/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  if (/^52\d{10}$/.test(digits)) return normalizeMxNumber(digits);
  if (/^\d{10}$/.test(digits)) return '521' + digits;
  return digits;
}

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

  // Opciones de conexión (insensibles a mayúsculas: --QR, --Code, --WEB,
  // --Qr... todas valen). Se quitan de args para que lo que quede sea
  // solo el token (si lo hay). Antes solo se reconocía '--code' en
  // minúsculas y '--qr' se colaba como token (daba 'token inválido').
  const flag = (name) => args.some((a) => typeof a === 'string' && a.toLowerCase() === `--${name}`);
  const hasQr = flag('qr');
  const hasCode = flag('code');
  const hasWeb = flag('web');
  const restArgs = args.filter((a) => typeof a !== 'string' || !/^--(qr|code|web)$/i.test(a));

  // `.code` pide el código directamente (como --code) y NUNCA muestra
  // el menú, tenga o no argumentos.
  const isCodeCmd = String(command || '').toLowerCase() === 'code';
  const useCode = isCodeCmd || hasCode;
  // --qr es el modo por defecto (QR); si vienen --qr y --code juntos,
  // gana --code (es el más explícito). --web se puede combinar con
  // cualquiera de los dos (la sesión se queda en Web, sin flip).
  const webOnly = hasWeb;

  // Número a vincular, en orden: el escrito como argumento
  // (.code <número> / .serbot <número> --web), la mención y, sin
  // ambos, el remitente. Antes el número escrito se ignoraba y
  // siempre se vinculaba al remitente (2026-12-11: el código salía
  // para otro número y WhatsApp lo rechazaba). Solo se trata como
  // número si es telefónico claro (ver argToNumber): un token base64
  // de .serbot no pasa el filtro y sigue siendo token.
  const argNumber = argToNumber(restArgs);
  const who = argNumber || m.mentionedJid?.[0] || (m.fromMe ? parentw.user.jid : m.sender);
  // B11: quitar el :N antes de sacar dígitos: una mención LID cruda
  // (521...:5@lid) daba '521...:5' y connectSubBot pedía código/QR
  // para un número inválido. Patrón de mipilot-subbotconfig.js:34.
  const uniqid = String(who || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');

  // Sin argumentos: menú profesional con el panel y las opciones de
  // conexión (no se conecta nada). Con mención sí se conecta (es el
  // comportamiento de antes: el mencionado es el número a vincular).
  const hasMention = !!m.mentionedJid?.[0];
  if (!isCodeCmd && restArgs.length === 0 && !hasQr && !hasCode && !hasWeb && !hasMention) {
    const panelUrl = global.panelUrl || '';
    await parentw.sendMessage(m.chat, { text: serbotMenu(panelUrl) }, { quoted: m });
    return;
  }

  // Token de sesión (solo .serbot/.jadibot sin flags, como antes):
  // `.code` nunca usa token (siempre pide el código) y si el
  // argumento era un número telefónico claro tampoco hay token.
  const token = isCodeCmd || argNumber ? null : (restArgs[0] || null);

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
    webOnly,
    token,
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
          await parentw.sendMessage(m.chat, { text: tradutor.texto19 + usedPrefix + command + (event.webOnly ? '\n\n🌐 *Modo Web:* tupla Web con login Android vía spoof (flip cancelado); el view-once se prueba así.' : '') }, { quoted: m });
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
          else if (event.kind === 'unknown') {
            // Sin statusCode no se imprime el ": close" crudo que
            // salía antes ("Razón desconocida. : close"): solo la
            // frase y la invitación a reportar. Con statusCode se
            // muestra el código, sin el estado de conexión crudo.
            text = event.statusCode
              ? tradutor.texto16[0] + event.statusCode + tradutor.texto16[2]
              : `${tradutor.texto16[0].trim()}${tradutor.texto16[2]}`;
          }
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

// Menú de .serbot / .jadibot sin argumentos: qué es un sub-bot, cómo
// funciona el panel y las opciones de conexión. Texto inline en
// español, no en src/languages: el menú es
// propio de este plugin y no depende del idioma del usuario.
// Los símbolos (═ ╔ ╗ ☞ ➜ ✦ ❥) son de internetpasoapaso.com/simbolos.
// El enlace del panel sale de global.panelUrl (lo fija server.js):
// NUNCA se escribe la URL del panel en el repo.
function serbotMenu(panelUrl) {
  // Sin barra final: todas las rutas se construyen desde la misma base.
  const base = String(panelUrl || '').replace(/\/+$/, '');
  const panelLine = base
    ? `➜ *Panel:*\n${base}`
    : '➜ *Panel:* pídele el enlace al dueño del bot.';
  // Rutas del panel (PR #612): solo si hay URL, para no imprimir
  // enlaces rotos. La vista de admin es por sub-bot, así que se
  // muestra el patrón con <número>, no un enlace concreto.
  const panelRoutes = base ? `
➜ *Vincular un sub-bot:* ${base}/ — página pública, sin contraseña.
➜ *Dueño:* ${base}/panel — tu bot principal y todos tus sub-bots.
➜ *Entrar como dueño:* ${base}/login — contraseña fija o código de un solo uso que te llega por WhatsApp.
➜ *Entrar como sub-bot:* ${base}/login/subbot — tu número y tu clave.
➜ *Chats:* ${base}/chats — tus chats en tiempo real, estilo WhatsApp Web. El dueño ve todos; cada sub-bot solo los suyos.
➜ *Administrar un sub-bot:* ${base}/admin/subbots/<número> — estado, ajustes, clave, reconectar, desconectar, eliminar y sus chats.
⚠ *Privacidad:* el dueño puede leer los chats de los sub-bots (se guardan en texto plano). El historial se puede borrar: el dueño todo o por bot; cada sub-bot solo el suyo.` : '';
  return `╔═══ 🔮 *THE MYSTIC — SUB-BOT* 🔮 ═══╗

✦ *¿Qué es un sub-bot?*
Es tu propio número convertido en un bot con los comandos de TheMystic. Tú lo controlas desde el panel web.

✦ *¿Cómo funciona el panel?*
Desde el panel ves si tu sub-bot está conectado, lo desconectas, lo eliminas y cambias sus ajustes. Cada sub-bot entra con su número y su propia clave: solo tú ves y gestionas tu sub-bot.
${panelLine}${panelRoutes}

✦ *¿Cómo conecto mi número?*
Elige una opción y mándala en este chat:

☞ *.serbot --qr*
Te mando un QR para escanear: abre WhatsApp ➜ *Dispositivos vinculados* ➜ *Vincular un dispositivo* y escanealo.

☞ *.serbot --code*
Te mando un código MYSTIC de 8 caracteres: abre WhatsApp ➜ *Dispositivos vinculados* ➜ *Vincular con número de teléfono* y escríbelo.

☞ *.serbot --web*
Igual que --qr, pero la sesión se queda con tupla Web (login Android vía spoof, flip cancelado). Es para cuentas en riesgo.

✦ *Gestionar tu sub-bot*
• *.listjadibot* ➜ ver tus sub-bots conectados, con su tiempo activo.
• *.stop* / *.byebot* ➜ pausar tu sub-bot (la sesión se guarda, se reconecta con .serbot). Solo en el sub-bot, solo su dueño.
• *.deletebot <número>* ➜ eliminar la sesión de un sub-bot (desde el bot principal). También se puede mencionar. También está el botón Eliminar del panel.
• *.bcbot <mensaje>* ➜ aviso a todos tus sub-bots a la vez (solo dueño raíz, desde el principal).

✦ *Personalizar tu sub-bot* (solo en el sub-bot, solo su dueño)
• *.setbotname <nombre>* ➜ nombre que sale en el menú.
• *.delbotname* ➜ quitar el nombre.
• *.setmenutext <texto>* ➜ texto propio del encabezado del menú.
• *.delmenutext* ➜ quitar el texto.
• *.setmenuimg* ➜ foto propia del menú (responde a una imagen).
• *.delmenuimg* ➜ quitar la foto.
• *.mybot* ➜ ver tu configuración actual.

✦ *Atajos*
• *.code* ➜ pide el código directamente, sin menú.

❥ Tu clave del panel llega sola por aquí cuando tu sub-bot conecta por primera vez. Guárdala bien, solo se muestra una vez.`;
}
