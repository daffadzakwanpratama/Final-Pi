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
  const entries = ActiveOrders.getAll();
  const card = document.getElementById('frontActiveOrderCard');
  if (!entries.length || !card) return;

  const validOrders = [];
  await Promise.all(entries.map(async (entry) => {
    try {
      const data = await API.get(`/api/orders/${entry.id}/status`);
      const order = data.order;
      if (!order) {
        ActiveOrders.remove(entry.id);
        return;
      }
      const isCompleted = order.status === 'Diterima' && order.status_pembayaran === 'Sudah Bayar';
      let expiresAt = entry.expiresAt;
      if (isCompleted) {
        if (!expiresAt) {
          expiresAt = Date.now() + 60 * 60 * 1000;
          ActiveOrders.setExpiresAt(entry.id, expiresAt);
        }
        if (Date.now() >= expiresAt) {
          ActiveOrders.remove(entry.id);
          return;
        }
      } else if (expiresAt) {
        ActiveOrders.setExpiresAt(entry.id, null);
        expiresAt = null;
      }
      validOrders.push({ order, isCompleted, expiresAt });
    } catch (err) {
      if (err.status === 404) ActiveOrders.remove(entry.id);
    }
  }));

  if (!validOrders.length) {
    card.style.display = 'none';
    return;
  }

  validOrders.sort((a, b) => Number(b.order.id) - Number(a.order.id));
  const count = validOrders.length;
  const primary = validOrders[0];
  const allCompleted = validOrders.every(v => v.isCompleted);

  const badgeEl = document.getElementById('frontActiveOrderBadge');
  const titleEl = document.getElementById('frontActiveOrderTitle');
  const subEl = document.getElementById('frontActiveOrderSub');
  const ctaEl = document.getElementById('frontActiveOrderCta');

  card.href = `status.html?id=${primary.order.id}`;
  badgeEl.textContent = count;

  if (frontOrderTimer) {
    clearInterval(frontOrderTimer);
    frontOrderTimer = null;
  }

  if (allCompleted) {
    card.style.borderColor = 'var(--status-ready-border)';
    card.style.background = '#f0fdf4';
    badgeEl.style.background = '#16a34a';
    ctaEl.style.color = '#16a34a';
    titleEl.textContent = count === 1
      ? `Pesanan #${primary.order.id} telah diterima & berhasil!`
      : `${count} pesanan telah diterima & berhasil!`;

    const maxExpiresAt = Math.max(...validOrders.map(v => v.expiresAt || 0));
    const tick = () => {
      const remaining = maxExpiresAt - Date.now();
      if (remaining <= 0) {
        clearInterval(frontOrderTimer);
        checkFrontActiveOrder();
        return;
      }
      subEl.textContent = `Struk & status tersedia selama ${formatFrontCountdown(remaining)}`;
    };
    tick();
    frontOrderTimer = setInterval(tick, 1000);
  } else {
    badgeEl.style.background = '#dc2626';
    if (count === 1) {
      titleEl.textContent = `Pesanan Aktif #${primary.order.id} (Meja ${primary.order.nomor_meja})`;
      subEl.textContent = `Status: ${primary.order.status} • Pembayaran: ${primary.order.status_pembayaran}`;
    } else {
      const idList = validOrders.map(v => `#${v.order.id}`).join(', ');
      titleEl.textContent = `Anda memiliki ${count} pesanan (${idList})`;
      subEl.textContent = 'Ketuk untuk melihat semua status & pembayaran';
    }
  }

  card.style.display = 'flex';
  lucide.createIcons();
}

checkFrontActiveOrder();
