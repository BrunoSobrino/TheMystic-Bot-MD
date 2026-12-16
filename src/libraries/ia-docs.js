// Documentos generados por la IA vía Vercel (Fase 2 estilos/IA).
//
// Flujo: el usuario pide un documento en .ia ("hazme un PDF de..."), la IA
// responde primero en texto que está trabajando en él, después escribe el
// código JS, ese código se ejecuta en la caja aislada de Vercel (dominio
// brunosobrino.tech, paquetes pdfkit/docx/exceljs/pptxgenjs preinstalados) y
// devuelve el archivo o el error. Si hay error, se le pasa a la IA una vez
// para que corrija el código y se reintenta. El archivo se envía sin caption.
//
// Formato personalizable desde el pedido: tipografía, tamaño, negritas en
// títulos, interlineado, sangrías (primera línea/francesa), márgenes,
// tamaño/orientación de página, extensión en páginas y referencias APA 7.
// parseDocumentStyle() lo convierte en un objeto `style` que viaja en el
// prompt de código y también a Vercel, donde se normaliza otra vez y se
// entrega al código como argumento `style`.
//
// Variables de entorno (.env raíz o panel del bot; la misma clave va en Vercel):
//   IA_DOCS_KEY  clave compartida bot <-> Vercel (obligatoria, sin ella
//                el servicio rechaza y el bot avisa que falta configurarla)
//   IA_DOCS_URL  opcional, por defecto https://brunosobrino.tech
//                (endpoint /api/docs/generate). Sin override, si el
//                dominio nuevo rechaza por configuración (401/503, p. ej.
//                IA_DOCS_KEY aún no copiada a ese proyecto de Vercel) se
//                reintenta una vez contra el proyecto anterior
//                mystic-ia-docs para no romper los documentos.

import { loadEnv, envDiagnostics } from './loadenv.js';

const DEFAULT_DOCS_URL = 'https://brunosobrino.tech';
// Apikey pública ilimitada de brunosobrino.tech (publicada por orden de Bruno).
const BRUNOSOBRINO_API_KEY = String(process.env.BRUNOSOBRINO_API_KEY || 'BrunoSobrino').trim();
const DEFAULT_DOCS_ENDPOINT = `${DEFAULT_DOCS_URL}/api/docs/generate`;
const LEGACY_DOCS_ENDPOINT = 'https://mystic-ia-docs.vercel.app/api/generate';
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

// Tipografías reconocidas en el pedido. PDFKit solo trae integradas
// Helvetica, Times-Roman y Courier (con negrita/cursiva): cualquier otra
// fuente pedida para PDF se aplica con la equivalente más cercana y se
// avisa en la respuesta de la IA. En Word/Excel/PowerPoint el nombre de la
// fuente viaja en el archivo, así que se respeta tal cual.
const FONT_ALIASES = [
  [/\btimes\s+new\s+roman\b/i, 'Times New Roman', 'Times-Roman'],
  [/\bliberation\s+serif\b/i, 'Liberation Serif', 'Times-Roman'],
  [/\bdejavu\s+serif\b/i, 'DejaVu Serif', 'Times-Roman'],
  [/\bbook\s+antiqua\b/i, 'Book Antiqua', 'Times-Roman'],
  [/\bpalatino(?:\s+linotype)?\b/i, 'Palatino Linotype', 'Times-Roman'],
  [/\bgaramond\b/i, 'Garamond', 'Times-Roman'],
  [/\bgeorgia\b/i, 'Georgia', 'Times-Roman'],
  [/\bcambria\b/i, 'Cambria', 'Times-Roman'],
  [/\btimes\b/i, 'Times New Roman', 'Times-Roman'],
  [/\bcourier\s+new\b/i, 'Courier New', 'Courier'],
  [/\bconsolas\b/i, 'Consolas', 'Courier'],
  [/\bmenlo\b/i, 'Menlo', 'Courier'],
  [/\bcourier\b/i, 'Courier New', 'Courier'],
  [/\bcentury\s+gothic\b/i, 'Century Gothic', 'Helvetica'],
  [/\bfranklin\s+gothic(?:\s+medium)?\b/i, 'Franklin Gothic Medium', 'Helvetica'],
  [/\btrebuchet\s+ms\b/i, 'Trebuchet MS', 'Helvetica'],
  [/\bcomic\s+sans(?:\s+ms)?\b/i, 'Comic Sans MS', 'Helvetica'],
  [/\bopen\s+sans\b/i, 'Open Sans', 'Helvetica'],
  [/\bsource\s+sans(?:\s+pro)?\b/i, 'Source Sans Pro', 'Helvetica'],
  [/\bliberation\s+sans\b/i, 'Liberation Sans', 'Helvetica'],
  [/\bdejavu\s+sans\b/i, 'DejaVu Sans', 'Helvetica'],
  [/\bcalibri\b/i, 'Calibri', 'Helvetica'],
  [/\barial\b/i, 'Arial', 'Helvetica'],
  [/\bhelvetica\b/i, 'Helvetica', 'Helvetica'],
  [/\bverdana\b/i, 'Verdana', 'Helvetica'],
  [/\btahoma\b/i, 'Tahoma', 'Helvetica'],
  [/\broboto\b/i, 'Roboto', 'Helvetica'],
  [/\blato\b/i, 'Lato', 'Helvetica'],
  [/\bmontserrat\b/i, 'Montserrat', 'Helvetica'],
  [/\bpoppins\b/i, 'Poppins', 'Helvetica'],
  [/\binter\b/i, 'Inter', 'Helvetica'],
  [/\bimpact\b/i, 'Impact', 'Helvetica']
];

const PDF_FONT_VARIANTS = {
  Helvetica: { regular: 'Helvetica', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique', boldItalic: 'Helvetica-BoldOblique' },
  'Times-Roman': { regular: 'Times-Roman', bold: 'Times-Bold', italic: 'Times-Italic', boldItalic: 'Times-BoldItalic' },
  Courier: { regular: 'Courier', bold: 'Courier-Bold', italic: 'Courier-Oblique', boldItalic: 'Courier-BoldOblique' }
};

export function pdfFontName(styleOrFamily, { bold = false, italic = false } = {}) {
  const family = typeof styleOrFamily === 'string'
    ? styleOrFamily
    : (styleOrFamily?.pdfFontFamily || 'Helvetica');
  const variants = PDF_FONT_VARIANTS[family] || PDF_FONT_VARIANTS.Helvetica;
  if (bold && italic) return variants.boldItalic;
  if (bold) return variants.bold;
  if (italic) return variants.italic;
  return variants.regular;
}

const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const num = (v) => {
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

function parseMeasureCm(text, patterns) {
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const value = num(m[1]);
    if (value === null) continue;
    const unit = plain(m[2] || 'cm');
    if (unit.startsWith('pulg') || unit === 'in' || unit === '"') return +(value * 2.54).toFixed(2);
    if (unit === 'mm') return +(value / 10).toFixed(2);
    if (unit === 'pt' || unit.startsWith('punto')) return +(value / 28.3465).toFixed(2);
    return value;
  }
  return null;
}

/**
 * Extrae el formato pedido en lenguaje natural.
 * Ejemplo: "PDF de 2 páginas, Times New Roman 13, negritas en títulos,
 * interlineado doble, sangría francesa, referencias APA 7".
 */
export function parseDocumentStyle(text, format = 'pdf') {
  const raw = String(text || '');
  const t = plain(raw);
  const style = {
    format,
    requestedFontFamily: null,
    fontFamily: null,
    pdfFontFamily: null,
    pdfFonts: null,
    fontSubstituted: false,
    fontNote: null,
    fontSizePt: null,
    titleFontSizePt: null,
    titleBold: null,
    bodyBold: null,
    italic: null,
    underline: null,
    lineSpacing: null,
    alignment: null,
    pages: null,
    pageSize: null,
    orientation: null,
    marginCm: null,
    firstLineIndentCm: null,
    hangingIndentCm: null,
    referencesStyle: null,
    columns: null,
    pageNumbers: null,
    titleColor: null,
    textColor: null
  };

  for (const [re, canonical, pdfFamily] of FONT_ALIASES) {
    if (re.test(raw)) {
      style.requestedFontFamily = canonical;
      style.pdfFontFamily = pdfFamily;
      break;
    }
  }
  if (!style.requestedFontFamily) {
    // "tipografía/fuente/letra <nombre>" con una fuente no catalogada.
    const m = raw.match(/\b(?:tipograf[ií]a|fuente|letra)\s+(?:de\s+)?([A-Za-zÁÉÍÓÚÜÑ][A-Za-zÁÉÍÓÚÜÑ0-9 -]{1,38}?)(?=\s+(?:de\s+)?\d|\s*[,.;]|\s+(?:negrita|cursiva|interlineado|sangr|con|en|para)\b|$)/i);
    const candidate = m?.[1]?.trim().replace(/\s+/g, ' ');
    if (candidate && !/^(pdf|word|excel|powerpoint|documento|archivo|grande|pequena|pequeña)$/i.test(candidate)) {
      style.requestedFontFamily = candidate.replace(/\b\w/g, (c) => c.toUpperCase());
      style.pdfFontFamily = /serif|roman|times|georgia|garamond|cambria|book|palatino/i.test(candidate)
        ? 'Times-Roman'
        : (/mono|courier|consolas/i.test(candidate) ? 'Courier' : 'Helvetica');
    }
  }
  if (!style.pdfFontFamily) style.pdfFontFamily = format === 'pdf' ? 'Helvetica' : null;
  style.pdfFonts = style.pdfFontFamily ? PDF_FONT_VARIANTS[style.pdfFontFamily] : null;
  style.fontFamily = format === 'pdf'
    ? (style.pdfFontFamily || 'Helvetica')
    : (style.requestedFontFamily || 'Calibri');
  if (format === 'pdf' && style.requestedFontFamily && style.requestedFontFamily !== style.pdfFontFamily) {
    style.fontSubstituted = true;
    style.fontNote = `${style.requestedFontFamily} no está integrada en el generador PDF; se aplicó ${style.pdfFontFamily}, su equivalente más cercana.`;
  }

  const titleSize = t.match(/\b(?:titulos?|encabezados?)\b[^0-9]{0,24}?(\d+(?:[.,]\d+)?)\s*(?:pt|puntos?)?\b/);
  if (titleSize) style.titleFontSizePt = clamp(num(titleSize[1]), 8, 72);

  const sizePatterns = [
    /\b(?:tamano|tamaño|letra|fuente|tipografia|font(?:\s*size)?)\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*(?:pt|puntos?)?\b/,
    /\b(\d+(?:[.,]\d+)?)\s*(?:pt|puntos)\b/
  ];
  if (style.requestedFontFamily) {
    const escaped = style.requestedFontFamily.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    sizePatterns.unshift(new RegExp(`\\b${escaped}\\s*(?:de\\s*)?(\\d+(?:[.,]\\d+)?)\\s*(?:pt|puntos?)?\\b`, 'i'));
  }
  for (const re of sizePatterns) {
    const m = raw.match(re) || t.match(re);
    if (m) { style.fontSizePt = clamp(num(m[1]), 6, 72); break; }
  }

  if (/\b(?:negritas?|bold)\b[^.]{0,30}\b(?:titulos?|encabezados?)\b|\b(?:titulos?|encabezados?)\b[^.]{0,30}\b(?:negritas?|bold)\b/.test(t)) {
    style.titleBold = true;
  }
  if (/\b(?:todo|texto|cuerpo|parrafos?)\b[^.]{0,20}\bnegritas?\b|\ben\s+negritas?\b(?![^.]{0,20}\btitulos?\b)/.test(t)) {
    style.bodyBold = true;
  }
  if (/\b(?:cursivas?|italicas?|italic)\b/.test(t)) style.italic = true;
  if (/\bsubrayad[oa]s?\b/.test(t)) style.underline = true;

  const spacing = t.match(/\binterlineado\s*(?:de\s*)?(\d+(?:[.,]\d+)?|simple|sencillo|doble|triple|uno\s+y\s+medio)\b/)
    || t.match(/\bespaciado\s*(?:de\s*)?(\d+(?:[.,]\d+)?|simple|sencillo|doble|triple)\b/);
  if (spacing) {
    const words = { simple: 1, sencillo: 1, doble: 2, triple: 3, 'uno y medio': 1.5 };
    style.lineSpacing = clamp(words[spacing[1]] ?? num(spacing[1]), 0.8, 4);
  } else if (/\ba\s+doble\s+espacio\b/.test(t)) style.lineSpacing = 2;
  else if (/\ba\s+un\s+espacio\b|\bespacio\s+simple\b/.test(t)) style.lineSpacing = 1;

  if (/\bjustificad[oa]s?\b/.test(t)) style.alignment = 'justify';
  else if (/\bcentrad[oa]s?\b/.test(t)) style.alignment = 'center';
  else if (/\balinead[oa]\s+a\s+la\s+derecha\b/.test(t)) style.alignment = 'right';
  else if (/\balinead[oa]\s+a\s+la\s+izquierda\b/.test(t)) style.alignment = 'left';

  const pages = t.match(/\b(?:extension|extensión|largo|longitud)?\s*(?:de\s*)?(\d+)\s*(?:paginas?|páginas?|hojas?)\b/)
    || t.match(/\b(\d+)\s*(?:paginas?|páginas?)\s*(?:de\s+extension|de\s+extensión)?\b/);
  if (pages) style.pages = clamp(parseInt(pages[1], 10), 1, 100);

  if (/\b(?:tamano|tamaño)?\s*(?:carta|letter)\b/.test(t)) style.pageSize = 'LETTER';
  else if (/\ba4\b/.test(t)) style.pageSize = 'A4';
  else if (/\ba5\b/.test(t)) style.pageSize = 'A5';
  else if (/\boficio\b|\blegal\b/.test(t)) style.pageSize = 'LEGAL';
  if (/\bhorizontal\b|\blandscape\b/.test(t)) style.orientation = 'landscape';
  else if (/\bvertical\b|\bportrait\b/.test(t)) style.orientation = 'portrait';

  style.marginCm = parseMeasureCm(t, [
    /\bmargenes?\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*(cm|mm|pulgadas?|in|pt|puntos?)?\b/,
    /\b(\d+(?:[.,]\d+)?)\s*(cm|mm|pulgadas?|in)\s+de\s+margen(?:es)?\b/
  ]);
  if (style.marginCm !== null) style.marginCm = clamp(style.marginCm, 0, 8);

  const indentMeasure = parseMeasureCm(t, [
    /\bsangria(?:\s+francesa|\s+de\s+primera\s+linea)?\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*(cm|mm|pulgadas?|in|pt|puntos?)?\b/
  ]);
  if (/\bsangria\s+francesa\b|\bhanging\s+indent\b/.test(t)) {
    style.hangingIndentCm = indentMeasure ?? 1.27;
  } else if (/\bsangria\s+(?:de\s+)?primera\s+linea\b|\bfirst[-\s]line\s+indent\b/.test(t)) {
    style.firstLineIndentCm = indentMeasure ?? 1.27;
  } else if (indentMeasure !== null) {
    style.firstLineIndentCm = indentMeasure;
  }

  if (/\bapa\s*(?:7|septima|7ma|7ª)?\b/.test(t) && /\b(?:apa|referencias?|citas?|formato)\b/.test(t)) {
    style.referencesStyle = 'APA 7';
    // Base APA 7 para PDF/Word si el usuario no fijó otra cosa.
    if (format === 'pdf' || format === 'docx') {
      style.lineSpacing ??= 2;
      style.marginCm ??= 2.54;
      style.hangingIndentCm ??= 1.27;
      style.alignment ??= 'left';
      style.titleBold ??= true;
    }
  }

  const columns = t.match(/\b(\d+|dos|tres)\s+columnas?\b/);
  if (columns) style.columns = clamp({ dos: 2, tres: 3 }[columns[1]] ?? parseInt(columns[1], 10), 1, 4);
  if (/\b(?:numeros?\s+de\s+pagina|paginacion|folios?)\b/.test(t)) style.pageNumbers = true;

  const colorNames = {
    negro: '#000000', blanco: '#FFFFFF', azul: '#1F4E79', rojo: '#C00000',
    verde: '#375623', gris: '#595959', morado: '#7030A0', naranja: '#C55A11'
  };
  for (const [name, hex] of Object.entries(colorNames)) {
    if (new RegExp(`\\btitulos?\\b[^.]{0,20}\\b${name}\\b|\\b${name}\\b[^.]{0,20}\\btitulos?\\b`).test(t)) style.titleColor = hex;
    if (new RegExp(`\\b(?:texto|letra)\\b[^.]{0,20}\\b${name}\\b`).test(t)) style.textColor = hex;
  }

  return style;
}

/** Resumen corto del formato para la respuesta previa y el prompt. */
export function describeDocumentStyle(style) {
  if (!style) return '';
  const parts = [];
  if (style.requestedFontFamily) parts.push(style.requestedFontFamily);
  if (style.fontSizePt) parts.push(`${style.fontSizePt} pt`);
  if (style.titleBold) parts.push('títulos en negrita');
  if (style.lineSpacing) parts.push(`interlineado ${style.lineSpacing}`);
  if (style.hangingIndentCm) parts.push('sangría francesa');
  if (style.firstLineIndentCm) parts.push('sangría de primera línea');
  if (style.alignment) parts.push({ justify: 'justificado', center: 'centrado', left: 'alineado a la izquierda', right: 'alineado a la derecha' }[style.alignment]);
  if (style.pages) parts.push(`${style.pages} página${style.pages === 1 ? '' : 's'}`);
  if (style.referencesStyle) parts.push(`referencias ${style.referencesStyle}`);
  return parts.join(', ');
}

export function buildDocumentNoticePrompt({ userText, format, style, persona, language } = {}) {
  const summary = describeDocumentStyle(style);
  return [
    persona || 'Actúa como The Mystic - Bot, un bot de WhatsApp creado por BrunoSobrino.',
    `El usuario te pidió: "${userText}"`,
    `Vas a generarle un documento ${FORMAT_NAME[format] || format}${summary ? ` con este formato: ${summary}` : ''}.`,
    style?.fontNote ? `Nota de tipografía que debes mencionar con naturalidad: ${style.fontNote}` : '',
    'Respóndele AHORA, antes de entregar el archivo, en primera persona y en tu tono/persona: confirma brevemente que estás trabajando en su documento, algo como "Claro, estoy trabajando en tu documento".',
    'Una o dos frases cortas, en el idioma del usuario' + (language ? ` (idioma configurado: ${language})` : '') + '.',
    'No digas que ya está listo, no uses listas, código, markdown de encabezados ni comillas alrededor de toda la respuesta.'
  ].filter(Boolean).join('\n');
}

export function sanitizeDocumentNotice(aiText) {
  let text = String(aiText || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*(?:respuesta|mensaje)\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["“]|["”]$/g, '')
    .trim();
  if (text.length > 500) text = `${text.slice(0, 497).trim()}…`;
  return text || null;
}

const EXAMPLES = {
  pdf: `module.exports = async ({ PDFDocument, Buffer, style, pdfFontName, pointsFromCm }) => {
  const margin = pointsFromCm(style.marginCm ?? 2.54);
  const doc = new PDFDocument({
    size: style.pageSize || 'LETTER',
    layout: style.orientation || 'portrait',
    margins: { top: margin, bottom: margin, left: margin, right: margin },
    bufferPages: true
  });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', r));
  const bodySize = style.fontSizePt || 12;
  const lineGap = bodySize * Math.max(0, (style.lineSpacing || 1.15) - 1);
  const bodyFont = pdfFontName(style, { bold: !!style.bodyBold, italic: !!style.italic });
  const titleFont = pdfFontName(style, { bold: style.titleBold !== false, italic: !!style.italic });
  doc.font(titleFont).fontSize(style.titleFontSizePt || Math.max(16, bodySize + 4))
    .fillColor(style.titleColor || '#000000')
    .text('Título del documento', { align: 'center', lineGap });
  doc.moveDown();
  doc.font(bodyFont).fontSize(bodySize).fillColor(style.textColor || '#000000')
    .text('Contenido completo del documento...', {
      align: style.alignment || 'left',
      lineGap,
      paragraphGap: bodySize * 0.5,
      indent: pointsFromCm(style.firstLineIndentCm || 0)
    });
  // Referencias con sangría francesa: primera línea al margen y el resto
  // desplazado. Se logra corriendo x y usando indent negativo.
  if (style.hangingIndentCm) {
    const hang = pointsFromCm(style.hangingIndentCm);
    const x = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    doc.moveDown();
    doc.font(titleFont).fontSize(bodySize).text('Referencias', { align: 'center', lineGap });
    doc.moveDown(0.5);
    doc.font(bodyFont).fontSize(bodySize)
      .text('Apellido, A. (2024). Título de la obra. Editorial.', x + hang, doc.y, {
        width: width - hang, align: 'left', lineGap, indent: -hang
      });
  }
  doc.end();
  await done;
  return { filename: 'documento.pdf', buffer: Buffer.concat(chunks) };
};`,
  docx: `module.exports = async ({ docx, style, twipsFromCm }) => {
  const { Document, Paragraph, TextRun, HeadingLevel, AlignmentType, Packer } = docx;
  const font = style.fontFamily || 'Calibri';
  const size = Math.round((style.fontSizePt || 12) * 2); // medios puntos
  const line = Math.round(240 * (style.lineSpacing || 1.15));
  const align = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED }[style.alignment || 'left'];
  const margin = twipsFromCm(style.marginCm ?? 2.54);
  const run = (text, opts = {}) => new TextRun({ text, font, size, bold: !!style.bodyBold, italics: !!style.italic, underline: style.underline ? {} : undefined, color: (style.textColor || '#000000').slice(1), ...opts });
  const para = (text, opts = {}) => new Paragraph({
    children: [run(text, opts.run)],
    alignment: align,
    spacing: { line, after: 120 },
    indent: {
      firstLine: style.firstLineIndentCm ? twipsFromCm(style.firstLineIndentCm) : undefined,
      hanging: undefined
    },
    ...opts.paragraph
  });
  const reference = (text) => new Paragraph({
    children: [run(text)],
    alignment: AlignmentType.LEFT,
    spacing: { line, after: 0 },
    indent: { left: twipsFromCm(style.hangingIndentCm || 1.27), hanging: twipsFromCm(style.hangingIndentCm || 1.27) }
  });
  const doc = new Document({
    styles: { default: { document: { run: { font, size }, paragraph: { spacing: { line } } } } },
    sections: [{
      properties: {
        page: {
          size: { orientation: style.orientation === 'landscape' ? 'landscape' : 'portrait' },
          margin: { top: margin, bottom: margin, left: margin, right: margin }
        }
      },
      children: [
        new Paragraph({
          heading: HeadingLevel.HEADING_1,
          alignment: AlignmentType.CENTER,
          spacing: { line, after: 240 },
          children: [run('Título del documento', { bold: style.titleBold !== false, size: Math.round((style.titleFontSizePt || 16) * 2), color: (style.titleColor || '#000000').slice(1) })]
        }),
        para('Contenido completo del documento...'),
        new Paragraph({ alignment: AlignmentType.CENTER, spacing: { line, before: 240, after: 120 }, children: [run('Referencias', { bold: style.titleBold !== false })] }),
        reference('Apellido, A. (2024). Título de la obra. Editorial.')
      ]
    }]
  });
  return { filename: 'documento.docx', buffer: await Packer.toBuffer(doc) };
};`,
  xlsx: `module.exports = async ({ ExcelJS, Buffer, style }) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Datos');
  const font = { name: style.fontFamily || 'Calibri', size: style.fontSizePt || 11, color: { argb: 'FF' + (style.textColor || '#000000').slice(1) } };
  ws.columns = [{ header: 'Nombre', key: 'nombre', width: 32 }, { header: 'Valor', key: 'valor', width: 18 }];
  ws.addRow({ nombre: 'Ejemplo', valor: 42 });
  ws.getRow(1).font = { ...font, bold: style.titleBold !== false, color: { argb: 'FF' + (style.titleColor || '#000000').slice(1) } };
  ws.eachRow((row) => {
    row.height = (style.fontSizePt || 11) * (style.lineSpacing || 1.15) * 1.35;
    row.eachCell((cell) => {
      cell.font = cell.font && cell.font.bold ? cell.font : { ...font, bold: !!style.bodyBold, italic: !!style.italic, underline: !!style.underline };
      cell.alignment = { wrapText: true, vertical: 'top', horizontal: style.alignment === 'justify' ? 'justify' : (style.alignment || 'left'), indent: style.firstLineIndentCm ? 1 : 0 };
    });
  });
  ws.pageSetup = { orientation: style.orientation || 'portrait', paperSize: style.pageSize === 'A4' ? 9 : 1, fitToPage: !!style.pages, fitToWidth: 1, fitToHeight: style.pages || 0 };
  ws.pageMargins = { left: (style.marginCm ?? 1.9) / 2.54, right: (style.marginCm ?? 1.9) / 2.54, top: (style.marginCm ?? 1.9) / 2.54, bottom: (style.marginCm ?? 1.9) / 2.54, header: 0.3, footer: 0.3 };
  if (style.pageNumbers) ws.oddFooter.center.text = 'Página &P de &N';
  return { filename: 'documento.xlsx', buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
};`,
  pptx: `module.exports = async ({ PptxGenJS, Buffer, style }) => {
  const pptx = new PptxGenJS();
  pptx.layout = style.orientation === 'portrait' ? 'LAYOUT_4x3' : 'LAYOUT_WIDE';
  const fontFace = style.fontFamily || 'Calibri';
  const bodySize = style.fontSizePt || 18;
  const slide = pptx.addSlide();
  slide.addText('Título de la presentación', {
    x: 0.5, y: 0.45, w: 12.3, h: 0.8, fontFace,
    fontSize: style.titleFontSizePt || 32, bold: style.titleBold !== false,
    color: (style.titleColor || '#000000').slice(1), align: 'center'
  });
  slide.addText('Contenido completo...', {
    x: 0.7, y: 1.6, w: 11.9, h: 5.2, fontFace, fontSize: bodySize,
    bold: !!style.bodyBold, italic: !!style.italic, underline: !!style.underline,
    color: (style.textColor || '#000000').slice(1),
    align: style.alignment || 'left',
    lineSpacingMultiple: style.lineSpacing || 1.15,
    indentLevel: style.firstLineIndentCm || style.hangingIndentCm ? 1 : 0,
    valign: 'top'
  });
  if (style.pageNumbers) slide.slideNumber = { x: 12.35, y: 7.05, fontFace, fontSize: 10 };
  return { filename: 'documento.pptx', buffer: Buffer.from(await pptx.write({ outputType: 'arraybuffer' })) };
};`
};

const FORMAT_NAME = { pdf: 'PDF', docx: 'Word (.docx)', xlsx: 'Excel (.xlsx)', pptx: 'PowerPoint (.pptx)' };

function styleInstructions(style, format) {
  if (!style) return [];
  const lines = [
    '',
    'Formato EXACTO pedido por el usuario (objeto style ya normalizado; también lo recibes como argumento `style` en la función):',
    '```json',
    JSON.stringify(style, null, 2),
    '```',
    '- Aplica TODOS los campos no nulos de style. No los ignores ni los cambies por valores por defecto.',
    '- La función recibe además helpers: pdfFontName(style,{bold,italic}), pointsFromCm(cm), twipsFromCm(cm) y halfPoints(pt). Úsalos en vez de recalcular.'
  ];
  if (format === 'pdf') {
    lines.push(
      '- PDF: usa style.pdfFonts / pdfFontName para regular, negrita y cursiva; fontSizePt es el tamaño del cuerpo; lineGap = fontSizePt * (lineSpacing - 1); márgenes con pointsFromCm(marginCm).',
      '- PDF sangría francesa: referencias con x desplazado hangingIndentCm, ancho reducido e indent negativo de la misma medida (como el ejemplo). Primera línea: indent positivo.',
      '- PDF extensión: crea el documento con bufferPages:true y, antes de doc.end(), comprueba doc.bufferedPageRange().count; ajusta la cantidad de contenido para acercarte a style.pages sin cambiar tipografía, tamaño ni interlineado pedidos.'
    );
  }
  if (format === 'docx') {
    lines.push(
      '- Word: define la fuente y tamaño en styles.default.document y en cada TextRun (size en medios puntos = pt*2); spacing.line = 240*lineSpacing; indent.firstLine / indent.hanging en twips con twipsFromCm; márgenes de sección en twips.',
      '- Word extensión: no puedes contar páginas al generar; calcula el contenido para style.pages (a doble espacio y 12-13 pt son unas 230-280 palabras por página incluyendo títulos y referencias).'
    );
  }
  if (format === 'xlsx') {
    lines.push('- Excel: aplica font name/size/bold/italic/underline y color a encabezados y celdas; lineSpacing se refleja en row.height y wrapText; pages/orientation/pageSize/marginCm van en pageSetup y pageMargins (pulgadas).');
  }
  if (format === 'pptx') {
    lines.push('- PowerPoint: fontFace=style.fontFamily, fontSize en pt, bold/italic/underline, align y lineSpacingMultiple en cada addText; style.pages es el número de diapositivas si se pidió extensión.');
  }
  if (style.pages && (format === 'pdf' || format === 'docx')) {
    const wordsPerPage = Math.round(500 / (style.lineSpacing || 1.15) * Math.pow(12 / (style.fontSizePt || 12), 1.6));
    lines.push(`- Extensión pedida: ${style.pages} página(s). Escribe aproximadamente ${wordsPerPage * style.pages} palabras en total (unas ${wordsPerPage} por página con este formato), contando títulos y referencias; ni un resumen corto ni relleno repetido.`);
  }
  if (style.referencesStyle === 'APA 7') {
    lines.push(
      '- Referencias APA 7: sección "Referencias" centrada y en negrita si titleBold, orden alfabético, sangría francesa de 1.27 cm, doble espacio si lineSpacing=2, apellidos e iniciales, año entre paréntesis, título de la obra en cursiva cuando corresponda y editorial. Cita en el texto en formato autor-año. No inventes DOI, URL ni datos bibliográficos que no conozcas: usa obras reales y verificables que sí conozcas.'
    );
  }
  if (style.fontNote) lines.push(`- Tipografía: ${style.fontNote} Usa style.fontFamily/pdfFonts, no intentes cargar la fuente pedida.`);
  return lines;
}

export function buildCodePrompt(userText, format, style = parseDocumentStyle(userText, format)) {
  return [
    `Escribe código JavaScript (Node.js) que genere un documento ${FORMAT_NAME[format]} con este contenido pedido por el usuario:`,
    `"${userText}"`,
    '',
    'Reglas estrictas:',
    '- Responde SOLO con un bloque de código ```js ... ```, sin explicaciones antes ni después.',
    '- El código debe exportar una función así: module.exports = async ({ PDFDocument, docx, ExcelJS, PptxGenJS, Buffer, style, pdfFontName, pointsFromCm, twipsFromCm, halfPoints }) => { ... return { filename, buffer }; };',
    '- Paquetes ya disponibles como argumentos: PDFDocument (pdfkit), docx, ExcelJS (exceljs), PptxGenJS (pptxgenjs). No uses require() de otros paquetes, ni fs, ni process, ni fetch.',
    '- El contenido del documento debe ser completo y útil (títulos, secciones, datos), en el idioma del usuario, no un ejemplo vacío.',
    `- filename: nombre corto y descriptivo con extensión .${format}, sin espacios raros.`,
    ...styleInstructions(style, format),
    '',
    'Ejemplo de la forma exacta con style (adáptalo al contenido pedido, no copies su texto):',
    '```js',
    EXAMPLES[format],
    '```'
  ].join('\n');
}

export function buildFixPrompt(code, error, format, style) {
  return [
    `El código JavaScript que escribiste para generar el documento ${FORMAT_NAME[format]} falló al ejecutarse con este error:`,
    `"${error}"`,
    '',
    'Código que falló:',
    '```js',
    code,
    '```',
    ...(style ? ['', 'Mantén exactamente este formato pedido (style):', '```json', JSON.stringify(style, null, 2), '```'] : []),
    '',
    'Corrige el error y responde SOLO con el bloque de código ```js ... ``` completo y corregido, sin explicaciones. Mantén el mismo contrato: module.exports = async ({ PDFDocument, docx, ExcelJS, PptxGenJS, Buffer, style, pdfFontName, pointsFromCm, twipsFromCm, halfPoints }) => ({ filename, buffer }).'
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

function docsKeyFromEnv(env) {
  if (!env) { loadEnv(); env = process.env; }
  const key = String(env.IA_DOCS_KEY || '').trim();
  if (!key) {
    const diag = envDiagnostics('IA_DOCS_KEY')
      .map((d) => `${d.path} (${d.exists ? (d.hasKey ? 'existe y trae la clave' : 'existe pero SIN la clave') : 'no existe'})`)
      .join('; ');
    throw new IaDocsConfigError(`Falta IA_DOCS_KEY en el bot. Rutas .env buscadas: ${diag}. cwd=${process.cwd()}`);
  }
  return { env, key };
}

/** Comprueba la clave local antes de prometer el documento en el chat. */
export function assertIaDocsConfigured(env) {
  docsKeyFromEnv(env);
  return true;
}

/**
 * Endpoints a probar, en orden.
 * - Sin IA_DOCS_URL: dominio unificado primero y, solo como respaldo de
 *   migración, el proyecto anterior.
 * - Con IA_DOCS_URL explícita (.env/panel) manda esa URL y no hay respaldo:
 *   - si ya trae la ruta completa (.../api/docs/generate o .../api/generate)
 *     se usa tal cual;
 *   - brunosobrino.tech (con o sin www) usa /api/docs/generate;
 *   - cualquier otro despliegue propio conserva la ruta histórica
 *     /api/generate, para no romper overrides ya puestos en el panel.
 */
export function resolveDocsEndpoints(env = {}) {
  const explicit = String(env.IA_DOCS_URL || '').trim().replace(/\/+$/, '');
  if (!explicit) return [DEFAULT_DOCS_ENDPOINT, LEGACY_DOCS_ENDPOINT];
  if (/\/api\/(docs\/)?generate$/i.test(explicit)) return [explicit];
  if (/\/api\/docs$/i.test(explicit)) return [`${explicit}/generate`];
  let host = '';
  try { host = new URL(explicit).hostname.toLowerCase(); } catch { /* URL rara: ruta histórica */ }
  if (host === 'brunosobrino.tech' || host === 'www.brunosobrino.tech') {
    return [`${explicit}/api/docs/generate`];
  }
  return [`${explicit}/api/generate`];
}

/** Manda el código y el style a Vercel; devuelve { filename, mime, buffer, style }. */
export async function runCodeInDocsService(code, format, { env, fetchImpl = fetch, style } = {}) {
  // Sin env explícito se relee el .env raíz en cada uso: así IA_DOCS_KEY
  // vale igual desde el .env o desde las variables del panel, aunque el
  // .env se haya editado después de arrancar el bot.
  const resolved = docsKeyFromEnv(env);
  env = resolved.env;
  const key = resolved.key;
  const endpoints = resolveDocsEndpoints(env);
  for (let i = 0; i < endpoints.length; i++) {
    const endpoint = endpoints[i];
    const esUltimo = i === endpoints.length - 1;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-ia-docs-key': key, 'x-api-key': BRUNOSOBRINO_API_KEY },
        body: JSON.stringify({ code, format, style: style || null }),
        signal: ac.signal
      });
    } catch (err) {
      // Red caída en el dominio nuevo: respaldo anterior. Un timeout no se
      // reintenta en el otro proyecto para no duplicar la espera.
      if (!esUltimo && err?.name !== 'AbortError') continue;
      throw err;
    } finally {
      clearTimeout(timer);
    }
    const data = await res.json().catch(() => null);
    if (data?.ok) {
      return {
        filename: data.filename,
        mime: data.mime,
        buffer: Buffer.from(data.base64, 'base64'),
        style: data.style || style || null
      };
    }
    // 401/503 = clave ausente o distinta en ese proyecto de Vercel (p. ej.
    // IA_DOCS_KEY aún no copiada al proyecto unificado) y 404 = ruta aún no
    // desplegada: en esos casos, y solo sin override explícito, se prueba
    // el proyecto anterior. Un 422 es error del código de la IA: no se
    // reintenta aquí, lo corrige el flujo de generateIaDocument.
    if (!esUltimo && (res.status === 401 || res.status === 503 || res.status === 404)) continue;
    if (!data) throw new Error(`El servicio de documentos respondió HTTP ${res.status} sin JSON.`);
    if (res.status === 401 || res.status === 503) {
      // La clave SÍ está en el bot (si no, ya habría salido arriba): el
      // rechazo es de Vercel (clave ausente o distinta en ese proyecto).
      throw new IaDocsConfigError(`IA_DOCS_KEY presente en el bot, pero Vercel la rechazó (HTTP ${res.status} en ${endpoint}): revisa que la misma clave esté en Vercel en ese proyecto y redespliega.`);
    }
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  // Inalcanzable: el último endpoint siempre devuelve o lanza.
  throw new Error('El servicio de documentos no respondió.');
}

/**
 * Flujo completo: pide el código a la IA, lo ejecuta en Vercel y, si falla,
 * le pasa el error a la IA una vez para corregirlo y reintenta.
 * askAI: async (prompt) => texto de la IA.
 */
export async function generateIaDocument({ askAI, userText, format, env, fetchImpl, style = parseDocumentStyle(userText, format) }) {
  const aiText = await askAI(buildCodePrompt(userText, format, style));
  let code = extractCode(aiText);
  if (!code) throw new Error('La IA no devolvió código para generar el documento.');
  try {
    return await runCodeInDocsService(code, format, { env, fetchImpl, style });
  } catch (err) {
    if (err instanceof IaDocsConfigError) throw err;
    const fixedText = await askAI(buildFixPrompt(code, err.message, format, style));
    code = extractCode(fixedText);
    if (!code) throw err;
    return runCodeInDocsService(code, format, { env, fetchImpl, style });
  }
}
