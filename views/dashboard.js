// Panel del bot — lógica de la página (vanilla JS + socket.io).
const $ = (id) => document.getElementById(id);

let currentBot = 'main';
let connectSessionId = null;

const STATUS_TEXT = { online: 'En línea', connecting: 'Conectando', offline: 'Sin conexión', error: 'Error' };

function fmtUptime(ms) {
  if (ms == null) return '—';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return [h, m, sec].map((v) => String(v).padStart(2, '0')).join(':');
}

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
}

async function api(path, options) {
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}

// ---- Secciones y menú de tres rayitas ----
function showSection(id) {
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + id));
  document.querySelectorAll('#sidebar button').forEach((b) => b.classList.toggle('active', b.dataset.section === id));
  document.body.classList.remove('nav-open');
  window.scrollTo(0, 0);
}

document.querySelectorAll('#sidebar button').forEach((b) => {
  b.addEventListener('click', () => showSection(b.dataset.section));
});
$('menu-btn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
$('goto-subbots').addEventListener('click', () => showSection('subbots'));

// ---- Uptime en tiempo real ----
// El servidor manda el uptime (ms) y el cliente lo hace avanzar cada
// segundo, sin re-renderizar la lista (así no se pierden los botones
// ni el foco). El estado que llega por socket vuelve a anclar el valor.
function tickUptimes() {
  document.querySelectorAll('[data-uptime]').forEach((el) => {
    const base = Number(el.dataset.uptime);
    const at = Number(el.dataset.uptimeAt);
    if (Number.isNaN(base) || Number.isNaN(at)) return;
    el.textContent = fmtUptime(base + (Date.now() - at));
  });
}
setInterval(tickUptimes, 1000);

function uptimeSpan(ms) {
  if (ms == null) return '<span class="uptime">—</span>';
  return `<span class="uptime" data-uptime="${ms}" data-uptime-at="${Date.now()}">${fmtUptime(ms)}</span>`;
}

function renderStatus(status) {
  const main = status.main;
  $('main-dot').className = 'dot ' + (main.connected ? 'on' : 'off');
  $('main-name').textContent = main.name || 'Bot principal';
  $('main-badge').className = 'badge ' + (main.status || (main.connected ? 'online' : 'offline'));
  $('main-badge').textContent = STATUS_TEXT[main.status || (main.connected ? 'online' : 'offline')] || '';
  $('main-number').textContent = main.number ? '+' + main.number : 'Sin conectar';
  const mainUp = $('main-uptime');
  mainUp.dataset.uptime = main.uptime;
  mainUp.dataset.uptimeAt = Date.now();
  mainUp.textContent = fmtUptime(main.uptime);

  const subs = status.subbots || [];
  $('sub-count').textContent = `(${subs.length})`;
  $('sub-count-2').textContent = `(${subs.length})`;
  $('nav-sub-count').textContent = subs.length ? `(${subs.length})` : '';
  const counts = { online: 0, connecting: 0, offline: 0, error: 0 };
  subs.forEach((b) => { counts[b.status] = (counts[b.status] || 0) + 1; });
  $('sub-summary').textContent = subs.length
    ? `${counts.online || 0} en línea · ${counts.connecting || 0} conectando · ${counts.offline || 0} sin conexión · ${counts.error || 0} con error`
    : 'No hay sub-bots. Conecta uno desde la sección Sub-bots.';

  const list = $('sub-list');
  if (!subs.length) {
    list.innerHTML = '<p class="muted">No hay sub-bots conectados.</p>';
  } else {
    list.innerHTML = subs.map((b) => `
      <div class="sub">
        <div class="info">
          <div class="name"><span class="dot ${b.status === 'online' ? 'on' : b.status === 'connecting' ? 'warn' : 'off'}"></span>${escapeHtml(b.name)} <span class="badge ${b.status}">${STATUS_TEXT[b.status] || b.status}</span></div>
          <div class="num">+${escapeHtml(b.number)} · Activo: ${uptimeSpan(b.uptime)}${b.reason ? `<br><span class="reason">${escapeHtml(b.reason)}</span>` : ''}</div>
        </div>
        <div class="actions">
          ${b.status === 'offline' || b.status === 'error' ? `<button class="small" data-reconnect="${escapeHtml(b.jid)}">Reconectar</button>` : ''}
          ${b.status === 'online' ? `<button class="small" data-disconnect="${escapeHtml(b.jid)}">Desconectar</button>` : ''}
          <button class="small danger" data-delete="${escapeHtml(b.jid)}">Eliminar</button>
        </div>
      </div>`).join('');
  }

  // Avisos de inicio (antes salían en la consola al arrancar).
  const notices = status.notices || [];
  $('notices').innerHTML = notices.length
    ? notices.map((n) => `<li><span class="time">${fmtTime(n.time)}</span>${escapeHtml(n.text)}</li>`).join('')
    : '<li class="muted">Sin avisos.</li>';

  // Cookies de YouTube.
  const cookies = status.cookies || {};
  $('cookies-status').textContent = cookies.loaded
    ? `Cargadas (${Math.round((cookies.size || 0) / 1024 * 10) / 10} KB${cookies.updatedAt ? ' · ' + new Date(cookies.updatedAt).toLocaleDateString('es-MX') : ''}).`
    : 'Sin subir.';
  list.querySelectorAll('[data-reconnect]').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        await api('/api/subbots/' + encodeURIComponent(btn.dataset.reconnect) + '/reconnect', { method: 'POST' });
        refreshStatus();
      } catch (e) {
        alert(e.message);
        btn.disabled = false;
      }
    };
  });
  list.querySelectorAll('[data-disconnect]').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('¿Desconectar este sub-bot? Su sesión se guarda y se puede volver a conectar.')) return;
      await api('/api/subbots/' + encodeURIComponent(btn.dataset.disconnect) + '/disconnect', { method: 'POST' });
      refreshStatus();
    };
  });
  list.querySelectorAll('[data-delete]').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('¿Eliminar este sub-bot? Se borra su sesión y hay que vincularlo de nuevo.')) return;
      await api('/api/subbots/' + encodeURIComponent(btn.dataset.delete), { method: 'DELETE' });
      refreshStatus();
    };
  });
  renderActivity(status.activity || []);
  renderBotSelector(status);
}

function renderActivity(items) {
  const ul = $('activity');
  if (!items.length) {
    ul.innerHTML = '<li class="muted">Sin actividad aún.</li>';
    return;
  }
  ul.innerHTML = items.map((a) => `<li><span class="time">${fmtTime(a.time)}</span>${escapeHtml(a.text)}</li>`).join('');
}

function renderBotSelector(status) {
  const select = $('settings-bot');
  // Solo los bots en línea tienen ajustes editables desde el panel.
  const online = (status.subbots || []).filter((b) => b.status === 'online');
  const options = [{ jid: 'main', name: 'Bot principal' }].concat(
    online.map((b) => ({ jid: b.jid, name: b.name + ' (+' + b.number + ')' })),
  );
  const prev = select.value || currentBot;
  select.innerHTML = options.map((o) => `<option value="${escapeHtml(o.jid)}">${escapeHtml(o.name)}</option>`).join('');
  select.value = options.some((o) => o.jid === prev) ? prev : 'main';
  currentBot = select.value;
}

async function loadSettings() {
  const data = await api('/api/settings?bot=' + encodeURIComponent(currentBot));
  renderToggles($('bot-settings'), data.botMeta, data.botSettings, false);
  renderToggles($('global-settings'), data.globalMeta, data.globalSettings, true);
}

function renderToggles(container, meta, values, isGlobal) {
  container.innerHTML = meta.map((s) => `
    <div class="toggle">
      <div><div class="label">${escapeHtml(s.label)}</div><div class="desc">${escapeHtml(s.desc)}</div></div>
      <label class="switch"><input type="checkbox" data-key="${escapeHtml(s.key)}" data-global="${isGlobal ? '1' : '0'}" ${values[s.key] ? 'checked' : ''}><span class="slider"></span></label>
    </div>`).join('');
  container.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.onchange = async () => {
      input.disabled = true;
      try {
        await api('/api/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bot: currentBot, key: input.dataset.key, value: input.checked }),
        });
      } catch (e) {
        alert(e.message);
        input.checked = !input.checked;
      }
      input.disabled = false;
    };
  });
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

async function refreshStatus() {
  const status = await api('/api/status');
  renderStatus(status);
}

// ---- Reiniciar el bot principal ----
$('restart-btn').addEventListener('click', async () => {
  if (!confirm('¿Reiniciar el bot principal? Se desconectará unos segundos y volverá solo.')) return;
  try {
    await api('/api/restart', { method: 'POST' });
    alert('Reiniciando... el panel volverá solo en unos segundos.');
  } catch (e) {
    alert(e.message);
  }
});

// ---- Conectar sub-bot ----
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
    $('connect-area').hidden = false;
    $('connect-qr').hidden = true;
    $('connect-code').hidden = true;
    $('connect-status').textContent = method === 'code'
      ? 'Generando el código de emparejamiento...'
      : 'Escanea el código QR con WhatsApp (Dispositivos vinculados).';
  } catch (err) {
    alert(err.message);
  }
  $('connect-btn').disabled = false;
});

$('connect-cancel').addEventListener('click', async () => {
  if (!connectSessionId) return;
  await api('/api/connect/' + connectSessionId, { method: 'DELETE' }).catch(() => {});
  connectSessionId = null;
  $('connect-area').hidden = true;
});

$('settings-bot').addEventListener('change', (e) => {
  currentBot = e.target.value;
  loadSettings().catch((err) => alert(err.message));
});

$('password-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const next = $('new-password').value;
  try {
    await api('/api/password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: next }),
    });
    $('password-msg').textContent = 'Contraseña cambiada.';
    $('new-password').value = '';
  } catch (err) {
    $('password-msg').textContent = err.message;
  }
});

// ---- Cookies de YouTube ----
// El archivo se lee en el navegador (FileReader) y se manda como texto
// en JSON, sin dependencias nuevas. Se aplica sin reiniciar.
$('cookies-upload').addEventListener('click', async () => {
  const file = $('cookies-file').files[0];
  if (!file) {
    $('cookies-msg').textContent = 'Elige primero el archivo de cookies.';
    return;
  }
  try {
    const content = await file.text();
    await api('/api/cookies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });
    $('cookies-msg').textContent = 'Cookies subidas. Se aplican sin reiniciar.';
    $('cookies-file').value = '';
    refreshStatus().catch(() => {});
  } catch (err) {
    $('cookies-msg').textContent = err.message;
  }
});

$('cookies-remove').addEventListener('click', async () => {
  if (!confirm('¿Quitar las cookies de YouTube? Las descargas pueden fallar si YouTube marca la IP como bot.')) return;
  try {
    await api('/api/cookies', { method: 'DELETE' });
    $('cookies-msg').textContent = 'Cookies quitadas.';
    refreshStatus().catch(() => {});
  } catch (err) {
    $('cookies-msg').textContent = err.message;
  }
});

// ---- Tiempo real ----
const socket = io();
socket.on('status', renderStatus);
socket.on('activity', renderActivity);
socket.on('subbot-qr', ({ sessionId, dataUrl }) => {
  if (sessionId !== connectSessionId) return;
  const img = $('connect-qr');
  img.src = dataUrl;
  img.hidden = false;
  $('connect-status').textContent = 'Escanea el código QR con WhatsApp (Dispositivos vinculados).';
});
socket.on('subbot-code-requested', ({ sessionId }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-status').textContent = 'Generando el código de emparejamiento...';
});
socket.on('subbot-code', ({ sessionId, code }) => {
  if (sessionId !== connectSessionId) return;
  const el = $('connect-code');
  el.textContent = code;
  el.hidden = false;
  $('connect-status').textContent = 'En WhatsApp, ve a Dispositivos vinculados > Vincular con el número de teléfono y escribe este código.';
});
socket.on('subbot-connected', async ({ sessionId, number }) => {
  if (sessionId !== connectSessionId) return;
  connectSessionId = null;
  $('connect-area').hidden = true;
  $('connect-number').value = '';
  // Primero se actualiza la lista y DESPUÉS se avisa: el alert()
  // bloquea el hilo, así que si se avisaba antes la lista que se veía
  // detrás todavía decía "Conectando..." aunque ya estaba conectado.
  await refreshStatus().catch(() => {});
  loadSettings().catch(() => {});
  alert('Sub-bot +' + number + ' conectado.');
});
socket.on('subbot-error', ({ sessionId, message }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-status').textContent = message;
  connectSessionId = null;
});

// ---- Inicio ----
refreshStatus().catch(() => { window.location.href = '/login'; });
loadSettings().catch(() => {});
