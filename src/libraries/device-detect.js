// Detecta el dispositivo del remitente a partir del ID del mensaje para
// decidir si se mandan botones (interactiveMessage) o texto plano.
//
// Mecanismo: Baileys `getDevice(id)` (src/Utils/messages.ts, exportado por
// el paquete `baileys`, también presente en Baileys2027). Predice el
// dispositivo por el largo y el prefijo del ID del mensaje (key.id):
//   3A + 18 caracteres (20 en total) -> 'ios'
//   3E + 20 caracteres (22 en total) -> 'web'  (incluye 3EB0 de WhatsApp Web)
//   21 o 32 caracteres               -> 'android'
//   3F... o 18 caracteres            -> 'desktop'
//   cualquier otro                    -> 'unknown'
// Es una heurística del propio Baileys (no hay campo de plataforma en el
// mensaje), pero es la que usa la librería y cubre los casos reales.
//
// En iOS los botones (interactiveMessage) aún no se ven; en Android,
// Web y escritorio sí (verificado por Bruno 2026-12-13). Por eso:
//   - ios                 -> texto plano (las opciones van escritas).
//   - android/web/desktop -> botones.
//   - unknown (no se pudo detectar, p. ej. sin key.id) -> TEXTO PLANO.
//     El texto plano funciona en todos los dispositivos, así que es el
//     fallback seguro: nunca se manda un botón que pueda no verse.
//
// Además hay un interruptor GLOBAL (buttonsEnabled): si el dueño lo apaga
// (variable de entorno USE_BUTTONS=false o comando .botones off), NO se
// mandan botones a nadie, ni siquiera en Android, y todo sale como texto
// plano. Es para usar el Baileys oficial (sin botones) sin tocar cada
// comando. Ver src/libraries/buttons-config.js.
import { getDevice } from 'baileys';
import { buttonsEnabled, setButtonsEnabled } from './buttons-config.js';

// Dispositivos donde los botones NO se ven.
const NO_BUTTON_DEVICES = new Set(['ios']);

export function getSenderDevice(m) {
  const id = m?.key?.id || m?.id || '';
  if (!id || typeof id !== 'string') return 'unknown';
  try {
    return getDevice(id) || 'unknown';
  } catch {
    return 'unknown';
  }
}

// true si el interruptor global de botones está activado.
// (Re-exportado desde buttons-config.js para que los plugins lo importen
// de aquí junto a supportsButtons.)
export { buttonsEnabled, setButtonsEnabled };

// true si al remitente de `m` se le pueden mandar botones: el interruptor
// global tiene que estar activado Y el dispositivo tiene que mostrarlos.
export function supportsButtons(m) {
  if (!buttonsEnabled()) return false;
  const device = getSenderDevice(m);
  if (device === 'unknown') return false;
  return !NO_BUTTON_DEVICES.has(device);
}

export default { getSenderDevice, supportsButtons, buttonsEnabled, setButtonsEnabled };
