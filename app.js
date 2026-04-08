/* Konstanta mode transportasi */
const MODES = {
  Train:    { color: '#33E339', speed: 120, cost: 500   },
  Bus:      { color: '#A83BE8', speed: 80,  cost: 100   },
  Airplane: { color: '#000000', speed: 800, cost: 1000  },
};

/* State */
let pinpoints   = JSON.parse(localStorage.getItem('lks_pins')  || '[]');
let connections = JSON.parse(localStorage.getItem('lks_conns') || '[]');

let scale = 1, tx = 0, ty = 0;
let fitScale = 1;
let mapImgW = 1200,  mapImgH = 459.574;
let dragging = false, lastX = 0, lastY = 0;

function clampPan() {
  const cw = container.clientWidth;
  const ch = container.clientHeight;
  const scaledW = mapImgW * scale;
  const scaledH = mapImgH * scale;

  if (scaledW <= cw) {
    tx = (cw - scaledW) / 2;
  } else {
    tx = Math.min(0, Math.max(cw - scaledW, tx));
  }

  if (scaledH <= ch) {
    ty = (ch - scaledH) / 2;
  } else {
    ty = Math.min(0, Math.max(ch - scaledH, ty));
  } 
}

let connectingFrom = null;   // id pinpoint yang sedang dalam mode connect
let selectedConn   = null;   // id koneksi yang dipilih (untuk dihapus)
let sortMode = 'fast';

let lastTouchDist = null;
let touchStartX = 0;
let touchStartY = 0;
let touchMoved = false;
let lastTapTime = 0;

/* Elemen DOM */
const container = document.getElementById('map-container');
const wrap      = document.getElementById('map-svg-wrap');
const overlay   = document.getElementById('overlay-svg');
const popup     = document.getElementById('popup');

/* Persist */
function saveData() {
  localStorage.setItem('lks_pins',  JSON.stringify(pinpoints));
  localStorage.setItem('lks_conns', JSON.stringify(connections));
}

/* Transform (pan + zoom) */
function applyTransform() {
  clampPan();
  wrap.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`;
  container.style.cursor = scale > fitScale + .001 ? 'grab' : 'default';
}

function toggleRoutePanel() {
  const panel = document.getElementById('find-route');
  const btn = document.getElementById('route-toggle-btn');
  const open = panel.classList.toggle('panel-open');
  btn.textContent = open ? 'X Close' : '≡ Find Route';
}

function setupRouteEnterKey() {
  const fromInput = document.getElementById('from-input');
  const toInput = document.getElementById('to-input');
  const searchBtn = document.getElementById('search-btn');

  fromInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();

      if (!toInput.value.trim()) {
        toInput.focus();
      } else if (!searchBtn.disabled) {
        findRoute();
      }
    }
  });

  toInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!searchBtn.disabled) findRoute();
    }
  });
}

/* Event: double-click → tambah pin  */
container.addEventListener('dblclick', e => {
  if (connectingFrom) return;
  if (e.target.closest('#find-route') || e.target.closest('#popup') || e.target.closest('.pin-label')) return;

  const r  = wrap.getBoundingClientRect();
  const mx = (e.clientX - r.left) / scale;
  const my = (e.clientY - r.top)  / scale;

  const cr  = container.getBoundingClientRect();
  const sx  = e.clientX - cr.left;
  const sy  = e.clientY - cr.top;

  showAddPinPopup(mx, my, sx, sy);
});

/* Event: drag (pan) */
container.addEventListener('mousedown', e => {
  if (e.target.closest('#find-route') || e.target.closest('#popup') || e.target.closest('.pin-label')) return;
  if (scale <= fitScale + .001) return;
  dragging = true;
  lastX = e.clientX;
  lastY = e.clientY;
  container.classList.add('grabbing');
});

window.addEventListener('mousemove', e => {
  if (!dragging) return;
  tx += e.clientX - lastX;
  ty += e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  applyTransform();
});

window.addEventListener('mouseup', () => {
  dragging = false;
  container.classList.remove('grabbing');
});

container.addEventListener('touchstart', e => {
  if (e.target.closest('#find-route') || e.target.closest('#popup') || e.target.closest('.pin-label')) return;
  
  touchMoved = false;
  
  if (e.touches.length === 1) {
    lastX = e.touches[0].clientX;
    lastY = e.touches[0].clientY;
    touchStartX = lastX;
    touchStartY = lastY;

    const now = Date.now();
    if (now - lastTapTime < 300) {
      const r = wrap.getBoundingClientRect();
      const mx = (lastX - r.left) / scale;
      const my = (lastY - r.top) / scale;
      const cr = container.getBoundingClientRect();
      showAddPinPopup(mx, my, lastX - cr.left, lastY - cr.top);
    }

    lastTapTime = now;
  
  } else if (e.touches.length === 2) {
    lastTouchDist = getTouchDist(e.touches);   
  } 
}, { passive: true });

container.addEventListener('touchmove', e => {
  if (e.target.closest('#find-route') || e.target.closest('#popup') || e.target.closest('.pin-label')) return;

  e.preventDefault();
  touchMoved = true;

  if (e.touches.length === 1) {
    if (scale <= fitScale + .001) return;
    const dx = e.touches[0].clientX - lastX;
    const dy = e.touches[0].clientY - lastY;
    tx += dx;
    ty += dy;
    lastX = e.touches[0].clientX;
    lastY = e.touches[0].clientY;
    applyTransform();
  
  } else if (e.touches.length === 2) {
    const dist = getTouchDist(e.touches);
    if (lastTouchDist) {
      const factor = dist / lastTouchDist;

      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const r = container.getBoundingClientRect();
      const mx = midX - r.left;
      const my = midY - r.top;

      tx = mx - (mx - tx) * factor;
      ty = my - (my - ty) * factor;

      scale = Math.min(6, Math.max(fitScale, scale * factor));
      applyTransform();
    }

    lastTouchDist = dist;
  } 

}, { passive: false });

container.addEventListener('touchend', e => {
  if (e.touches.length < 2) lastTouchDist = null;
}, { passive: true });

function getTouchDist(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.sqrt(dx * dx + dy * dy);
}

/* Event: zoom (CTRL + Scroll) */
container.addEventListener('wheel', e => {
  if (!e.ctrlKey) return;
  e.preventDefault();

  const r      = container.getBoundingClientRect();
  const mx     = e.clientX - r.left;
  const my     = e.clientY - r.top;
  const factor = e.deltaY < 0 ? 1.1 : 0.9;

  tx = mx - (mx - tx) * factor;
  ty = my - (my - ty) * factor;
  scale = Math.min(6, Math.max(fitScale, scale * factor));
  applyTransform();
}, { passive: false });

/* Event: zoom (CTRL + / -) */
window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=')) {
    e.preventDefault();
    zoomCenter(1.1);
  }
  if ((e.ctrlKey || e.metaKey) && e.key === '-') {
    e.preventDefault();
    zoomCenter(0.9);
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && document.activeElement === document.body) {
    deleteSelectedConn();
  }
});

function zoomCenter(factor) {
  const r  = container.getBoundingClientRect();
  const mx = r.width  / 2;
  const my = r.height / 2;
  tx = mx - (mx - tx) * factor;
  ty = my - (my - ty) * factor;
  scale = Math.min(6, Math.max(fitScale, scale * factor));
  applyTransform();
}

/* Hapus koneksi yang dipilih */
function deleteSelectedConn() {
  if (selectedConn === null) return;
  connections = connections.filter(c => c.id !== selectedConn);
  selectedConn = null;
  saveData();
  render();
}

/* POPUP: Tambah Pinpoint */
function showAddPinPopup(mapX, mapY, screenX, screenY) {
  popup.style.display = 'block';
  popup.style.left    = Math.min(screenX, container.clientWidth  - 210) + 'px';
  popup.style.top     = Math.max(screenY - 90, 8) + 'px';
  popup.innerHTML = `
    <h4>Add pinpoint <button class="popup-close" onclick="closePopup()">×</button></h4>
    <input id="pin-name" placeholder="Enter location name" autofocus />
    <button class="submit-btn" onclick="addPin()">Add</button>
  `;
  popup._mapX = mapX;
  popup._mapY = mapY;

  const input = document.getElementById('pin-name');
  input.focus();
  input.addEventListener('keydown', e => { if (e.key === 'Enter') addPin(); });
}

function addPin() {
  const name = document.getElementById('pin-name')?.value.trim();
  if (!name) return;
  pinpoints.push({ id: Date.now(), name, x: popup._mapX, y: popup._mapY });
  saveData();
  closePopup();
  render();
}

function closePopup() {
  popup.style.display = 'none';
  popup.innerHTML = '';
}

/* POPUP: Connect Pinpoint */
function startConnect(id) {
  connectingFrom = id;
  render();
}

function clickPin(id) {
  if (!connectingFrom || connectingFrom === id) return;
  const fromId = connectingFrom;
  connectingFrom = null;
  showConnectPopup(fromId, id);
}

function showConnectPopup(fromId, toId) {
  const toPin  = pinpoints.find(p => p.id === toId);
  const sx     = Math.min(toPin.x * scale + tx, container.clientWidth  - 210);
  const sy     = Math.max(toPin.y * scale + ty  - 130, 8);

  popup.style.display = 'block';
  popup.style.left    = sx + 'px';
  popup.style.top     = sy + 'px';

  const modeOptions = Object.keys(MODES)
    .map(m => `<option value="${m}">${m}</option>`)
    .join('');

  popup.innerHTML = `
    <h4>Connect <button class="popup-close" onclick="closePopup();connectingFrom=null;render();">×</button></h4>
    <input id="conn-dist" type="number" min="1" placeholder="Distance (km)" />
    <select id="conn-mode">${modeOptions}</select>
    <button class="submit-btn" onclick="addConnection(${fromId},${toId})">Connect</button>
  `;

  document.getElementById('conn-dist').focus();
  document.getElementById('conn-dist').addEventListener('keydown', e => {
    if (e.key === 'Enter') addConnection(fromId, toId);
  });
}

function addConnection(fromId, toId) {
  const dist = parseFloat(document.getElementById('conn-dist')?.value);
  const mode = document.getElementById('conn-mode')?.value;
  if (!dist || dist <= 0) {
    alert('Masukkan jarak yang valid (> 0).');
    return;
  }

  const existing = connections.find(
    c => (c.from === fromId && c.to === toId) || (c.from === toId && c.to === fromId)
  );

  if (existing) {
    existing.routes = existing.routes || [];
    const hasSame = existing.routes.some(r => r.mode === mode);
    if (!hasSame) existing.routes.push({ mode, dist });
    else {
      alert(`Koneksi dengan mode ${mode} sudah ada di rute ini.`);
      return;
    }
  } else {
    connections.push({
      id: Date.now(),
      from: fromId,
      to: toId,
      routes: [{ mode, dist }],
    });
  }

  saveData();
  closePopup();
  render();
}

/* Hapus pinpoint */
function deletePin(id) {
  pinpoints   = pinpoints.filter(p => p.id !== id);
  connections = connections.filter(c => c.from !== id && c.to !== id);
  saveData();
  render();
}

/* RENDER */
function render() {
  /* Bersihkan elemen sebelumnya */
  document.querySelectorAll('.pin-label, .pin-icon').forEach(el => el.remove());
  overlay.innerHTML = '';

  /* Gambar garis koneksi */
  connections.forEach(conn => {
    const a = pinpoints.find(p => p.id === conn.from);
    const b = pinpoints.find(p => p.id === conn.to);
    if (!a || !b) return;

    const routes = conn.routes || [];
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const nx = -dy / len, ny = dx / len; // normal vector

    let angleDeg = Math.atan2(dy, dx) * (180 / Math.PI);
    if (angleDeg > 90) angleDeg -= 180;
    if (angleDeg < -90) angleDeg += 180;
    const ANGLE_THRESHOLD = 15;
    const finalAngle = Math.abs(angleDeg) < ANGLE_THRESHOLD ? 0 : angleDeg;

    const baseMx = (a.x + b.x) / 2;
    const baseMy = (a.y + b.y) / 2;

    routes.forEach((r, i) => {
      const offset = (i - (routes.length - 1) / 2) * 3;
      const ox = nx * offset, oy = ny * offset;

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', a.x + ox);
      line.setAttribute('y1', a.y + oy);
      line.setAttribute('x2', b.x + ox);
      line.setAttribute('y2', b.y + oy);
      line.setAttribute('stroke', MODES[r.mode]?.color || '#555');
      line.setAttribute('stroke-width', selectedConn === conn.id ? 3 : 2);
      line.setAttribute('opacity', 0.85);
      line.style.cursor        = 'pointer';
      line.style.pointerEvents = 'all';
      line.addEventListener('click', () => {
        selectedConn = (selectedConn === conn.id) ? null : conn.id;
        render();
      });
      overlay.appendChild(line);
    });

    {
      const BLOCK_OFFSET = 10;
      const blkX = baseMx + nx * BLOCK_OFFSET;
      const blkY = baseMy + ny * BLOCK_OFFSET;

      const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txt.setAttribute('x', blkX);
      txt.setAttribute('y', blkY);
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('dominant-baseline', 'middle');
      txt.setAttribute('font-size', '5.5');
      txt.setAttribute('font-weight', '600');
      txt.setAttribute('pointer-events', 'none');
      txt.setAttribute('font-family', 'system-ui, sans-serif');
      txt.setAttribute('transform', `rotate(${finalAngle}, ${blkX}, ${blkY})`);
      
      routes.forEach((r, i) => {
        if (i > 0) {
          const sep = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
          sep.setAttribute('fill', '#888');
          sep.textContent = '\u00b7';
          txt.appendChild(sep);
        }

        const span = document.createElementNS('http://www.w3.org/2000/svg', 'tspan');
        span.setAttribute('fill', MODES[r.mode]?.color || '#222');
        span.textContent = r.dist + 'km';
        txt.appendChild(span);
      });

      overlay.appendChild(txt);
    }
  });

  /* Gambar pinpoint */
  pinpoints.forEach(p => {
    /* SVG pin icon */
    const icon = document.createElement('div');
    icon.className = 'pin-icon';
    icon.style.left = p.x + 'px';
    icon.style.top  = p.y + 'px';
    icon.innerHTML = `
      <svg width="16" height="24" viewBox="0 0 16 24" xmlns="http://www.w3.org/2000/svg">
        <path d="M8 0C3.58 0 0 3.58 0 8c0 5.25 8 16 8 16s8-10.75 8-16c0-4.42-3.58-8-8-8z" fill="#e24b4a"/>
        <circle cx="8" cy="8" r="3" fill="white"/>
      </svg>`;
    wrap.appendChild(icon);

    /* Label – center di atas icon (icon tinggi 24px, posisi top = ujung atas icon) */
    const isConnecting = connectingFrom === p.id;
    const label = document.createElement('div');
    label.className = 'pin-label' + (isConnecting ? ' connecting' : '');
    label.style.left = p.x + 'px';
    label.style.top  = (p.y - 28) + 'px';   // 24px tinggi icon + 4px gap
    label.innerHTML = `
      <span style="font-size:9px;font-weight:600;color:#111">${escapeHtml(p.name)}</span>
      <button class="btn-pin" title="${connectingFrom ? 'Pilih sebagai tujuan' : 'Connect'}"
        onclick="event.stopPropagation();${connectingFrom ? `clickPin(${p.id})` : `startConnect(${p.id})`}">⇌</button>
      <button class="btn-pin" title="Hapus pinpoint"
        onclick="event.stopPropagation();deletePin(${p.id})">✕</button>`;

    label.addEventListener('click', () => {
      if (connectingFrom && connectingFrom !== p.id) clickPin(p.id);
    });

    wrap.appendChild(label);
  });

  validateRouteInputs();
}

/* Escape HTML */
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* FIND ROUTE */
function setSort(mode) {
  sortMode = mode;
  document.getElementById('sort-fast') .classList.toggle('active', mode === 'fast');
  document.getElementById('sort-cheap').classList.toggle('active', mode === 'cheap');
}

function validateRouteInputs() {
  const fi  = document.getElementById('from-input');
  const ti  = document.getElementById('to-input');
  const btn = document.getElementById('search-btn');
  if (!fi || !ti || !btn) return;

  const fv  = fi.value.trim();
  const tv  = ti.value.trim();
  const fok = pinpoints.some(p => p.name === fv);
  const tok = pinpoints.some(p => p.name === tv);

  fi.classList.toggle('invalid', fv.length > 0 && !fok);
  ti.classList.toggle('invalid', tv.length > 0 && !tok);
  btn.disabled = !(fv && tv && fok && tok);
}

document.getElementById('from-input').addEventListener('input', validateRouteInputs);
document.getElementById('to-input')  .addEventListener('input', validateRouteInputs);

function findRoute() {
  const fromName = document.getElementById('from-input').value.trim();
  const toName   = document.getElementById('to-input')  .value.trim();
  const fp = pinpoints.find(p => p.name === fromName);
  const tp = pinpoints.find(p => p.name === toName);
  if (!fp || !tp) return;

  /* Build adjacency list */
  const adj = {};
  pinpoints.forEach(p => (adj[p.id] = []));
  connections.forEach(c => {
    c.routes.forEach(r => {
      adj[c.from].push({ to: c.to,   mode: r.mode, dist: r.dist });
      adj[c.to]  .push({ to: c.from, mode: r.mode, dist: r.dist });
    });
  });

  /* DFS – cari semua rute (maks 10, kedalaman maks 8) */
  const results = [];

  function dfs(cur, end, path, visited) {
    if (results.length >= 20) return;
    if (cur === end && path.length > 0) {
      results.push([...path]);
      return;
    }
    if (visited.has(cur) || path.length >= 8) return;
    visited.add(cur);
    (adj[cur] || []).forEach(edge => {
      path.push(edge);
      dfs(edge.to, end, path, visited);
      path.pop();
    });
    visited.delete(cur);
  }

  dfs(fp.id, tp.id, [], new Set());

  /* Hitung durasi & biaya */
  const scored = results.map(path => {
    let dur = 0, cost = 0;
    path.forEach(e => {
      const m = MODES[e.mode];
      dur  += e.dist / m.speed;
      cost += e.dist * m.cost;
    });

    const steps = path.map((e, i) => {
      const fromPin = i === 0 ? fp : pinpoints.find(p => p.id === path[i - 1].to);
      const toPin   = pinpoints.find(p => p.id === e.to);
      return `${fromPin?.name || '?'} → ${toPin?.name || '?'} (${e.mode})`;
    });

    return { steps, dur, cost };
  });

  /* Sort */
  scored.sort((a, b) => sortMode === 'fast' ? a.dur - b.dur : a.cost - b.cost);
  const top10 = scored.slice(0, 10);

  /* Render hasil */
  const res = document.getElementById('route-results');
  if (!top10.length) {
    res.innerHTML = `<p style="font-size:11px;color:#888;text-align:center;padding:8px 0">Tidak ada rute ditemukan.</p>`;
    return;
  }

  res.innerHTML = top10.map((r, i) => `
    <div class="route-card">
      <div class="route-title">${escapeHtml(fromName)} → ${escapeHtml(toName)}</div>
      <div class="route-step">${r.steps.map(s => escapeHtml(s)).join('<br>')}</div>
      <div class="route-meta">
        <span>${r.dur.toFixed(1)} jam</span>
        <span>Rp ${r.cost.toLocaleString('id-ID')}</span>
      </div>
    </div>
  `).join('');
}

/* Fit map to viewport on first load  */
function fitMap() {
  const img = document.getElementById('map-img');
  mapImgW = img.naturalWidth || img.width || 1200;
  mapImgH = img.naturalHeight > 0 ? img.naturalHeight : 459.574;
  const cw   = container.clientWidth;
  const ch   = container.clientHeight;

  // Pilih scale terkecil agar seluruh gambar muat
  const scaleByW = cw / mapImgW;
  const scaleByH = ch / mapImgH;
  scale = Math.min(scaleByW, scaleByH);
  fitScale = scale;

  // Tengahkan gambar
  tx = (cw - mapImgW * scale) / 2;
  ty = (ch - mapImgH * scale) / 2;

  applyTransform();
}

/* Init */
const mapImg = document.getElementById('map-img');
if (mapImg.complete && mapImg.naturalWidth > 0) {
  fitMap();
} else {
  mapImg.addEventListener('load', fitMap);
}

setupRouteEnterKey()
render();

document.getElementById('map-img').addEventListener('error', function () {
  if (this.src.indexOf('wikimedia') === -1) {
    console.warn('SVG local gagal dimuat');
    this.src = 'https://upload.wikimedia.org/wikipedia/commons/a/a4/Indonesia_location_map.svg';
  }
});