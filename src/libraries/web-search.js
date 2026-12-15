/**
 * web-search.js — Búsqueda web scrapeando buscadores, sin API key.
 *
 * Google devuelve captcha ("unusual traffic") desde la IP del panel.
 * En el panel (2026-12-14) Bing HTML entregó página sin resultados
 * (variante/consent según IP) y DuckDuckGo respondió 202 anti-bot a
 * axios. Por eso el transporte es node:https directo (a DuckDuckGo le
 * responde 200 con resultados) y la cadena es amplia, verificada en
 * vivo desde IP datacenter con "gato":
 *   1. DuckDuckGo html: 10 resultados vía https directo.
 *   2. DuckDuckGo lite: 10 resultados vía https directo.
 *   3. Bing RSS (format=rss): 10 items, sin captcha (a veces
 *      intermitente o con resultados flojos, por eso va de respaldo).
 *   4. Bing HTML: 10 con li.b_algo (en el panel salió vacío).
 *   5. cn.bing.com HTML: 10 con li.b_algo.
 *   6. Bing RSS cc=US: 10 items, último respaldo.
 * Brave 429, Ecosia 403, Startpage Anubis, Qwant API 403, Yahoo/AOL/
 * Lycos/Excite sin resultados: fuera.
 *
 * Idioma/región: según el idioma configurado del usuario/grupo
 * (es -> es-MX, en -> en-US, pt-br -> pt-BR, fr -> fr-FR,
 * ru -> ru-RU, ar -> ar-SA); se aplica a kl/cc/mkt y Accept-Language.
 *
 * Relevancia: Bing a veces devuelve resultados que no tienen nada que
 * ver con la consulta según IP/región (verificado en vivo 2026-12-14
 * con "canciones 2027": finanzas y páginas en chino). Si ningún
 * resultado menciona algún término de la consulta, ese motor se
 * descarta y se sigue con el siguiente; solo si todos fallan así se
 * devuelve el primer resultado no vacío como último recurso.
 *
 * Imagen: se genera localmente con sharp (SVG -> JPEG) desde los
 * MISMOS resultados que se mandan en la lista de texto, así imagen y
 * enlaces siempre coinciden. Antes la captura era de Bing vía thum.io
 * en paralelo a la lista de DuckDuckGo y no concordaban: eliminado.
 */
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import * as cheerio from 'cheerio';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const TIMEOUT = 8000;
const MAX = 8;

export const SEARCH_LOCALES = {
  'es': {kl: 'mx-es', cc: 'MX', mkt: 'es-MX', accept: 'es-MX,es;q=0.9,en;q=0.8'},
  'en': {kl: 'us-en', cc: 'US', mkt: 'en-US', accept: 'en-US,en;q=0.9'},
  'pt-br': {kl: 'br-pt', cc: 'BR', mkt: 'pt-BR', accept: 'pt-BR,pt;q=0.9,en;q=0.8'},
  'fr': {kl: 'fr-fr', cc: 'FR', mkt: 'fr-FR', accept: 'fr-FR,fr;q=0.9,en;q=0.8'},
  'ru': {kl: 'ru-ru', cc: 'RU', mkt: 'ru-RU', accept: 'ru-RU,ru;q=0.9,en;q=0.8'},
  'ar': {kl: 'wt-wt', cc: 'SA', mkt: 'ar-SA', accept: 'ar-SA,ar;q=0.9,en;q=0.8'},
};

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

function get(url, accept, redirects = 3) {
  return new Promise((resolve, reject) => {
    const headers = {
      'User-Agent': UA,
      'Accept-Language': accept,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9',
    };
    const req = https.get(url, {headers, timeout: TIMEOUT}, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        resolve(get(new URL(res.headers.location, url).href, accept, redirects - 1));
        return;
      }
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => resolve(data));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}

function ddgUrl(href) {
  try {
    const u = new URL(href, 'https://duckduckgo.com');
    return u.searchParams.get('uddg') || u.href;
  } catch {
    return href;
  }
}

function bingUrl(href) {
  try {
    const u = new URL(href, 'https://www.bing.com');
    const enc = u.searchParams.get('u');
    if (enc && enc.startsWith('a1')) {
      return Buffer.from(enc.slice(2), 'base64url').toString('utf8');
    }
    return u.href;
  } catch {
    return href;
  }
}

export function parseBingRss(xml) {
  const $ = cheerio.load(xml, {xmlMode: true});
  const out = [];
  $('item').each(function () {
    const title = clean($(this).find('title').first().text());
    const url = clean($(this).find('link').first().text());
    const description = clean($(this).find('description').first().text());
    if (title && url.startsWith('http')) out.push({title, url, description});
  });
  return out;
}

export function parseDdgHtml(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('.result').each(function () {
    const a = $(this).find('a.result__a').first();
    const title = clean(a.text());
    const url = ddgUrl(a.attr('href') || '');
    const description = clean($(this).find('.result__snippet').first().text());
    if (title && url.startsWith('http')) out.push({title, url, description});
  });
  return out;
}

export function parseBing(html) {
  const $ = cheerio.load(html);
  const out = [];
  const push = (a, description) => {
    const title = clean(a.text());
    const url = bingUrl(a.attr('href') || '');
    if (title && url.startsWith('http') && !url.includes('bing.com/search')) {
      out.push({title, url, description: clean(description)});
    }
  };
  $('li.b_algo, li.b_ans').each(function () {
    push(
      $(this).find('h2 a').first(),
      $(this).find('.b_caption p').first().text() || $(this).find('p').first().text()
    );
  });
  if (!out.length) {
    // Variante sin b_algo (consent/región): enlaces de título genéricos.
    $('#b_results h2 a, #b_content h2 a').each(function () {
      push($(this), $(this).closest('li, div').find('p').first().text());
    });
  }
  return out;
}

export function parseDdgLite(html) {
  const $ = cheerio.load(html);
  const out = [];
  $('a.result-link').each(function () {
    const title = clean($(this).text());
    const url = ddgUrl($(this).attr('href') || '');
    const description = clean(
      $(this).closest('tr').nextAll('tr').find('.result-snippet').first().text()
    );
    if (title && url.startsWith('http')) out.push({title, url, description});
  });
  return out;
}

function enginesFor(locale) {
  const q = (query) => encodeURIComponent(query);
  const engines = [
    {
      name: 'duckduckgo',
      label: 'DuckDuckGo',
      url: (query) => `https://html.duckduckgo.com/html/?q=${q(query)}&kl=${locale.kl}`,
      parse: parseDdgHtml,
    },
    {
      name: 'duckduckgo-lite',
      label: 'DuckDuckGo',
      url: (query) => `https://lite.duckduckgo.com/lite/?q=${q(query)}&kl=${locale.kl}`,
      parse: parseDdgLite,
    },
    {
      name: 'bing-rss',
      label: 'Bing',
      url: (query) =>
        `https://www.bing.com/search?q=${q(query)}&format=rss&cc=${locale.cc}&mkt=${locale.mkt}`,
      parse: parseBingRss,
    },
    {
      name: 'bing',
      label: 'Bing',
      url: (query) =>
        `https://www.bing.com/search?q=${q(query)}&cc=${locale.cc}&mkt=${locale.mkt}`,
      parse: parseBing,
    },
    {
      name: 'bing-cn',
      label: 'Bing',
      url: (query) => `https://cn.bing.com/search?q=${q(query)}&ensearch=1`,
      parse: parseBing,
    },
  ];
  if (locale.cc !== 'US') {
    engines.push({
      name: 'bing-rss-us',
      label: 'Bing',
      url: (query) =>
        `https://www.bing.com/search?q=${q(query)}&format=rss&cc=US&mkt=en-US`,
      parse: parseBingRss,
    });
  }
  return engines;
}

const normalize = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/**
 * ¿Los resultados hablan de la consulta? Al menos un resultado debe
 * mencionar algún término significativo (3+ letras o un número de
 * 4+ dígitos, p. ej. el año). Consultas sin términos así (p. ej.
 * "ok") se aceptan tal cual.
 */
export function isRelevant(query, results) {
  const tokens = normalize(query)
    .split(/[^a-z0-9\u0430-\u044f\u0451\u0600-\u06ff]+/i)
    .filter((t) => t.length >= 3);
  if (!tokens.length || !results.length) return true;
  return results.some((r) => {
    const haystack = normalize(`${r.title} ${r.url} ${r.description || ''}`);
    return tokens.some((t) => haystack.includes(t));
  });
}

export async function webSearch(query, idioma = 'es') {
  const locale = SEARCH_LOCALES[idioma] || SEARCH_LOCALES.es;
  let fallback = null;
  for (const engine of enginesFor(locale)) {
    try {
      const data = await get(engine.url(query), locale.accept);
      const seen = new Set();
      const results = engine
        .parse(data)
        .filter((r) => !seen.has(r.url) && seen.add(r.url))
        .slice(0, MAX);
      if (!results.length) continue;
      const found = {engine: engine.name, label: engine.label, locale: locale.mkt, results};
      if (isRelevant(query, results)) return found;
      // Resultados ajenos a la consulta (variante rara de Bing según
      // IP/región): se guardan solo como último recurso y se sigue
      // probando el resto de la cadena.
      if (!fallback) fallback = found;
    } catch {
      // Siguiente motor de la cadena.
    }
  }
  return fallback || {engine: null, label: null, locale: locale.mkt, results: []};
}

/* ------------------------------------------------------------------ */
/* Imagen de resultados generada desde los mismos resultados de la    */
/* lista (sharp SVG -> JPEG, fuente Roboto del propio repo embebida   */
/* para que se vea igual en panel y Termux).                          */
/* ------------------------------------------------------------------ */

const escapeXml = (s) =>
  clean(s)
    // Fuera emojis/símbolos que la fuente no tiene (salen como caja).
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[\ufe0f\u200d]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function wrap(text, maxChars, maxLines) {
  const words = clean(text).split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length <= maxChars) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word.length > maxChars ? word.slice(0, maxChars) : word;
      if (lines.length === maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/…?$/, '').slice(0, maxChars - 1)}…`;
  }
  return lines;
}

const truncate = (text, maxChars) =>
  text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;

function displayUrl(url) {
  try {
    const u = new URL(url);
    return truncate(`${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`, 66);
  } catch {
    return truncate(url, 66);
  }
}

let fontCss = null;
function embeddedFontCss() {
  if (fontCss !== null) return fontCss;
  try {
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
    const face = (file, weight) =>
      `@font-face{font-family:'MysticRoboto';src:url(data:font/ttf;base64,${fs
        .readFileSync(path.join(dir, file))
        .toString('base64')});font-weight:${weight}}`;
    fontCss = face('Roboto-Regular.ttf', 400) + face('Roboto-Bold.ttf', 700);
  } catch {
    fontCss = '';
  }
  return fontCss;
}

/**
 * SVG con la consulta y cada resultado numerado igual que en la lista
 * de texto: mismo orden, mismos títulos y mismos enlaces.
 */
export function searchResultsSvg(query, results, {heading = '', footer = ''} = {}) {
  const W = 1080;
  const PAD = 52;
  const GUTTER = 68;
  const X = PAD + GUTTER;
  const parts = [];
  let y = 64;

  if (heading) {
    parts.push(
      `<text x="${PAD}" y="${y}" font-size="27" font-weight="700" letter-spacing="3" fill="#128c7e">${escapeXml(heading.toUpperCase())}</text>`
    );
    y += 30;
  }
  for (const line of wrap(query, 32, 2)) {
    y += 54;
    parts.push(
      `<text x="${PAD}" y="${y}" font-size="46" font-weight="700" fill="#111b21">${escapeXml(line)}</text>`
    );
  }
  y += 34;
  parts.push(`<rect x="${PAD}" y="${y}" width="${W - PAD * 2}" height="4" rx="2" fill="#25d366"/>`);
  y += 26;

  results.forEach((r, i) => {
    const top = y;
    parts.push(
      `<circle cx="${PAD + 24}" cy="${top + 34}" r="24" fill="#128c7e"/>` +
        `<text x="${PAD + 24}" y="${top + 45}" font-size="28" font-weight="700" fill="#ffffff" text-anchor="middle">${i + 1}</text>`
    );
    let ry = top;
    for (const line of wrap(r.title, 42, 2)) {
      ry += 42;
      parts.push(
        `<text x="${X}" y="${ry}" font-size="35" font-weight="700" fill="#111b21">${escapeXml(line)}</text>`
      );
    }
    ry += 36;
    parts.push(
      `<text x="${X}" y="${ry}" font-size="26" fill="#128c7e">${escapeXml(displayUrl(r.url))}</text>`
    );
    for (const line of wrap(r.description || '', 60, 2)) {
      ry += 36;
      parts.push(
        `<text x="${X}" y="${ry}" font-size="28" fill="#54656f">${escapeXml(line)}</text>`
      );
    }
    y = ry + 30;
    if (i < results.length - 1) {
      parts.push(
        `<rect x="${X}" y="${y - 8}" width="${W - X - PAD}" height="2" fill="#e9edef"/>`
      );
      y += 14;
    }
  });

  if (footer) {
    y += 22;
    parts.push(
      `<text x="${PAD}" y="${y}" font-size="24" fill="#8696a0">${escapeXml(footer)}</text>`
    );
  }
  const H = y + 48;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<style>${embeddedFontCss()}text{font-family:'MysticRoboto','DejaVu Sans','Noto Sans',Arial,sans-serif}</style>` +
    `<rect width="${W}" height="${H}" fill="#ffffff"/>${parts.join('')}</svg>`
  );
}

export async function renderSearchImage(query, results, options = {}) {
  const sharpMod = await import('sharp');
  const sharp = sharpMod.default || sharpMod;
  return sharp(Buffer.from(searchResultsSvg(query, results, options)))
    .jpeg({quality: 88})
    .toBuffer();
}
