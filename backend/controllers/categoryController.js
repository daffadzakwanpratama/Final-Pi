/**
 * ==============================================================================
 * CONTROLLER MANAJEMEN KATEGORI MENU (backend/controllers/categoryController.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * File ini bertindak sebagai pelaksana operasi CRUD untuk kategori produk:
 * 1. getAllCategories: Mengambil semua data kategori dari database PostgreSQL.
 * 2. createCategory: Menambahkan kategori baru (memeriksa duplikasi nama).
 * 3. updateCategory: Mengubah nama kategori berdasarkan ID.
 * 4. deleteCategory: Menghapus kategori tertentu berdasarkan ID.
 * 
 * ALUR KERJA (DATA FLOW):
 * Masuk dari: Request HTTP yang diarahkan oleh `backend/routes/categories.js`
 * Keluar ke: Respon JSON hasil query PostgreSQL ke client (frontend admin/klien).
 * ==============================================================================
 */

const db = require('../db');

// GET /api/categories
async function getAllCategories(req, res) {
  const resCat = await db.query('SELECT * FROM categories ORDER BY nama');
  res.json(resCat.rows);
}

// POST /api/categories
async function createCategory(req, res) {
  const { nama, icon } = req.body;
  if (!nama || !nama.trim()) {
    return res.status(400).json({ pesan: 'Nama kategori tidak boleh kosong.' });
  }

  const categoryName = nama.trim();
  const categoryIcon = (icon || 'tag').trim();
  const checkCat = await db.query('SELECT id FROM categories WHERE nama = $1', [categoryName]);
  if (checkCat.rows.length > 0) {
    return res.status(400).json({ pesan: 'Nama kategori sudah terdaftar.' });
  }

  const resInsert = await db.query(
    'INSERT INTO categories (nama, icon) VALUES ($1, $2) RETURNING *',
    [categoryName, categoryIcon]
  );

  res.status(201).json({
    pesan: 'Kategori baru berhasil ditambahkan.',
    category: resInsert.rows[0]
  });
}

// PUT /api/categories/:id
async function updateCategory(req, res) {
  const { id } = req.params;
  const { nama, icon } = req.body;

  if (!nama || !nama.trim()) {
    return res.status(400).json({ pesan: 'Nama kategori tidak boleh kosong.' });
  }

  const categoryName = nama.trim();
  const categoryIcon = (icon || 'tag').trim();

  // Memeriksa apakah nama baru sudah dipakai oleh kategori lain
  const checkDuplicate = await db.query(
    'SELECT id FROM categories WHERE nama = $1 AND id <> $2',
    [categoryName, id]
  );
  if (checkDuplicate.rows.length > 0) {
    return res.status(400).json({ pesan: 'Nama kategori sudah digunakan.' });
  }

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const oldCatRes = await client.query('SELECT nama FROM categories WHERE id = $1', [id]);
    if (oldCatRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ pesan: 'Kategori tidak ditemukan.' });
    }
    const oldName = oldCatRes.rows[0].nama;

    const resUpdate = await client.query(
      'UPDATE categories SET nama = $1, icon = $2 WHERE id = $3 RETURNING *',
      [categoryName, categoryIcon, id]
    );

    // Sinkronkan nama kategori di tabel menu agar relasi tidak terputus saat rename
    if (oldName !== categoryName) {
      await client.query('UPDATE menu SET kategori = $1 WHERE kategori = $2', [categoryName, oldName]);
    }

    await client.query('COMMIT');
    res.json({
      pesan: 'Kategori berhasil diperbarui.',
      category: resUpdate.rows[0]
    });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// DELETE /api/categories/:id
async function deleteCategory(req, res) {
  const { id } = req.params;

  // Pastikan kategori ada terlebih dahulu
  const catRes = await db.query('SELECT id, nama FROM categories WHERE id = $1', [id]);
  if (catRes.rows.length === 0) {
    return res.status(404).json({ pesan: 'Kategori tidak ditemukan.' });
  }

  const categoryName = catRes.rows[0].nama;

  // Cegah penghapusan jika kategori masih digunakan oleh menu
  const menuCheck = await db.query('SELECT COUNT(*)::INT AS total FROM menu WHERE kategori = $1', [categoryName]);
  const totalMenu = menuCheck.rows[0].total;
  if (totalMenu > 0) {
    return res.status(400).json({
      pesan: `Kategori "${categoryName}" tidak dapat dihapus karena masih digunakan oleh ${totalMenu} menu. Hapus atau pindahkan menunya terlebih dahulu.`
    });
  }

  await db.query('DELETE FROM categories WHERE id = $1', [id]);
  res.json({ pesan: 'Kategori berhasil dihapus.' });
}

module.exports = {
  getAllCategories,
  createCategory,
  updateCategory,
  deleteCategory
};
