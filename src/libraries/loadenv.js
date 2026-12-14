// loadenv.js — carga las variables de un archivo .env (si existe) en
// process.env, SIN pisar las variables que ya están definidas con valor
// (las del panel / del sistema tienen prioridad). Una variable del panel
// definida pero VACÍA no bloquea al .env: se rellena desde el archivo
// (caso IA_DOCS_KEY: estaba en el .env raíz y el bot decía que faltaba).
//
// El bot NO usaba dotenv (no está en package.json), así que un .env no se
// leía. Este cargador es propio, sin dependencias nuevas y sin npm install.
// Se importa como PRIMER import de index.js y main.js para que las
// variables estén disponibles antes de que cualquier librería o plugin las
// lea, y exporta loadEnv() para releer el .env en caliente (editar el
// .env en el panel ya no exige reiniciar para variables leídas al usarlas,
// como IA_DOCS_KEY en ia-docs.js).
//
// Formato del .env (en la raíz del bot, junto a main.js y package.json):
//   JD_API_URL=https://tu-servidor/api
//   JD_FILE_URL=https://tu-servidor/files
//   JD_API_USER=mystic
//   JD_API_PASSWORD=tu-contraseña
// Se aceptan líneas "export CLAVE=valor", valores entre comillas simples o
// dobles, comentarios con # y BOM UTF-8 al inicio (editores de panel).
// El .env ya está en .gitignore, no se sube.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

function envCandidates() {
  const candidates = [];
  // Raíz del proyecto (este archivo está en src/libraries/).
  try {
    const here = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(here, '..', '..', '.env'));
  } catch (e) { /* sin import.meta: se ignora */ }
  // Directorio desde donde se arrancó el bot (puede diferir de la raíz).
  const cwdEnv = path.join(process.cwd(), '.env');
  if (!candidates.includes(cwdEnv)) candidates.push(cwdEnv);
  return candidates;
}

function parseEnvText(text) {
  const entries = new Map();
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  for (const rawLine of text.split('\n')) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim().replace(/^\uFEFF/, '');
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    if (value && !entries.has(key)) entries.set(key, value);
  }
  return entries;
}

function loadEnvFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return;
  }
  for (const [key, value] of parseEnvText(text)) {
    if (process.env[key]) continue;
    process.env[key] = value;
  }
}

/**
 * Diagnóstico seguro de una variable: rutas .env buscadas, si el archivo
 * existe y si trae la clave con valor. Nunca devuelve valores.
 */
export function envDiagnostics(name) {
  return envCandidates().map((file) => {
    let exists = false;
    let hasKey = false;
    try {
      exists = fs.existsSync(file);
      if (exists) hasKey = parseEnvText(fs.readFileSync(file, 'utf8')).has(name);
    } catch (e) { /* ilegible: exists/hasKey quedan como estén */ }
    return { path: file, exists, hasKey };
  });
}

export function loadEnv() {
  // Se leen raíz y cwd (si difieren): el primero con valor gana.
  for (const file of envCandidates()) {
    try {
      if (fs.existsSync(file)) loadEnvFile(file);
    } catch (e) { /* seguir con el siguiente */ }
  }
}

loadEnv();
