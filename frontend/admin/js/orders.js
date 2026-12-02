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

// Deteksi filter otomatis dari parameter URL (misal klik kartu "Belum Bayar" dari Dashboard)
const urlFilter = new URLSearchParams(window.location.search).get('filter');
if (urlFilter === 'belum-bayar') {
  filterAktif = 'Belum Bayar';
  document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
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
  document.querySelectorAll('.filter-tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  renderOrders();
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
  ['Diproses', 'Diterima'].forEach(s => {
    const count = allOrders.filter(o => o.status === s).length;
    const el = document.getElementById(`badge-${s}`);
    if (el) el.textContent = count > 0 ? count : '';
  });
  const unpaidCount = allOrders.filter(o => o.status_pembayaran !== 'Sudah Bayar').length;
  const unpaidEl = document.getElementById('badge-BelumBayar');
  if (unpaidEl) unpaidEl.textContent = unpaidCount > 0 ? unpaidCount : '';
}

/**
 * 4. Merender kartu antrean pesanan
 */
function renderOrders() {
  const container = document.getElementById('ordersContainer');
  let filtered = filterAktif === 'Belum Bayar'
    ? allOrders.filter(o => o.status_pembayaran !== 'Sudah Bayar')
    : allOrders.filter(o => o.status === filterAktif);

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
    const tgl   = new Date(order.tanggal).toLocaleDateString('id-ID', { day:'numeric', month:'short' });

    // Merender detail item
    const itemsHtml = (order.items || []).map(item => {
      const vText = item.varian ? ` (${item.varian})` : '';
      return `<div class="order-item-row">
        <span>${item.nama}${vText} <strong style="color:var(--coffee-600)">×${item.qty}</strong></span>
        <span style="font-weight:600;">${formatRupiah(item.subtotal)}</span>
      </div>`;
    }).join('');

    const totalHarga = (order.items || []).reduce((sum, item) => sum + Number(item.subtotal || 0), 0);

    const actionBtn = cfg.nextStatus ? `
      <button onclick="event.stopPropagation(); updateStatus(${order.id}, '${cfg.nextStatus}')" class="btn ${cfg.btnClass} btn-sm" style="width:auto;">
        <i data-lucide="${cfg.nextIcon}" style="width:14px;height:14px;"></i>
        ${cfg.nextLabel}
      </button>` : '';

    const paymentMethodText = order.metode_pembayaran === 'nontunai' ? '💳 Non-Tunai' : '💵 Tunai';
    const paymentStatusText = order.status_pembayaran || 'Belum Bayar';
    
    let paymentBadgeClass = 'badge-menunggu';
    if (order.status_pembayaran === 'Sudah Bayar') {
      paymentBadgeClass = 'badge-selesai';
    } else if (order.status_pembayaran === 'Gagal') {
      paymentBadgeClass = 'badge-diproses'; 
    }

    const markPaidBtn = (order.status_pembayaran !== 'Sudah Bayar') ? `
      <button onclick="event.stopPropagation(); markOrderPaid(${order.id})" class="btn btn-secondary btn-sm" style="width:auto;font-size:0.75rem;padding:4px 10px;margin-right:8px;background:#fdf2e9;color:#b06222;border-color:#f5c299;display:inline-flex;align-items:center;gap:4px;">
        <i data-lucide="check" style="width:12px;height:12px;"></i> Lunas
      </button>` : '';

    return `
      <div class="order-card order-card-clickable" style="border-color:${cfg.cardBorder};" onclick="openOrderDetail(${order.id})" title="Klik untuk melihat rincian pesanan">
        <div class="order-card-header" style="align-items:flex-start;">
          <div>
            <div style="display:flex;align-items:center;gap:var(--space-3);flex-wrap:wrap;">
              <div class="order-queue-num">#${String(order.id).padStart(3,'0')}</div>
              <span class="badge ${cfg.badgeClass}">${order.status}</span>
            </div>
            <div class="order-card-meta" style="margin-top:4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap;line-height:1.4;">
              <span><strong>${order.nama_pelanggan || 'Pelanggan'}</strong> &bull; Meja ${order.nomor_meja} &bull; ${tgl}, ${waktu}</span>
              <span style="font-weight:600;color:var(--text-muted);font-size:0.75rem;">${paymentMethodText}</span>
              <span class="badge ${paymentBadgeClass}" style="font-size:0.68rem;padding:2px 8px;text-transform:none;">${paymentStatusText}</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
            ${actionBtn}
            <span class="order-card-open-hint" title="Lihat detail pesanan">
              <i data-lucide="arrow-up-right" style="width:15px;height:15px;"></i>
            </span>
          </div>
        </div>
        <div class="order-card-body">${itemsHtml || '<p style="color:var(--text-muted);font-size:0.85rem;">Detail item tidak tersedia.</p>'}</div>
        <div class="order-card-footer">
          <div>
            <div class="order-total-label">Total Tagihan</div>
            <div class="order-total-value">${formatRupiah(totalHarga)}</div>
          </div>
          <div style="display:flex;align-items:center;">
            ${markPaidBtn}
            ${order.status === 'Diterima' ? '<span style="font-size:0.78rem;color:var(--status-ready-text);font-weight:600;">✓ Pesanan diterima</span>' : ''}
          </div>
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
setInterval(loadOrders, 30000);
