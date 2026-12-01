// loadenv.js — carga las variables de un archivo .env (si existe) en
// process.env, SIN pisar las variables que ya están definidas (las del
// panel / del sistema tienen prioridad).
//
// El bot NO usaba dotenv (no está en package.json), así que un .env no se
// leía. Este cargador es propio, sin dependencias nuevas y sin npm install.
// Se importa como PRIMER import de main.js para que las variables estén
// disponibles antes de que cualquier librería o plugin las lea.
//
// Formato del .env (en la raíz del bot, junto a main.js y package.json):
//   JD_API_URL=https://tu-servidor/api
//   JD_FILE_URL=https://tu-servidor/files
//   JD_API_USER=mystic
//   JD_API_PASSWORD=tu-contraseña
// Se aceptan líneas "export CLAVE=valor", valores entre comillas simples o
// dobles, y comentarios con #. El .env ya está en .gitignore, no se sube.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

function findEnvFile() {
  const candidates = [];
  // Raíz del proyecto (este archivo está en src/libraries/).
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.join(here, '..', '..', '.env'));
  } catch (e) { /* sin import.meta: se ignora */ }
  // Directorio desde donde se arrancó el bot.
  candidates.push(path.join(process.cwd(), '.env'));
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch (e) { /* seguir con el siguiente */ }
  }
  return null;
}

function loadEnv() {
  const file = findEnvFile();
  if (!file) return;
  let loaded = 0;
  let total = 0;
  try {
    const text = fs.readFileSync(file, 'utf8');
    for (const rawLine of text.split('\n')) {
      let line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('export ')) line = line.slice(7).trim();
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      // Quitar comillas que envuelvan todo el valor.
      if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
        value = value.slice(1, -1);
      }
      if (!key) continue;
      total++;
      if (key in process.env) continue;
      process.env[key] = value;
      loaded++;
    }
  } catch (e) {
    // .env ilegible: no se rompe el arranque, las variables del panel
    // siguen funcionando.
    return;
  }
  // Se avisa siempre que se encontró el .env (aunque las variables ya
  // estuvieran definidas en el panel y no se haya puesto ninguna nueva).
  if (total > 0) console.log(`[env] .env cargado (${total} variables).`);
}

loadEnv();
