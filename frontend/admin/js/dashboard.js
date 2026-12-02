/**
 * ==============================================================================
 * SKRIP DASHBOARD ADMINISTRATOR (frontend/admin/js/dashboard.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * File ini mengelola halaman Dashboard bergaya SaaS modern (tema krem-coklat Uncle Jo):
 * 1. 3 Kartu KPI dengan mini dot-matrix sparkline (Pesanan Minggu Ini, Diproses, Belum Bayar).
 * 2. Grafik Dot-Matrix "Performa Omset" (7 Hari / Hari Ini) dengan tooltip real-time.
 * 3. Panel "Menu Terlaris" + ringkasan Total Menu, porsi Tunai & Non-Tunai.
 * 4. Tabel "Pesanan Terbaru" real-time.
 * ==============================================================================
 */

lucide.createIcons();

// 1. Proteksi Sesi Admin
const token = API.getToken();
if (!token) {
  window.location.href = '/admin/login.html';
}

const username = localStorage.getItem('admin_username') || 'Admin';
const displayName = username.charAt(0).toUpperCase() + username.slice(1);
document.getElementById('greetingText').textContent = `Selamat datang, ${displayName}`;
document.getElementById('dateText').textContent = new Date().toLocaleDateString('id-ID', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
});

let cachedDashboard = null;
let activeOmsetPeriod = '7d';

function calcDelta(current, previous) {
  if (previous === 0) {
    return { text: '', cls: '' };
  }
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct > 0) return { text: `▲ +${pct}%`, cls: 'up' };
  if (pct < 0) return { text: `▼ ${pct}%`, cls: 'down' };
  return { text: '0% stabil', cls: '' };
}

/**
 * Merender mini dot-matrix sparkline (7 kolom x 6 titik) di dalam kartu KPI
 */
function renderMiniSparkline(containerId, values, activeClass) {
  const el = document.getElementById(containerId);
  if (!el) return;

  const rows = 6;
  const maxVal = Math.max(...values, 1);

  el.innerHTML = values.map(val => {
    const filledCount = val > 0 ? Math.max(1, Math.round((val / maxVal) * rows)) : 0;
    let dots = '';
    for (let r = 0; r < rows; r++) {
      dots += `<span class="mini-dot ${r < filledCount ? activeClass : ''}"></span>`;
    }
    return `<div class="mini-dot-col">${dots}</div>`;
  }).join('');
}

/**
 * Menyusun slot 7 hari terakhir (YYYY-MM-DD) agar selalu tampil lengkap meski ada hari kosong
 */
function buildLast7DaysSlots(dailyRows) {
  const map = new Map();
  (dailyRows || []).forEach(r => map.set(r.tgl, r));

  const slots = [];
  const today = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    const row = map.get(key) || { jumlah_pesanan: 0, total_omset: 0, omset_tunai: 0, omset_nontunai: 0, diproses: 0, belum_bayar: 0 };
    slots.push({
      key,
      label,
      tooltipLabel: d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }),
      jumlah_pesanan: Number(row.jumlah_pesanan || 0),
      total_omset: Number(row.total_omset || 0),
      tunai: Number(row.omset_tunai || 0),
      nontunai: Number(row.omset_nontunai || 0),
      diproses: Number(row.diproses || 0),
      belum_bayar: Number(row.belum_bayar || 0)
    });
  }
  return slots;
}

function buildLastNMonthsSlots(monthlyRows, count) {
  const map = new Map();
  (monthlyRows || []).forEach(r => map.set(r.bulan, r));

  const slots = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = d.toLocaleDateString('id-ID', { month: 'short' });
    const fullLabel = d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    const row = map.get(key) || { total_omset: 0, omset_tunai: 0, omset_nontunai: 0, jumlah_pesanan: 0 };
    slots.push({
      label,
      tooltipLabel: fullLabel,
      total: Number(row.total_omset || 0),
      tunai: Number(row.omset_tunai || 0),
      nontunai: Number(row.omset_nontunai || 0),
      pesanan: Number(row.jumlah_pesanan || 0)
    });
  }
  return slots;
}

function buildLast30DaysBuckets(dailyRows) {
  const map = new Map();
  (dailyRows || []).forEach(r => map.set(r.tgl, r));

  const today = new Date();
  const buckets = [];
  for (let b = 5; b >= 0; b--) {
    const endOffset = b * 5;
    const startOffset = endOffset + 4;
    let total = 0, tunai = 0, nontunai = 0, pesanan = 0;
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - startOffset);
    const endDate = new Date(today);
    endDate.setDate(today.getDate() - endOffset);

    for (let offset = startOffset; offset >= endOffset; offset--) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const r = map.get(key);
      if (r) {
        total += Number(r.total_omset || 0);
        tunai += Number(r.omset_tunai || 0);
        nontunai += Number(r.omset_nontunai || 0);
        pesanan += Number(r.jumlah_pesanan || 0);
      }
    }

    const sLbl = startDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    const eLbl = endDate.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    buckets.push({
      label: eLbl,
      tooltipLabel: `${sLbl} – ${eLbl}`,
      total,
      tunai,
      nontunai,
      pesanan
    });
  }
  return buckets;
}

function formatAxisRupiah(val) {
  if (val === 0) return 'Rp 0';
  if (val >= 1000000) return `Rp ${(val / 1000000).toFixed(val % 1000000 === 0 ? 0 : 1).replace('.', ',')}jt`;
  if (val >= 1000) return `Rp ${Math.round(val / 1000)}rb`;
  return `Rp ${val}`;
}

/**
 * Menghasilkan path kurva halus monotone cubic spline agar kurva tidak pernah melengkung di bawah 0
 */
function buildSmoothPath(points, baselineY) {
  if (!points.length) return { line: '', area: '' };
  if (points.length === 1) {
    const p = points[0];
    return {
      line: `M ${p.x} ${p.y}`,
      area: `M ${p.x} ${baselineY} L ${p.x} ${p.y} L ${p.x} ${baselineY} Z`
    };
  }

  const n = points.length;
  const dx = [];
  const dy = [];
  const m = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = points[i + 1].x - points[i].x;
    dy[i] = points[i + 1].y - points[i].y;
    m[i] = dx[i] !== 0 ? dy[i] / dx[i] : 0;
  }

  const tangents = new Array(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  let line = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const h = dx[i] / 3;
    const cp1x = p0.x + h;
    const cp1y = Math.min(baselineY, p0.y + tangents[i] * h);
    const cp2x = p1.x - h;
    const cp2y = Math.min(baselineY, p1.y - tangents[i + 1] * h);
    line += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const last = points[n - 1];
  const area = `${line} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${points[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`;
  return { line, area };
}

/**
 * Merender Smooth Area Chart (Tunai vs Non-Tunai) bergaya Stripe / Apple
 */
function renderOmsetChart() {
  if (!cachedDashboard) return;

  const wrapEl = document.getElementById('omsetAreaChart');
  const amountEl = document.getElementById('omsetMainVal');
  const deltaEl = document.getElementById('omsetDeltaVal');
  const pillEl = document.getElementById('omsetSummaryPill');
  if (!wrapEl) return;

  let slots = [];
  if (activeOmsetPeriod === 'today') {
    const hourMap = new Map();
    (cachedDashboard.omset_per_jam || []).forEach(r => hourMap.set(Number(r.jam), r));
    const curHour = new Date().getHours();
    const dataHours = [...hourMap.keys()];
    const endHour = Math.max(15, Math.min(23, Math.max(curHour, dataHours.length ? Math.max(...dataHours) : curHour)));
    const startHour = Math.max(0, endHour - 7);

    for (let h = startHour; h <= endHour; h++) {
      const hLbl = `${String(h).padStart(2, '0')}:00`;
      const r = hourMap.get(h) || {};
      slots.push({
        label: hLbl,
        tooltipLabel: `Hari Ini • ${hLbl} WIB`,
        total: Number(r.total_omset || 0),
        tunai: Number(r.omset_tunai || 0),
        nontunai: Number(r.omset_nontunai || 0),
        pesanan: Number(r.jumlah_pesanan || 0)
      });
    }
    amountEl.textContent = formatRupiah(cachedDashboard.omset_hari_ini || 0);
    const delta = calcDelta(cachedDashboard.omset_hari_ini || 0, cachedDashboard.omset_kemarin || 0);
    deltaEl.className = `merivo-kpi-delta ${delta.cls}`;
    deltaEl.textContent = delta.text ? `${delta.text} vs kemarin` : '';
    pillEl.textContent = `${cachedDashboard.pesanan_hari_ini || 0} pesanan hari ini`;
  } else if (activeOmsetPeriod === '7d') {
    const days = buildLast7DaysSlots(cachedDashboard.omset_per_hari);
    slots = days.map(d => ({
      label: d.label,
      tooltipLabel: d.tooltipLabel,
      total: d.total_omset,
      tunai: d.tunai,
      nontunai: d.nontunai,
      pesanan: d.jumlah_pesanan
    }));
    amountEl.textContent = formatRupiah(cachedDashboard.omset_7_hari || 0);
    const delta = calcDelta(cachedDashboard.omset_7_hari || 0, cachedDashboard.omset_7_hari_lalu || 0);
    deltaEl.className = `merivo-kpi-delta ${delta.cls}`;
    deltaEl.textContent = delta.text ? `${delta.text} vs 7 hari lalu` : '';
    pillEl.textContent = `${cachedDashboard.pesanan_diterima || 0} pesanan diterima`;
  } else if (activeOmsetPeriod === '30d') {
    slots = buildLast30DaysBuckets(cachedDashboard.omset_per_hari);
    amountEl.textContent = formatRupiah(cachedDashboard.omset_30_hari || 0);
    const delta = calcDelta(cachedDashboard.omset_30_hari || 0, cachedDashboard.omset_30_hari_lalu || 0);
    deltaEl.className = `merivo-kpi-delta ${delta.cls}`;
    deltaEl.textContent = delta.text ? `${delta.text} vs 30 hari lalu` : '';
    pillEl.textContent = 'Akumulasi 30 hari terakhir';
  } else if (activeOmsetPeriod === '6m') {
    slots = buildLastNMonthsSlots(cachedDashboard.omset_per_bulan, 6);
    amountEl.textContent = formatRupiah(cachedDashboard.omset_6_bulan || 0);
    const delta = calcDelta(cachedDashboard.omset_6_bulan || 0, cachedDashboard.omset_6_bulan_lalu || 0);
    deltaEl.className = `merivo-kpi-delta ${delta.cls}`;
    deltaEl.textContent = delta.text ? `${delta.text} vs 6 bulan lalu` : '';
    pillEl.textContent = 'Performa 6 bulan terakhir';
  } else {
    slots = buildLastNMonthsSlots(cachedDashboard.omset_per_bulan, 12);
    amountEl.textContent = formatRupiah(cachedDashboard.omset_12_bulan || 0);
    deltaEl.className = 'merivo-kpi-delta';
    deltaEl.textContent = 'Total omset 12 bulan terakhir';
    pillEl.textContent = 'Performa 1 tahun';
  }

  // Dimensi koordinat SVG internal
  const W = 640;
  const H = 220;
  const padL = 58;
  const padR = 16;
  const padT = 14;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baselineY = padT + plotH;

  const rawMax = Math.max(...slots.map(s => Math.max(s.tunai, s.nontunai)), 0);
  let yMax = 100000;
  if (rawMax > 0) {
    const step = rawMax <= 100000 ? 25000 : rawMax <= 500000 ? 100000 : rawMax <= 2000000 ? 500000 : 1000000;
    yMax = Math.ceil(rawMax / step) * step;
  }

  const getX = (idx) => slots.length > 1 ? padL + (idx / (slots.length - 1)) * plotW : padL + plotW / 2;
  const getY = (val) => baselineY - (Math.min(val, yMax) / yMax) * plotH;

  const tunaiPts = slots.map((s, i) => ({ x: getX(i), y: getY(s.tunai) }));
  const nonTunaiPts = slots.map((s, i) => ({ x: getX(i), y: getY(s.nontunai) }));

  const tunaiPath = buildSmoothPath(tunaiPts, baselineY);
  const nonTunaiPath = buildSmoothPath(nonTunaiPts, baselineY);

  // Garis grid horizontal & label sumbu Y (4 tingkat: 0%, 33%, 66%, 100%)
  const yGridHtml = [0, 0.333, 0.666, 1].map(ratio => {
    const y = baselineY - ratio * plotH;
    const val = Math.round((yMax * ratio) / 1000) * 1000;
    return `
      <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" class="area-chart-grid-line" />
      <text x="${padL - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="area-chart-axis-text">${formatAxisRupiah(val)}</text>
    `;
  }).join('');

  // Label sumbu X
  const xLabelsHtml = slots.map((s, i) => `
    <text x="${getX(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="area-chart-axis-text">${s.label}</text>
  `).join('');

  // Titik data kecil pada kedua seri
  const dotsHtml = slots.map((s, i) => `
    <circle cx="${tunaiPts[i].x.toFixed(1)}" cy="${tunaiPts[i].y.toFixed(1)}" r="3.5" fill="#ffffff" stroke="#5c3a1e" stroke-width="2" class="chart-dot-tunai" data-idx="${i}" />
    <circle cx="${nonTunaiPts[i].x.toFixed(1)}" cy="${nonTunaiPts[i].y.toFixed(1)}" r="3.5" fill="#ffffff" stroke="#16a34a" stroke-width="2" class="chart-dot-nontunai" data-idx="${i}" />
  `).join('');

  // Area hover transparan per kolom untuk interaksi mulus
  const colWidth = slots.length > 1 ? plotW / (slots.length - 1) : plotW;
  const hitZonesHtml = slots.map((s, i) => {
    const cx = getX(i);
    const rx = Math.max(padL, cx - colWidth / 2);
    const rw = Math.min(W - padR - rx, colWidth);
    return `<rect x="${rx.toFixed(1)}" y="${padT}" width="${rw.toFixed(1)}" height="${plotH}" fill="transparent" style="cursor:pointer;" data-hover-idx="${i}" />`;
  }).join('');

  wrapEl.innerHTML = `
    <svg class="area-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs>
        <linearGradient id="gradTunai" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#7a4f2a" stop-opacity="0.24" />
          <stop offset="100%" stop-color="#7a4f2a" stop-opacity="0.01" />
        </linearGradient>
        <linearGradient id="gradNonTunai" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#16a34a" stop-opacity="0.20" />
          <stop offset="100%" stop-color="#16a34a" stop-opacity="0.01" />
        </linearGradient>
      </defs>
      ${yGridHtml}
      ${xLabelsHtml}
      <path d="${nonTunaiPath.area}" fill="url(#gradNonTunai)" />
      <path d="${tunaiPath.area}" fill="url(#gradTunai)" />
      <path d="${nonTunaiPath.line}" fill="none" stroke="#16a34a" stroke-width="2.4" stroke-linecap="round" />
      <path d="${tunaiPath.line}" fill="none" stroke="#5c3a1e" stroke-width="2.4" stroke-linecap="round" />
      <line id="chartCrosshair" x1="0" y1="${padT}" x2="0" y2="${baselineY}" class="area-chart-crosshair" />
      ${dotsHtml}
      ${hitZonesHtml}
    </svg>
    <div id="areaChartTooltip" class="area-chart-tooltip"></div>
  `;

  const crosshair = wrapEl.querySelector('#chartCrosshair');
  const tooltip = wrapEl.querySelector('#areaChartTooltip');
  const hitZones = wrapEl.querySelectorAll('[data-hover-idx]');

  hitZones.forEach(zone => {
    zone.addEventListener('mouseenter', () => {
      const idx = Number(zone.dataset.hoverIdx);
      const s = slots[idx];
      const cx = getX(idx);

      crosshair.setAttribute('x1', cx.toFixed(1));
      crosshair.setAttribute('x2', cx.toFixed(1));
      crosshair.classList.add('visible');

      tooltip.innerHTML = `
        <div class="act-title">${s.tooltipLabel || s.label}</div>
        <div class="act-row">
          <span class="act-label">Total Omset</span>
          <span class="act-val">${formatRupiah(s.total)}</span>
        </div>
        <div class="act-row">
          <span class="act-label"><span style="width:7px;height:7px;border-radius:50%;background:#c4894e;display:inline-block;"></span> Tunai</span>
          <span class="act-val">${formatRupiah(s.tunai)}</span>
        </div>
        <div class="act-row">
          <span class="act-label"><span style="width:7px;height:7px;border-radius:50%;background:#4ade80;display:inline-block;"></span> Non-Tunai</span>
          <span class="act-val">${formatRupiah(s.nontunai)}</span>
        </div>
        <div class="act-row" style="margin-top:4px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08);">
          <span class="act-label">Pesanan</span>
          <span class="act-val">${s.pesanan} transaksi</span>
        </div>
      `;

      const pctX = cx / W;
      const wrapWidth = wrapEl.clientWidth || 600;
      const tipW = 190;
      let leftPx = pctX * wrapWidth - tipW / 2;
      leftPx = Math.max(8, Math.min(wrapWidth - tipW - 8, leftPx));
      tooltip.style.left = `${leftPx}px`;
      tooltip.classList.add('visible');
    });
  });

  wrapEl.addEventListener('mouseleave', () => {
    crosshair.classList.remove('visible');
    tooltip.classList.remove('visible');
  });
}

function togglePeriodDropdown(e) {
  e.stopPropagation();
  const dd = document.getElementById('omsetPeriodDropdown');
  if (dd) dd.classList.toggle('open');
}

function selectOmsetPeriod(period, label) {
  activeOmsetPeriod = period;
  const labelEl = document.getElementById('omsetPeriodLabel');
  if (labelEl) labelEl.textContent = label;

  document.querySelectorAll('#omsetPeriodDropdown .custom-dropdown-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.period === period);
  });

  const dd = document.getElementById('omsetPeriodDropdown');
  if (dd) dd.classList.remove('open');

  renderOmsetChart();
  renderTopMenuDonut();
}

/**
 * Merender Donut Chart Interaktif untuk Menu Terlaris sesuai rentang waktu aktif
 */
function renderTopMenuDonut() {
  if (!cachedDashboard) return;
  const container = document.getElementById('topMenuContainer');
  const tagEl = document.getElementById('donutPeriodTag');
  if (!container) return;

  const periodLabels = {
    'today': 'Hari Ini',
    '7d': '7 Hari',
    '30d': '30 Hari',
    '6m': '6 Bulan',
    '12m': '1 Tahun'
  };
  if (tagEl) tagEl.textContent = periodLabels[activeOmsetPeriod] || '7 Hari';

  const rawItems = (cachedDashboard.menu_terlaris || [])
    .map(m => {
      const p = m[activeOmsetPeriod] || { qty: 0, omset: 0 };
      return { nama: m.nama, qty: Number(p.qty || 0), omset: Number(p.omset || 0) };
    })
    .filter(m => m.qty > 0)
    .sort((a, b) => b.qty - a.qty || b.omset - a.omset);

  if (!rawItems.length) {
    container.innerHTML = `
      <div class="donut-svg-wrap">
        <svg class="donut-svg" viewBox="0 0 168 168">
          <circle cx="84" cy="84" r="62" fill="none" stroke="#f0e9e1" stroke-width="22" />
        </svg>
        <div class="donut-center">
          <div class="donut-center-num">0</div>
          <div class="donut-center-label">Belum terjual</div>
        </div>
      </div>
      <div style="font-size:0.78rem;color:var(--text-muted);text-align:center;">Belum ada penjualan pada periode ini.</div>
    `;
    return;
  }

  // Ambil Top 4 + gabungkan sisanya jadi "Lainnya" agar donat tetap bersih & mudah dibaca
  const slices = rawItems.slice(0, 4);
  if (rawItems.length > 4) {
    const rest = rawItems.slice(4);
    slices.push({
      nama: 'Lainnya',
      qty: rest.reduce((s, r) => s + r.qty, 0),
      omset: rest.reduce((s, r) => s + r.omset, 0)
    });
  }

  const palette = ['#3d2411', '#8c5a30', '#c4894e', '#16a34a', '#d8cbbd'];
  const totalQty = slices.reduce((s, x) => s + x.qty, 0);
  const radius = 62;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;
  const slicesSvg = slices.map((item, idx) => {
    const fraction = item.qty / totalQty;
    const rawLen = fraction * circumference;
    const gap = slices.length > 1 ? 3 : 0;
    const dashLen = Math.max(2, rawLen - gap);
    const dashOffset = -cumulativeOffset;
    cumulativeOffset += rawLen;

    return `<circle
      cx="84" cy="84" r="${radius}"
      class="donut-slice"
      stroke="${palette[idx % palette.length]}"
      stroke-dasharray="${dashLen.toFixed(2)} ${(circumference - dashLen).toFixed(2)}"
      stroke-dashoffset="${dashOffset.toFixed(2)}"
      data-donut-idx="${idx}"
    />`;
  }).join('');

  const legendHtml = slices.map((item, idx) => {
    const pct = Math.round((item.qty / totalQty) * 100);
    return `
      <div class="donut-legend-row" data-donut-idx="${idx}">
        <div class="donut-legend-left">
          <span class="donut-legend-swatch" style="background:${palette[idx % palette.length]};"></span>
          <span class="donut-legend-name">${item.nama}</span>
        </div>
        <span class="donut-legend-val">${item.qty}× (${pct}%)</span>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="donut-svg-wrap">
      <svg class="donut-svg" viewBox="0 0 168 168">
        ${slicesSvg}
      </svg>
      <div class="donut-center">
        <div class="donut-center-num" id="donutCenterNum">${totalQty}</div>
        <div class="donut-center-label" id="donutCenterLabel">Total Porsi</div>
        <div class="donut-center-sub" id="donutCenterSub"></div>
      </div>
    </div>
    <div class="donut-legend">
      ${legendHtml}
    </div>
  `;

  const centerNum = container.querySelector('#donutCenterNum');
  const centerLabel = container.querySelector('#donutCenterLabel');
  const centerSub = container.querySelector('#donutCenterSub');
  const sliceEls = container.querySelectorAll('.donut-slice');
  const legendEls = container.querySelectorAll('.donut-legend-row');

  const setActive = (idx) => {
    if (idx === null) {
      sliceEls.forEach(el => el.classList.remove('active', 'dimmed'));
      legendEls.forEach(el => el.classList.remove('active', 'dimmed'));
      centerNum.textContent = totalQty;
      centerLabel.textContent = 'Total Porsi';
      centerSub.textContent = '';
      return;
    }
    const item = slices[idx];
    const pct = Math.round((item.qty / totalQty) * 100);
    sliceEls.forEach((el, i) => {
      el.classList.toggle('active', i === idx);
      el.classList.toggle('dimmed', i !== idx);
    });
    legendEls.forEach((el, i) => {
      el.classList.toggle('active', i === idx);
      el.classList.toggle('dimmed', i !== idx);
    });
    centerNum.textContent = `${pct}%`;
    centerLabel.textContent = item.nama;
    centerSub.textContent = `${item.qty}× • ${formatRupiah(item.omset)}`;
  };

  sliceEls.forEach(el => {
    el.addEventListener('mouseenter', () => setActive(Number(el.dataset.donutIdx)));
    el.addEventListener('mouseleave', () => setActive(null));
  });
  legendEls.forEach(el => {
    el.addEventListener('mouseenter', () => setActive(Number(el.dataset.donutIdx)));
    el.addEventListener('mouseleave', () => setActive(null));
  });
}

document.addEventListener('click', () => {
  const dd = document.getElementById('omsetPeriodDropdown');
  if (dd) dd.classList.remove('open');
});

/**
 * 2. Memuat data ringkasan dashboard dari backend API
 */
async function loadDashboard() {
  try {
    const data = await API.get('/api/orders/dashboard-summary');
    cachedDashboard = data;

    const days7 = buildLast7DaysSlots(data.omset_per_hari);

    // 3 Kartu KPI Atas
    document.getElementById('statMingguIni').textContent = data.pesanan_minggu_ini ?? 0;
    const deltaMingguEl = document.getElementById('deltaMingguIni');
    deltaMingguEl.className = 'merivo-kpi-delta';
    deltaMingguEl.textContent = `${data.pesanan_hari_ini ?? 0} masuk hari ini`;

    const diproses = data.pesanan_diproses ?? 0;
    document.getElementById('statDiproses').textContent = diproses;
    const deltaDipEl = document.getElementById('deltaDiproses');
    deltaDipEl.className = `merivo-kpi-delta ${diproses > 0 ? 'down' : 'up'}`;
    deltaDipEl.textContent = diproses > 0 ? `${diproses} perlu segera disajikan` : 'Semua antrean beres';

    const unpaid = data.pesanan_belum_bayar ?? 0;
    document.getElementById('statBelumBayar').textContent = unpaid;
    const deltaUnpaidEl = document.getElementById('deltaBelumBayar');
    deltaUnpaidEl.className = `merivo-kpi-delta ${unpaid > 0 ? 'down' : 'up'}`;
    deltaUnpaidEl.textContent = unpaid > 0 ? 'Perlu konfirmasi pembayaran' : 'Semua pesanan sudah lunas';

    // Grafik Utama Smooth Area Performa Omset & Donut Chart Menu Terlaris
    renderOmsetChart();
    renderTopMenuDonut();

    const totalPaidOmset = (data.omset_tunai_total || 0) + (data.omset_nontunai_total || 0);
    const tunaiPct = totalPaidOmset > 0 ? Math.round(((data.omset_tunai_total || 0) / totalPaidOmset) * 100) : 0;
    const nonTunaiPct = totalPaidOmset > 0 ? 100 - tunaiPct : 0;
    document.getElementById('statMenuTotal').textContent = data.jumlah_menu ?? 0;
    document.getElementById('statTunaiPct').textContent = `${tunaiPct}%`;
    document.getElementById('statNonTunaiPct').textContent = `${nonTunaiPct}%`;

    // Tabel Pesanan Terbaru
    const container = document.getElementById('recentOrdersContainer');
    const orders = data.pesanan_terbaru || [];

    if (!orders.length) {
      container.innerHTML = `<div style="text-align:center;padding:var(--space-8);color:var(--text-muted);"><i data-lucide="inbox" style="width:32px;height:32px;margin:0 auto var(--space-3) auto;display:block;"></i>Belum ada pesanan.</div>`;
      lucide.createIcons();
      return;
    }

    container.innerHTML = `
      <div class="dash-table-wrap">
        <table class="dash-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Pelanggan</th>
              <th>Meja</th>
              <th>Pembayaran</th>
              <th>Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${orders.map(o => {
              const waktu = new Date(o.tanggal).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
              const isCash = o.metode_pembayaran !== 'nontunai';
              const isPaid = o.status_pembayaran === 'Sudah Bayar';
              const statusClass = o.status === 'Diproses' ? 'badge-diproses' : 'badge-diterima';
              return `
                <tr>
                  <td style="font-weight:600;color:var(--coffee-800);">#${String(o.id).padStart(3, '0')}</td>
                  <td>
                    <div style="font-weight:500;">${o.nama_pelanggan || 'Pelanggan'}</div>
                    <div style="font-size:0.72rem;color:var(--text-muted);">${waktu} WIB</div>
                  </td>
                  <td>Meja ${o.nomor_meja}</td>
                  <td>
                    <span>${isCash ? 'Tunai' : 'Non-Tunai'}</span>
                    <span style="font-size:0.72rem;font-weight:600;color:${isPaid ? '#16a34a' : '#c45e00'};margin-left:4px;">(${o.status_pembayaran || 'Belum Bayar'})</span>
                  </td>
                  <td style="font-weight:600;">${formatRupiah(o.total_harga || 0)}</td>
                  <td><span class="badge ${statusClass}" style="text-transform:none;">● ${o.status}</span></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
    lucide.createIcons();

  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      logout();
      return;
    }
    const container = document.getElementById('recentOrdersContainer');
    container.innerHTML = `
      <div style="text-align:center;padding:var(--space-8);color:var(--text-muted);">
        <i data-lucide="wifi-off" style="width:32px;height:32px;margin:0 auto var(--space-3) auto;display:block;"></i>
        <div style="margin-bottom:var(--space-3);">Gagal memuat data dashboard.</div>
        <button onclick="loadDashboard()" class="btn btn-secondary btn-sm" style="width:auto;">Coba Lagi</button>
      </div>`;
    lucide.createIcons();
  }
}

/**
 * 3. Fungsi Logout Administrator
 */
function logout() {
  API.removeToken();
  window.location.href = '/admin/login.html';
}

loadDashboard();
setInterval(loadDashboard, 15000);
