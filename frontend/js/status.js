/**
 * ==============================================================================
 * SKRIP PEMANTAUAN STATUS PESANAN PELANGGAN (frontend/js/status.js)
 * ==============================================================================
 *
 * TUJUAN & FUNGSI FILE:
 * Skrip ini menyediakan pemantauan status pesanan real-time bagi pelanggan:
 * 1. Mengambil ID pesanan dari query parameter URL (`?id=XXX`).
 * 2. Melakukan Polling HTTP otomatis setiap 10 detik ke `/api/orders/:id/status`.
 * 3. Memperbarui Live Tracker 3 langkah (Pembayaran -> Diproses -> Diterima).
 * 4. Menyediakan tombol Bayar Ulang (Midtrans Snap) & Cek Status Pembayaran.
 * 5. Menampilkan struk digital ringkas menyatu tanpa duplikasi data.
 * ==============================================================================
 */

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
  const orderedList = [...list].reverse();
  tabs.innerHTML = orderedList.map((entry, idx) => {
    const isCurrent = String(entry.id) === String(orderId);
    const numLabel = idx + 1;
    return `
      <a href="status.html?id=${entry.id}" class="status-switcher-pill ${isCurrent ? 'active' : ''}">
        Pesanan ${numLabel} <span>#${entry.id}</span>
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
    expiresAt = Date.now() + 60 * 60 * 1000;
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
 * Mengambil data status pesanan terbaru dari API backend
 */
async function dapatkanStatus(isManualCheck = false) {
  const btnCek = document.getElementById('btnCekPembayaran');
  if (isManualCheck && btnCek) {
    btnCek.disabled = true;
    btnCek.innerHTML = '<i data-lucide="loader-circle" style="width:15px;height:15px;"></i><span>Mengecek status pembayaran...</span>';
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
      document.getElementById('statusHeroTitle').textContent = 'Koneksi terputus';
      document.getElementById('statusHeroSub').textContent = 'Mencoba menghubungkan kembali ke server...';
      const livePill = document.getElementById('statusLivePill');
      if (livePill) {
        livePill.className = 'status-live-pill is-waiting';
        document.getElementById('statusLiveText').textContent = 'Menghubungkan';
      }
    }
  } finally {
    if (isManualCheck && btnCek) {
      btnCek.disabled = false;
      btnCek.innerHTML = '<i data-lucide="refresh-cw" style="width:15px;height:15px;"></i><span>Cek Status Pembayaran</span>';
      lucide.createIcons();
    }
  }
}

/**
 * Memperbarui 3-step horizontal progress tracker
 */
function updateStepper({ isPaid, isNonTunaiUnpaid, isDone }) {
  const stepPay = document.getElementById('stepPayment');
  const stepProc = document.getElementById('stepProcess');
  const stepDone = document.getElementById('stepDone');
  const line1 = document.getElementById('linePayToProc');
  const line2 = document.getElementById('lineProcToDone');

  [stepPay, stepProc, stepDone].forEach(el => {
    el.classList.remove('done', 'active', 'warning');
  });
  line1.classList.remove('filled');
  line2.classList.remove('filled');

  if (isNonTunaiUnpaid) {
    stepPay.classList.add('warning');
    return;
  }

  // Pembayaran sudah lunas, atau Tunai (pesanan tetap berjalan sambil bayar di kasir)
  stepPay.classList.add(isPaid ? 'done' : 'warning');
  line1.classList.add('filled');

  if (isDone) {
    stepProc.classList.add('done');
    line2.classList.add('filled');
    stepDone.classList.add('done');
  } else {
    stepProc.classList.add('active');
  }
}

/**
 * Memperbarui seluruh UI halaman status pesanan
 */
function perbaruiUI(data) {
  const order = data.order;
  const items = data.items || [];

  const tanggalObj = new Date(order.tanggal);
  const waktu = tanggalObj.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const tglStr = tanggalObj.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  const totalQty = items.reduce((sum, item) => sum + Number(item.qty || 0), 0);

  document.getElementById('mejaBadge').textContent = `Meja ${order.nomor_meja}`;
  document.getElementById('detailPemesan').textContent = order.nama_pelanggan || 'Pelanggan';
  document.getElementById('detailWaktu').textContent = `${tglStr}, ${waktu} WIB`;
  document.getElementById('detailJumlahItem').textContent = `${totalQty} item`;

  const normalizedStatus = (order.status === 'Diterima' || order.status === 'Siap' || order.status === 'Selesai')
    ? 'Diterima'
    : 'Diproses';

  const isNonTunai = order.metode_pembayaran === 'nontunai';
  const isTunai = order.metode_pembayaran === 'tunai';
  const isPaid = order.status_pembayaran === 'Sudah Bayar';
  const isFailed = order.status_pembayaran === 'Gagal';
  const isUnpaid = order.status_pembayaran === 'Belum Bayar' || isFailed;
  const isNonTunaiUnpaid = isNonTunai && isUnpaid;
  const isDone = normalizedStatus === 'Diterima';

  // 1. Update Hero Status Card (Ikon, Judul, Subteks, Live Pill)
  const iconRing = document.getElementById('statusIconRing');
  const titleEl = document.getElementById('statusHeroTitle');
  const subEl = document.getElementById('statusHeroSub');
  const livePill = document.getElementById('statusLivePill');
  const liveText = document.getElementById('statusLiveText');

  if (isNonTunaiUnpaid && !isDone) {
    if (isFailed) {
      iconRing.className = 'status-icon-ring is-error';
      iconRing.innerHTML = '<i data-lucide="alert-circle" style="width:26px;height:26px;"></i>';
      titleEl.textContent = 'Pembayaran Gagal';
      subEl.textContent = 'Transaksi online gagal atau kedaluwarsa. Klik Bayar Sekarang untuk mencoba lagi.';
      livePill.className = 'status-live-pill is-error';
      liveText.textContent = 'Gagal';
    } else {
      iconRing.className = 'status-icon-ring is-waiting';
      iconRing.innerHTML = '<i data-lucide="wallet" style="width:26px;height:26px;"></i>';
      titleEl.textContent = 'Menunggu Pembayaran';
      subEl.textContent = 'Selesaikan pembayaran online agar pesanan segera disiapkan oleh barista.';
      livePill.className = 'status-live-pill is-waiting';
      liveText.textContent = 'Belum Bayar';
    }
  } else if (isDone) {
    iconRing.className = 'status-icon-ring is-done';
    iconRing.innerHTML = '<i data-lucide="circle-check" style="width:26px;height:26px;"></i>';
    titleEl.textContent = 'Pesanan Siap!';
    subEl.textContent = (isTunai && !isPaid)
      ? 'Pesanan Anda sudah siap. Jangan lupa selesaikan pembayaran tunai di kasir.'
      : 'Pesanan sedang diantar ke meja Anda atau dapat diambil langsung di kasir.';
    livePill.className = 'status-live-pill is-done';
    liveText.textContent = 'Diterima';
  } else {
    iconRing.className = 'status-icon-ring is-processing';
    iconRing.innerHTML = '<i data-lucide="coffee" style="width:26px;height:26px;"></i>';
    titleEl.textContent = 'Sedang Disiapkan';
    subEl.textContent = (isTunai && !isPaid)
      ? 'Barista sedang menyiapkan pesanan Anda. Pembayaran tunai dapat dilakukan di kasir.'
      : 'Barista & dapur sedang menyiapkan pesanan Anda. Mohon ditunggu ya.';
    livePill.className = 'status-live-pill is-processing';
    liveText.textContent = 'Diproses';
  }

  // 2. Update Stepper Horizontal
  updateStepper({ isPaid, isNonTunaiUnpaid: isNonTunaiUnpaid && !isDone, isDone });

  // 3. Aksi Bayar Online & Pengingat Tunai (di dalam Hero Card)
  const payActions = document.getElementById('btnBayarUlangContainer');
  const tunaiNote = document.getElementById('tunaiReminderBox');

  if (isNonTunaiUnpaid) {
    payActions.style.display = 'flex';
    tunaiNote.style.display = 'none';

    const btnCek = document.getElementById('btnCekPembayaran');
    if (btnCek) btnCek.onclick = () => dapatkanStatus(true);

    const btnBayar = document.getElementById('btnBayarUlang');
    btnBayar.onclick = async function () {
      if (btnBayar.disabled) return;
      btnBayar.disabled = true;
      btnBayar.innerHTML = '<i data-lucide="loader-circle" style="width:16px;height:16px;"></i><span>Memeriksa status pembayaran...</span>';
      lucide.createIcons();

      const resetBtn = () => {
        btnBayar.disabled = false;
        btnBayar.innerHTML = '<i data-lucide="wallet" style="width:16px;height:16px;"></i><span>Bayar Sekarang (Online)</span>';
        lucide.createIcons();
      };

      try {
        const res = await API.post(`/api/orders/${order.id}/retry-payment`);

        if (res.already_paid) {
          showToast(res.pesan || 'Pembayaran Anda sudah tercatat lunas!', 'success');
          dapatkanStatus();
          return;
        }

        snap.pay(res.snap_token, {
          onSuccess: function () {
            API.post(`/api/orders/${order.id}/update-payment-client`, { status_pembayaran: 'Sudah Bayar' })
              .finally(() => {
                showToast('Pembayaran berhasil!', 'success');
                dapatkanStatus();
              });
          },
          onPending: function () {
            API.post(`/api/orders/${order.id}/update-payment-client`, { status_pembayaran: 'Belum Bayar' })
              .finally(() => {
                resetBtn();
                dapatkanStatus();
              });
          },
          onError: function () {
            showToast('Pembayaran gagal. Silakan coba lagi atau bayar di kasir.', 'error');
            resetBtn();
            dapatkanStatus();
          },
          onClose: function () {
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
    payActions.style.display = 'none';
    if (isTunai && !isPaid) {
      tunaiNote.style.display = 'flex';
      document.getElementById('tunaiReminderText').textContent =
        `Bayar tunai di kasir dengan menyebutkan nomor pesanan #${order.id}.`;
    } else {
      tunaiNote.style.display = 'none';
    }
  }

  // 4. Ringkasan Pembayaran di Footer Struk
  const paySummary = document.getElementById('pembayaranSummary');
  if (order.metode_pembayaran) {
    paySummary.style.display = 'flex';
    document.getElementById('metodePembayaranVal').textContent =
      isNonTunai ? 'Non-Tunai (Online)' : 'Tunai di Kasir';

    const pBadge = document.getElementById('statusPembayaranBadge');
    pBadge.textContent = order.status_pembayaran || '—';
    pBadge.className = 'receipt-pay-badge';
    if (isPaid) {
      pBadge.classList.add('is-paid');
    } else if (isFailed) {
      pBadge.classList.add('is-failed');
    } else {
      pBadge.classList.add('is-unpaid');
    }
  } else {
    paySummary.style.display = 'none';
  }

  // 5. Daftar Item Struk & Total
  let total = 0;
  document.getElementById('orderItemsList').innerHTML = items.map(item => {
    const subtotal = Number(item.subtotal || 0);
    const qty = Number(item.qty || 1);
    const hargaSatuan = qty > 0 ? Math.round(subtotal / qty) : Number(item.harga || 0);
    total += subtotal;

    const varianPill = item.varian
      ? `<span class="receipt-variant-pill">${item.varian}</span>`
      : '';

    return `
      <div class="receipt-item-row">
        <div class="receipt-item-left">
          <span class="receipt-qty-badge">${qty}×</span>
          <div style="min-width:0;">
            <div class="receipt-item-name">${item.nama || 'Menu'}${varianPill}</div>
            <div class="receipt-item-unit">${formatRupiah(hargaSatuan)} / item</div>
          </div>
        </div>
        <div class="receipt-item-subtotal">${formatRupiah(subtotal)}</div>
      </div>
    `;
  }).join('');
  document.getElementById('totalHargaText').textContent = formatRupiah(total);

  // 6. Countdown 1 Jam setelah Diterima & Sudah Bayar
  const countdownBox = document.getElementById('orderCountdownBox');
  if (isDone && isPaid) {
    startCompletionCountdown();
  } else if (countdownBox) {
    countdownBox.style.display = 'none';
    if (statusCountdownInterval) {
      clearInterval(statusCountdownInterval);
      statusCountdownInterval = null;
    }
  }

  lucide.createIcons();
}

// Jalankan pemanggilan pertama & polling otomatis setiap 10 detik
dapatkanStatus();
const interval = setInterval(dapatkanStatus, 10000);
window.addEventListener('beforeunload', () => clearInterval(interval));
