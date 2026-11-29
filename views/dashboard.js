// Panel del bot — lógica de la página (vanilla JS + socket.io).
const $ = (id) => document.getElementById(id);
const SECTIONS = ['resumen', 'principal', 'subbots', 'avisos', 'actividad', 'ajustes'];
const STATUS_TEXT = { online: 'En línea', connecting: 'Conectando', offline: 'Sin conexión', error: 'Error' };

let connectSessionId = null;

const ic = (name) => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const dotClass = (s) => (s === 'online' ? 'on' : s === 'connecting' ? 'warn' : s === 'error' ? 'off' : '');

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

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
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

// ---- Avisos y confirmaciones (reemplazan alert y confirm) ----
function toast(text, bad) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function ask(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    const dlg = $('cdlg');
    $('c-title').textContent = title;
    $('c-text').textContent = text;
    const ok = $('c-ok');
    ok.textContent = okLabel || 'Aceptar';
    ok.className = 'btn primary' + (danger ? ' danger' : '');
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.showModal();
  });
}

// Cerrar una hoja al tocar fuera de ella.
document.querySelectorAll('dialog').forEach((dlg) => {
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
});

// ---- Secciones con URL (#resumen, #subbots...) ----
function renderSection() {
  const id = SECTIONS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'resumen';
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + id));
  document.querySelectorAll('#sidebar [data-section]').forEach((a) => {
    if (a.dataset.section === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', renderSection);
renderSection();

// ---- Uptime en tiempo real ----
// El servidor manda el uptime (ms) y el cliente lo hace avanzar cada segundo
// sin volver a dibujar la lista. El estado que llega por socket lo reancla.
setInterval(() => {
  document.querySelectorAll('[data-uptime]').forEach((el) => {
    const base = Number(el.dataset.uptime);
    const at = Number(el.dataset.uptimeAt);
    if (Number.isNaN(base) || Number.isNaN(at)) return;
    el.textContent = fmtUptime(base + (Date.now() - at));
  });
}, 1000);

function uptimeSpan(ms) {
  if (ms == null) return '<span class="uptime">—</span>';
  return `<span class="uptime" data-uptime="${ms}" data-uptime-at="${Date.now()}">${fmtUptime(ms)}</span>`;
}

// ---- Dibujo del estado ----
function renderStatus(status) {
  const main = status.main;
  const mainState = main.status || (main.connected ? 'online' : 'offline');
  $('main-dot').className = 'dot ' + (main.connected ? 'on live' : 'off');
  $('main-name').textContent = main.name || 'Bot principal';
  $('main-badge').className = 'badge ' + mainState;
  $('main-badge').textContent = STATUS_TEXT[mainState] || '';
  $('main-number').textContent = main.number ? '+' + main.number : 'Sin conectar';
  const mainUp = $('main-uptime');
  mainUp.dataset.uptime = main.uptime;
  mainUp.dataset.uptimeAt = Date.now();
  mainUp.textContent = fmtUptime(main.uptime);
  $('rs-dot').className = 'dot ' + (main.connected ? 'on live' : 'off');
  $('rs-name').textContent = main.name || 'Bot principal';
  $('rs-badge').className = 'badge ' + mainState;
  $('rs-badge').textContent = STATUS_TEXT[mainState] || '';
  const rsUp = $('rs-uptime');
  rsUp.dataset.uptime = main.uptime;
  rsUp.dataset.uptimeAt = Date.now();
  rsUp.textContent = fmtUptime(main.uptime);

  const subs = status.subbots || [];
  $('sub-count').textContent = `(${subs.length})`;
  $('sub-count-2').textContent = `(${subs.length})`;
  $('nav-sub-count').textContent = subs.length;
  $('nav-sub-count').hidden = !subs.length;
  const counts = { online: 0, connecting: 0, offline: 0, error: 0 };
  subs.forEach((b) => { counts[b.status] = (counts[b.status] || 0) + 1; });
  ['online', 'connecting', 'offline', 'error'].forEach((k) => { $('t-' + k).textContent = counts[k]; });

  $('sub-list').innerHTML = subs.length
    ? subs.map((b) => `
      <div class="card sub-card"><div class="sub">
        <span class="avatar">${escapeHtml((b.name || '?').trim().charAt(0).toUpperCase())}<span class="dot ${dotClass(b.status)}"></span></span>
        <div class="info">
          <div class="name">${escapeHtml(b.name)}</div>
          <div class="num">+${escapeHtml(b.number)}, activo ${uptimeSpan(b.uptime)}${b.reason ? `<span class="reason">${escapeHtml(b.reason)}</span>` : ''}</div>
        </div>
        <div class="actions">
          ${b.status === 'online' ? `<button class="btn small ghost" data-settings="${escapeHtml(b.jid)}" data-name="${escapeHtml(b.name)}" aria-label="Ajustes" title="Ajustes">${ic('sliders')}</button>` : ''}
          ${b.status === 'offline' || b.status === 'error' ? `<button class="btn small ghost" data-reconnect="${escapeHtml(b.jid)}" aria-label="Reconectar" title="Reconectar">${ic('refresh')}</button>` : ''}
          ${b.status === 'online' ? `<button class="btn small ghost" data-disconnect="${escapeHtml(b.jid)}" aria-label="Desconectar" title="Desconectar">${ic('power')}</button>` : ''}
          <button class="btn small ghost danger" data-delete="${escapeHtml(b.jid)}" aria-label="Eliminar" title="Eliminar">${ic('trash')}</button>
        </div>
      </div></div>`).join('')
    : `<div class="card"><div class="empty"><b>Aún no hay sub-bots</b>Conecta un número y aparecerá aquí.<br><button class="btn primary" data-open-connect type="button">${ic('plus')}Conectar un sub-bot</button></div></div>`;

  const notices = status.notices || [];
  $('notices').innerHTML = notices.length
    ? notices.map((n) => `<li><span class="time">${fmtTime(n.time)}</span><span>${escapeHtml(n.text)}</span></li>`).join('')
    : '<li class="empty">Sin avisos.</li>';

  const cookies = status.cookies || {};
  $('cookies-status').textContent = cookies.loaded
    ? `Cargadas (${Math.round(((cookies.size || 0) / 1024) * 10) / 10} KB${cookies.updatedAt ? ', ' + new Date(cookies.updatedAt).toLocaleDateString('es-MX') : ''})`
    : 'Sin subir';

  renderActivity(status.activity || []);
}

function renderActivity(items) {
  $('activity').innerHTML = items.length
    ? items.map((a) => `<li><span class="time">${fmtTime(a.time)}</span><span>${escapeHtml(a.text)}</span></li>`).join('')
    : '<li class="empty"><b>Sin actividad aún</b>Aquí verás lo que hagan tus bots.</li>';
}

// Acciones de la lista de sub-bots (un solo escucha, sin importar cuántas veces se redibuje).
$('sub-list').addEventListener('click', async (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const d = btn.dataset;
  try {
    if (d.openConnect !== undefined) return openConnect();
    if (d.settings) return openBotSettings(d.settings, d.name);
    if (d.reconnect) {
      btn.disabled = true;
      await api('/api/subbots/' + encodeURIComponent(d.reconnect) + '/reconnect', { method: 'POST' });
      toast('Reconectando...');
    } else if (d.disconnect) {
      if (!(await ask('¿Desconectar este sub-bot?', 'Su sesión se guarda y se puede volver a conectar.', 'Desconectar'))) return;
      await api('/api/subbots/' + encodeURIComponent(d.disconnect) + '/disconnect', { method: 'POST' });
      toast('Sub-bot desconectado');
    } else if (d.delete) {
      if (!(await ask('¿Eliminar este sub-bot?', 'Se borra su sesión y hay que vincularlo de nuevo.', 'Eliminar', true))) return;
      await api('/api/subbots/' + encodeURIComponent(d.delete), { method: 'DELETE' });
      toast('Sub-bot eliminado');
    }
    refreshStatus().catch(() => {});
  } catch (err) {
    toast(err.message, true);
    btn.disabled = false;
  }
});

// ---- Ajustes ----
// El bot principal tiene sus ajustes en su propia página, y cada sub-bot
// en su propia hoja (botón de ajustes en su tarjeta). Todos los ajustes
// son por bot: ya no hay globales.
async function loadMainSettings() {
  const data = await api('/api/settings?bot=main');
  renderToggles($('bot-settings'), data.botMeta, data.botSettings, 'main');
}

async function openBotSettings(jid, name) {
  $('bs-title').textContent = 'Ajustes de ' + name;
  $('sub-settings').innerHTML = '<div class="skel-row"></div>';
  $('bot-sheet').showModal();
  try {
    const data = await api('/api/settings?bot=' + encodeURIComponent(jid));
    renderToggles($('sub-settings'), data.botMeta, data.botSettings, jid);
  } catch (e) {
    $('bot-sheet').close();
    toast(e.message, true);
  }
}
$('bot-close').addEventListener('click', () => $('bot-sheet').close());

function renderToggles(container, meta, values, bot) {
  container.innerHTML = meta.map((s) => `
    <label class="toggle">
      <span><span class="label">${escapeHtml(s.label)}</span><span class="desc">${escapeHtml(s.desc)}</span></span>
      <span class="switch"><input type="checkbox" data-key="${escapeHtml(s.key)}" ${values[s.key] ? 'checked' : ''}><span class="slider"></span></span>
    </label>`).join('');
  container.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.onchange = async () => {
      input.disabled = true;
      try {
        await api('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bot, key: input.dataset.key, value: input.checked }),
        });
        toast('Cambio guardado');
      } catch (e) {
        toast(e.message, true);
        input.checked = !input.checked;
      }
      input.disabled = false;
    };
  });
}

async function refreshStatus() {
  renderStatus(await api('/api/status'));
}

// ---- Reiniciar el bot principal ----
$('restart-btn').addEventListener('click', async () => {
  if (!(await ask('¿Reiniciar el bot principal?', 'Se desconectará unos segundos y volverá solo.', 'Reiniciar'))) return;
  try {
    await api('/api/restart', { method: 'POST' });
    toast('Reiniciando... el panel volverá solo en unos segundos.');
  } catch (e) {
    toast(e.message, true);
  }
});

// ---- Conectar sub-bot (hoja inferior) ----
const sheet = $('connect-sheet');

function resetConnect() {
  $('connect-form').hidden = false;
  $('connect-area').hidden = true;
  $('connect-qr').hidden = true;
  $('connect-code').hidden = true;
  $('connect-copy').hidden = true;
}

function openConnect() {
  resetConnect();
  sheet.showModal();
}

$('open-connect').addEventListener('click', openConnect);
$('connect-close').addEventListener('click', () => sheet.close());
$('connect-cancel').addEventListener('click', () => sheet.close());

// Al cerrar la hoja con una vinculación a medias, se cancela la sesión.
sheet.addEventListener('close', async () => {
  const id = connectSessionId;
  connectSessionId = null;
  if (id) await api('/api/connect/' + id, { method: 'DELETE' }).catch(() => {});
});

$('connect-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const number = $('connect-number').value.replace(/[^0-9]/g, '');
  const method = document.querySelector('input[name="method"]:checked').value;
  $('connect-btn').disabled = true;
  try {
    const { sessionId } = await api('/api/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ number, method }),
    });
    connectSessionId = sessionId;
    $('connect-form').hidden = true;
    $('connect-area').hidden = false;
    $('connect-status').textContent = method === 'code'
      ? 'Generando el código de emparejamiento...'
      : 'Generando el código QR...';
  } catch (err) {
    toast(err.message, true);
  }
  $('connect-btn').disabled = false;
});

$('connect-copy').addEventListener('click', () => {
  navigator.clipboard.writeText($('connect-code').textContent.trim())
    .then(() => toast('Código copiado'), () => toast('No se pudo copiar', true));
});

// ---- Contraseña ----
$('password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: $('new-password').value }),
    });
    $('new-password').value = '';
    toast('Contraseña cambiada');
  } catch (err) {
    toast(err.message, true);
  }
});

// ---- Cookies de YouTube ----
// El archivo se lee en el navegador y se manda como texto en JSON.
$('cookies-file').addEventListener('change', () => {
  const f = $('cookies-file').files[0];
  $('cookies-name').textContent = f ? f.name : 'Elegir archivo .txt';
  $('cookies-name').closest('.filepick').classList.toggle('has', !!f);
});

$('cookies-upload').addEventListener('click', async () => {
  const file = $('cookies-file').files[0];
  if (!file) return toast('Elige primero el archivo de cookies.', true);
  try {
    await api('/api/cookies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: await file.text() }),
    });
    toast('Cookies subidas. Se aplican sin reiniciar.');
    $('cookies-file').value = '';
    $('cookies-file').dispatchEvent(new Event('change'));
    refreshStatus().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

$('cookies-remove').addEventListener('click', async () => {
  if (!(await ask('¿Quitar las cookies de YouTube?', 'Las descargas pueden fallar si YouTube marca la IP como bot.', 'Quitar', true))) return;
  try {
    await api('/api/cookies', { method: 'DELETE' });
    toast('Cookies quitadas');
    refreshStatus().catch(() => {});
  } catch (err) {
    toast(err.message, true);
  }
});

// ---- Tiempo real ----
const socket = io();
socket.on('status', renderStatus);
socket.on('activity', renderActivity);
socket.on('disconnect', () => { $('net').hidden = false; });
socket.on('connect', () => {
  if (!$('net').hidden) { $('net').hidden = true; refreshStatus().catch(() => {}); }
});
socket.on('subbot-qr', ({ sessionId, dataUrl }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-qr').src = dataUrl;
  $('connect-qr').hidden = false;
  $('connect-status').textContent = 'Escanea el código con WhatsApp, en Dispositivos vinculados.';
});
socket.on('subbot-code-requested', ({ sessionId }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-status').textContent = 'Generando el código de emparejamiento...';
});
socket.on('subbot-code', ({ sessionId, code }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-code').textContent = code;
  $('connect-code').hidden = false;
  $('connect-copy').hidden = false;
  $('connect-status').textContent = 'En WhatsApp ve a Dispositivos vinculados, toca Vincular con el número de teléfono y escribe este código.';
});
socket.on('subbot-connected', async ({ sessionId, number }) => {
  if (sessionId !== connectSessionId) return;
  connectSessionId = null; // evita que al cerrar la hoja se cancele una sesión ya conectada
  sheet.close();
  $('connect-number').value = '';
  await refreshStatus().catch(() => {});
  toast('Sub-bot +' + number + ' conectado');
});
socket.on('subbot-error', ({ sessionId, message }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-status').textContent = message;
  connectSessionId = null;
});

// ---- Inicio ----
refreshStatus().catch(() => { window.location.href = '/login'; });
loadMainSettings().catch(() => {});
