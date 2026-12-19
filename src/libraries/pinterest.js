// Motor Pinterest anon sin dependencias, adaptado del gist de ayashiiiyo
// (search imagen/video/GIF, download, stalk, visual search desde pin).
// Lens upload/search-by-URL requiere login: no se incluye.

const WWW = 'https://www.pinterest.com';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const HEADERS = {
  'user-agent': UA,
  accept: 'application/json, text/javascript, */*; q=0.01',
  'accept-language': 'en-US,en;q=0.9',
  'x-requested-with': 'XMLHttpRequest',
  'x-pinterest-appstate': 'active'
};


const resource = async (name, options, sourceUrl, handler) => {
  const data = encodeURIComponent(JSON.stringify({ options, context: {} }));
  const url = `${WWW}/resource/${name}/get/?source_url=${encodeURIComponent(sourceUrl)}&data=${data}`;
  const res = await fetch(url, {
    headers: {
      ...HEADERS,
      referer: WWW + sourceUrl,
      'x-pinterest-source-url': sourceUrl,
      'x-pinterest-pws-handler': handler
    },
    signal: AbortSignal.timeout(20000)
  });
  const body = await res.json().catch(() => null);
  const rr = body?.resource_response;
  if (!res.ok || !rr || rr.error) throw new Error(rr?.error?.message || `Pinterest HTTP ${res.status}`);
  return rr;
};


const bestVideo = videoList => {
  const variants = Object.entries(videoList || {}).map(([key, v]) => ({ key, ...v }));
  const mp4 = variants.filter(v => v.url?.endsWith('.mp4')).sort((a, b) => (b.width * b.height) - (a.width * a.height));
  const chosen = mp4[0] || variants.find(v => v.url?.endsWith('.m3u8')) || variants[0] || null;
  return chosen && {
    type: chosen.url.endsWith('.mp4') ? 'video' : 'hls',
    url: chosen.url,
    width: chosen.width || null,
    height: chosen.height || null,
    duration: chosen.duration || null,
    thumbnail: chosen.thumbnail || null,
    captions: chosen.captions_urls || null
  };
};


const mediaOf = pin => {
  const media = [];
  if (pin.carousel_data?.carousel_slots?.length) {
    for (const slot of pin.carousel_data.carousel_slots) {
      if (slot.videos?.video_list) media.push(bestVideo(slot.videos.video_list));
      else if (slot.images?.['736x']) media.push({
        type: 'image',
        url: slot.images['736x'].url.replace('/736x/', '/originals/'),
        fallback: slot.images['736x'].url,
        width: slot.images['736x'].width,
        height: slot.images['736x'].height
      });
    }
    return media.filter(Boolean);
  }
  if (pin.story_pin_data?.pages?.length) {
    for (const page of pin.story_pin_data.pages) {
      for (const block of page.blocks || []) {
        if (block.block_type === 3 && block.video?.video_list) media.push(bestVideo(block.video.video_list));
        if (block.block_type === 2 && block.image?.images) {
          const imgs = block.image.images;
          media.push({
            type: 'image',
            url: imgs['736x']?.url || imgs.originals?.url,
            original: imgs.originals?.url || null,
            width: imgs['736x']?.width || null,
            height: imgs['736x']?.height || null
          });
        }
      }
    }
    if (media.length) return media.filter(Boolean);
  }
  if (pin.videos?.video_list) media.push(bestVideo(pin.videos.video_list));
  if (pin.images?.orig) media.push({
    type: pin.embed?.type === 'gif' || pin.images.orig.url.endsWith('.gif') ? 'gif' : 'image',
    url: pin.images.orig.url,
    width: pin.images.orig.width || null,
    height: pin.images.orig.height || null
  });
  return media.filter(Boolean);
};


const kindOf = pin => pin.carousel_data ? 'carousel'
  : pin.story_pin_data ? 'story'
  : pin.videos ? 'video'
  : pin.embed?.type === 'gif' || pin.images?.orig?.url?.endsWith('.gif') ? 'gif'
  : 'image';


export const cleanPin = pin => ({
  id: pin.id,
  kind: kindOf(pin),
  title: pin.title || pin.grid_title || null,
  description: pin.description || null,
  link: pin.link || null,
  domain: pin.domain || null,
  createdAt: pin.created_at || null,
  saves: pin.aggregated_pin_data?.aggregated_stats?.saves ?? pin.repin_count ?? null,
  comments: pin.comment_count ?? null,
  pinner: pin.pinner ? { username: pin.pinner.username, fullName: pin.pinner.full_name || null } : null,
  board: pin.board ? { id: pin.board.id, name: pin.board.name, url: pin.board.url } : null,
  cover: pin.images?.orig?.url || pin.images?.['736x']?.url || null,
  media: mediaOf(pin),
  url: /^\d+$/.test(String(pin.id)) ? `${WWW}/pin/${pin.id}/` : null
});


const search = async (query, scope, { limit = 25, bookmark = null } = {}) => {
  const options = { query, scope, page_size: Math.min(limit, 25) };
  if (bookmark) options.bookmarks = [bookmark];
  const src = `/search/${scope}/?q=${encodeURIComponent(query)}`;
  const rr = await resource('BaseSearchResource', options, src, 'www/search/[scope].js');
  const results = (rr.data?.results || []).filter(p => p.type === 'pin' && (p.images || p.videos));
  return { query, scope, bookmark: rr.bookmark || null, results: results.slice(0, limit).map(cleanPin) };
};


export const searchPins = (query, opts) => search(query, 'pins', opts);


export const searchVideos = (query, opts) => search(query, 'videos', opts);


export const searchGifs = async (query, { limit = 10 } = {}) => {
  const found = [];
  let bookmark = null;
  for (let page = 0; page < 4 && found.length < limit; page++) {
    const res = await search(`${query} gif`, 'pins', { limit: 25, bookmark });
    found.push(...res.results.filter(p => p.kind === 'gif'));
    bookmark = res.bookmark;
    if (!bookmark || bookmark === '-end-') break;
  }
  return { query, results: found.slice(0, limit) };
};


export const pinIdOf = async input => {
  const text = String(input);
  const match = text.match(/\/pin\/(?:[^/]*--)?(\d{6,})/) || text.match(/^(\d{6,})$/);
  if (match) return match[1];
  if (/pin\.it\//.test(text)) {
    const res = await fetch(text.startsWith('http') ? text : `https://${text}`, {
      headers: { 'user-agent': UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(20000)
    });
    const final = res.url.match(/\/pin\/(?:[^/]*--)?(\d{6,})/);
    if (final) return final[1];
  }
  throw new Error('Pin id tidak ditemukan dari input itu');
};


export const getPin = async input => {
  const id = await pinIdOf(input);
  const rr = await resource('PinResource', {
    id,
    field_set_key: 'unauth_react_main_pin',
    add_connection_type: false,
    exclude_collection_pin: true,
    fetch_pin_join_by_default: true
  }, `/pin/${id}/`, 'www/pin/[id].js');
  return cleanPin(rr.data);
};


export const downloadPin = getPin;


export const stalkAccount = async username => {
  const name = String(username).replace(/^@/, '').replace(/\/$/, '');
  const src = `/${name}/`;
  const [user, boards, pins] = await Promise.all([
    resource('UserResource', { username: name, field_set_key: 'profile' }, src, 'www/[username].js'),
    resource('BoardsFeedResource', { username: name, page_size: 25 }, src, 'www/[username]/_boards.js'),
    resource('UserPinsResource', {
      username: name,
      field_set_key: 'grid_item',
      is_own_profile_pins: false,
      page_size: 25,
      gated: false
    }, src, 'www/[username].js')
  ]);
  const u = user.data;
  return {
    id: u.id || null,
    username: u.username,
    fullName: u.full_name || null,
    about: u.about || null,
    avatar: u.image_xlarge_url || u.image_medium_url || null,
    website: u.website_url || null,
    followers: u.follower_count ?? null,
    following: u.following_count ?? null,
    pinCount: u.pin_count ?? null,
    boardCount: u.board_count ?? null,
    profileViews: u.profile_views ?? null,
    createdAt: u.created_at || null,
    isPrivate: u.is_private_profile ?? null,
    boards: (boards.data || []).filter(b => b.type === 'board').map(b => ({
      id: b.id,
      name: b.name,
      url: b.url,
      pinCount: b.pin_count ?? null,
      followers: b.follower_count ?? null,
      description: b.description || null
    })),
    pins: (pins.data || []).filter(p => p.type === 'pin').map(cleanPin),
    followersList: null,
    followingList: null,
    note: 'Daftar followers/following butuh login di web; counts di atas live anon.'
  };
};


export const boardPins = async (boardId, boardUrl, { limit = 25, bookmark = null } = {}) => {
  const options = {
    board_id: String(boardId),
    board_url: boardUrl,
    field_set_key: 'react_grid_pin',
    filter_section_pins: false,
    sort: 'default',
    layout: 'default',
    page_size: Math.min(limit, 25),
    gated: false
  };
  if (bookmark) options.bookmarks = [bookmark];
  const rr = await resource('BoardFeedResource', options, boardUrl, 'www/[username]/[slug].js');
  return {
    bookmark: rr.bookmark || rr.options?.bookmarks?.[0] || null,
    results: (rr.data || []).filter(p => p.type === 'pin').map(cleanPin)
  };
};


export const visualSearch = async (input, crop = { x: 0, y: 0, w: 1, h: 1 }) => {
  const id = await pinIdOf(input);
  const rr = await resource('ApiResource', {
    url: `/v3/visual_search/flashlight/pin/${id}/`,
    data: { query_pin: id, ...crop, request_source: 9 }
  }, `/pin/${id}/visual-search/`, 'www/pin/[id]/visual-search.js');
  return {
    pinId: id,
    bookmark: rr.bookmark || null,
    results: (rr.data || []).map(p => ({
      id: p.id,
      title: p.title || null,
      description: p.description || null,
      saves: p.repin_count ?? null,
      image: p.image_large_url || p.image_medium_url || null,
      link: p.link || null
    }))
  };
};




export default {
  searchPins,
  searchVideos,
  searchGifs,
  getPin,
  downloadPin,
  pinIdOf,
  stalkAccount,
  boardPins,
  visualSearch,
  cleanPin
};
