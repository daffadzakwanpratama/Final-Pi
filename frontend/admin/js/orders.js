/**
 * ==============================================================================
 * SKRIP ANTREAN PESANAN ADMINISTRATOR (frontend/admin/js/orders.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * File ini mengelola antrean pesanan di panel Kasir/Admin:
 * 1. Proteksi sesi Admin via JWT Token.
 * 2. Mengurutkan pesanan (FIFO untuk antrean aktif Menunggu->Diproses->Siap).
 * 3. Memperbarui status pesanan secara linier (`API.patch('/api/orders/:id/status')`).
 * 4. Menandai pesanan lunas tunai (`API.post('/api/orders/:id/mark-paid')`).
 * 5. Auto-refresh antrean pesanan setiap 30 detik.
 * ==============================================================================
 */

lucide.createIcons();

// 1. Validasi Sesi Admin
const token = API.getToken();
if (!token) { 
  window.location.href = '/admin/login.html'; 
}

let allOrders = [];
let filterAktif = 'Diproses';
let filterPembayaran = 'semua'; // 'semua' | 'tunai' | 'nontunai'
let filterTanggal = ''; // 'YYYY-MM-DD' atau kosong (semua tanggal)
let searchQuery = '';

// Deteksi filter otomatis dari parameter URL (misal klik kartu "Belum Bayar" dari Dashboard)
const urlFilter = new URLSearchParams(window.location.search).get('filter');
if (urlFilter === 'belum-bayar') {
  filterAktif = 'Belum Bayar';
  document.querySelectorAll('.orders-clean-tab').forEach(t => t.classList.remove('active'));
  const unpaidTab = document.getElementById('tab-BelumBayar');
  if (unpaidTab) unpaidTab.classList.add('active');
}

// Konfigurasi Visual Status Pesanan (2 Status: Diproses -> Diterima)
const statusConfig = {
  'Diproses': {
    badgeClass:  'badge-diproses',
    nextStatus:  'Diterima',
    nextLabel:   'Tandai Diterima',
    nextIcon:    'check-circle-2',
    btnClass:    'btn-success',
    cardBorder:  'var(--status-process-border)',
  },
  'Diterima': {
    badgeClass:  'badge-diterima',
    nextStatus:  null,
    nextLabel:   null,
    nextIcon:    null,
    btnClass:    null,
    cardBorder:  'var(--status-ready-border)',
  },
};

/**
 * Mengubah filter status antrean di UI
 */
function setFilter(status, el) {
  filterAktif = status;
  document.querySelectorAll('.orders-clean-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  renderOrders();
}

function setPaymentFilter(method, el) {
  filterPembayaran = method;
  document.querySelectorAll('.pay-seg-btn').forEach(b => b.classList.remove('active'));
  el.classList.add('active');
  updateBadges();
  renderOrders();
}

function onSearchOrders(val) {
  searchQuery = (val || '').trim().toLowerCase();
  renderOrders();
}

/* --- Custom Calendar Date Picker --- */
let calViewYear = new Date().getFullYear();
let calViewMonth = new Date().getMonth();

function formatDateKey(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function toLocalDateKey(tanggalStr) {
  const d = new Date(tanggalStr);
  return formatDateKey(d.getFullYear(), d.getMonth(), d.getDate());
}

function toggleCalendar(e) {
  e.stopPropagation();
  const picker = document.getElementById('orderCalPicker');
  if (!picker) return;
  const willOpen = !picker.classList.contains('open');
  picker.classList.toggle('open', willOpen);
  if (willOpen) renderCalendar();
}

function changeCalMonth(delta) {
  calViewMonth += delta;
  if (calViewMonth < 0) { calViewMonth = 11; calViewYear--; }
  if (calViewMonth > 11) { calViewMonth = 0; calViewYear++; }
  renderCalendar();
}

function renderCalendar() {
  const monthLabel = document.getElementById('calMonthLabel');
  const daysGrid = document.getElementById('calDaysGrid');
  if (!monthLabel || !daysGrid) return;

  const refDate = new Date(calViewYear, calViewMonth, 1);
  monthLabel.textContent = refDate.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });

  const firstWeekday = refDate.getDay();
  const daysInMonth = new Date(calViewYear, calViewMonth + 1, 0).getDate();
  const todayKey = toLocalDateKey(new Date());
  const datesWithOrders = new Set(allOrders.map(o => toLocalDateKey(o.tanggal)));

  let html = '';
  for (let i = 0; i < firstWeekday; i++) {
    html += '<button type="button" class="cal-day empty" tabindex="-1"></button>';
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const key = formatDateKey(calViewYear, calViewMonth, day);
    const isToday = key === todayKey;
    const isSelected = key === filterTanggal;
    const hasOrders = datesWithOrders.has(key);
    const classes = ['cal-day', isToday ? 'today' : '', isSelected ? 'selected' : ''].filter(Boolean).join(' ');
    html += `<button type="button" class="${classes}" onclick="selectDate('${key}')">
      <span>${day}</span>
      ${hasOrders ? '<span class="cal-day-dot"></span>' : ''}
    </button>`;
  }

  daysGrid.innerHTML = html;
}

function selectDate(dateKey) {
  filterTanggal = dateKey || '';
  const picker = document.getElementById('orderCalPicker');
  const labelEl = document.getElementById('calTriggerLabel');

  if (filterTanggal) {
    const [y, m, d] = filterTanggal.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    calViewYear = y;
    calViewMonth = m - 1;
    if (labelEl) labelEl.textContent = dt.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
    if (picker) picker.classList.add('has-date');
  } else {
    if (labelEl) labelEl.textContent = 'Semua Tanggal';
    if (picker) picker.classList.remove('has-date');
  }

  if (picker) picker.classList.remove('open');
  updateBadges();
  renderOrders();
}

function pickQuickDate(type) {
  const d = new Date();
  if (type === 'yesterday') d.setDate(d.getDate() - 1);
  selectDate(formatDateKey(d.getFullYear(), d.getMonth(), d.getDate()));
}

function clearDateFilter(e) {
  if (e) e.stopPropagation();
  selectDate('');
}

document.addEventListener('click', () => {
  const picker = document.getElementById('orderCalPicker');
  if (picker) picker.classList.remove('open');
});

function matchPaymentMethod(order) {
  if (filterTanggal && toLocalDateKey(order.tanggal) !== filterTanggal) return false;
  if (filterPembayaran === 'semua') return true;
  if (filterPembayaran === 'nontunai') return order.metode_pembayaran === 'nontunai';
  return order.metode_pembayaran !== 'nontunai';
}

/**
 * 2. Mengambil seluruh pesanan dari API backend
 */
async function loadOrders() {
  try {
    allOrders = await API.get('/api/orders');
    updateBadges();
    renderOrders();
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      logout();
      return;
    }
    document.getElementById('ordersContainer').innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:var(--space-12);color:var(--text-muted);">
        <i data-lucide="wifi-off" style="width:32px;height:32px;margin:0 auto var(--space-3) auto;display:block;"></i>
        Gagal memuat data. Coba refresh.
      </div>`;
    lucide.createIcons();
  }
}

/**
 * 3. Memperbarui badge penunjuk jumlah pesanan aktif pada tab filter
 */
function updateBadges() {
  const scoped = allOrders.filter(matchPaymentMethod);
  ['Diproses', 'Diterima'].forEach(s => {
    const count = scoped.filter(o => o.status === s).length;
    const el = document.getElementById(`badge-${s}`);
    if (el) el.textContent = count > 0 ? count : '';
  });
  const unpaidCount = scoped.filter(o => o.status_pembayaran !== 'Sudah Bayar').length;
  const unpaidEl = document.getElementById('badge-BelumBayar');
  if (unpaidEl) unpaidEl.textContent = unpaidCount > 0 ? unpaidCount : '';
}

/**
 * 4. Merender kartu antrean pesanan
 */
function renderOrders() {
  const container = document.getElementById('ordersContainer');
  let filtered = allOrders.filter(matchPaymentMethod);

  filtered = filterAktif === 'Belum Bayar'
    ? filtered.filter(o => o.status_pembayaran !== 'Sudah Bayar')
    : filtered.filter(o => o.status === filterAktif);

  if (searchQuery) {
    filtered = filtered.filter(o => {
      const idStr = `#${String(o.id).padStart(3, '0')}`;
      const rawId = String(o.id);
      const nama = (o.nama_pelanggan || '').toLowerCase();
      const meja = `meja ${o.nomor_meja}`.toLowerCase();
      const itemNames = (o.items || []).map(i => (i.nama || '').toLowerCase()).join(' ');
      return nama.includes(searchQuery) ||
        meja.includes(searchQuery) ||
        String(o.nomor_meja).toLowerCase().includes(searchQuery) ||
        idStr.includes(searchQuery) ||
        rawId.includes(searchQuery) ||
        itemNames.includes(searchQuery);
    });
  }

  // Mengurutkan: Pesanan Diproses di atas (FIFO), Pesanan Diterima di bawah (terbaru dulu)
  const urutan = ['Diproses', 'Diterima'];
  filtered = [...filtered].sort((a, b) => {
    const rankA = urutan.indexOf(a.status);
    const rankB = urutan.indexOf(b.status);
    if (rankA !== rankB) return rankA - rankB;
    if (a.status === 'Diterima') return new Date(b.tanggal) - new Date(a.tanggal);
    return new Date(a.tanggal) - new Date(b.tanggal);
  });

  if (!filtered.length) {
    container.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:var(--space-12);color:var(--text-muted);">
        <i data-lucide="inbox" style="width:40px;height:40px;margin:0 auto var(--space-4) auto;display:block;"></i>
        <div style="font-weight:600;margin-bottom:4px;">Tidak ada pesanan</div>
        <div style="font-size:0.82rem;">Belum ada pesanan dengan status "${filterAktif}".</div>
      </div>`;
    lucide.createIcons();
    return;
  }

  container.innerHTML = filtered.map(order => {
    const cfg   = statusConfig[order.status] || statusConfig['Diproses'];
    const waktu = new Date(order.tanggal).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const tgl   = new Date(order.tanggal).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
    const items = order.items || [];
    const totalHarga = items.reduce((sum, item) => sum + Number(item.subtotal || 0), 0);

    const visibleItems = items.slice(0, 3);
    const extraCount = items.length - visibleItems.length;

    const itemsHtml = visibleItems.map(item => {
      const vText = item.varian ? ` (${item.varian})` : '';
      return `
        <div class="pos-item-line">
          <div class="pos-item-left">
            <span class="pos-item-qty">${item.qty}×</span>
            <span class="pos-item-name">${item.nama || 'Menu'}${vText}</span>
          </div>
          <span class="pos-item-price">${formatRupiah(item.subtotal)}</span>
        </div>`;
    }).join('') + (extraCount > 0 ? `<div style="font-size:0.74rem;color:var(--text-muted);padding-left:30px;">+${extraCount} menu lainnya</div>` : '');

    const isPaid = order.status_pembayaran === 'Sudah Bayar';
    const methodLabel = order.metode_pembayaran === 'nontunai' ? 'Non-Tunai' : 'Tunai';

    const markPaidBtn = !isPaid ? `
      <button onclick="event.stopPropagation(); markOrderPaid(${order.id})" class="btn btn-secondary btn-sm" style="width:auto;font-size:0.75rem;padding:5px 11px;border-radius:8px;">
        Lunas
      </button>` : '';

    const acceptBtn = cfg.nextStatus ? `
      <button onclick="event.stopPropagation(); updateStatus(${order.id}, '${cfg.nextStatus}')" class="btn btn-primary btn-sm" style="width:auto;font-size:0.75rem;padding:5px 12px;border-radius:8px;">
        Terima
      </button>` : '';

    const footerRightHtml = (markPaidBtn || acceptBtn)
      ? `<div class="pos-footer-actions">${markPaidBtn}${acceptBtn}</div>`
      : `<span style="font-size:0.75rem;color:var(--text-muted);">${tgl}, ${waktu}</span>`;

    return `
      <div class="pos-order-card" onclick="openOrderDetail(${order.id})" title="Klik untuk melihat rincian pesanan">
        <div class="pos-card-top">
          <div class="pos-card-id-group">
            <span class="pos-card-table">Meja ${order.nomor_meja}</span>
            <span class="pos-card-num">#${String(order.id).padStart(3, '0')}</span>
          </div>
          <div class="pos-card-right-meta">
            <span class="pos-status-dot ${order.status === 'Diterima' ? 'done' : ''}">${order.status}</span>
            <span class="pos-card-arrow">
              <i data-lucide="arrow-up-right" style="width:15px;height:15px;"></i>
            </span>
          </div>
        </div>

        <div class="pos-card-sub">
          <span>${order.nama_pelanggan || 'Pelanggan'} &middot; ${methodLabel} &middot; ${tgl}, ${waktu}</span>
          <span class="pos-pay-state ${isPaid ? 'paid' : 'unpaid'}">${isPaid ? 'Lunas' : (order.status_pembayaran || 'Belum Bayar')}</span>
        </div>

        <div class="pos-card-items">
          ${itemsHtml || '<div style="font-size:0.82rem;color:var(--text-muted);">Detail item tidak tersedia.</div>'}
        </div>

        <div class="pos-card-footer">
          <span class="pos-total-amount">${formatRupiah(totalHarga)}</span>
          ${footerRightHtml}
        </div>
      </div>`;
  }).join('');
  lucide.createIcons();
}

/**
 * 4b. Membuka modal rincian detail pesanan saat kartu diklik
 */
function openOrderDetail(orderId) {
  const order = allOrders.find(o => o.id === orderId);
  if (!order) return;

  const modal = document.getElementById('orderDetailModal');
  const idEl = document.getElementById('detailModalId');
  const statusEl = document.getElementById('detailModalStatus');
  const bodyEl = document.getElementById('detailModalBody');
  const footerEl = document.getElementById('detailModalFooter');

  const cfg = statusConfig[order.status] || statusConfig['Diproses'];
  const dt = new Date(order.tanggal);
  const tglLengkap = dt.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const jam = dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });

  const isPaid = order.status_pembayaran === 'Sudah Bayar';
  const isCash = order.metode_pembayaran !== 'nontunai';
  const items = order.items || [];
  const totalQty = items.reduce((s, i) => s + Number(i.qty || 0), 0);
  const totalHarga = items.reduce((s, i) => s + Number(i.subtotal || 0), 0);

  idEl.textContent = `#${String(order.id).padStart(3, '0')}`;
  statusEl.className = `badge ${cfg.badgeClass}`;
  statusEl.textContent = order.status;

  const itemsHtml = items.map(item => {
    const qty = Number(item.qty || 1);
    const sub = Number(item.subtotal || 0);
    const unit = qty > 0 ? Math.round(sub / qty) : sub;
    const varianPill = item.varian
      ? `<span style="font-size:0.68rem;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--coffee-100);color:var(--coffee-700);margin-left:6px;">${item.varian}</span>`
      : '';
    return `
      <div class="order-detail-item-row">
        <div>
          <div style="font-size:0.88rem;font-weight:600;color:var(--text-primary);">${item.nama || 'Menu'}${varianPill}</div>
          <div style="font-size:0.75rem;color:var(--text-muted);margin-top:2px;">${formatRupiah(unit)} × ${qty}</div>
        </div>
        <div style="font-size:0.88rem;font-weight:600;color:var(--text-primary);white-space:nowrap;">${formatRupiah(sub)}</div>
      </div>
    `;
  }).join('');

  bodyEl.innerHTML = `
    <div class="order-detail-meta-grid">
      <div>
        <div class="odm-label">Pelanggan</div>
        <div class="odm-val">${order.nama_pelanggan || 'Pelanggan'}</div>
      </div>
      <div>
        <div class="odm-label">Nomor Meja</div>
        <div class="odm-val">Meja ${order.nomor_meja}</div>
      </div>
      <div>
        <div class="odm-label">Waktu Pesan</div>
        <div class="odm-val">${tglLengkap}, ${jam} WIB</div>
      </div>
      <div>
        <div class="odm-label">Pembayaran</div>
        <div class="odm-val" style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span>${isCash ? 'Tunai' : 'Non-Tunai'}</span>
          <span class="badge ${isPaid ? 'badge-diterima' : 'badge-menunggu'}" style="font-size:0.68rem;padding:2px 7px;text-transform:none;">${order.status_pembayaran || 'Belum Bayar'}</span>
        </div>
      </div>
      ${order.midtrans_order_id ? `
      <div style="grid-column:1/-1;padding-top:6px;border-top:1px solid #e7ded4;">
        <div class="odm-label">ID Transaksi Midtrans</div>
        <div class="odm-val" style="font-size:0.76rem;color:var(--text-secondary);word-break:break-all;">${order.midtrans_order_id}</div>
      </div>` : ''}
    </div>

    <div style="font-size:0.76rem;font-weight:600;color:var(--text-muted);margin-bottom:10px;display:flex;justify-content:space-between;">
      <span>Daftar Menu</span>
      <span>${totalQty} item</span>
    </div>

    <div class="order-detail-items">
      ${itemsHtml || '<div style="font-size:0.84rem;color:var(--text-muted);">Detail item tidak tersedia.</div>'}
    </div>

    <div class="order-detail-total">
      <span style="font-size:0.88rem;font-weight:600;color:var(--text-secondary);">Total Pembayaran</span>
      <span style="font-size:1.18rem;font-weight:700;color:var(--coffee-900);">${formatRupiah(totalHarga)}</span>
    </div>
  `;

  let footerButtons = '';
  if (!isPaid) {
    footerButtons += `
      <button type="button" class="btn btn-secondary btn-sm" style="width:auto;background:#fdf2e9;color:#b06222;border-color:#f5c299;" onclick="closeOrderDetail(); markOrderPaid(${order.id});">
        <i data-lucide="check" style="width:14px;height:14px;"></i> Tandai Lunas
      </button>`;
  }
  if (cfg.nextStatus) {
    footerButtons += `
      <button type="button" class="btn btn-success btn-sm" style="width:auto;" onclick="closeOrderDetail(); updateStatus(${order.id}, '${cfg.nextStatus}');">
        <i data-lucide="check-circle-2" style="width:14px;height:14px;"></i> ${cfg.nextLabel}
      </button>`;
  }
  footerButtons += `<button type="button" class="btn btn-secondary btn-sm" style="width:auto;" onclick="closeOrderDetail()">Tutup</button>`;
  footerEl.innerHTML = footerButtons;

  modal.classList.add('show');
  lucide.createIcons();
}

function closeOrderDetail() {
  const modal = document.getElementById('orderDetailModal');
  if (modal) modal.classList.remove('show');
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeOrderDetail();
});

/**
 * 5. Mengubah status antrean pesanan
 */
async function updateStatus(orderId, newStatus) {
  try {
    await API.patch(`/api/orders/${orderId}/status`, { status: newStatus });
    showToast(`Status pesanan diubah ke "${newStatus}".`, 'success');
    loadOrders();
  } catch (err) {
    showToast('Gagal mengubah status pesanan: ' + err.message, 'error');
  }
}

/**
 * 6. Menandai pesanan lunas secara manual oleh kasir
 */
async function markOrderPaid(orderId) {
  const confirmed = await showConfirm({
    title: 'Tandai Sudah Bayar?',
    message: 'Pesanan ini akan ditandai sebagai Lunas / Sudah Bayar.',
    confirmText: 'Ya, Lunas',
    cancelText: 'Batal',
    variant: 'primary'
  });
  if (!confirmed) return;
  try {
    await API.post(`/api/orders/${orderId}/mark-paid`);
    showToast('Pesanan berhasil ditandai Lunas.', 'success');
    loadOrders();
  } catch (err) {
    showToast('Gagal menandai lunas: ' + err.message, 'error');
  }
}

/**
 * 7. Logout Admin
 */
function logout() {
  localStorage.removeItem('admin_token');
  localStorage.removeItem('admin_username');
  window.location.href = '/admin/login.html';
}

/**
 * 8. Menghapus seluruh data pesanan dengan konfirmasi ganda
 */
async function clearTodayOrders() {
  const confirmed = await showConfirm({
    title: 'Hapus Semua Pesanan?',
    message: 'Seluruh data pesanan akan dihapus permanen. Tindakan ini tidak dapat dibatalkan.',
    confirmText: 'Hapus Semua',
    cancelText: 'Batal',
    variant: 'danger'
  });
  if (!confirmed) return;
  try {
    const res = await API.delete('/api/orders/today');
    showToast(res.pesan || 'Seluruh pesanan berhasil dibersihkan.', 'success');
    loadOrders();
  } catch (err) {
    showToast('Gagal menghapus pesanan hari ini: ' + err.message, 'error');
  }
}

loadOrders();

/**
 * 9. Koneksi Real-Time Ringan via Server-Sent Events (SSE)
 * Pesanan baru langsung muncul seketika tanpa polling terus-menerus ke database.
 * Dilengkapi fallback hemat (hanya aktif jika SSE putus & tab sedang dilihat).
 */
let orderEventSource = null;
let fallbackInterval = null;

function setLiveBadge(isConnected) {
  const pill = document.getElementById('liveStatusPill');
  if (!pill) return;
  if (isConnected) {
    pill.style.background = '#f0fdf4';
    pill.style.borderColor = '#bbf7d0';
    pill.style.color = '#15803d';
    pill.innerHTML = '<span style="width:7px;height:7px;border-radius:50%;background:#16a34a;"></span> Live';
  } else {
    pill.style.background = '#fff8f0';
    pill.style.borderColor = '#ffd8a8';
    pill.style.color = '#c45e00';
    pill.innerHTML = '<span style="width:7px;height:7px;border-radius:50%;background:#d97706;"></span> Menyambung...';
  }
}

function connectOrderStream() {
  if (typeof EventSource === 'undefined') {
    startLightFallback();
    return;
  }

  const jwt = API.getToken();
  if (!jwt) return;

  orderEventSource = new EventSource(`/api/orders/stream?token=${encodeURIComponent(jwt)}`);

  orderEventSource.addEventListener('connected', () => {
    setLiveBadge(true);
    if (fallbackInterval) {
      clearInterval(fallbackInterval);
      fallbackInterval = null;
    }
  });

  orderEventSource.addEventListener('new_order', (e) => {
    try {
      const payload = JSON.parse(e.data || '{}');
      const idStr = payload.id ? `#${String(payload.id).padStart(3, '0')}` : '';
      showToast(`Pesanan baru ${idStr} masuk dari Meja ${payload.nomor_meja || '—'}!`, 'info', 4000);
    } catch (_) {}
    loadOrders();
  });

  orderEventSource.addEventListener('order_updated', () => {
    loadOrders();
  });

  orderEventSource.onerror = () => {
    setLiveBadge(false);
    // Fallback hemat hanya saat tab aktif (misal jika hosting serverless menutup SSE)
    startLightFallback();
  };
}

function startLightFallback() {
  if (fallbackInterval) return;
  fallbackInterval = setInterval(() => {
    if (document.visibilityState === 'visible') {
      loadOrders();
    }
  }, 20000);
}

// Refresh otomatis sekali saat admin kembali membuka tab browser
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    loadOrders();
  }
});

window.addEventListener('beforeunload', () => {
  if (orderEventSource) orderEventSource.close();
  if (fallbackInterval) clearInterval(fallbackInterval);
});

connectOrderStream();
