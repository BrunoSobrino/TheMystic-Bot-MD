// Versión actual de WhatsApp Web — compartida por el bot principal
// (main.js) y los sub-bots (subbot.js).
//
// Baileys 7: sin la versión ACTUAL de WhatsApp Web no se puede conectar
// de forma fiable; conectar con una versión vieja provoca 405/loggedOut.
// OJO: fetchLatest* NUNCA lanzan error: si el fetch falla devuelven la
// versión vieja incluida en el paquete con isLatest:false. El try/catch
// de antes nunca se disparaba y el bot conectaba con esa versión vieja
// sin avisar. Por eso se revisa isLatest y se prueba PRIMERO la versión
// DIRECTA de web.whatsapp.com (fetchLatestWaWebVersion, la más actual) y
// luego la del repo de Baileys (fetchLatestBaileysVersion, que va por
// detrás de la viva).
// Se busca como función reutilizable: al arrancar Y al reconectar. Si
// WhatsApp actualiza su versión web, el bot se desconecta (405 o
// restartRequired) y al reconectar hay que usar la versión nueva, no la
// que se buscó al arrancar. Devuelve el arreglo de versión
// ([2, 3000, xxxxx]) o null si no se pudo obtener (sin lanzar error).

import { fetchLatestBaileysVersion, fetchLatestWaWebVersion } from 'baileys';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchLatestWaVersion() {
  for (let attempt = 1; attempt <= 3; attempt++) {
    for (const fetchIt of [fetchLatestWaWebVersion, fetchLatestBaileysVersion]) {
      try {
        const r = await fetchIt();
        if (r?.isLatest && Array.isArray(r.version)) return r.version;
      } catch (e) {
        // fetchIt no debería lanzar, pero por si acaso se sigue con el otro.
      }
    }
    if (attempt < 3) await sleep(2000 * attempt);
  }
  return null;
}
