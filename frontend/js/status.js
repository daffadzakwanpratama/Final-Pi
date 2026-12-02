/**
 * ==============================================================================
 * SKRIP PEMANTAUAN STATUS PESANAN PELANGGAN (frontend/js/status.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * Skrip ini menyediakan pemantauan status pesanan real-time bagi pelanggan:
 * 1. Mengambil ID pesanan dari query parameter URL (`?id=XXX`).
 * 2. Melakukan Polling HTTP otomatis setiap 10 detik ke `/api/orders/:id/status`.
 * 3. Memperbarui progress tracker status (Menunggu -> Diproses -> Siap -> Selesai).
 * 4. Menyediakan tombol Bayar Ulang (Midtrans Snap) jika pembayaran online belum lunas.
 * ==============================================================================
 */

// 1. Inisialisasi Parameter Halaman
const urlParams = new URLSearchParams(window.location.search);
const orderId = urlParams.get('id');

if (!orderId) { 
  window.location.href = 'menu.html'; 
}

document.getElementById('orderIdText').textContent = `#${orderId}`;
ActiveOrders.add(orderId);
lucide.createIcons();

let statusCountdownInterval = null;

function renderMultiOrderSwitcher() {
  const wrap = document.getElementById('multiOrderSwitcher');
  const tabs = document.getElementById('multiOrderTabs');
  if (!wrap || !tabs) return;

  const list = ActiveOrders.getAll();
  if (list.length <= 1) {
    wrap.style.display = 'none';
    return;
  }

  wrap.style.display = 'block';
  tabs.innerHTML = list.map((entry, idx) => {
    const isCurrent = String(entry.id) === String(orderId);
    const numLabel = list.length - idx;
    return `
      <a href="status.html?id=${entry.id}" style="
        display:inline-flex;align-items:center;gap:6px;
        padding:7px 14px;border-radius:999px;font-size:0.8rem;font-weight:600;
        text-decoration:none;transition:var(--transition);
        background:${isCurrent ? 'var(--coffee-900)' : 'var(--surface-white)'};
        color:${isCurrent ? '#ffffff' : 'var(--coffee-800)'};
        border:1.5px solid ${isCurrent ? 'var(--coffee-900)' : 'var(--border)'};
        box-shadow:var(--shadow-xs);
      ">
        Pesanan ${numLabel} <span style="opacity:${isCurrent ? '0.8' : '0.6'};">#${entry.id}</span>
      </a>
    `;
  }).join('');
}

renderMultiOrderSwitcher();

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function startCompletionCountdown() {
  const box = document.getElementById('orderCountdownBox');
  const valEl = document.getElementById('orderCountdownVal');
  const textEl = document.getElementById('orderCountdownText');
  if (!box || !valEl || !textEl) return;

  const entry = ActiveOrders.getEntry(orderId);
  let expiresAt = entry && entry.expiresAt ? Number(entry.expiresAt) : 0;
  if (!expiresAt) {
    expiresAt = Date.now() + 60 * 60 * 1000; // 1 jam per masing-masing pesanan
    ActiveOrders.setExpiresAt(orderId, expiresAt);
  }

  box.style.display = 'flex';

  const tick = () => {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) {
      clearInterval(statusCountdownInterval);
      statusCountdownInterval = null;
      ActiveOrders.remove(orderId);
      renderMultiOrderSwitcher();
      textEl.textContent = 'Masa pintasan status pesanan (1 jam) telah berakhir. Terima kasih sudah berkunjung!';
      return;
    }
    valEl.textContent = formatCountdown(remaining);
  };

  tick();
  if (statusCountdownInterval) clearInterval(statusCountdownInterval);
  statusCountdownInterval = setInterval(tick, 1000);
}

/**
 * 2. Mengambil data status pesanan terbaru dari API backend
 * @param {boolean} [isManualCheck=false] - True jika dipicu oleh klik tombol "Cek Status Pembayaran"
 */
async function dapatkanStatus(isManualCheck = false) {
  const btnCek = document.getElementById('btnCekPembayaran');
  if (isManualCheck && btnCek) {
    btnCek.disabled = true;
    btnCek.innerHTML = '<i data-lucide="loader-circle" style="width:15px; height:15px;"></i> Mengecek status pembayaran...';
    lucide.createIcons();
  }

  try {
    const data = await API.get(`/api/orders/${orderId}/status`);
    perbaruiUI(data);

    if (isManualCheck && data.order) {
      const sp = data.order.status_pembayaran;
      if (sp === 'Sudah Bayar') {
        showToast('Pembayaran berhasil! Pesanan Anda sudah berstatus Lunas.', 'success');
      } else if (sp === 'Gagal') {
        showToast('Pembayaran gagal atau kedaluwarsa. Klik "Bayar Sekarang" untuk mencoba lagi.', 'error');
      } else {
        showToast('Pembayaran belum masuk. Pastikan transaksi sudah diselesaikan di aplikasi/simulator.', 'info');
      }
    }
  } catch (err) {
    if (isManualCheck) {
      showToast('Gagal mengecek status pembayaran. Periksa koneksi Anda.', 'error');
    } else {
      document.getElementById('statusAlertBox').innerHTML =
        `<span style="color:var(--status-waiting-text)">Koneksi terputus. Mencoba menghubungkan kembali...</span>`;
    }
  } finally {
    if (isManualCheck && btnCek) {
      btnCek.disabled = false;
      btnCek.innerHTML = '<i data-lucide="refresh-cw" style="width:15px; height:15px;"></i> Cek Status Pembayaran';
      lucide.createIcons();
    }
  }
}

/**
 * 3. Memperbarui UI berdasarkan data pesanan & pembayaran terbaru
 */
function perbaruiUI(data) {
  const order = data.order;
  const items = data.items;

  // Format waktu lokal (WIB)
  const waktu = new Date(order.tanggal).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  document.getElementById('waktuText').textContent = `${order.nama_pelanggan || 'Pelanggan'} • Meja ${order.nomor_meja} • Pukul ${waktu} WIB`;
  document.getElementById('mejaBadge').textContent = `Meja ${order.nomor_meja}`;

  // Memperbarui Kartu Pembayaran
  if (order.metode_pembayaran) {
    document.getElementById('pembayaranCard').style.display = 'block';
    document.getElementById('metodePembayaranVal').textContent = order.metode_pembayaran === 'nontunai' ? 'Non-Tunai (Online)' : 'Tunai di Kasir';

    const pBadge = document.getElementById('statusPembayaranBadge');
    pBadge.textContent = order.status_pembayaran;
    
    // Reset style badge
    pBadge.className = 'badge';
    pBadge.style.background = '';
    pBadge.style.color = '';
    pBadge.style.borderColor = '';

    if (order.status_pembayaran === 'Sudah Bayar') {
      pBadge.classList.add('badge-selesai');
      document.getElementById('btnBayarUlangContainer').style.display = 'none';
    } else if (order.status_pembayaran === 'Belum Bayar' || order.status_pembayaran === 'Gagal') {
      if (order.status_pembayaran === 'Belum Bayar') {
        pBadge.classList.add('badge-menunggu');
      } else {
        pBadge.style.background = '#fde8e8';
        pBadge.style.color = '#9b1c1c';
        pBadge.style.borderColor = '#f8b4b4';
      }

      // Jika pembayaran online nontunai belum lunas atau gagal, izinkan bayar ulang & cek status secara aman
      if (order.metode_pembayaran === 'nontunai') {
        document.getElementById('btnBayarUlangContainer').style.display = 'flex';
        const btnCek = document.getElementById('btnCekPembayaran');
        if (btnCek) {
          btnCek.onclick = () => dapatkanStatus(true);
        }
        const btnBayar = document.getElementById('btnBayarUlang');
        btnBayar.onclick = async function() {
          if (btnBayar.disabled) return;
          btnBayar.disabled = true;
          btnBayar.innerHTML = '<i data-lucide="loader-circle" style="width:16px; height:16px;"></i> Memeriksa status pembayaran...';
          lucide.createIcons();

          const resetBtn = () => {
            btnBayar.disabled = false;
            btnBayar.innerHTML = '<i data-lucide="wallet" style="width:16px; height:16px;"></i> Bayar Sekarang (Online)';
            lucide.createIcons();
          };

          try {
            const res = await API.post(`/api/orders/${order.id}/retry-payment`);

            // Jika ternyata pembayaran sebelumnya sudah masuk di Midtrans -> cegah double payment
            if (res.already_paid) {
              showToast(res.pesan || 'Pembayaran Anda sudah tercatat lunas!', 'success');
              dapatkanStatus();
              return;
            }

            snap.pay(res.snap_token, {
              onSuccess: function() {
                API.post(`/api/orders/${order.id}/update-payment-client`, { status_pembayaran: 'Sudah Bayar' })
                  .finally(() => {
                    showToast('Pembayaran berhasil!', 'success');
                    dapatkanStatus();
                  });
              },
              onPending: function() {
                API.post(`/api/orders/${order.id}/update-payment-client`, { status_pembayaran: 'Belum Bayar' })
                  .finally(() => {
                    resetBtn();
                    dapatkanStatus();
                  });
              },
              onError: function() {
                showToast('Pembayaran gagal. Silakan coba lagi atau bayar di kasir.', 'error');
                resetBtn();
                dapatkanStatus();
              },
              onClose: function() {
                resetBtn();
                dapatkanStatus();
              }
            });
          } catch (err) {
            showToast(err.message || 'Gagal memulai pembayaran. Silakan coba lagi.', 'error');
            resetBtn();
          }
        };
      } else {
        document.getElementById('btnBayarUlangContainer').style.display = 'none';
      }
    } else {
      pBadge.style.background = '#fde8e8';
      pBadge.style.color = '#9b1c1c';
      pBadge.style.borderColor = '#f8b4b4';
      document.getElementById('btnBayarUlangContainer').style.display = 'none';
    }
  } else {
    document.getElementById('pembayaranCard').style.display = 'none';
  }

  // Memperbarui Ringkasan Info & Rincian Items
  const tanggalObj = new Date(order.tanggal);
  const tglStr = tanggalObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  const totalQty = items.reduce((sum, item) => sum + Number(item.qty || 0), 0);

  document.getElementById('detailPemesan').textContent = order.nama_pelanggan || 'Pelanggan';
  document.getElementById('detailWaktu').textContent = `${tglStr}, ${waktu} WIB`;
  document.getElementById('detailJumlahItem').textContent = `${totalQty} item`;

  const normalizedStatus = (order.status === 'Diterima' || order.status === 'Siap' || order.status === 'Selesai')
    ? 'Diterima'
    : 'Diproses';

  // Mulai countdown 1 jam jika pesanan sudah Diterima & Sudah Bayar agar pelanggan tetap bisa melihat status/struk
  const countdownBox = document.getElementById('orderCountdownBox');
  if (normalizedStatus === 'Diterima' && order.status_pembayaran === 'Sudah Bayar') {
    startCompletionCountdown();
  } else if (countdownBox) {
    countdownBox.style.display = 'none';
    if (statusCountdownInterval) {
      clearInterval(statusCountdownInterval);
      statusCountdownInterval = null;
    }
  }

  const statusBadgeEl = document.getElementById('detailStatusBadge');
  const badgeClasses = {
    'Diproses': 'badge-diproses',
    'Diterima': 'badge-diterima'
  };
  statusBadgeEl.className = `badge ${badgeClasses[normalizedStatus]}`;
  statusBadgeEl.textContent = normalizedStatus;

  let total = 0;
  document.getElementById('orderItemsList').innerHTML = items.map(item => {
    const subtotal = Number(item.subtotal || 0);
    const qty = Number(item.qty || 1);
    const hargaSatuan = qty > 0 ? Math.round(subtotal / qty) : Number(item.harga || 0);
    total += subtotal;

    const varianBadge = item.varian
      ? `<span style="font-size:0.68rem;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--coffee-100);color:var(--coffee-700);margin-left:6px;">${item.varian}</span>`
      : '';

    return `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding-bottom:var(--space-2);border-bottom:1px solid var(--coffee-50);">
      <div style="min-width:0;">
        <div style="font-weight:600;color:var(--text-primary);font-size:0.9rem;line-height:1.35;">
          ${item.nama || 'Menu'}${varianBadge}
        </div>
        <div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px;">
          ${formatRupiah(hargaSatuan)} × ${qty}
        </div>
      </div>
      <div style="font-weight:600;color:var(--text-primary);font-size:0.9rem;white-space:nowrap;">
        ${formatRupiah(subtotal)}
      </div>
    </div>`;
  }).join('');
  document.getElementById('totalHargaText').textContent = formatRupiah(total);

  // Memperbarui Kotak Alert Notifikasi
  const alertBox = document.getElementById('statusAlertBox');
  const configs = {
    'Diproses': {
      bg: 'var(--status-process-bg)',
      color: 'var(--status-process-text)',
      border: 'var(--status-process-border)',
      icon: 'coffee',
      msg: 'Pesanan Anda sedang diproses oleh dapur/barista. Mohon ditunggu ya.'
    },
    'Diterima': {
      bg: 'var(--status-ready-bg)',
      color: 'var(--status-ready-text)',
      border: 'var(--status-ready-border)',
      icon: 'circle-check',
      msg: 'Pesanan Anda sudah siap! Sedang diantarkan ke meja atau dapat diambil langsung di kasir.'
    }
  };
  const cfg = configs[normalizedStatus];
  alertBox.style.background = cfg.bg;
  alertBox.style.color = cfg.color;
  alertBox.style.borderColor = cfg.border;
  alertBox.innerHTML = `<i data-lucide="${cfg.icon}" style="width:18px;height:18px;vertical-align:middle;margin-right:8px;"></i>${cfg.msg}`;
  lucide.createIcons();
}

// Jalankan pemanggilan pertama
dapatkanStatus();

// Polling otomatis setiap 10 detik
const interval = setInterval(dapatkanStatus, 10000);
window.addEventListener('beforeunload', () => clearInterval(interval));
