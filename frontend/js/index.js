/**
 * ==============================================================================
 * SKRIP HALAMAN UTAMA / LANDING PAGE (frontend/js/index.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * File ini mengelola halaman pemungkas/landing tempat pelanggan memilih nomor meja:
 * 1. Mendeteksi simulasi scan QR code dari URL parameter (`?meja=X`).
 * 2. Menyimpan nomor meja terpilih ke LocalStorage (`nomor_meja`).
 * 3. Mengarahkan pelanggan ke halaman katalog menu (`menu.html`).
 * ==============================================================================
 */

lucide.createIcons();

// 1. Deteksi parameter meja dari URL (Simulasi Scan QR Code)
const urlParams = new URLSearchParams(window.location.search);
const paramMeja = urlParams.get('meja');

if (paramMeja && parseInt(paramMeja, 10) > 0) {
  localStorage.setItem('nomor_meja', paramMeja);
  window.location.href = `menu.html?meja=${paramMeja}`;
}

/**
 * 2. Menyimpan nomor meja terpilih secara manual
 * @param {number|string} nomor 
 */
function selectMeja(nomor) {
  localStorage.setItem('nomor_meja', nomor);
  window.location.href = `menu.html?meja=${nomor}`;
}

/**
 * 3. Menampilkan kartu Status Pesanan langsung di halaman depan jika ada pesanan aktif / dalam masa 1 jam
 */
let frontOrderTimer = null;

function formatFrontCountdown(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

async function checkFrontActiveOrder() {
  const activeOrderId = localStorage.getItem('active_order_id');
  const card = document.getElementById('frontActiveOrderCard');
  if (!activeOrderId || !card) return;

  try {
    const data = await API.get(`/api/orders/${activeOrderId}/status`);
    const order = data.order;
    if (!order) {
      localStorage.removeItem('active_order_id');
      localStorage.removeItem('active_order_expires_at');
      return;
    }

    const isCompleted = order.status === 'Diterima' && order.status_pembayaran === 'Sudah Bayar';
    const badgeEl = document.getElementById('frontActiveOrderBadge');
    const titleEl = document.getElementById('frontActiveOrderTitle');
    const subEl = document.getElementById('frontActiveOrderSub');
    const ctaEl = document.getElementById('frontActiveOrderCta');

    card.href = `status.html?id=${order.id}`;

    if (isCompleted) {
      let expiresAt = Number(localStorage.getItem('active_order_expires_at') || 0);
      if (!expiresAt) {
        expiresAt = Date.now() + 60 * 60 * 1000;
        localStorage.setItem('active_order_expires_at', String(expiresAt));
      }

      if (Date.now() >= expiresAt) {
        localStorage.removeItem('active_order_id');
        localStorage.removeItem('active_order_expires_at');
        card.style.display = 'none';
        return;
      }

      card.style.borderColor = 'var(--status-ready-border)';
      card.style.background = '#f0fdf4';
      badgeEl.style.background = '#16a34a';
      ctaEl.style.color = '#16a34a';
      titleEl.textContent = `Pesanan #${order.id} telah diterima & berhasil!`;

      const tick = () => {
        const remaining = expiresAt - Date.now();
        if (remaining <= 0) {
          clearInterval(frontOrderTimer);
          localStorage.removeItem('active_order_id');
          localStorage.removeItem('active_order_expires_at');
          card.style.display = 'none';
          return;
        }
        subEl.textContent = `Struk & status tersedia selama ${formatFrontCountdown(remaining)}`;
      };

      tick();
      if (frontOrderTimer) clearInterval(frontOrderTimer);
      frontOrderTimer = setInterval(tick, 1000);
      card.style.display = 'flex';
      lucide.createIcons();
      return;
    }

    // Pesanan masih aktif (Diproses / Belum Bayar)
    localStorage.removeItem('active_order_expires_at');
    titleEl.textContent = `Pesanan Aktif #${order.id} (Meja ${order.nomor_meja})`;
    subEl.textContent = `Status: ${order.status} • Pembayaran: ${order.status_pembayaran}`;
    card.style.display = 'flex';
    lucide.createIcons();
  } catch (err) {
    if (err.status === 404) {
      localStorage.removeItem('active_order_id');
      localStorage.removeItem('active_order_expires_at');
    }
  }
}

checkFrontActiveOrder();
