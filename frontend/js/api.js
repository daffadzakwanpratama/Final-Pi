/**
 * ==============================================================================
 * CLIENT API UTILS FRONTEND (frontend/js/api.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * File pembantu terpusat untuk komunikasi HTTP Fetch dari frontend ke backend:
 * 1. Mengelola JWT Token di LocalStorage secara otomatis (`getToken`, `setToken`, `removeToken`).
 * 2. Menyediakan fungsi pembungkus (request wrapper) untuk GET, POST, PUT, PATCH, DELETE.
 * 3. Menyisipkan Authorization Header secara otomatis jika sesi login admin terdeteksi.
 * 4. Memformat angka nominal menjadi mata uang Rupiah (`formatRupiah`).
 * 
 * ALUR KERJA (DATA FLOW):
 * Masuk dari: Dipanggil oleh modul JS frontend lainnya (seperti `menu.js`, `orders.js`, `login.js`).
 * Keluar ke: Melakukan panggilan jaringan (network requests) ke server REST API backend.
 * ==============================================================================
 */

// Object global API Client untuk diakses oleh file JS lainnya
const API = {
  /**
   * Mengambil token JWT Admin dari localStorage (mendukung 'admin_token' dan 'token')
   */
  getToken() {
    return localStorage.getItem('admin_token') || localStorage.getItem('token');
  },

  /**
   * Menyimpan token JWT Admin ke localStorage
   */
  setToken(token) {
    localStorage.setItem('token', token);
  },

  /**
   * Menghapus token JWT Admin (Logout)
   */
  removeToken() {
    localStorage.removeItem('admin_token');
    localStorage.removeItem('admin_username');
    localStorage.removeItem('token');
  },

  /**
   * Wrapper dasar panggilan HTTP Fetch dengan penanganan token & error terpusat
   * @param {string} endpoint - Path API (misal: '/api/menu')
   * @param {Object} options - Opsi Fetch (method, body, headers, dll)
   */
  async request(endpoint, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers
    };

    // Otomatis sertakan header Authorization jika token admin tersedia
    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const config = {
      ...options,
      headers
    };

    try {
      const response = await fetch(endpoint, config);
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const err = new Error(data.pesan || `HTTP Error ${response.status}`);
        err.status = response.status;

        // Jika token admin kedaluwarsa/tidak valid di halaman admin, otomatis logout & arahkan ke login
        if ((response.status === 401 || response.status === 403) &&
            window.location.pathname.startsWith('/admin') &&
            !window.location.pathname.endsWith('/login.html')) {
          this.removeToken();
          if (typeof showToast === 'function') {
            showToast('Sesi login telah berakhir. Silakan login kembali.', 'warning');
          }
          setTimeout(() => {
            window.location.href = '/admin/login.html';
          }, 900);
        }

        throw err;
      }

      return data;
    } catch (error) {
      console.error(`[API Error] ${options.method || 'GET'} ${endpoint}:`, error.message);
      throw error;
    }
  },

  // HTTP Method Helpers:
  get(endpoint, headers = {}) {
    return this.request(endpoint, { method: 'GET', headers });
  },

  post(endpoint, body = {}, headers = {}) {
    return this.request(endpoint, { method: 'POST', body: JSON.stringify(body), headers });
  },

  put(endpoint, body = {}, headers = {}) {
    return this.request(endpoint, { method: 'PUT', body: JSON.stringify(body), headers });
  },

  patch(endpoint, body = {}, headers = {}) {
    return this.request(endpoint, { method: 'PATCH', body: JSON.stringify(body), headers });
  },

  delete(endpoint, headers = {}) {
    return this.request(endpoint, { method: 'DELETE', headers });
  }
};

/**
 * Utility helper untuk memformat angka menjadi mata uang Rupiah (contoh: 15000 -> "Rp 15.000")
 * @param {number} amount 
 * @returns {string}
 */
function formatRupiah(amount) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(amount || 0);
}

/**
 * Menampilkan notifikasi toast modern sebagai pengganti native browser alert()
 * @param {string} message - Pesan notifikasi
 * @param {'success'|'error'|'warning'|'info'} [type='success'] - Jenis notifikasi
 * @param {number} [duration=2800] - Durasi tampil dalam milidetik
 */
function showToast(message, type = 'success', duration = 2800) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }

  const icons = {
    success: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>',
    error: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
    warning: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
    info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>'
  };

  // Batasi maksimal 3 toast sekaligus agar layar tetap rapi
  while (container.children.length >= 3) {
    container.firstElementChild.remove();
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');

  const iconWrap = document.createElement('span');
  iconWrap.className = 'toast-icon';
  iconWrap.innerHTML = icons[type] || icons.info;

  const msgWrap = document.createElement('span');
  msgWrap.className = 'toast-message';
  msgWrap.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', 'Tutup notifikasi');
  closeBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';

  toast.appendChild(iconWrap);
  toast.appendChild(msgWrap);
  toast.appendChild(closeBtn);
  container.appendChild(toast);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.classList.remove('show');
    toast.classList.add('hide');
    setTimeout(() => toast.remove(), 260);
  };

  toast.addEventListener('click', dismiss);
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    dismiss();
  });

  requestAnimationFrame(() => {
    toast.classList.add('show');
  });

  if (duration > 0) {
    setTimeout(dismiss, duration);
  }
}

/**
 * Menampilkan dialog konfirmasi modern sebagai pengganti native browser confirm()
 * @param {string|Object} options - Pesan atau objek konfigurasi { title, message, confirmText, cancelText, variant }
 * @returns {Promise<boolean>}
 */
function showConfirm(options) {
  const cfg = typeof options === 'string'
    ? { message: options }
    : (options || {});

  const title = cfg.title || 'Konfirmasi';
  const message = cfg.message || '';
  const confirmText = cfg.confirmText || 'Ya, Lanjutkan';
  const cancelText = cfg.cancelText || 'Batal';
  const variant = cfg.variant || 'danger'; // 'danger' | 'primary'

  const iconSvg = variant === 'danger'
    ? '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"></path></svg>'
    : '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="16 10 11 15 8 12"></polyline></svg>';

  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const dialog = document.createElement('div');
    dialog.className = 'confirm-dialog';

    const iconEl = document.createElement('div');
    iconEl.className = `confirm-icon ${variant}`;
    iconEl.innerHTML = iconSvg;

    const titleEl = document.createElement('div');
    titleEl.className = 'confirm-title';
    titleEl.textContent = title;

    const msgEl = document.createElement('div');
    msgEl.className = 'confirm-message';
    msgEl.textContent = message;

    const actionsEl = document.createElement('div');
    actionsEl.className = 'confirm-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'confirm-btn confirm-btn-cancel';
    cancelBtn.textContent = cancelText;

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = `confirm-btn confirm-btn-${variant}`;
    okBtn.textContent = confirmText;

    actionsEl.appendChild(cancelBtn);
    actionsEl.appendChild(okBtn);

    dialog.appendChild(iconEl);
    dialog.appendChild(titleEl);
    dialog.appendChild(msgEl);
    dialog.appendChild(actionsEl);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    let closed = false;
    const close = (result) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKeyDown);
      overlay.classList.remove('show');
      setTimeout(() => {
        overlay.remove();
        resolve(result);
      }, 200);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') close(false);
    };

    cancelBtn.addEventListener('click', () => close(false));
    okBtn.addEventListener('click', () => close(true));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
    });
    document.addEventListener('keydown', onKeyDown);

    requestAnimationFrame(() => {
      overlay.classList.add('show');
    });
  });
}

/**
 * Manajemen daftar multi-pesanan aktif pelanggan di LocalStorage
 * Mendukung pelanggan yang memesan lebih dari 1 kali tanpa menimpa pesanan sebelumnya.
 */
const ActiveOrders = {
  KEY: 'active_orders',

  getAll() {
    let list = [];
    try {
      list = JSON.parse(localStorage.getItem(this.KEY) || '[]');
      if (!Array.isArray(list)) list = [];
    } catch (_) {
      list = [];
    }

    // Migrasi otomatis dari format lama (active_order_id tunggal)
    const legacyId = localStorage.getItem('active_order_id');
    if (legacyId) {
      const idStr = String(legacyId);
      const legacyExp = Number(localStorage.getItem('active_order_expires_at') || 0) || null;
      if (!list.some(x => String(x.id) === idStr)) {
        list.unshift({ id: idStr, expiresAt: legacyExp });
      }
      localStorage.removeItem('active_order_id');
      localStorage.removeItem('active_order_expires_at');
      this.saveAll(list);
    }

    // Bersihkan pesanan yang masa 1 jam-nya sudah habis
    const now = Date.now();
    const valid = list.filter(x => !x.expiresAt || now < Number(x.expiresAt));
    if (valid.length !== list.length) {
      this.saveAll(valid);
    }
    return valid;
  },

  saveAll(list) {
    localStorage.setItem(this.KEY, JSON.stringify(list));
  },

  add(orderId) {
    const idStr = String(orderId);
    const list = this.getAll();
    if (!list.some(x => String(x.id) === idStr)) {
      list.unshift({ id: idStr, expiresAt: null });
      this.saveAll(list);
    }
  },

  getEntry(orderId) {
    const idStr = String(orderId);
    return this.getAll().find(x => String(x.id) === idStr) || null;
  },

  setExpiresAt(orderId, expiresAt) {
    const idStr = String(orderId);
    const list = this.getAll();
    const item = list.find(x => String(x.id) === idStr);
    if (item) {
      item.expiresAt = expiresAt;
      this.saveAll(list);
    } else {
      list.unshift({ id: idStr, expiresAt });
      this.saveAll(list);
    }
  },

  remove(orderId) {
    const idStr = String(orderId);
    const list = this.getAll().filter(x => String(x.id) !== idStr);
    this.saveAll(list);
  }
};
