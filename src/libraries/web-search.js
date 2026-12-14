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
 *   4. Bing HTML cc=MX: 10 con li.b_algo (en el panel salió vacío).
 *   5. cn.bing.com HTML: 10 con li.b_algo.
 *   6. Bing RSS cc=US: 10 items, último respaldo.
 * Brave 429, Ecosia 403, Startpage Anubis, Qwant API 403, Yahoo/AOL/
 * Lycos/Excite sin resultados: fuera.
 */
import https from 'node:https';
import * as cheerio from 'cheerio';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9',
};
const TIMEOUT = 8000;
const MAX = 8;

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

function get(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {headers: HEADERS, timeout: TIMEOUT}, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        resolve(get(new URL(res.headers.location, url).href, redirects - 1));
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

const ENGINES = [
  {
    name: 'duckduckgo',
    url: (q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=es-es`,
    parse: parseDdgHtml,
  },
  {
    name: 'duckduckgo-lite',
    url: (q) => `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}&kl=es-es`,
    parse: parseDdgLite,
  },
  {
    name: 'bing-rss',
    url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss&cc=MX&mkt=es-MX`,
    parse: parseBingRss,
  },
  {
    name: 'bing',
    url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&cc=MX&mkt=es-MX`,
    parse: parseBing,
  },
  {
    name: 'bing-cn',
    url: (q) => `https://cn.bing.com/search?q=${encodeURIComponent(q)}&ensearch=1`,
    parse: parseBing,
  },
  {
    name: 'bing-rss-us',
    url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&format=rss&cc=US&mkt=en-US`,
    parse: parseBingRss,
  },
];

function getBuffer(url, redirects = 3) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {headers: HEADERS, timeout: 20000}, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        resolve(getBuffer(new URL(res.headers.location, url).href, redirects - 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
  });
}

/**
 * Captura de la página de resultados vía thum.io, como la ss que
 * .google mandaba antes con Google. DuckDuckGo sale captcha en
 * thum.io; Bing sí muestra resultados, pero www.bing.com y
 * cn.bing.com se alternan la variante "sin resultados" según la
 * consulta/IP: verificado en vivo 2026-12-14, la captura con
 * resultados pesa 110-140 KB y la vacía 14-28 KB. Se piden ambas
 * en paralelo y se usa la válida más grande (>= 60 KB, PNG);
 * si ninguna pasa, null y el comando responde solo texto.
 */
export async function searchScreenshot(query) {
  const q = encodeURIComponent(query);
  // Cada render es moneda al aire por host (con/sin resultados) y
  // thum.io cachea por URL: hasta 2 rondas del par en paralelo,
  // la segunda con variantes de región para render nuevo.
  const rounds = [
    [
      `https://www.bing.com/search?q=${q}&cc=MX&mkt=es-MX`,
      `https://cn.bing.com/search?q=${q}&ensearch=1`,
    ],
    [
      `https://www.bing.com/search?q=${q}&setlang=es&cc=ES`,
      `https://cn.bing.com/search?q=${q}&ensearch=1&cc=MX`,
    ],
  ];
  for (const targets of rounds) {
    const shots = await Promise.allSettled(
      targets.map((t) => getBuffer(`https://image.thum.io/get/width/1200/crop/900/noanimate/${t}`))
    );
    const valid = shots
      .filter((s) => s.status === 'fulfilled')
      .map((s) => s.value)
      .filter(
        (b) =>
          b.length >= 60000 &&
          b[0] === 0x89 &&
          b[1] === 0x50 &&
          b[2] === 0x4e &&
          b[3] === 0x47
      )
      .sort((a, b) => b.length - a.length);
    if (valid.length) return valid[0];
  }
  return null;
}

export async function webSearch(query) {
  for (const engine of ENGINES) {
    try {
      const data = await get(engine.url(query));
      const seen = new Set();
      const results = engine
        .parse(data)
        .filter((r) => !seen.has(r.url) && seen.add(r.url))
        .slice(0, MAX);
      if (results.length) return {engine: engine.name, results};
    } catch {
      // Siguiente motor de la cadena.
    }
  }
  return {engine: null, results: []};
}
