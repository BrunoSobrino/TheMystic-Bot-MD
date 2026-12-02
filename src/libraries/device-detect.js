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
// En iOS, Web y escritorio los botones (interactiveMessage) no se ven;
// en Android sí. Por eso:
//   - ios / web / desktop -> texto plano (las opciones van escritas).
//   - android             -> botones.
//   - unknown (no se pudo detectar, p. ej. sin key.id) -> TEXTO PLANO.
//     El texto plano funciona en todos los dispositivos, así que es el
//     fallback seguro: nunca se manda un botón que pueda no verse.
import { getDevice } from 'baileys';

// Dispositivos donde los botones NO se ven.
const NO_BUTTON_DEVICES = new Set(['ios', 'web', 'desktop']);

export function getSenderDevice(m) {
  const id = m?.key?.id || m?.id || '';
  if (!id || typeof id !== 'string') return 'unknown';
  try {
    return getDevice(id) || 'unknown';
  } catch {
    return 'unknown';
  }
}

// true si al remitente de `m` se le pueden mandar botones.
export function supportsButtons(m) {
  const device = getSenderDevice(m);
  if (device === 'unknown') return false;
  return !NO_BUTTON_DEVICES.has(device);
}

export default { getSenderDevice, supportsButtons };
