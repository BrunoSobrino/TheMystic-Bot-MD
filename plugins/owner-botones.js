// Comando de owner para el interruptor global de botones.
//
// Con el Baileys oficial (sin botones) los mensajes interactivos no se
// ven; con este comando el dueño apaga los botones y todo comando que los
// use manda texto plano, y los vuelve a encender cuando usa una librería
// que sí los muestra. Aplica de inmediato (sin reinicio) y se guarda en
// src/button-config.json.
//
// Uso (solo owner):
//   .botones            -> muestra el estado actual
//   .botones on         -> activa los botones (también: encender, activar, 1, true)
//   .botones off        -> desactiva los botones (también: apagar, desactivar, 0, false)
// Es solo texto plano, así que funciona aunque los botones estén apagados.
import fs from 'fs';
import { buttonsEnabled, setButtonsEnabled } from '../src/libraries/device-detect.js';

const handler = async (m, { text }) => {
  const idioma = global.db.data.users[m.sender]?.language || global.defaultLenguaje;
  const _translate = JSON.parse(fs.readFileSync(`./src/languages/${idioma}.json`));
  const tradutor = _translate.plugins.owner_botones;

  const arg = (text || '').trim().toLowerCase();
  // Sin argumento (o 'estado'): mostrar el estado actual.
  if (!arg || arg === 'estado' || arg === 'status') {
    return m.reply(`${buttonsEnabled() ? tradutor.texto1 : tradutor.texto2}\n\n${tradutor.texto3}`);
  }
  // Encender.
  if (['on', 'encender', 'activar', '1', 'true', 'si', 'sí'].includes(arg)) {
    setButtonsEnabled(true);
    return m.reply(tradutor.texto4);
  }
  // Apagar.
  if (['off', 'apagar', 'desactivar', '0', 'false', 'no'].includes(arg)) {
    setButtonsEnabled(false);
    return m.reply(tradutor.texto5);
  }
  // Valor no válido.
  return m.reply(tradutor.texto6);
};

handler.help = ['botones [on|off]'];
handler.tags = ['owner'];
handler.command = /^(botones)$/i;
handler.rowner = true;

export default handler;
