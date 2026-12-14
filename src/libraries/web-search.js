/**
 * web-search.js — Búsqueda web scrapeando buscadores, sin API key.
 *
 * Google devuelve captcha ("unusual traffic") desde la IP del panel, así
 * que .google ya no lo scrapea. Cadena verificada en vivo 2026-12-14
 * desde IP datacenter con "gato": Bing primero (10 resultados, pasa
 * con axios/node-fetch), DuckDuckGo html y lite de respaldo (10 con
 * fetch nativo; a axios/node-fetch les responde 202 anti-bot, puede
 * variar según la IP). Brave dio 429, Mojeek/Yandex/Ecosia captcha,
 * Startpage Anubis y Qwant solo esqueletos JS: fuera.
 */
import axios from 'axios';
import * as cheerio from 'cheerio';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8',
  Accept: 'text/html',
};
const TIMEOUT = 8000;
const MAX = 8;

const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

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
  $('li.b_algo').each(function () {
    const a = $(this).find('h2 a').first();
    const title = clean(a.text());
    const url = bingUrl(a.attr('href') || '');
    const description = clean(
      $(this).find('.b_caption p').first().text() || $(this).find('p').first().text()
    );
    if (title && url.startsWith('http')) out.push({title, url, description});
  });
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
    name: 'bing',
    url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&cc=MX&mkt=es-MX`,
    parse: parseBing,
  },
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
];

export async function webSearch(query) {
  for (const engine of ENGINES) {
    try {
      const {data} = await axios.get(engine.url(query), {
        headers: HEADERS,
        timeout: TIMEOUT,
        responseType: 'text',
      });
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
