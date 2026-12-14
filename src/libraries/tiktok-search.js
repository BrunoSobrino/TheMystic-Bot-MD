// Búsqueda de TikTok directa al provider (snippet scrape-tiktoksearch de
// XZEERH, autor Razeerh: https://xzeerhsnippets.vercel.app/snippet/scrape-tiktoksearch),
// adaptado para TheMystic-Bot-MD: deps en dinámico, sin escribir result.json
// y con tope de páginas por options.maxPages. Devuelve [meta, { data }].
/**
 * Name: tiktok Search
 * Creator: Razeerh
 * Source: https://whatsapp.com/channel/0029VbCN4sQLo4hhDCkOHX1m
 * Base Web/Apps: https://www.tiktok.com/search
 * Type: Scraper/JSON
 * Description: Scraper membuat sesi web asli, mengambil msToken/verifyFp, menandatangani setiap request dengan algoritma X-Dynosaur/X-Gnarly terbaru melalui impersonasi TLS Chrome, melakukan paginasi dengan cursor + search_id, menghapus duplikat berdasarkan ID item, dan mencoba ulang respons kosong akibat risk-control menggunakan sesi baru.
 * Note: Hasil pencarian udah lengkap, tapi kadang jumlah bisa berbeda tiap run, karena ya Tiktok kadang membatasi atau mengubah batch hasil pencarian nya. Btw Error fix sendiri
 **/

import { createHash, randomBytes, randomUUID } from 'node:crypto';

const BROWSER = 'chrome_143';
const OS = 'windows';
const PAGE_SIZE = 48;
const PAGE_SIZE_FALLBACK = 45;
const MAX_PAGES = 20;
const REQUEST_TIMEOUT = 20000;
const PAGE_DELAY_MS = 700;
const EMPTY_RETRY_DELAY_MS = 2500;
const FIRST_PAGE_ATTEMPTS = 3;
const FIRST_PAGE_RETRY_DELAYS = [2500, 5000];

const SEARCH_PAGE = 'https://www.tiktok.com/search';
const SEARCH_API = 'https://www.tiktok.com/api/search/general/full/';
const MSSDK_URL = 'https://mssdk-sg.tiktok.com/web/common?ms_appid=1988';

const HTTP_STATUS = {
  200: 'OK',
  400: 'Bad Request',
  403: 'Forbidden',
  404: 'Not Found',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

const CLIENT_AB_VERSIONS =
  '70508271,72437276,73720540,75360573,75657507,75843653,75878361,76074824,76122410,76179551,76403724,76499369,76626930,76651230,76669176,76713103,76740102,76792575,76805936,76813520,76815102,76826749,76839930,76840792,76887350,76889673,76907405,76933422,76945954,76950455,77005875,77011497,77014490,77056281,77064650,77071444,77093404,77120364,77141446,77150562,77155134,70138197,70156809,70405643,71057832,71200802,71381811,71803300,72360691,72408100,72854054,72892778,73171280,73208420,73989921,74276218,74844724,75330961';

const WEB_SEARCH_CODE =
  '{"tiktok":{"client_params_x":{"search_engine":{"ies_mt_user_live_video_card_use_libra":1,"mt_search_general_user_live_card":1}},"search_server":{}}}';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* -------------------------------------------------------------------------- */
/* Pure JS port of the current TikTok web signer (X-Dynosaur + X-Gnarly)      */
/* -------------------------------------------------------------------------- */

const GNARLY_ALPHABET = 'u09tbS3UvgDEe6r-ZVMXzLpsAohTn7mdINQlW412GqBjfYiyk8JORCF5/xKHwacP=';
const SIGMA = [1196819126, 600974999, 3863347763, 1451689750];
const CURRENT_FIELD_ORDER = [10, 15, 3, 5, 7, 8, 16, 9, 0, 4, 11, 13, 6, 14, 12, 2, 1];

const u32 = (value) => value >>> 0;
const rotl = (value, count) => ((value << count) | (value >>> (32 - count))) >>> 0;

function quarter(state, a, b, c, d) {
  state[a] = (state[a] + state[b]) >>> 0;
  state[d] = rotl(state[d] ^ state[a], 16);
  state[c] = (state[c] + state[d]) >>> 0;
  state[b] = rotl(state[b] ^ state[c], 12);
  state[a] = (state[a] + state[b]) >>> 0;
  state[d] = rotl(state[d] ^ state[a], 8);
  state[c] = (state[c] + state[d]) >>> 0;
  state[b] = rotl(state[b] ^ state[c], 7);
}

function gnarlyBlock(initial, rounds) {
  const state = initial.slice();
  let count = 0;
  while (count < rounds) {
    quarter(state, 0, 4, 8, 12);
    quarter(state, 1, 5, 9, 13);
    quarter(state, 2, 6, 10, 14);
    quarter(state, 3, 7, 11, 15);
    count++;
    if (count >= rounds) break;
    quarter(state, 0, 5, 10, 15);
    quarter(state, 1, 6, 11, 12);
    quarter(state, 2, 7, 12, 13);
    quarter(state, 3, 4, 13, 14);
    count++;
  }
  return state.map((value, index) => (value + initial[index]) >>> 0);
}

function gnarlyXor(data, keyWords, rounds) {
  const state = [...SIGMA, ...keyWords.map(u32)];
  const output = Buffer.from(data);
  for (let offset = 0; offset < output.length; offset += 64) {
    const stream = gnarlyBlock(state, rounds);
    const limit = Math.min(64, output.length - offset);
    for (let index = 0; index < limit; index++) {
      output[offset + index] ^= (stream[(index / 4) | 0] >>> (8 * (index % 4))) & 0xff;
    }
    state[12] = (state[12] + 1) >>> 0;
  }
  return output;
}

function customB64(data, alphabet) {
  let output = '';
  for (let offset = 0; offset < data.length; offset += 3) {
    const a = data[offset];
    const b = offset + 1 < data.length ? data[offset + 1] : 0;
    const c = offset + 2 < data.length ? data[offset + 2] : 0;
    output += alphabet[a >> 2];
    output += alphabet[((a & 3) << 4) | (b >> 4)];
    output += offset + 1 < data.length ? alphabet[((b & 15) << 2) | (c >> 6)] : alphabet[64];
    output += offset + 2 < data.length ? alphabet[c & 63] : alphabet[64];
  }
  return output;
}

const md5hex = (value) => createHash('md5').update(value).digest('hex');

function hashUrlState(value) {
  let state = 2166136260;
  for (const byte of Buffer.from(value, 'utf8')) {
    const mixed = Math.imul((state ^ byte) >>> 0, 16777619) >>> 0;
    state = (mixed + Math.imul(mixed, 32)) >>> 0;
  }
  return state;
}

function encodeEnvBytes(value, variant) {
  const text = String(value);
  let xorBase;
  let addBase;
  let preXor;
  let rotate;
  let postAdd;
  if (variant === 'a') {
    [xorBase, addBase, preXor, rotate, postAdd] = [103, 1, null, 2, 1];
  } else {
    [xorBase, addBase, preXor, rotate, postAdd] = [102, 0, 165, 1, 0];
  }
  const length = text.length;
  const size = Math.max(length + 2, 6);
  const output = Buffer.alloc(size);
  for (let index = 0; index < length; index++) {
    let value = (text.codePointAt(index) ^ (xorBase + index)) >>> 0;
    value = (value + addBase + (170 & index)) % 256;
    if (preXor !== null) value ^= preXor;
    value = ((value << rotate) | (value >>> (8 - rotate))) & 0xff;
    value = ((value ^ 187) + postAdd) & 0xff;
    output[index] = value;
  }
  for (let index = length; index < size - 2; index++) output[index] = (221 + index) & 0xff;
  output[size - 2] = 0;
  output[size - 1] = length & 0xff;
  return output;
}

const rawU32 = (value) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32BE(value >>> 0);
  return buffer;
};

function dynosaurPayload({
  timestamp,
  randB,
  query,
  userAgent,
  envcode,
  ubcode,
  canvas,
  page,
  payloadVersion,
  sdkVersion,
  imageRatio,
  textRatio,
  field8 = '0',
  field18 = '0',
  field19 = '0',
}) {
  const mix =
    (((((timestamp >>> 16) & 0xffff) ^ ((randB >>> 16) & 0xffff)) ^
      ((timestamp & 0xffff) ^ (randB & 0xffff))) |
      (envcode << 16)) >>>
    0;
  const fields = [
    encodeEnvBytes('0', 'a'),
    encodeEnvBytes('1', 'b'),
    encodeEnvBytes('1', 'b'),
    encodeEnvBytes('0', 'a'),
    encodeEnvBytes(String(mix), 'a'),
    encodeEnvBytes(String(imageRatio), 'a'),
    encodeEnvBytes(String(envcode), 'a'),
    encodeEnvBytes(String(timestamp), 'a'),
    encodeEnvBytes(String(field8), 'a'),
    encodeEnvBytes('0', 'a'),
    encodeEnvBytes(String(payloadVersion), 'a'),
    rawU32(hashUrlState('')),
    encodeEnvBytes(String(canvas), 'a'),
    encodeEnvBytes('0', 'a'),
    rawU32(hashUrlState(query)),
    encodeEnvBytes(String(textRatio), 'a'),
    rawU32(hashUrlState(userAgent)),
    encodeEnvBytes(String(sdkVersion), 'a'),
    encodeEnvBytes(String(field18), 'a'),
    encodeEnvBytes(String(field19), 'a'),
    encodeEnvBytes(String(randB), 'a'),
    encodeEnvBytes(page, 'a'),
    encodeEnvBytes(String(ubcode), 'a'),
    encodeEnvBytes('0', 'a'),
    rawU32(hashUrlState('')),
  ];
  if (fields.length !== 25) throw new Error('Invalid X-Dynosaur field count');
  let checksum = 0;
  for (const field of fields) checksum ^= field[1];
  fields[0] = encodeEnvBytes(String(checksum), 'b');
  const parts = [];
  fields.forEach((field, index) => {
    parts.push(Buffer.from([0x20 + index, 0, field.length]), field);
  });
  return Buffer.concat(parts);
}

function intBytesCurrent(value) {
  const width = value <= 0xffff ? 2 : 4;
  const buffer = Buffer.alloc(width);
  if (width === 2) buffer.writeUInt16BE(value);
  else buffer.writeUInt32BE(value >>> 0);
  return buffer;
}

function currentPayload(fields) {
  const values = { ...fields };
  let xorHeader = 0;
  for (const [key, value] of Object.entries(values)) {
    if (Number(key) !== 0 && typeof value === 'number') xorHeader = (xorHeader ^ value) >>> 0;
  }
  values[0] = xorHeader;
  const order = CURRENT_FIELD_ORDER.filter((key) => key in values);
  if (order.length !== Object.keys(values).length) throw new Error('Unknown X-Gnarly fields');
  const parts = [Buffer.from([order.length])];
  for (const key of order) {
    const value = values[key];
    const encoded =
      typeof value === 'number' ? intBytesCurrent(value) : Buffer.from(String(value), 'utf8');
    parts.push(Buffer.from([key & 0xff, (encoded.length >> 8) & 0xff, encoded.length & 0xff]), encoded);
  }
  return Buffer.concat(parts);
}

function newKey() {
  const words = [];
  for (let index = 0; index < 12; index++) words.push(randomBytes(4).readUInt32BE(0));
  return words;
}

function wrapEncode(plaintext, keyWords) {
  const words = (keyWords || newKey()).map(u32);
  const rounds = ((words.reduce((sum, word) => sum + (word & 15), 0)) & 15) + 5;
  const encrypted = gnarlyXor(plaintext, words, rounds);
  const keyBytes = Buffer.concat(
    words.map((word) => {
      const buffer = Buffer.alloc(4);
      buffer.writeUInt32LE(word);
      return buffer;
    }),
  );
  let insertion = 0;
  for (const value of keyBytes) insertion = (insertion + value) % (encrypted.length + 1);
  for (const value of encrypted) insertion = (insertion + value) % (encrypted.length + 1);
  const raw = Buffer.concat([
    Buffer.from([75]),
    encrypted.subarray(0, insertion),
    keyBytes,
    encrypted.subarray(insertion),
  ]);
  return customB64(raw, GNARLY_ALPHABET);
}

function encodeGnarlyCurrent(queryString, body, userAgent) {
  const nowMs = Date.now();
  const envcode = 65;
  const randomLow16 = randomBytes(2).readUInt16BE(0);
  const randomA = randomBytes(4).readUInt32BE(0);
  const randomB = randomBytes(4).readUInt32BE(0);
  return wrapEncode(
    currentPayload({
      1: envcode,
      2: 14,
      3: md5hex(queryString),
      4: md5hex(body ?? ''),
      5: md5hex(userAgent),
      6: Math.floor(nowMs / 1000),
      7: 2894886431,
      8: (nowMs % 0x80000000) >>> 0,
      9: '5.3.2',
      10: '1.0.0.417',
      11: 1,
      12: 2,
      13: 3,
      14: ((envcode << 16) | randomLow16) >>> 0,
      15: randomA,
      16: randomB,
    }),
  );
}

function encodeDynosaurCurrent(queryString, userAgent, page) {
  const nowMs = Date.now();
  const randB = 100000000 + (hashUrlState(queryString) % 900000000);
  const field8 = String(
    1000000000 +
      (createHash('sha256')
        .update(queryString + '|' + userAgent)
        .digest()
        .readUInt32BE(0) %
        3000000000),
  );
  const plaintext = dynosaurPayload({
    timestamp: Math.floor(nowMs / 1000),
    randB,
    query: queryString,
    userAgent,
    envcode: 65,
    ubcode: 14,
    canvas: 2894886431,
    page,
    payloadVersion: '5.3.2',
    sdkVersion: '1.0.0.417',
    imageRatio: 1,
    textRatio: 2,
    field8,
    field18: '1.0.0.2870',
    field19: md5hex(userAgent + '|' + page),
  });
  return wrapEncode(plaintext);
}

/* -------------------------------------------------------------------------- */
/* TikTok web session and search API                                          */
/* -------------------------------------------------------------------------- */

function buildQuery({ app, uaVersion, keyword, lang, count, cursor, searchId, verifyFp }) {
  const pairs = [];
  const add = (key, value) => pairs.push([key, String(value)]);

  add('WebIdLastTime', Math.floor(Date.now() / 1000));
  add('aid', '1988');
  add('app_language', lang);
  add('app_name', 'tiktok_web');
  add('browser_language', 'en-US');
  add('browser_name', 'Mozilla');
  add('browser_online', 'true');
  add('browser_platform', 'Win32');
  add('browser_version', uaVersion);
  add('channel', 'tiktok_web');
  add('client_ab_versions', CLIENT_AB_VERSIONS);
  add('cookie_enabled', 'true');
  add('count', count);
  add('cursor', cursor);
  add('data_collection_enabled', 'false');
  add('device_id', app.wid || '');
  add('device_platform', 'web_pc');
  add('device_type', 'web_h264');
  add('focus_state', 'true');
  add('from_page', 'search');
  add('history_len', '1');
  add('is_fullscreen', 'false');
  add('is_non_personalized_search', '0');
  add('is_page_visible', 'true');
  add('keyword', keyword);
  add('odinId', app.odinId || '');
  add('os', 'windows');
  add('offset', cursor);
  add('priority_region', '');
  add('referer', '');
  add('region', app.region || 'ID');
  add('root_referer', '');
  add('screen_height', '768');
  add('screen_width', '1024');
  add('tz_name', 'Asia/Jakarta');
  add('user_is_login', 'false');
  if (searchId) add('search_id', searchId);
  add('verifyFp', verifyFp);
  add('web_search_code', WEB_SEARCH_CODE);
  add('webcast_language', lang);

  return pairs
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

function signQuery(baseQuery, userAgent, msToken) {
  const dynosaur = encodeDynosaurCurrent(baseQuery, userAgent, 'www.tiktok.com/search');
  const signed = `${baseQuery}&X-Dynosaur=${dynosaur}&msToken=${msToken}`;
  const gnarly = encodeGnarlyCurrent(signed, '', userAgent);
  return `${signed}&X-Bogus=1&X-Gnarly=${gnarly}`;
}

async function requestMsToken(session, userAgent) {
  const cookie = session
    .getAllCookies()
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
  const uuid = randomUUID();

  const request = async () => {
    const response = await wreqFetch(MSSDK_URL, {
      method: 'POST',
      browser: BROWSER,
      os: OS,
      timeout: REQUEST_TIMEOUT,
      headers: {
        'Content-Type': 'application/json',
        Referer: 'https://www.tiktok.com/',
        Cookie: cookie,
      },
      body: JSON.stringify({
        magic: 538969122,
        version: 1,
        dataType: 8,
        strData: getStrData(userAgent, uuid),
        tspFromClient: Date.now(),
        ulr: 0,
      }),
    });
    if (!response.ok) return '';
    const token = response.headers
      .getSetCookie()
      .find((line) => line.startsWith('msToken='));
    return token ? token.split(';')[0].slice('msToken='.length) : '';
  };

  return (await request()) || (await request());
}

async function createTikTokClient({ keyword, lang }) {
  const session = await createSession({
    browser: BROWSER,
    os: OS,
    timeout: REQUEST_TIMEOUT,
  });

  try {
    const emulation = getEmulationHeaders(BROWSER, OS);
    const userAgent = emulation.get('user-agent');
    const homeUrl = `${SEARCH_PAGE}?q=${encodeURIComponent(keyword)}&lang=${lang}`;

    const homeResponse = await session.fetch(homeUrl, {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        Referer: 'https://www.tiktok.com/',
      },
    });
    if (!homeResponse.ok) {
      const error = new Error(`TikTok search page returned HTTP ${homeResponse.status}`);
      error.status = homeResponse.status;
      throw error;
    }

    const html = await homeResponse.text();
    const match = html.match(
      /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/,
    );
    if (!match) throw new Error('TikTok search page did not include app context');
    let app = {};
    try {
      app = JSON.parse(match[1]).__DEFAULT_SCOPE__?.['webapp.app-context'] || {};
    } catch {
      throw new Error('Could not parse TikTok app context');
    }
    if (!app.wid) throw new Error('TikTok search page did not expose a web id');

    const msToken = await requestMsToken(session, userAgent);
    if (!msToken) throw new Error('Could not obtain an msToken from TikTok');

    const verifyFp = getVerifyFp();
    session.setCookies(
      [
        { name: 'msToken', value: msToken, url: 'https://www.tiktok.com/' },
        { name: 's_v_web_id', value: verifyFp, url: 'https://www.tiktok.com/' },
      ],
      'https://www.tiktok.com/',
    );

    const uaVersion = userAgent.split('Mozilla/')[1];
    const apiHeaders = {
      Accept: '*/*',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: homeUrl,
      Origin: 'https://www.tiktok.com',
      'x-secsdk-csrf-token': app.csrfToken || '',
      priority: 'u=1, i',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
    };

    const fetchPage = async ({ cursor = 0, count = PAGE_SIZE, searchId = '' } = {}) => {
      const baseQuery = buildQuery({
        app,
        uaVersion,
        keyword,
        lang,
        count,
        cursor,
        searchId,
        verifyFp,
      });
      const url = `${SEARCH_API}?${signQuery(baseQuery, userAgent, msToken)}`;
      const response = await session.fetch(url, {
        headers: apiHeaders,
        timeout: REQUEST_TIMEOUT,
      });
      const text = await response.text();
      if (!response.ok) {
        const error = new Error(`TikTok search API returned HTTP ${response.status}`);
        error.status = response.status;
        throw error;
      }
      if (!text) return null;

      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error('TikTok search API returned invalid JSON');
      }
      if (json.status_code !== 0) {
        throw new Error(`TikTok search API status ${json.status_code}: ${json.status_msg || 'unknown error'}`);
      }

      const data = Array.isArray(json.data)
        ? json.data
        : Array.isArray(json.item_list)
          ? json.item_list.map((item) => ({ item }))
          : [];

      return {
        data,
        cursor: Number(json.cursor) || 0,
        hasMore: Boolean(json.has_more),
        imprId: json.log_pb?.impr_id || '',
      };
    };

    return {
      fetchPage,
      close: () => session.close(),
    };
  } catch (error) {
    await session.close().catch(() => {});
    throw error;
  }
}

/* -------------------------------------------------------------------------- */
/* Result mapping and public API                                              */
/* -------------------------------------------------------------------------- */

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function mapItem(item) {
  const author = item.author || {};
  const stats = item.stats || {};
  const video = item.video || {};
  const id = String(item.id || video.id || '');
  const username = author.uniqueId || '';

  return {
    id,
    url: username
      ? `https://www.tiktok.com/@${username}/video/${id}`
      : `https://www.tiktok.com/video/${id}`,
    description: item.desc || '',
    createdAt: item.createTime ? new Date(item.createTime * 1000).toISOString() : null,
    author: {
      id: author.id || '',
      username,
      nickname: author.nickname || '',
    },
    stats: {
      playCount: toNumber(stats.playCount),
      likeCount: toNumber(stats.diggCount),
      commentCount: toNumber(stats.commentCount),
      shareCount: toNumber(stats.shareCount),
      collectCount: toNumber(stats.collectCount),
    },
    video: {
      duration: toNumber(video.duration),
      cover: video.cover || video.originCover || '',
      play: video.playAddr || video.downloadAddr || '',
    },
  };
}

function failure(status, message, page = 1) {
  const response = HTTP_STATUS[status] || 'Unknown';
  return [
    {
      status,
      response,
      error: `ERROR ${status} ${response}: ${message}`,
      page,
    },
    {
      data: [],
    },
  ];
}

// Dependencias cargadas en dinámico: si el panel/Termux aún no hizo
// npm install, el comando cae al respaldo en vez de tumbar el plugin.
let getStrData, getVerifyFp, createSession, wreqFetch, getEmulationHeaders;
async function loadDeps() {
  if (createSession) return;
  try {
    const abogus = await import('abogus');
    const wreq = await import('wreq-js');
    ({ getStrData, getVerifyFp } = abogus);
    ({ createSession, fetch: wreqFetch, getEmulationHeaders } = wreq);
  } catch (error) {
    throw new Error(`Dependencias de búsqueda TikTok no instaladas (wreq-js/abogus): ${error.message}`);
  }
}

export async function tiktokSearch(query, options = {}) {
  await loadDeps();
  const keyword = String(query || '').trim();
  const lang = options.lang || 'en';
  if (!keyword) return failure(400, 'A search query is required');

  let client = null;
  let pagesFetched = 0;

  try {
    let firstPage = null;
    let pageSize = PAGE_SIZE;

    for (const size of [PAGE_SIZE, PAGE_SIZE_FALLBACK]) {
      for (let attempt = 0; attempt < FIRST_PAGE_ATTEMPTS; attempt++) {
        if (attempt > 0) await delay(FIRST_PAGE_RETRY_DELAYS[attempt - 1] ?? 5000);
        client = await createTikTokClient({ keyword, lang });
        const response = await client.fetchPage({ cursor: 0, count: size });
        if (response) {
          firstPage = response;
          pageSize = size;
          break;
        }
        await client.close().catch(() => {});
        client = null;
      }
      if (firstPage) break;
    }

    if (!firstPage || !client) {
      throw new Error('TikTok returned an empty search response (risk control)');
    }

    const results = [];
    const seen = new Set();
    let response = firstPage;
    let cursor = 0;
    let searchId = '';

    while (response) {
      pagesFetched++;
      for (const entry of response.data) {
        const item = entry?.item;
        const id = String(item?.id || item?.video?.id || '');
        if (!id || seen.has(id)) continue;
        seen.add(id);
        results.push(mapItem(item));
      }

      if (!response.hasMore || pagesFetched >= (options.maxPages || MAX_PAGES)) break;

      cursor = response.cursor || cursor + pageSize;
      searchId = response.imprId || searchId;
      await delay(PAGE_DELAY_MS);

      let next = await client.fetchPage({ cursor, count: pageSize, searchId });
      if (!next) {
        await delay(EMPTY_RETRY_DELAY_MS);
        next = await client.fetchPage({ cursor, count: pageSize, searchId });
      }
      if (!next) break;
      response = next;
    }

    return [
      {
        status: 200,
        response: 'OK',
        page: pagesFetched,
      },
      {
        data: results,
      },
    ];
  } catch (error) {
    const status = Number(error?.status) || 500;
    return failure(status, error?.message || 'An unexpected error occurred', pagesFetched || 1);
  } finally {
    if (client) await client.close().catch(() => {});
  }
}
