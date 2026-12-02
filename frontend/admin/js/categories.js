/**
 * ==============================================================================
 * SKRIP KELOLA KATEGORI ADMINISTRATOR (frontend/admin/js/categories.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * File ini bertindak sebagai penanggung jawab antarmuka CRUD Kategori:
 * 1. Proteksi sesi Admin via JWT Token.
 * 2. Menampilkan tabel daftar kategori.
 * 3. Menangani form Modal Tambah/Edit Kategori.
 * 4. Menghapus kategori via `API.delete()`.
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
let selectedCatIcon = 'coffee';

// Perpustakaan ikon khusus kafe (Lucide Icons)
const CAFE_ICONS = [
  { id: 'coffee',         label: 'Kopi' },
  { id: 'cup-soda',       label: 'Dingin' },
  { id: 'utensils',       label: 'Makanan' },
  { id: 'soup',           label: 'Kuah' },
  { id: 'cookie',         label: 'Snack' },
  { id: 'croissant',      label: 'Pastry' },
  { id: 'cake-slice',     label: 'Dessert' },
  { id: 'ice-cream-cone', label: 'Es Krim' },
  { id: 'pizza',          label: 'Sharing' },
  { id: 'flame',          label: 'Spesial' },
  { id: 'sparkles',       label: 'Signature' },
  { id: 'tag',            label: 'Lainnya' }
];

function getCategoryIcon(name, savedIcon) {
  if (savedIcon && savedIcon !== 'tag') return savedIcon;
  const n = (name || '').toLowerCase();
  if (n.includes('minum') || n.includes('kopi') || n.includes('coffee') || n.includes('tea') || n.includes('susu') || n.includes('drink')) return 'coffee';
  if (n.includes('makan') || n.includes('food') || n.includes('rice') || n.includes('mie') || n.includes('nasi')) return 'utensils';
  if (n.includes('snack') || n.includes('cemil') || n.includes('kue') || n.includes('roti') || n.includes('cookie')) return 'cookie';
  return savedIcon || 'tag';
}

function renderIconPicker() {
  const picker = document.getElementById('catIconPicker');
  if (!picker) return;
  picker.innerHTML = CAFE_ICONS.map(ic => `
    <button type="button" class="cat-icon-opt ${selectedCatIcon === ic.id ? 'active' : ''}" onclick="selectCatIcon('${ic.id}')" title="${ic.label}">
      <i data-lucide="${ic.id}" style="width:18px;height:18px;"></i>
      <span>${ic.label}</span>
    </button>
  `).join('');
  lucide.createIcons();
}

function selectCatIcon(iconId) {
  selectedCatIcon = iconId;
  const field = document.getElementById('catIconField');
  if (field) field.value = iconId;
  renderIconPicker();
}

/**
 * 2. Mengambil seluruh data kategori & jumlah menu dari API backend
 */
async function loadCategories() {
  try {
    const [cats, menus] = await Promise.all([
      API.get('/api/categories'),
      API.get('/api/menu').catch(() => [])
    ]);
    allCategories = cats;
    allMenus = menus;
    renderCatTable();
  } catch (err) {
    showToast('Gagal mengambil daftar kategori: ' + err.message, 'error');
  }
}

/**
 * 3. Merender grid kartu kategori
 */
function renderCatTable() {
  const container = document.getElementById('catGridContainer');
  if (!container) return;

  if (!allCategories.length) {
    container.innerHTML = `
      <div style="grid-column:1/-1;text-align:center;padding:var(--space-10);color:var(--text-muted);background:var(--surface-white);border:1px solid #e9e2d9;border-radius:14px;">
        <i data-lucide="package-open" style="width:36px;height:36px;margin:0 auto var(--space-3) auto;display:block;"></i>
        <div style="font-weight:600;color:var(--text-primary);margin-bottom:4px;">Belum ada kategori</div>
        <div style="font-size:0.82rem;">Tambahkan kategori baru untuk mengelompokkan menu kedai.</div>
      </div>`;
    lucide.createIcons();
    return;
  }

  container.innerHTML = allCategories.map(cat => {
    const iconName = getCategoryIcon(cat.nama, cat.icon);
    const menuCount = allMenus.filter(m => m.kategori === cat.nama).length;
    return `
      <div class="admin-cat-card">
        <div class="admin-cat-top">
          <div class="admin-cat-icon">
            <i data-lucide="${iconName}" style="width:20px;height:20px;"></i>
          </div>
          <span class="admin-cat-id">#${cat.id}</span>
        </div>
        <div>
          <div class="admin-cat-name">${cat.nama}</div>
          <a href="menu.html?kategori=${encodeURIComponent(cat.nama)}" class="admin-cat-link">
            <span>${menuCount} menu terdaftar</span>
            <i data-lucide="arrow-up-right" style="width:13px;height:13px;"></i>
          </a>
        </div>
        <div class="admin-menu-actions">
          <button onclick="editCatPrep(${cat.id})" class="admin-menu-edit-btn">
            <i data-lucide="pencil" style="width:13px;height:13px;"></i> Edit
          </button>
          <button onclick="hapusCat(${cat.id}, '${cat.nama.replace(/'/g, "\\'")}')" class="admin-menu-del-btn" title="Hapus kategori">
            <i data-lucide="trash-2" style="width:14px;height:14px;"></i>
          </button>
        </div>
      </div>`;
  }).join('');
  lucide.createIcons();
}

/**
 * 4. Membuka modal input kategori
 */
function openCatModal(mode) {
  modalMode = mode;
  document.getElementById('catForm').reset();
  document.getElementById('catIdField').value = '';
  selectedCatIcon = 'coffee';
  document.getElementById('catIconField').value = selectedCatIcon;
  document.getElementById('modalTitle').textContent = mode === 'add' ? 'Tambah Kategori Baru' : 'Edit Kategori';
  renderIconPicker();
  document.getElementById('catModal').classList.add('show');
  lucide.createIcons();
}

/**
 * 5. Menutup modal
 */
function closeCatModal() {
  document.getElementById('catModal').classList.remove('show');
}

/**
 * 6. Mempersiapkan modal edit
 */
function editCatPrep(id) {
  const cat = allCategories.find(c => c.id === id);
  if (!cat) return;
  openCatModal('edit');
  document.getElementById('catIdField').value = cat.id;
  document.getElementById('namaKategori').value = cat.nama;
  selectedCatIcon = getCategoryIcon(cat.nama, cat.icon);
  document.getElementById('catIconField').value = selectedCatIcon;
  renderIconPicker();
}

/**
 * 7. Menyimpan kategori baru/perubahan ke API
 */
async function submitCat() {
  const id   = document.getElementById('catIdField').value;
  const nama = document.getElementById('namaKategori').value.trim();
  const icon = document.getElementById('catIconField').value || selectedCatIcon || 'tag';

  if (!nama) { showToast('Nama kategori wajib diisi.', 'warning'); return; }

  const endpoint = modalMode === 'edit' ? `/api/categories/${id}` : '/api/categories';
  const btn = document.getElementById('btnSimpanCat');
  btn.disabled = true;
  btn.innerHTML = '<i data-lucide="loader-circle" style="width:14px;height:14px;"></i> Menyimpan...';
  lucide.createIcons();

  try {
    if (modalMode === 'edit') {
      await API.put(endpoint, { nama, icon });
    } else {
      await API.post(endpoint, { nama, icon });
    }
    closeCatModal();
    showToast(modalMode === 'edit' ? 'Kategori berhasil diperbarui.' : 'Kategori berhasil ditambahkan.', 'success');
    loadCategories();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i data-lucide="save" style="width:14px;height:14px;"></i> Simpan Kategori';
    lucide.createIcons();
  }
}

/**
 * 8. Menghapus kategori
 */
async function hapusCat(id, nama) {
  const menuCount = allMenus.filter(m => m.kategori === nama).length;
  if (menuCount > 0) {
    showToast(
      `Kategori "${nama}" tidak bisa dihapus karena masih memiliki ${menuCount} menu. Pindahkan atau hapus menunya terlebih dahulu.`,
      'warning',
      5000
    );
    return;
  }

  const confirmed = await showConfirm({
    title: 'Hapus Kategori?',
    message: `Kategori "${nama}" akan dihapus permanen.`,
    confirmText: 'Hapus',
    cancelText: 'Batal',
    variant: 'danger'
  });
  if (!confirmed) return;
  try {
    await API.delete(`/api/categories/${id}`);
    showToast(`Kategori "${nama}" berhasil dihapus.`, 'success');
    loadCategories();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

/**
 * 9. Logout Admin
 */
function logout() {
  localStorage.removeItem('admin_token');
  localStorage.removeItem('admin_username');
  window.location.href = '/admin/login.html';
}

document.getElementById('catModal').addEventListener('click', function(e) {
  if (e.target === this) closeCatModal();
});

loadCategories();
