/*
 * .code2 / .stop2 — vía de prueba de sub-bot (PRUEBA, no productiva).
 *
 * Vincula UN número como sub-bot de prueba con el comportamiento
 * parcheado de la investigación de causas del 401 (tupla corregida,
 * código MYSTIC una sola vez por intento, flip Web→Android con
 * guarda, sesión de un solo archivo .json, instrumentación), sin
 * tocar los sub-bots productivos (Carbon, el sub-bot de prueba viejo,
 * el panel): la sesión vive en ./jadibts-test/<número>.json y el
 * socket solo vive en el registro local de subbottest.js.
 *
 * Uso (solo el dueño, solo en el bot principal, solo chat privado):
 *   .code2 [número]  — pide el código MYSTIC y vincula la prueba.
 *                      Sin número, usa el número del que escribe.
 *   .code2 [número] web — igual, pero la sesión se queda en Web
 *                      todo el rato, sin el flip a Android (para
 *                      probar si el flip es lo que marca la cuenta;
 *                      en Web no se ve el view-once).
 *   .stop2 [número]  — detiene la prueba (la sesión .json se
 *                      conserva, así .code2 reconecta sin código nuevo).
 *
 * El motor vive en src/libraries/subbottest.js; este plugin solo
 * traduce sus eventos a mensajes, con textos inline en español
 * (como #testia, PR #605). La prueba NUNCA se auto-conecta al
 * arrancar y NO genera clave de panel: al conectar, el bot manda
 * un solo aviso de estado al dueño con 15 s de retraso.
 */

import { connectTestSubBot, disconnectTestSubBot, getTest401Count } from '../src/libraries/subbottest.js';

const MARK = '🧪 *Prueba .code2*';

let handler = async (m, { conn, args, usedPrefix, command }) => {
  // Solo corre en el bot principal (como .serbot).
  if (conn.user.jid !== global.conn.user.jid) {
    const phone = global.conn.user.jid.split('@')[0];
    return conn.reply(m.chat, `${MARK}\nEste comando solo corre en el bot principal (${phone}). Mándalo ahí.`, m);
  }

  // Número: argumento, mención o el que escribe (sin :N de LID).
  const who = args[0]?.replace(/[^0-9]/g, '')
    || m.mentionedJid?.[0]
    || (m.fromMe ? conn.user.jid : m.sender);
  const uniqid = String(who || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  if (!uniqid) return conn.reply(m.chat, `${MARK}\nPásame el número: \`${usedPrefix}code2 <número>\`.`, m);

  // El número del bot principal no puede ser sub-bot de prueba.
  const mainNumber = String(global.conn.user.jid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
  if (uniqid === mainNumber) {
    return conn.reply(m.chat, `${MARK}\nEse es el número del bot principal, no puede ser sub-bot de prueba.`, m);
  }

  if (command === 'stop2') {
    const stopped = disconnectTestSubBot(uniqid);
    return conn.reply(m.chat, stopped
      ? `${MARK}\n⏸️ Sub-bot de prueba detenido. La sesión .json se conserva: \`${usedPrefix}code2\` lo reconecta sin código nuevo.`
      : `${MARK}\nNo hay ningún sub-bot de prueba conectado con ese número.`, m);
  }

  // .code2
  // Modo Web (opcional): `.code2 <número> web` — la sesión se queda
  // en Web todo el rato, sin el flip a Android. El número sigue
  // siendo args[0]; 'web' va después, y --forzar sigue funcionando.
  const webOnly = args.slice(1).some((a) => String(a).toLowerCase() === 'web');
  // Advertencia (sin bloqueo): si este número de prueba ya cayó 2+
  // veces con 401 en 30 min, puede estar marcado; la decisión de
  // esperar es de Bruno, la prueba no lo impide.
  const count401 = getTest401Count(uniqid);
  if (count401 >= 2) {
    await conn.reply(m.chat, `${MARK}\n⚠️ Este número ya cayó ${count401} veces con 401 en 30 min. Puede estar marcado por WhatsApp: mejor dejarlo reposar antes de volver a probar. Si quieres probar igual, mándame \`${usedPrefix}code2 ${uniqid}\` de nuevo.`, m);
    // Si el mensaje anterior era el segundo intento, se sigue; si no,
    // se para aquí: el usuario confirma mandándolo otra vez.
    if (!args.includes('--forzar')) return;
  }

  await conn.reply(m.chat, webOnly
    ? `${MARK}\nVinculando sub-bot de prueba en modo Web…\nSin flip a Android: la sesión se queda en Web (Ubuntu + Chrome) todo el rato. Contrapartida: en Web no se ve el view-once — esa es la idea de la prueba. Sesión de un solo archivo, código MYSTIC una sola vez. Cuando llegue el código, vincúlalo en el teléfono y NO toques nada más: deja el número quieto 30-60 min antes de probar comandos.`
    : `${MARK}\nVinculando sub-bot de prueba…\nSesión de un solo archivo, tupla Android + Chrome actual, código MYSTIC una sola vez. Cuando llegue el código, vincúlalo en el teléfono y NO toques nada más: deja el número quieto 30-60 min antes de probar comandos.`, m);

  await connectTestSubBot({
    number: uniqid,
    webOnly,
    emit: async (event) => {
      switch (event.type) {
        case 'code-requested':
          await conn.sendMessage(m.chat, { text: `${MARK}\nPidiendo el código MYSTIC…` }, { quoted: m });
          break;
        case 'code':
          await conn.sendMessage(m.chat, { text: `${MARK}\nTu código de prueba:\n\n*${event.code}*\n\nVincúlalo en WhatsApp → Dispositivos vinculados → Vincular con número de teléfono. El código vale 60 s.` }, { quoted: m });
          break;
        case 'connected':
          await conn.sendMessage(m.chat, { text: `${MARK}\n✅ Sub-bot de prueba conectado.${event.webOnly ? '\nModo Web: sin flip a Android (tupla Web todo el rato).' : ''}\nAhora déjalo quieto 30-60 min SIN mandar comandos: si cae solo, es la sesión; si cae al usarlo, es el uso. En 15 s te llega un aviso de estado. Para detenerlo: \`${usedPrefix}stop2\`.` }, { quoted: m });
          break;
        case 'closed': {
          let text = null;
          if (event.kind === 'already-connected') text = `${MARK}\nEsa prueba ya está conectada, no se creó otro socket. Para detenerla: \`${usedPrefix}stop2\`.`;
          else if (event.kind === 'productive-connected') text = `${MARK}\nEse número ya es un sub-bot productivo conectado. Usa \`.serbot\` / \`.code\` para él, no .code2.`;
          else if (event.kind === 'code-already-sent') text = `${MARK}\nYa se te envió un código hace menos de 60 s y sigue valiendo. Úsalo, no pido otro.`;
          else if (event.kind === 'logged-out') text = `${MARK}\n⚠️ La sesión se cerró (401 logged-out). Se guardó copia de la sesión en backups/ y se borró el archivo. Revisa Errores del panel (detalle 401) y la consola antes de volver a probar.`;
          else if (event.kind === 'logged-out-repeated') text = `${MARK}\n⚠️ El número se cerró ${event.count || 2} veces con 401 en 30 min. Puede estar marcado por WhatsApp: mejor dejarlo reposar (una semana es la regla histórica) o probar con otro número limpio DESPUÉS de revisar Errores.`;
          else if (event.kind === 'link-timeout') text = `${MARK}\n⏱️ No se pudo vincular en 3 intentos. Revisa la consola y vuelve a intentar con \`${usedPrefix}code2\`.`;
          else if (event.kind === 'retries-exhausted') text = `${MARK}\n⚠️ Se agotaron los reintentos de conexión. Revisa Errores del panel.`;
          else if (event.kind === 'bad-session') text = `${MARK}\n⚠️ Sesión inválida (bad-session). Se guardó copia y se borró el archivo: vuelve a vincular con \`${usedPrefix}code2\`.`;
          else if (event.kind === 'bad-405') text = `${MARK}\n⚠️ Sesión inválida (405 con versión fresca). Se guardó copia y se borró el archivo: vuelve a vincular con \`${usedPrefix}code2\`.`;
          else if (event.kind === 'replaced') text = `${MARK}\n⚠️ Conexión reemplazada por otra sesión.`;
          else if (event.kind === 'stopped') text = `${MARK}\n⏸️ Detenido. La sesión .json se conserva.`;
          else if (event.kind === 'closed') text = `${MARK}\nConexión cerrada, reintentando…`;
          else if (event.kind === 'lost') text = `${MARK}\nConexión perdida, reintentando…`;
          else if (event.kind === 'timeout') text = `${MARK}\nTiempo agotado, reintentando…`;
          else if (event.kind === 'unknown') text = `${MARK}\n⚠️ Desconexión con motivo desconocido (${event.statusCode || ''}). Reintentando…`;
          if (text) await conn.sendMessage(m.chat, { text }, { quoted: m });
          break;
        }
      }
    },
  });
};

handler.help = ['code2', 'stop2'];
handler.tags = ['owner'];
handler.command = /^(code2|stop2)$/i;
handler.owner = false;
handler.private = true;
export default handler;
