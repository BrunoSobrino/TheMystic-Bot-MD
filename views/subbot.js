// Panel del sub-usuario — solo su propio sub-bot (vanilla JS + socket.io).
// Página en español (v1). No muestra nunca datos del bot principal ni
// de otros sub-bots: el servidor solo le manda su sub-bot.
const $ = (id) => document.getElementById(id);
let myNumber = null;

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtUptime(ms) {
  if (ms == null) return '—';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const hms = [h, m, s % 60].map((v) => String(v).padStart(2, '0')).join(':');
  return d ? `${d} d ${hms}` : hms;
}

function toast(text, bad) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

async function api(path, options) {
  const res = await fetch(path, options);
  if (res.redirected && /\/login/.test(res.url)) {
    window.location.href = '/login';
    throw new Error('Sesión expirada');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}

// El servidor manda el uptime (ms) y el cliente lo hace avanzar cada
// segundo sin volver a dibujar. El estado que llega por socket lo reancla.
setInterval(() => {
  const el = $('sb-uptime');
  const base = Number(el.dataset.uptime);
  const at = Number(el.dataset.uptimeAt);
  if (Number.isNaN(base) || Number.isNaN(at)) return;
  el.textContent = fmtUptime(base + (Date.now() - at));
}, 1000);

const STATUS_TEXT = { online: 'En línea', connecting: 'Conectando', offline: 'Sin conexión', error: 'Con error' };
const STATUS_DOT = { online: 'on live', connecting: 'warn', offline: 'off', error: 'off' };

function renderStatus(data) {
  const b = data.subbot;
  if (!b) {
    $('sb-avatar').textContent = '?';
    $('sb-name').textContent = 'Sin sesión';
    $('sb-num').textContent = myNumber ? '+' + myNumber : '';
    $('sb-badge').className = 'badge error';
    $('sb-badge-text').textContent = 'Sin sesión';
    const up = $('sb-uptime');
    up.dataset.uptime = '';
    up.dataset.uptimeAt = '';
    up.textContent = '—';
    $('sb-reason').textContent = 'No hay sesión guardada para tu sub-bot. Vuelve a vincularlo con .serbot.';
    $('sb-reason').hidden = false;
    return;
  }
  $('sb-avatar').textContent = (b.name || '?').trim().charAt(0).toUpperCase();
  $('sb-name').textContent = b.name || '+' + b.number;
  $('sb-num').textContent = '+' + b.number;
  $('sb-badge').className = 'badge ' + (b.status || 'offline');
  $('sb-badge-text').textContent = STATUS_TEXT[b.status] || 'Sin conexión';
  const up = $('sb-uptime');
  up.dataset.uptime = b.uptime == null ? '' : b.uptime;
  up.dataset.uptimeAt = Date.now();
  up.textContent = fmtUptime(b.uptime);
  const dot = $('sb-badge').querySelector('.dot');
  if (dot) dot.className = 'dot ' + (STATUS_DOT[b.status] || 'off');
  if (b.reason) {
    $('sb-reason').textContent = b.reason;
    $('sb-reason').hidden = false;
  } else {
    $('sb-reason').hidden = true;
  }
}

async function refreshStatus() {
  renderStatus(await api('/api/status'));
}

async function loadConfig() {
  if (!myNumber) return;
  $('cfg-name').value = '';
  $('cfg-menutext').value = '';
  $('cfg-image').value = '';
  $('cfg-image-name').textContent = 'Elegir imagen (JPG, PNG o WebP)';
  $('cfg-image-preview').hidden = true;
  $('cfg-image-preview').removeAttribute('src');
  const { config } = await api('/api/subbots/' + encodeURIComponent(myNumber) + '/config');
  $('cfg-name').value = config.name || '';
  $('cfg-menutext').value = config.menuText || '';
  if (config.hasImage) {
    $('cfg-image-preview').src = '/api/subbots/' + encodeURIComponent(myNumber) + '/config/image';
    $('cfg-image-preview').hidden = false;
  }
}

$('cfg-save').addEventListener('click', async () => {
  if (!myNumber) return;
  try {
    await api('/api/subbots/' + encodeURIComponent(myNumber) + '/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: $('cfg-name').value, menuText: $('cfg-menutext').value }),
    });
    // La foto se sube aparte, solo si se eligió una nueva.
    const file = $('cfg-image').files[0];
    if (file) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('read'));
        reader.readAsDataURL(file);
      });
      await api('/api/subbots/' + encodeURIComponent(myNumber) + '/config/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: dataUrl }),
      });
      $('cfg-image').value = '';
      $('cfg-image-name').textContent = 'Elegir imagen (JPG, PNG o WebP)';
    }
    toast('Personalización guardada.');
    loadConfig().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

$('cfg-image').addEventListener('change', () => {
  const f = $('cfg-image').files[0];
  $('cfg-image-name').textContent = f ? f.name : 'Elegir imagen (JPG, PNG o WebP)';
  if (f) {
    const reader = new FileReader();
    reader.onload = () => {
      $('cfg-image-preview').src = reader.result;
      $('cfg-image-preview').hidden = false;
    };
    reader.readAsDataURL(f);
  }
});

$('cfg-remove-image').addEventListener('click', async () => {
  if (!myNumber) return;
  try {
    await api('/api/subbots/' + encodeURIComponent(myNumber) + '/config/image', { method: 'DELETE' });
    toast('Foto quitada.');
    loadConfig().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

$('pw-save').addEventListener('click', async () => {
  const current = $('pw-current').value;
  const next = $('pw-next').value;
  const confirm = $('pw-confirm').value;
  if (!current || !next) return toast('Escribe la clave actual y la nueva.', true);
  if (next.length < 8) return toast('La clave nueva debe tener al menos 8 caracteres.', true);
  if (next !== confirm) return toast('La clave nueva no coincide con la confirmación.', true);
  try {
    await api('/api/subbot/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ current, next }),
    });
    $('pw-current').value = '';
    $('pw-next').value = '';
    $('pw-confirm').value = '';
    toast('Clave cambiada.');
  } catch (err) {
    toast(err.message, true);
  }
});

// ---- Tiempo real ----
// El socket manda solo el estado de este sub-bot (el servidor lo
// recorta por rol). Si el socket cae, el polling cada 10 s mantiene
// la página al día.
const socket = io();
socket.on('status', renderStatus);
socket.on('disconnect', () => { $('net').hidden = false; });
socket.on('connect', () => {
  if (!$('net').hidden) { $('net').hidden = true; refreshStatus().catch(() => {}); }
});
setInterval(() => refreshStatus().catch(() => {}), 10000);

// Inicio: quién soy, mi estado y mi configuración.
(async () => {
  try {
    const me = await api('/api/me');
    if (me.role !== 'subbot') { window.location.href = '/'; return; }
    myNumber = me.number;
    await refreshStatus();
    await loadConfig();
  } catch (err) {
    toast(err.message, true);
  }
})();
