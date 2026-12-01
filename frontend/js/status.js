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
lucide.createIcons();

/**
 * 2. Mengambil data status pesanan terbaru dari API backend
 */
async function dapatkanStatus() {
  try {
    const data = await API.get(`/api/orders/${orderId}/status`);
    perbaruiUI(data);
  } catch (err) {
    document.getElementById('statusAlertBox').innerHTML =
      `<span style="color:var(--status-waiting-text)">Koneksi terputus. Mencoba menghubungkan kembali...</span>`;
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

      // Jika pembayaran online nontunai belum lunas atau gagal, izinkan bayar ulang secara aman via /retry-payment
      if (order.metode_pembayaran === 'nontunai') {
        document.getElementById('btnBayarUlangContainer').style.display = 'block';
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
