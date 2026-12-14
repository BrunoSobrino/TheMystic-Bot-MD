// Documentos generados por la IA vía Vercel (Fase 2 estilos/IA).
//
// Flujo: el usuario pide un documento en .ia ("hazme un PDF de..."), la IA
// (Dola) escribe código JS, ese código se ejecuta en la caja aislada de
// Vercel (proyecto mystic-ia-docs, paquetes pdfkit/docx/exceljs/pptxgenjs
// preinstalados) y devuelve el archivo o el error. Si hay error, se le
// pasa a la IA una vez para que corrija el código y se reintenta.
//
// Variables de entorno (.env raíz o panel del bot; la misma clave va en Vercel):
//   IA_DOCS_KEY  clave compartida bot <-> Vercel (obligatoria, sin ella
//                el servicio rechaza y el bot avisa que falta configurarla)
//   IA_DOCS_URL  opcional, por defecto https://mystic-ia-docs.vercel.app

import { loadEnv, envDiagnostics } from './loadenv.js';

const DEFAULT_DOCS_URL = 'https://mystic-ia-docs.vercel.app';
const REQUEST_TIMEOUT_MS = 90000;

const FORMAT_BY_WORD = [
  [/\b(pdf)\b/i, 'pdf'],
  [/\b(docx|word)\b/i, 'docx'],
  [/\b(xlsx|excel|hoja de c[aá]lculo)\b/i, 'xlsx'],
  [/\b(pptx|powerpoint|presentaci[oó]n)\b/i, 'pptx']
];

// Verbos de creación: sin uno de estos (o "en pdf" / "documento") no se
// dispara, para que preguntas como "¿qué es un PDF?" sigan siendo chat.
const CREATE_RE = /\b(genera|generar|gen[eé]rame|crea|crear|cr[eé]ame|haz|hacer|hazme|dame|quiero|necesito|prepara|prep[aá]rame|arma|elabora|redacta|escribe|descarga|descargar|convierte|p[aá]salo|m[aá]ndame|env[ií]ame)\b/i;
const DOC_WORD_RE = /\b(documento|archivo|informe|reporte|ensayo|curr[ií]culum|curriculum|cv|factura|carta)\b/i;

/**
 * Detecta si el texto pide generar un documento.
 * Devuelve 'pdf' | 'docx' | 'xlsx' | 'pptx' o null si es chat normal.
 */
export function detectDocumentRequest(text) {
  const t = String(text || '');
  if (!t.trim()) return null;
  let format = null;
  for (const [re, fmt] of FORMAT_BY_WORD) {
    if (re.test(t)) { format = fmt; break; }
  }
  const wantsCreate = CREATE_RE.test(t);
  const mentionsDoc = DOC_WORD_RE.test(t);
  if (format && (wantsCreate || mentionsDoc || /\ben\s+(pdf|word|excel|powerpoint|docx|xlsx|pptx)\b/i.test(t))) {
    return format;
  }
  if (!format && wantsCreate && mentionsDoc) return 'pdf';
  return null;
}

const EXAMPLES = {
  pdf: `module.exports = async ({ PDFDocument }) => {
  const doc = new PDFDocument({ margin: 50 });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', r));
  doc.fontSize(20).text('Título del documento', { align: 'center' });
  doc.moveDown();
  doc.fontSize(12).text('Contenido del documento...');
  doc.end();
  await done;
  return { filename: 'documento.pdf', buffer: Buffer.concat(chunks) };
};`,
  docx: `module.exports = async ({ docx }) => {
  const { Document, Paragraph, TextRun, HeadingLevel, Packer } = docx;
  const doc = new Document({ sections: [{ children: [
    new Paragraph({ text: 'Título del documento', heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ children: [new TextRun('Contenido del documento...')] })
  ] }] });
  return { filename: 'documento.docx', buffer: await Packer.toBuffer(doc) };
};`,
  xlsx: `module.exports = async ({ ExcelJS }) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Datos');
  ws.columns = [{ header: 'Nombre', key: 'nombre', width: 30 }, { header: 'Valor', key: 'valor', width: 15 }];
  ws.addRow({ nombre: 'Ejemplo', valor: 42 });
  ws.getRow(1).font = { bold: true };
  return { filename: 'documento.xlsx', buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
};`,
  pptx: `module.exports = async ({ PptxGenJS }) => {
  const pptx = new PptxGenJS();
  const slide = pptx.addSlide();
  slide.addText('Título de la presentación', { x: 0.5, y: 0.5, fontSize: 32, bold: true });
  slide.addText('Contenido...', { x: 0.5, y: 1.8, fontSize: 18 });
  return { filename: 'documento.pptx', buffer: Buffer.from(await pptx.write({ outputType: 'arraybuffer' })) };
};`
};

const FORMAT_NAME = { pdf: 'PDF', docx: 'Word (.docx)', xlsx: 'Excel (.xlsx)', pptx: 'PowerPoint (.pptx)' };

export function buildCodePrompt(userText, format) {
  return [
    `Escribe código JavaScript (Node.js) que genere un documento ${FORMAT_NAME[format]} con este contenido pedido por el usuario:`,
    `"${userText}"`,
    '',
    'Reglas estrictas:',
    '- Responde SOLO con un bloque de código ```js ... ```, sin explicaciones antes ni después.',
    '- El código debe exportar una función así: module.exports = async ({ PDFDocument, docx, ExcelJS, PptxGenJS, Buffer }) => { ... return { filename, buffer }; };',
    '- Paquetes ya disponibles como argumentos: PDFDocument (pdfkit), docx, ExcelJS (exceljs), PptxGenJS (pptxgenjs). No uses require() de otros paquetes, ni fs, ni process, ni fetch.',
    '- El contenido del documento debe ser completo y útil (títulos, secciones, datos), en el idioma del usuario, no un ejemplo vacío.',
    `- filename: nombre corto y descriptivo con extensión .${format}, sin espacios raros.`,
    '',
    'Ejemplo de la forma exacta (adáptalo al contenido pedido):',
    '```js',
    EXAMPLES[format],
    '```'
  ].join('\n');
}

export function buildFixPrompt(code, error, format) {
  return [
    `El código JavaScript que escribiste para generar el documento ${FORMAT_NAME[format]} falló al ejecutarse con este error:`,
    `"${error}"`,
    '',
    'Código que falló:',
    '```js',
    code,
    '```',
    '',
    'Corrige el error y responde SOLO con el bloque de código ```js ... ``` completo y corregido, sin explicaciones. Mantén el mismo contrato: module.exports = async ({ PDFDocument, docx, ExcelJS, PptxGenJS, Buffer }) => ({ filename, buffer }).'
  ].join('\n');
}

/** Extrae el código del bloque ```js de la respuesta de la IA. */
export function extractCode(aiText) {
  const t = String(aiText || '');
  const fenced = t.match(/```(?:js|javascript)?\s*\n([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  // Sin bloque: si parece código suelto con module.exports, se usa tal cual.
  const idx = t.indexOf('module.exports');
  if (idx >= 0) return t.slice(idx).trim();
  return null;
}

export class IaDocsConfigError extends Error {}

/** Manda el código a la caja de Vercel y devuelve { filename, mime, buffer }. */
export async function runCodeInDocsService(code, format, { env, fetchImpl = fetch } = {}) {
  // Sin env explícito se relee el .env raíz en cada uso: así IA_DOCS_KEY
  // vale igual desde el .env o desde las variables del panel, aunque el
  // .env se haya editado después de arrancar el bot.
  if (!env) { loadEnv(); env = process.env; }
  const key = String(env.IA_DOCS_KEY || '').trim();
  if (!key) {
    const diag = envDiagnostics('IA_DOCS_KEY')
      .map((d) => `${d.path} (${d.exists ? (d.hasKey ? 'existe y trae la clave' : 'existe pero SIN la clave') : 'no existe'})`)
      .join('; ');
    throw new IaDocsConfigError(`Falta IA_DOCS_KEY en el bot. Rutas .env buscadas: ${diag}. cwd=${process.cwd()}`);
  }
  const base = String(env.IA_DOCS_URL || DEFAULT_DOCS_URL).trim().replace(/\/+$/, '');
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
  let res;
  try {
    res = await fetchImpl(`${base}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-ia-docs-key': key },
      body: JSON.stringify({ code, format }),
      signal: ac.signal
    });
  } finally {
    clearTimeout(timer);
  }
  const data = await res.json().catch(() => null);
  if (!data) throw new Error(`El servicio de documentos respondió HTTP ${res.status} sin JSON.`);
  if (!data.ok) {
    if (res.status === 401 || res.status === 503) {
      // La clave SÍ está en el bot (si no, ya habría salido arriba): el
      // rechazo es de Vercel (clave ausente o distinta en mystic-ia-docs).
      throw new IaDocsConfigError(`IA_DOCS_KEY presente en el bot, pero Vercel la rechazó (HTTP ${res.status}): revisa que la misma clave esté en Vercel, proyecto mystic-ia-docs, y redespliega.`);
    }
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return {
    filename: data.filename,
    mime: data.mime,
    buffer: Buffer.from(data.base64, 'base64')
  };
}

/**
 * Flujo completo: pide el código a la IA, lo ejecuta en Vercel y, si falla,
 * le pasa el error a la IA una vez para corregirlo y reintenta.
 * askAI: async (prompt) => texto de la IA.
 */
export async function generateIaDocument({ askAI, userText, format, env, fetchImpl }) {
  const aiText = await askAI(buildCodePrompt(userText, format));
  let code = extractCode(aiText);
  if (!code) throw new Error('La IA no devolvió código para generar el documento.');
  try {
    return await runCodeInDocsService(code, format, { env, fetchImpl });
  } catch (err) {
    if (err instanceof IaDocsConfigError) throw err;
    const fixedText = await askAI(buildFixPrompt(code, err.message, format));
    code = extractCode(fixedText);
    if (!code) throw err;
    return runCodeInDocsService(code, format, { env, fetchImpl });
  }
}
