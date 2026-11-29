// Panel del bot — lógica de la página (vanilla JS + socket.io).
const $ = (id) => document.getElementById(id);

let currentBot = 'main';
let connectSessionId = null;

function fmtUptime(ms) {
  if (ms == null) return '';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `activo ${h}h ${m}m`;
  if (m > 0) return `activo ${m}m`;
  return `activo ${s}s`;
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

function renderStatus(status) {
  const main = status.main;
  $('main-dot').className = 'dot ' + (main.connected ? 'on' : 'off');
  $('main-name').textContent = main.name || 'Bot principal';
  $('main-number').textContent = main.number ? '+' + main.number : 'Sin conectar';
  $('main-uptime').textContent = fmtUptime(main.uptime);
  $('sub-count').textContent = `(${status.subbots.length})`;
  const list = $('sub-list');
  if (!status.subbots.length) {
    list.innerHTML = '<p class="muted">No hay sub-bots conectados.</p>';
  } else {
    list.innerHTML = status.subbots.map((b) => `
      <div class="sub">
        <div class="info">
          <div class="name"><span class="dot ${b.connected ? 'on' : 'off'}"></span>${escapeHtml(b.name)}</div>
          <div class="num">+${escapeHtml(b.number)} · ${fmtUptime(b.uptime)}</div>
        </div>
        <div class="actions">
          <button class="small" data-disconnect="${escapeHtml(b.jid)}">Desconectar</button>
          <button class="small danger" data-delete="${escapeHtml(b.jid)}">Eliminar</button>
        </div>
      </div>`).join('');
  }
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
  const options = [{ jid: 'main', name: 'Bot principal' }].concat(
    status.subbots.map((b) => ({ jid: b.jid, name: b.name + ' (+' + b.number + ')' })),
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
socket.on('subbot-connected', ({ sessionId, number }) => {
  if (sessionId !== connectSessionId) return;
  connectSessionId = null;
  $('connect-area').hidden = true;
  $('connect-number').value = '';
  alert('Sub-bot +' + number + ' conectado.');
  refreshStatus();
  loadSettings();
});
socket.on('subbot-error', ({ sessionId, message }) => {
  if (sessionId !== connectSessionId) return;
  $('connect-status').textContent = message;
  connectSessionId = null;
});

// ---- Inicio ----
refreshStatus().catch(() => { window.location.href = '/login'; });
loadSettings().catch(() => {});
