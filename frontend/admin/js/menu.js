/**
 * ==============================================================================
 * SKRIP KELOLA MENU KAFE ADMINISTRATOR (frontend/admin/js/menu.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * Skrip ini mengatur seluruh antarmuka pengolahan produk kafe oleh Admin:
 * 1. Proteksi akses admin via JWT.
 * 2. Memuat kategori dinamis ke dropdown form.
 * 3. Menampilkan tabel daftar produk, termasuk varian Hot/Ice, harga, dan indikator Favorit.
 * 4. Pengunggahan foto produk (konversi ke string Base64).
 * 5. Menangani operasi simpan (`API.post`/`API.put`) dan hapus (`API.delete`).
 * ==============================================================================
 */

lucide.createIcons();

// 1. Validasi Sesi Admin
const token = API.getToken();
if (!token) { 
  window.location.href = '/admin/login.html'; 
}

let allCategories = [];
let allMenus = []; 
let modalMode = 'add';
let base64Gambar = '';
let selectedMenuCat = new URLSearchParams(window.location.search).get('kategori') || 'Semua';
let menuSearchQuery = '';

/**
 * 2. Membaca foto yang diunggah dan mengonversinya ke Base64 (Maks 1MB)
 */
function handleFileSelect(input) {
  const file = input.files[0];
  if (!file) return;

  if (file.size > 1024 * 1024) {
    showToast('Ukuran foto terlalu besar. Maksimal ukuran file adalah 1 MB.', 'warning');
    input.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    base64Gambar = e.target.result;
    document.getElementById('imgPreview').src = base64Gambar;
  };
  reader.readAsDataURL(file);
}

/**
 * 3. Memuat opsi kategori ke dropdown form
 */
async function loadCategories() {
  try {
    allCategories = await API.get('/api/categories');
    const select = document.getElementById('kategoriMenu');
    select.innerHTML = allCategories.map(c => `<option value="${c.nama}">${c.nama}</option>`).join('');
  } catch (err) {
    showToast('Gagal mengambil daftar kategori: ' + err.message, 'error');
  }
}

/**
 * 4. Mengambil daftar menu dari API backend
 */
async function loadMenus() {
  try {
    allMenus = await API.get('/api/menu');
    renderMenuTable();
  } catch (err) {
    showToast('Gagal mengambil daftar menu: ' + err.message, 'error');
  }
}

/**
 * 5. Mengatur tampilan input harga varian (Hot & Ice)
 */
function toggleHargaVarian() {
  const isChecked = document.getElementById('isHotIceMenu').checked;
  const container = document.getElementById('hargaVarianContainer');
  const normalGroup = document.getElementById('hargaNormalGroup');
  
  if (isChecked) {
    container.style.display = 'flex';
    normalGroup.style.display = 'none';
    document.getElementById('hargaMenu').required = false;
    document.getElementById('hargaHotMenu').required = true;
    document.getElementById('hargaIceMenu').required = true;
  } else {
    container.style.display = 'none';
    normalGroup.style.display = 'block';
    document.getElementById('hargaMenu').required = true;
    document.getElementById('hargaHotMenu').required = false;
    document.getElementById('hargaIceMenu').required = false;
  }
}

function setMenuCategory(cat, el) {
  selectedMenuCat = cat;
  document.querySelectorAll('#menuCategoryTabs .orders-clean-tab').forEach(t => t.classList.remove('active'));
  if (el) el.classList.add('active');
  renderMenuTable();
}

function onSearchMenus(val) {
  menuSearchQuery = (val || '').trim().toLowerCase();
  renderMenuTable();
}

function renderCategoryTabs() {
  const wrap = document.getElementById('menuCategoryTabs');
  if (!wrap) return;

  const cats = [...new Set([...allCategories.map(c => c.nama), ...allMenus.map(m => m.kategori).filter(Boolean)])];
  let html = `
    <button onclick="setMenuCategory('Semua', this)" class="orders-clean-tab ${selectedMenuCat === 'Semua' ? 'active' : ''}">
      Semua <span class="orders-clean-badge">${allMenus.length}</span>
    </button>
  `;
  html += cats.map(cat => {
    const count = allMenus.filter(m => m.kategori === cat).length;
    return `
      <button onclick="setMenuCategory('${cat.replace(/'/g, "\\'")}', this)" class="orders-clean-tab ${selectedMenuCat === cat ? 'active' : ''}">
        ${cat} <span class="orders-clean-badge">${count}</span>
      </button>
    `;
  }).join('');
  wrap.innerHTML = html;
}

/**
 * 6. Merender grid kartu katalog menu
 */
function renderMenuTable() {
  renderCategoryTabs();
  const container = document.getElementById('menuGridContainer');
  if (!container) return;

  let filtered = selectedMenuCat === 'Semua'
    ? allMenus
    : allMenus.filter(m => m.kategori === selectedMenuCat);

  if (menuSearchQuery) {
    filtered = filtered.filter(m =>
      (m.nama || '').toLowerCase().includes(menuSearchQuery) ||
      (m.deskripsi || '').toLowerCase().includes(menuSearchQuery) ||
      (m.kategori || '').toLowerCase().includes(menuSearchQuery)
    );
  }

  if (!filtered.length) {
    container.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:var(--space-10);color:var(--text-muted);background:var(--surface-white);border:1px solid #e9e2d9;border-radius:14px;">
        <i data-lucide="package-open" style="width:36px;height:36px;margin:0 auto var(--space-3) auto;display:block;"></i>
        <div style="font-weight:600;color:var(--text-primary);margin-bottom:4px;">Menu tidak ditemukan</div>
        <div style="font-size:0.82rem;">${menuSearchQuery ? 'Coba kata kunci pencarian lain.' : 'Belum ada menu pada kategori ini.'}</div>
      </div>`;
    lucide.createIcons();
    return;
  }

  const fallbackImg = 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=400';

  container.innerHTML = filtered.map(menu => {
    const img = menu.gambar || fallbackImg;
    let priceHtml = `<div class="admin-menu-price">${formatRupiah(menu.harga)}</div>`;

    if (menu.is_hot_ice) {
      const hHot = menu.harga_hot ? formatRupiah(menu.harga_hot) : '-';
      const hIce = menu.harga_ice ? formatRupiah(menu.harga_ice) : '-';
      priceHtml = `
        <div class="admin-menu-price">
          <div class="admin-menu-price-split">
            <span>Hot ${hHot}</span>
            <span>Ice ${hIce}</span>
          </div>
        </div>`;
    }

    return `
      <div class="admin-menu-card">
        <div class="admin-menu-thumb-wrap">
          <img class="admin-menu-thumb" src="${img}" alt="${menu.nama}" onerror="this.src='${fallbackImg}'">
          ${menu.is_favorit ? `<span class="admin-menu-fav-pill"><i data-lucide="star" style="width:11px;height:11px;fill:#fde68a;stroke:none;"></i> Favorit</span>` : ''}
          ${menu.is_hot_ice ? `<span class="admin-menu-varian-pill">Hot / Ice</span>` : ''}
        </div>
        <div class="admin-menu-body">
          <div class="admin-menu-meta-top">
            <span class="admin-menu-cat">${menu.kategori || 'Lainnya'}</span>
            <span class="admin-menu-id">#${menu.id}</span>
          </div>
          <div class="admin-menu-name">${menu.nama}</div>
          <div class="admin-menu-desc">${menu.deskripsi || 'Tidak ada deskripsi menu.'}</div>
          ${priceHtml}
          <div class="admin-menu-actions">
            <button onclick="editMenuPrep(${menu.id})" class="admin-menu-edit-btn">
              <i data-lucide="pencil" style="width:13px;height:13px;"></i> Edit
            </button>
            <button onclick="hapusMenu(${menu.id})" class="admin-menu-del-btn" title="Hapus menu">
              <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
            </button>
          </div>
        </div>
      </div>`;
  }).join('');
  lucide.createIcons();
}

/**
 * 7. Membuka modal input data menu
 */
function openMenuModal(mode) {
  modalMode = mode;
  document.getElementById('menuForm').reset();
  document.getElementById('menuIdField').value = '';
  base64Gambar = '';
  document.getElementById('imgPreview').src = 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=500';
  document.getElementById('modalTitle').textContent = mode === 'add' ? 'Tambah Menu Baru' : 'Edit Data Menu';
  document.getElementById('isFavoritMenu').checked = false;
  toggleHargaVarian();
  document.getElementById('menuModal').classList.add('show');
  lucide.createIcons();
}

/**
 * 8. Menutup modal menu
 */
function closeMenuModal() {
  document.getElementById('menuModal').classList.remove('show');
}

/**
 * 9. Mempersiapkan modal edit data menu
 */
function editMenuPrep(id) {
  const menu = allMenus.find(m => m.id === id);
  if (!menu) return;

  openMenuModal('edit');
  document.getElementById('menuIdField').value = menu.id;
  document.getElementById('namaMenu').value    = menu.nama;
  document.getElementById('hargaMenu').value   = menu.harga;
  document.getElementById('kategoriMenu').value= menu.kategori;
  document.getElementById('deskripsiMenu').value = menu.deskripsi || '';
  document.getElementById('isHotIceMenu').checked = !!menu.is_hot_ice;
  document.getElementById('isFavoritMenu').checked = !!menu.is_favorit;
  document.getElementById('hargaHotMenu').value = menu.harga_hot || '';
  document.getElementById('hargaIceMenu').value = menu.harga_ice || '';
  toggleHargaVarian();
  base64Gambar = menu.gambar || '';
  document.getElementById('imgPreview').src = base64Gambar || 'https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=500';
}

/**
 * 10. Menyimpan menu baru/editan ke backend API
 */
async function submitMenu() {
  const id         = document.getElementById('menuIdField').value;
  const nama       = document.getElementById('namaMenu').value.trim();
  const deskripsi  = document.getElementById('deskripsiMenu').value.trim();
  const harga      = document.getElementById('hargaMenu').value;
  const kategori   = document.getElementById('kategoriMenu').value;
  const is_hot_ice = document.getElementById('isHotIceMenu').checked;
  const is_favorit = document.getElementById('isFavoritMenu').checked;
  const harga_hot  = document.getElementById('hargaHotMenu').value;
  const harga_ice  = document.getElementById('hargaIceMenu').value;
  const gambar     = base64Gambar;

  if (!nama || (!is_hot_ice && !harga) || (is_hot_ice && (!harga_hot || !harga_ice))) { 
    showToast('Mohon isi nama menu dan harga secara lengkap.', 'warning'); 
    return; 
  }

  const endpoint = modalMode === 'edit' ? `/api/menu/${id}` : '/api/menu';
  const payload  = { nama, harga, kategori, gambar, deskripsi, is_hot_ice, harga_hot, harga_ice, is_favorit };

  const btn = document.getElementById('btnSimpanMenu');
  btn.disabled = true;
  btn.innerHTML = '<i data-lucide="loader-circle" style="width:14px;height:14px;"></i> Menyimpan...';
  lucide.createIcons();

  try {
    if (modalMode === 'edit') {
      await API.put(endpoint, payload);
    } else {
      await API.post(endpoint, payload);
    }
    closeMenuModal();
    showToast(modalMode === 'edit' ? 'Menu berhasil diperbarui.' : 'Menu berhasil ditambahkan.', 'success');
    loadMenus();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i data-lucide="save" style="width:14px;height:14px;"></i> Simpan Menu';
    lucide.createIcons();
  }
}

/**
 * 11. Menghapus menu dari API backend
 */
async function hapusMenu(id) {
  const menu = allMenus.find(m => m.id === id);
  const nama = menu ? menu.nama : `#${id}`;

  const confirmed = await showConfirm({
    title: 'Yakin Ingin Menghapus Menu?',
    message: `Menu "${nama}" akan dihapus permanen dari katalog pelanggan dan tidak dapat dikembalikan.`,
    confirmText: 'Ya, Hapus Permanen',
    cancelText: 'Batal',
    variant: 'danger'
  });
  if (!confirmed) return;
  try {
    await API.delete(`/api/menu/${id}`);
    showToast(`Menu "${nama}" berhasil dihapus.`, 'success');
    loadMenus();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/**
 * 12. Logout Admin
 */
function logout() {
  localStorage.removeItem('admin_token');
  localStorage.removeItem('admin_username');
  window.location.href = '/admin/login.html';
}

document.getElementById('menuModal').addEventListener('click', function(e) {
  if (e.target === this) closeMenuModal();
});

/**
 * 13. Inisialisasi Halaman
 */
async function initPage() {
  await loadCategories();
  await loadMenus();
}

initPage();
