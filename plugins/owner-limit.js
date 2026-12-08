// Comando de owner para el interruptor GLOBAL del cobro de límite.
//
// Un solo interruptor para todo el bot (NO por grupo): con el cobro
// apagado (default) ningún comando descuenta 💎, como hoy; con el cobro
// encendido, los comandos caros (descargas, IA) con `handler.limit = 1`
// descuentan 1 💎 por uso. Solo owners y rowners están exentos; los
// premium SÍ pagan. El flag vive en settings[bot].limitEnabled (DB, con
// default `false` en `setttings` de constants.js), así que persiste entre
// reinicios. Aplica de inmediato (sin reinicio).
//
// Uso (solo owner):
//   .limit            -> muestra el estado actual
//   .limit on         -> activa el cobro (también: activar, 1, true)
//   .limit off        -> desactiva el cobro (también: desactivar, 0, false)
import fs from 'fs';
import { canonicalUserJid } from '../src/libraries/lid.js';

const handler = async (m, { conn, args }) => {
  const datas = global
  const idioma = datas.db.data.users[canonicalUserJid(conn, m.sender)]?.language || global.defaultLenguaje
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`))
  const tradutor = _translate.plugins.owner_limit

  // Ajustes de ESTE bot (el handler los guarda por bot en
  // settings[botId]); el interruptor es global para todo el bot, no
  // por grupo. Si la entrada no existe aún se crea (el handler la
  // rellena con los defaults de `setttings` al siguiente mensaje).
  const dbSettings = global.db.data.settings || (global.db.data.settings = {});
  const botId = conn.user?.id;
  const settings = dbSettings[botId] || (dbSettings[botId] = {});
  const isEnabled = () => settings.limitEnabled === true;
  const save = () => { try { if (typeof global.db.write === 'function') global.db.write(); } catch {} };

  const arg = String(args[0] || '').trim().toLowerCase();
  // Sin argumento (o 'estado'): mostrar el estado actual.
  if (!arg || arg === 'estado' || arg === 'status') {
    return m.reply(`${isEnabled() ? tradutor.texto1 : tradutor.texto2}\n\n${tradutor.texto3}`);
  }
  // Encender.
  if (['on', 'activar', 'encender', '1', 'true', 'si', 'sí'].includes(arg)) {
    settings.limitEnabled = true;
    save();
    return m.reply(tradutor.texto4);
  }
  // Apagar.
  if (['off', 'desactivar', 'apagar', '0', 'false', 'no'].includes(arg)) {
    settings.limitEnabled = false;
    save();
    return m.reply(tradutor.texto5);
  }
  // Valor no válido.
  return m.reply(tradutor.texto6);
};

handler.help = ['limit [on|off]'];
handler.tags = ['owner'];
handler.command = ['limit'];
handler.owner = true;

export default handler;
