-- ==============================================================================
-- SKEMA INISIALISASI DATABASE POSTGRESQL (backend/init.sql)
-- ==============================================================================
-- 
-- TUJUAN & FUNGSI FILE:
-- Membuat seluruh struktur tabel yang diperlukan aplikasi serta data benih (seed) default.
-- 
-- STRUKTUR TABEL:
-- 1. users (Kredensial Admin)
-- 2. categories (Daftar Kategori Produk)
-- 3. menu (Katalog Makanan & Minuman)
-- 4. orders (Informasi Transaksi & Meja)
-- 5. order_items (Detail Kuantitas Produk Terpesan)
-- ==============================================================================

-- 1. Tabel Users
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(50) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL
);

-- 2. Tabel Kategori Dinamis
CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    nama VARCHAR(50) UNIQUE NOT NULL,
    icon VARCHAR(40) DEFAULT 'tag'
);

-- Seed kategori default
INSERT INTO categories (nama) VALUES ('Minuman'), ('Makanan'), ('Snack') ON CONFLICT DO NOTHING;

-- 3. Tabel Menu
CREATE TABLE IF NOT EXISTS menu (
    id SERIAL PRIMARY KEY,
    nama VARCHAR(100) NOT NULL,
    harga INT NOT NULL,
    gambar TEXT, -- Berisi URL gambar/Base64
    kategori VARCHAR(50) NOT NULL,
    deskripsi TEXT,
    is_hot_ice BOOLEAN DEFAULT FALSE,
    harga_hot INT,
    harga_ice INT,
    is_favorit BOOLEAN DEFAULT FALSE
);

-- 4. Tabel Orders
CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    nomor_meja VARCHAR(10) NOT NULL,
    nama_pelanggan VARCHAR(100) DEFAULT 'Pelanggan',
    tanggal TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) DEFAULT 'Diproses', -- 'Diproses', 'Diterima'
    metode_pembayaran VARCHAR(20) DEFAULT 'tunai', -- 'tunai' atau 'nontunai'
    status_pembayaran VARCHAR(20) DEFAULT 'Belum Bayar', -- 'Belum Bayar' atau 'Sudah Bayar'
    midtrans_token VARCHAR(100),
    midtrans_order_id VARCHAR(100)
);

-- 5. Tabel Order Items (Detail item pesanan)
CREATE TABLE IF NOT EXISTS order_items (
    id SERIAL PRIMARY KEY,
    order_id INT REFERENCES orders(id) ON DELETE CASCADE,
    menu_id INT REFERENCES menu(id) ON DELETE SET NULL,
    qty INT NOT NULL,
    subtotal INT NOT NULL,
    varian VARCHAR(20) -- 'Hot', 'Ice', atau NULL
);

-- 6. Aktifkan Row Level Security (RLS) untuk mencegah akses publik via Supabase REST API
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE menu ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;

