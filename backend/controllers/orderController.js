/**
 * ==============================================================================
 * CONTROLLER TRANSAKSI & PESANAN (backend/controllers/orderController.js)
 * ==============================================================================
 * 
 * TUJUAN & FUNGSI FILE:
 * File ini menangani seluruh siklus transaksi pemesanan dan dashboard admin:
 * 1. createOrder: Membuat pesanan baru, menghitung subtotal, dan mendaftarkan Snap token Midtrans.
 * 2. getOrderStatus: Mengambil status pesanan real-time untuk dilacak pelanggan.
 * 3. getAllOrders: Mengambil daftar pesanan terurut FIFO untuk dapur/kasir admin.
 * 4. updateOrderStatus / markPaid: Memperbarui status pesanan & menandai lunas transaksi tunai.
 * 5. getDashboardSummary: Menghitung total omset, jumlah pesanan, dan menu terlaris.
 * 
 * ALUR KERJA (DATA FLOW):
 * Masuk dari: Request HTTP yang diarahkan oleh `backend/routes/orders.js`
 * Keluar ke: Mengirim data Snap token Midtrans, status pesanan real-time, atau statistik admin.
 * ==============================================================================
 */

const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');
const config = require('../config');
const midtransClient = require('midtrans-client');

// Kumpulan koneksi SSE (Server-Sent Events) admin yang aktif — nol query DB saat idle
const sseClients = new Set();

function broadcastOrderEvent(eventType, payload = {}) {
  const data = JSON.stringify({ type: eventType, ...payload, ts: Date.now() });
  for (const res of sseClients) {
    try {
      res.write(`event: ${eventType}\ndata: ${data}\n\n`);
    } catch (e) {
      sseClients.delete(res);
    }
  }
}

// GET /api/orders/stream - Live stream pesanan masuk ke panel admin (Server-Sent Events)
function streamOrders(req, res) {
  const authHeader = req.headers['authorization'];
  const token = req.query.token || (authHeader && authHeader.split(' ')[1]);

  if (!token) {
    return res.status(401).json({ pesan: 'Token autentikasi diperlukan.' });
  }

  try {
    jwt.verify(token, config.jwtSecret);
  } catch (err) {
    return res.status(403).json({ pesan: 'Token tidak valid atau kedaluwarsa.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  // Kirim sinyal awal bahwa koneksi live aktif
  res.write(`event: connected\ndata: ${JSON.stringify({ status: 'live' })}\n\n`);
  sseClients.add(res);

  // Heartbeat ringan tiap 25 detik agar koneksi tidak diputus proxy/browser (tanpa query DB)
  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch (e) {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
}

const snapClient = new midtransClient.Snap({
  isProduction: config.midtrans.isProduction,
  serverKey: config.midtrans.serverKey,
  clientKey: config.midtrans.clientKey
});

// POST /api/orders
async function createOrder(req, res) {
  const { nomor_meja, items, metode_pembayaran, nama_pelanggan } = req.body;

  if (!nomor_meja || !items || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ pesan: 'Nomor meja dan item pesanan tidak boleh kosong.' });
  }

  const paymentMethod = metode_pembayaran === 'nontunai' ? 'nontunai' : 'tunai';
  const client = await db.pool.connect();
  
  try {
    await client.query('BEGIN');

    const insertOrderQuery = `
      INSERT INTO orders (nomor_meja, status, metode_pembayaran, status_pembayaran, nama_pelanggan) 
      VALUES ($1, 'Diproses', $2, 'Belum Bayar', $3) 
      RETURNING *
    `;
    const orderRes = await client.query(insertOrderQuery, [
      nomor_meja, 
      paymentMethod, 
      nama_pelanggan || 'Pelanggan'
    ]);
    const orderId = orderRes.rows[0].id;

    let totalHarga = 0;
    const itemDetails = [];

    for (const item of items) {
      const { menu_id, qty, varian } = item;
      
      if (!menu_id || qty <= 0) {
        throw new Error('Data item pesanan tidak valid.');
      }

      const menuRes = await client.query(
        'SELECT nama, harga, is_hot_ice, harga_hot, harga_ice FROM menu WHERE id = $1', 
        [menu_id]
      );
      if (menuRes.rows.length === 0) {
        throw new Error(`Menu dengan ID ${menu_id} tidak ditemukan.`);
      }
      
      const menu = menuRes.rows[0];
      let harga = Number(menu.harga);

      if (menu.is_hot_ice) {
        if (varian === 'Hot' && menu.harga_hot !== null) {
          harga = Number(menu.harga_hot);
        } else if (varian === 'Ice' && menu.harga_ice !== null) {
          harga = Number(menu.harga_ice);
        }
      }

      const subtotal = harga * Number(qty);
      totalHarga += subtotal;

      const insertItemQuery = `
        INSERT INTO order_items (order_id, menu_id, qty, subtotal, varian) 
        VALUES ($1, $2, $3, $4, $5)
      `;
      await client.query(insertItemQuery, [orderId, menu_id, qty, subtotal, varian || null]);

      itemDetails.push({
        id: `MENU-${menu_id}`,
        price: Number(harga),
        quantity: Number(qty),
        name: String(menu.nama + (varian ? ` (${varian})` : '')).substring(0, 50)
      });
    }

    await client.query('COMMIT');

    // Push notifikasi real-time langsung ke antrean admin (tanpa polling DB)
    broadcastOrderEvent('new_order', {
      id: orderId,
      nomor_meja,
      nama_pelanggan: nama_pelanggan || 'Pelanggan'
    });

    if (paymentMethod === 'nontunai') {
      try {
        const midtransOrderId = `ORDER-${orderId}-${Date.now()}`;
        const midtransParams = {
          transaction_details: {
            order_id: midtransOrderId,
            gross_amount: Number(totalHarga)
          },
          item_details: itemDetails,
          customer_details: {
            first_name: nama_pelanggan || `Pelanggan Meja ${nomor_meja}`
          }
        };

        const transaction = await snapClient.createTransaction(midtransParams);
        const snapToken = transaction.token;
        const redirectUrl = transaction.redirect_url;

        await db.query(
          'UPDATE orders SET midtrans_token = $1, midtrans_order_id = $2 WHERE id = $3',
          [snapToken, midtransOrderId, orderId]
        );

        return res.status(201).json({
          pesan: 'Pesanan berhasil dibuat. Silakan selesaikan pembayaran.',
          order_id: orderId,
          snap_token: snapToken,
          redirect_url: redirectUrl
        });
      } catch (midtransErr) {
        console.error('Error Midtrans Snap API:', midtransErr);
        return res.status(201).json({
          pesan: 'Pesanan dibuat, tetapi gagal memproses pembayaran online. Silakan bayar secara tunai di kasir.',
          order_id: orderId,
          fallback_to_cash: true
        });
      }
    }

    return res.status(201).json({
      pesan: 'Pesanan berhasil dibuat. Silakan bayar di kasir.',
      order_id: orderId
    });

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// GET /api/orders/:id/status
async function getOrderStatus(req, res) {
  const { id } = req.params;

  const orderRes = await db.query(
    'SELECT id, nomor_meja, nama_pelanggan, tanggal, status, metode_pembayaran, status_pembayaran, midtrans_token, midtrans_order_id FROM orders WHERE id = $1', 
    [id]
  );
  if (orderRes.rows.length === 0) {
    return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
  }

  const order = orderRes.rows[0];

  // Sinkronisasi otomatis status pembayaran dari Midtrans API jika belum lunas
  // (Penting agar pembayaran di Simulator / Sandbox tetap terdeteksi meski berjalan di localhost)
  if (
    order.metode_pembayaran === 'nontunai' &&
    order.status_pembayaran !== 'Sudah Bayar' &&
    order.midtrans_order_id
  ) {
    try {
      const txStatus = await snapClient.transaction.status(order.midtrans_order_id);
      const st = txStatus.transaction_status;
      const fraud = txStatus.fraud_status;

      let syncedStatus = order.status_pembayaran;
      if (st === 'settlement' || (st === 'capture' && fraud !== 'challenge')) {
        syncedStatus = 'Sudah Bayar';
      } else if (['cancel', 'deny', 'expire'].includes(st)) {
        syncedStatus = 'Gagal';
      } else if (st === 'pending') {
        syncedStatus = 'Belum Bayar';
      }

      if (syncedStatus !== order.status_pembayaran) {
        await db.query(
          "UPDATE orders SET status_pembayaran = $1 WHERE id = $2 AND status_pembayaran != 'Sudah Bayar'",
          [syncedStatus, order.id]
        );
        order.status_pembayaran = syncedStatus;
      }
    } catch (syncErr) {
      // Abaikan jika transaksi belum dibuat di Midtrans (404) atau gangguan jaringan sementara
    }
  }
  
  const itemsRes = await db.query(`
    SELECT oi.*, m.nama, m.harga 
    FROM order_items oi
    LEFT JOIN menu m ON oi.menu_id = m.id
    WHERE oi.order_id = $1
  `, [id]);

  res.json({
    order,
    items: itemsRes.rows
  });
}

// GET /api/orders/dashboard-summary
async function getDashboardSummary(req, res) {
  const menuCount = await db.query('SELECT COUNT(*) FROM menu');
  const ordersToday = await db.query("SELECT COUNT(*) FROM orders WHERE DATE(tanggal) = CURRENT_DATE");
  const ordersWeek = await db.query("SELECT COUNT(*) FROM orders WHERE tanggal >= CURRENT_DATE - INTERVAL '6 days'");
  const ordersPrevWeek = await db.query("SELECT COUNT(*) FROM orders WHERE tanggal >= CURRENT_DATE - INTERVAL '13 days' AND tanggal < CURRENT_DATE - INTERVAL '6 days'");
  const ordersProcessing = await db.query("SELECT COUNT(*) FROM orders WHERE status = 'Diproses'");
  const ordersReceived = await db.query("SELECT COUNT(*) FROM orders WHERE status = 'Diterima'");
  const ordersUnpaid = await db.query("SELECT COUNT(*) FROM orders WHERE status_pembayaran != 'Sudah Bayar'");

  // Omset multi-periode (hari ini, 7 hari, 30 hari, 6 bulan, 12 bulan) - hanya transaksi lunas
  const omsetStats = await db.query(`
    SELECT
      COALESCE(SUM(oi.subtotal) FILTER (WHERE DATE(o.tanggal) = CURRENT_DATE), 0) AS omset_hari_ini,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE DATE(o.tanggal) = CURRENT_DATE - INTERVAL '1 day'), 0) AS omset_kemarin,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= CURRENT_DATE - INTERVAL '6 days'), 0) AS omset_7_hari,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= CURRENT_DATE - INTERVAL '13 days' AND o.tanggal < CURRENT_DATE - INTERVAL '6 days'), 0) AS omset_7_hari_lalu,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= CURRENT_DATE - INTERVAL '29 days'), 0) AS omset_30_hari,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= CURRENT_DATE - INTERVAL '59 days' AND o.tanggal < CURRENT_DATE - INTERVAL '29 days'), 0) AS omset_30_hari_lalu,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '5 months'), 0) AS omset_6_bulan,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months' AND o.tanggal < DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '5 months'), 0) AS omset_6_bulan_lalu,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months'), 0) AS omset_12_bulan,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.metode_pembayaran != 'nontunai'), 0) AS omset_tunai_total,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.metode_pembayaran = 'nontunai'), 0) AS omset_nontunai_total
    FROM orders o
    JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status_pembayaran = 'Sudah Bayar'
  `);

  // Omset & jumlah pesanan per hari (30 hari terakhir) — dipisah Tunai vs Non-Tunai
  const dailyRes = await db.query(`
    SELECT
      TO_CHAR(DATE(o.tanggal), 'YYYY-MM-DD') AS tgl,
      COUNT(DISTINCT o.id)::INT AS jumlah_pesanan,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar'), 0) AS total_omset,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar' AND o.metode_pembayaran != 'nontunai'), 0) AS omset_tunai,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar' AND o.metode_pembayaran = 'nontunai'), 0) AS omset_nontunai,
      COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'Diproses')::INT AS diproses,
      COUNT(DISTINCT o.id) FILTER (WHERE o.status_pembayaran != 'Sudah Bayar')::INT AS belum_bayar
    FROM orders o
    LEFT JOIN order_items oi ON oi.order_id = o.id
    WHERE o.tanggal >= CURRENT_DATE - INTERVAL '29 days'
    GROUP BY DATE(o.tanggal)
    ORDER BY DATE(o.tanggal) ASC
  `);

  // Omset per bulan (12 bulan terakhir) — dipisah Tunai vs Non-Tunai
  const monthlyRes = await db.query(`
    SELECT
      TO_CHAR(DATE_TRUNC('month', o.tanggal), 'YYYY-MM') AS bulan,
      COUNT(DISTINCT o.id)::INT AS jumlah_pesanan,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar'), 0) AS total_omset,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar' AND o.metode_pembayaran != 'nontunai'), 0) AS omset_tunai,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar' AND o.metode_pembayaran = 'nontunai'), 0) AS omset_nontunai
    FROM orders o
    LEFT JOIN order_items oi ON oi.order_id = o.id
    WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months'
    GROUP BY DATE_TRUNC('month', o.tanggal)
    ORDER BY DATE_TRUNC('month', o.tanggal) ASC
  `);

  // Omset per jam hari ini — dipisah Tunai vs Non-Tunai
  const hourlyRes = await db.query(`
    SELECT
      EXTRACT(HOUR FROM o.tanggal)::INT AS jam,
      COUNT(DISTINCT o.id)::INT AS jumlah_pesanan,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar'), 0) AS total_omset,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar' AND o.metode_pembayaran != 'nontunai'), 0) AS omset_tunai,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.status_pembayaran = 'Sudah Bayar' AND o.metode_pembayaran = 'nontunai'), 0) AS omset_nontunai
    FROM orders o
    LEFT JOIN order_items oi ON oi.order_id = o.id
    WHERE DATE(o.tanggal) = CURRENT_DATE
    GROUP BY jam
    ORDER BY jam ASC
  `);

  // Penjualan per menu di 5 rentang waktu (Hari Ini, 7 Hari, 30 Hari, 6 Bulan, 12 Bulan) untuk Donut Chart
  const topMenuRes = await db.query(`
    SELECT
      COALESCE(m.nama, 'Menu Terhapus') AS nama,
      COALESCE(SUM(oi.qty) FILTER (WHERE DATE(o.tanggal) = CURRENT_DATE), 0)::INT AS qty_today,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE DATE(o.tanggal) = CURRENT_DATE), 0)::BIGINT AS omset_today,
      COALESCE(SUM(oi.qty) FILTER (WHERE o.tanggal >= CURRENT_DATE - INTERVAL '6 days'), 0)::INT AS qty_7d,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= CURRENT_DATE - INTERVAL '6 days'), 0)::BIGINT AS omset_7d,
      COALESCE(SUM(oi.qty) FILTER (WHERE o.tanggal >= CURRENT_DATE - INTERVAL '29 days'), 0)::INT AS qty_30d,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= CURRENT_DATE - INTERVAL '29 days'), 0)::BIGINT AS omset_30d,
      COALESCE(SUM(oi.qty) FILTER (WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '5 months'), 0)::INT AS qty_6m,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '5 months'), 0)::BIGINT AS omset_6m,
      COALESCE(SUM(oi.qty) FILTER (WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months'), 0)::INT AS qty_12m,
      COALESCE(SUM(oi.subtotal) FILTER (WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months'), 0)::BIGINT AS omset_12m
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    LEFT JOIN menu m ON oi.menu_id = m.id
    WHERE o.tanggal >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months'
    GROUP BY COALESCE(m.nama, 'Menu Terhapus')
  `);

  // 5 Pesanan Terbaru lengkap dengan total tagihan & pembayaran
  const recentOrders = await db.query(`
    SELECT
      o.id, o.nomor_meja, o.nama_pelanggan, o.tanggal, o.status,
      o.metode_pembayaran, o.status_pembayaran,
      COALESCE(SUM(oi.subtotal), 0) AS total_harga
    FROM orders o
    LEFT JOIN order_items oi ON oi.order_id = o.id
    GROUP BY o.id
    ORDER BY o.tanggal DESC
    LIMIT 5
  `);

  const om = omsetStats.rows[0] || {};
  res.json({
    jumlah_menu: parseInt(menuCount.rows[0].count, 10),
    pesanan_hari_ini: parseInt(ordersToday.rows[0].count, 10),
    pesanan_minggu_ini: parseInt(ordersWeek.rows[0].count, 10),
    pesanan_minggu_lalu: parseInt(ordersPrevWeek.rows[0].count, 10),
    pesanan_diproses: parseInt(ordersProcessing.rows[0].count, 10),
    pesanan_diterima: parseInt(ordersReceived.rows[0].count, 10),
    pesanan_belum_bayar: parseInt(ordersUnpaid.rows[0].count, 10),
    omset_7_hari: Number(om.omset_7_hari || 0),
    omset_7_hari_lalu: Number(om.omset_7_hari_lalu || 0),
    omset_30_hari: Number(om.omset_30_hari || 0),
    omset_30_hari_lalu: Number(om.omset_30_hari_lalu || 0),
    omset_6_bulan: Number(om.omset_6_bulan || 0),
    omset_6_bulan_lalu: Number(om.omset_6_bulan_lalu || 0),
    omset_12_bulan: Number(om.omset_12_bulan || 0),
    omset_hari_ini: Number(om.omset_hari_ini || 0),
    omset_kemarin: Number(om.omset_kemarin || 0),
    omset_tunai_total: Number(om.omset_tunai_total || 0),
    omset_nontunai_total: Number(om.omset_nontunai_total || 0),
    omset_per_hari: dailyRes.rows.map(r => ({
      tgl: r.tgl,
      jumlah_pesanan: Number(r.jumlah_pesanan || 0),
      total_omset: Number(r.total_omset || 0),
      omset_tunai: Number(r.omset_tunai || 0),
      omset_nontunai: Number(r.omset_nontunai || 0),
      diproses: Number(r.diproses || 0),
      belum_bayar: Number(r.belum_bayar || 0)
    })),
    omset_per_bulan: monthlyRes.rows.map(r => ({
      bulan: r.bulan,
      jumlah_pesanan: Number(r.jumlah_pesanan || 0),
      total_omset: Number(r.total_omset || 0),
      omset_tunai: Number(r.omset_tunai || 0),
      omset_nontunai: Number(r.omset_nontunai || 0)
    })),
    omset_per_jam: hourlyRes.rows.map(r => ({
      jam: Number(r.jam),
      jumlah_pesanan: Number(r.jumlah_pesanan || 0),
      total_omset: Number(r.total_omset || 0),
      omset_tunai: Number(r.omset_tunai || 0),
      omset_nontunai: Number(r.omset_nontunai || 0)
    })),
    menu_terlaris: topMenuRes.rows.map(r => ({
      nama: r.nama,
      today: { qty: Number(r.qty_today || 0), omset: Number(r.omset_today || 0) },
      '7d':  { qty: Number(r.qty_7d || 0), omset: Number(r.omset_7d || 0) },
      '30d': { qty: Number(r.qty_30d || 0), omset: Number(r.omset_30d || 0) },
      '6m':  { qty: Number(r.qty_6m || 0), omset: Number(r.omset_6m || 0) },
      '12m': { qty: Number(r.qty_12m || 0), omset: Number(r.omset_12m || 0) }
    })),
    pesanan_terbaru: recentOrders.rows
  });
}

// GET /api/orders
async function getAllOrders(req, res) {
  const ordersRes = await db.query('SELECT * FROM orders ORDER BY tanggal ASC');
  const orders = ordersRes.rows;

  for (let order of orders) {
    const itemsRes = await db.query(`
      SELECT oi.*, m.nama 
      FROM order_items oi
      LEFT JOIN menu m ON oi.menu_id = m.id
      WHERE oi.order_id = $1
    `, [order.id]);
    order.items = itemsRes.rows;
  }

  res.json(orders);
}

// PATCH /api/orders/:id/status
async function updateOrderStatus(req, res) {
  const { id } = req.params;
  const { status } = req.body;

  const statusValid = ['Diproses', 'Diterima'];
  if (!status || !statusValid.includes(status)) {
    return res.status(400).json({ pesan: 'Status tidak valid.' });
  }

  const updateRes = await db.query(
    'UPDATE orders SET status = $1 WHERE id = $2 RETURNING *',
    [status, id]
  );
  if (updateRes.rows.length === 0) {
    return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
  }

  broadcastOrderEvent('order_updated', { id: Number(id), status });

  res.json({
    pesan: 'Status pesanan berhasil diperbarui.',
    order: updateRes.rows[0]
  });
}

// POST /api/orders/notification
async function handleMidtransNotification(req, res) {
  const statusResponse = req.body;
  const {
    order_id: midtransOrderId,
    status_code: statusCode,
    gross_amount: grossAmount,
    signature_key: signatureKey,
    transaction_status: transactionStatus,
    fraud_status: fraudStatus
  } = statusResponse;

  // 1. Validasi Signature Key resmi dari Midtrans (SHA-512)
  if (signatureKey && config.midtrans.serverKey) {
    const expectedSignature = crypto
      .createHash('sha512')
      .update(`${midtransOrderId}${statusCode}${grossAmount}${config.midtrans.serverKey}`)
      .digest('hex');

    if (signatureKey !== expectedSignature) {
      return res.status(403).json({ pesan: 'Signature Midtrans tidak valid.' });
    }
  }

  const parts = (midtransOrderId || '').split('-');
  const dbOrderId = parseInt(parts[1], 10);

  if (isNaN(dbOrderId)) {
    return res.status(400).json({ pesan: 'Order ID tidak valid.' });
  }

  let paymentStatus = 'Belum Bayar';
  if (transactionStatus === 'capture') {
    paymentStatus = (fraudStatus === 'challenge') ? 'Belum Bayar' : 'Sudah Bayar';
  } else if (transactionStatus === 'settlement') {
    paymentStatus = 'Sudah Bayar';
  } else if (['cancel', 'deny', 'expire'].includes(transactionStatus)) {
    paymentStatus = 'Gagal';
  }

  // 2. Anti-overwrite: pesanan yang sudah 'Sudah Bayar' tidak boleh ditimpa lagi
  await db.query(
    "UPDATE orders SET status_pembayaran = $1 WHERE id = $2 AND status_pembayaran != 'Sudah Bayar'",
    [paymentStatus, dbOrderId]
  );
  broadcastOrderEvent('order_updated', { id: dbOrderId, status_pembayaran: paymentStatus });
  res.status(200).send('OK');
}

// POST /api/orders/:id/retry-payment (Cegah Double Payment sebelum bayar ulang)
async function retryPayment(req, res) {
  const { id } = req.params;

  const orderRes = await db.query(
    'SELECT id, nomor_meja, nama_pelanggan, metode_pembayaran, status_pembayaran, midtrans_token, midtrans_order_id FROM orders WHERE id = $1',
    [id]
  );
  if (orderRes.rows.length === 0) {
    return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
  }

  const order = orderRes.rows[0];

  // 1. Jika sudah lunas di database, langsung tolak bayar ulang
  if (order.status_pembayaran === 'Sudah Bayar') {
    return res.json({
      already_paid: true,
      pesan: 'Pesanan ini sudah lunas. Tidak perlu melakukan pembayaran ulang.'
    });
  }

  if (order.metode_pembayaran !== 'nontunai') {
    return res.status(400).json({ pesan: 'Pesanan ini menggunakan metode pembayaran tunai.' });
  }

  // 2. Verifikasi status asli transaksi sebelumnya ke Server Midtrans
  if (order.midtrans_order_id) {
    try {
      const txStatus = await snapClient.transaction.status(order.midtrans_order_id);
      const st = txStatus.transaction_status;
      const fraud = txStatus.fraud_status;

      // Sudah lunas di Midtrans -> sinkronkan DB & blokir pembayaran ganda
      if (st === 'settlement' || (st === 'capture' && fraud !== 'challenge')) {
        await db.query("UPDATE orders SET status_pembayaran = 'Sudah Bayar' WHERE id = $1", [id]);
        return res.json({
          already_paid: true,
          pesan: 'Pembayaran sebelumnya sudah berhasil tercatat di Midtrans!'
        });
      }

      // Masih pending di Midtrans -> pakai ulang token lama (tidak membuat tagihan baru)
      if (st === 'pending' && order.midtrans_token) {
        return res.json({
          already_paid: false,
          reused_token: true,
          snap_token: order.midtrans_token,
          pesan: 'Melanjutkan pembayaran yang tertunda.'
        });
      }

      // Jika status expire / cancel / deny -> lanjut ke langkah 3 untuk buat token baru
    } catch (midtransStatusErr) {
      // Jika status 404 (user menutup popup sebelum memilih metode bayar) & token lama masih ada, pakai ulang token lama
      const httpCode = midtransStatusErr?.httpStatusCode || midtransStatusErr?.ApiResponse?.status_code;
      if (String(httpCode) === '404' && order.midtrans_token && order.status_pembayaran === 'Belum Bayar') {
        return res.json({
          already_paid: false,
          reused_token: true,
          snap_token: order.midtrans_token,
          pesan: 'Melanjutkan pembayaran sebelumnya.'
        });
      }
    }
  } else if (order.midtrans_token && order.status_pembayaran === 'Belum Bayar') {
    // Fallback untuk order lama sebelum kolom midtrans_order_id ditambahkan
    return res.json({
      already_paid: false,
      reused_token: true,
      snap_token: order.midtrans_token
    });
  }

  // 3. Transaksi lama benar-benar gagal/expired -> buat Midtrans Order ID & Snap Token baru
  const itemsRes = await db.query(`
    SELECT oi.*, m.nama
    FROM order_items oi
    LEFT JOIN menu m ON oi.menu_id = m.id
    WHERE oi.order_id = $1
  `, [id]);

  let totalHarga = 0;
  const itemDetails = itemsRes.rows.map(item => {
    const qty = Number(item.qty || 1);
    const subtotal = Number(item.subtotal || 0);
    const unitPrice = qty > 0 ? Math.round(subtotal / qty) : subtotal;
    totalHarga += subtotal;
    return {
      id: `MENU-${item.menu_id}`,
      price: unitPrice,
      quantity: qty,
      name: String((item.nama || 'Menu') + (item.varian ? ` (${item.varian})` : '')).substring(0, 50)
    };
  });

  const newMidtransOrderId = `ORDER-${order.id}-${Date.now()}`;
  const transaction = await snapClient.createTransaction({
    transaction_details: {
      order_id: newMidtransOrderId,
      gross_amount: Number(totalHarga)
    },
    item_details: itemDetails,
    customer_details: {
      first_name: order.nama_pelanggan || `Pelanggan Meja ${order.nomor_meja}`
    }
  });

  await db.query(
    "UPDATE orders SET midtrans_token = $1, midtrans_order_id = $2, status_pembayaran = 'Belum Bayar' WHERE id = $3 AND status_pembayaran != 'Sudah Bayar'",
    [transaction.token, newMidtransOrderId, order.id]
  );

  return res.json({
    already_paid: false,
    reused_token: false,
    snap_token: transaction.token,
    pesan: 'Token pembayaran baru berhasil dibuat.'
  });
}

// POST /api/orders/:id/mark-paid
async function markOrderAsPaid(req, res) {
  const { id } = req.params;

  const updateRes = await db.query(
    "UPDATE orders SET status_pembayaran = 'Sudah Bayar' WHERE id = $1 RETURNING id",
    [id]
  );
  if (updateRes.rows.length === 0) {
    return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
  }
  
  broadcastOrderEvent('order_updated', { id: Number(id), status_pembayaran: 'Sudah Bayar' });
  res.json({ pesan: 'Pesanan berhasil ditandai sebagai Lunas.' });
}

// POST /api/orders/:id/update-payment-client
async function updatePaymentFromClient(req, res) {
  const { id } = req.params;
  const { status_pembayaran } = req.body;
  const paymentStatus = status_pembayaran || 'Sudah Bayar';

  // Anti-overwrite: jangan timpa pesanan yang sudah berstatus 'Sudah Bayar'
  const updateRes = await db.query(
    "UPDATE orders SET status_pembayaran = $1 WHERE id = $2 AND status_pembayaran != 'Sudah Bayar' RETURNING id",
    [paymentStatus, id]
  );

  if (updateRes.rows.length === 0) {
    const check = await db.query('SELECT status_pembayaran FROM orders WHERE id = $1', [id]);
    if (check.rows.length === 0) {
      return res.status(404).json({ pesan: 'Pesanan tidak ditemukan.' });
    }
    return res.json({
      pesan: 'Pesanan sudah berstatus lunas.',
      status_pembayaran: check.rows[0].status_pembayaran
    });
  }
  
  broadcastOrderEvent('order_updated', { id: Number(id), status_pembayaran: paymentStatus });
  res.json({ pesan: 'Status pembayaran berhasil diperbarui dari client.', status_pembayaran: paymentStatus });
}

// DELETE /api/orders/today
async function deleteAllOrders(req, res) {
  const result = await db.query("DELETE FROM orders");
  broadcastOrderEvent('order_updated', { cleared: true });
  res.json({ pesan: `Berhasil menghapus seluruh pesanan (${result.rowCount} pesanan telah dibersihkan).` });
}

module.exports = {
  streamOrders,
  createOrder,
  getOrderStatus,
  getDashboardSummary,
  getAllOrders,
  updateOrderStatus,
  handleMidtransNotification,
  retryPayment,
  markOrderAsPaid,
  updatePaymentFromClient,
  deleteAllOrders
};
