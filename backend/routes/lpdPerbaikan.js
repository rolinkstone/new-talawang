// routes/lpdPerbaikan.js
// Fitur terpisah dari modul LPD: PERBAIKAN LPD khusus Admin.
// Alur: cari LPD berdasarkan No ST -> buka -> kelola upload foto dokumentasi LPD.
// Berbeda dengan modul LPD biasa, upload/hapus dokumentasi di sini tidak dibatasi
// status LPD sehingga Admin dapat memperbaiki dokumentasi kapan saja.

const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('../db');
const { keycloakAuth, getUsername } = require('../middleware/keycloakAuth');
const { MASKED_LOKASI, maskLokasi } = require('../utils/lokasiCrypto');

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const lpdUploadDir = path.join(__dirname, '../public/uploads/lpd-dokumentasi');
if (!fs.existsSync(lpdUploadDir)) {
    fs.mkdirSync(lpdUploadDir, { recursive: true });
}

const lpdStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, lpdUploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, 'lpd-dokumentasi-' + uniqueSuffix + ext);
    }
});

const uploadLpd = multer({
    storage: lpdStorage,
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif|webp/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        if (mimetype && extname) {
            return cb(null, true);
        }
        cb(new Error('Hanya file gambar (jpeg, jpg, png, gif, webp) yang diperbolehkan'));
    }
});

const requireAdmin = (req, res) => {
    if (!req.user?.isAdmin) {
        res.status(403).json({
            success: false,
            message: 'Fitur Perbaikan LPD hanya dapat diakses oleh Admin'
        });
        return false;
    }
    return true;
};

const isPositiveInt = (value) => /^\d+$/.test(String(value ?? '')) && Number(value) > 0;

const statusPriority = (status) => {
    switch (status) {
        case 'selesai': return 0;
        case 'menunggu_kabalai': return 1;
        case 'menunggu_katim': return 2;
        case 'ditolak_kabalai': return 3;
        case 'ditolak_katim': return 4;
        default: return 5;
    }
};

const formatKegiatanRow = (row) => ({
    id: row.id,
    kegiatan: row.kegiatan,
    no_st: row.no_st,
    tgl_st: row.tgl_st,
    mak: row.mak,
    kota_kab_kecamatan: Number(row.kota_kab_kecamatan_encrypted) === 1
        ? MASKED_LOKASI
        : maskLokasi(row.kota_kab_kecamatan),
    lokasi_terenkripsi: Number(row.kota_kab_kecamatan_encrypted) === 1,
    tgl_mulai: row.tgl_mulai,
    tgl_selesai: row.tgl_selesai,
    lpd_status: row.lpd_status || 'draft',
    created_at: row.created_at
});

// ========== GET - Pencarian LPD berdasarkan No ST ==========
router.get('/', keycloakAuth, async (req, res) => {
    if (!requireAdmin(req, res)) return;

    const searchTerm = String(req.query.q || '').trim();

    if (!searchTerm) {
        return res.status(400).json({
            success: false,
            message: 'Masukkan nomor surat tugas yang ingin dicari'
        });
    }

    const parsedLimit = parseInt(req.query.limit, 10);
    const limit = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : DEFAULT_LIMIT, 1), MAX_LIMIT);
    const pattern = `%${searchTerm}%`;

    try {
        const [rows] = await db.query(
            `SELECT
                n.id,
                n.kegiatan,
                n.no_st,
                DATE_FORMAT(n.tgl_st, '%Y-%m-%d') as tgl_st,
                n.mak,
                n.kota_kab_kecamatan,
                n.kota_kab_kecamatan_encrypted,
                DATE_FORMAT(n.rencana_tanggal_pelaksanaan, '%Y-%m-%d') as tgl_mulai,
                DATE_FORMAT(n.rencana_tanggal_pelaksanaan_akhir, '%Y-%m-%d') as tgl_selesai,
                COALESCE(l.lpd_status, 'draft') as lpd_status,
                n.created_at
             FROM nominatif_kegiatan n
             LEFT JOIN lpd_status l ON n.id = l.kegiatan_id
             WHERE n.no_st LIKE ?
               AND COALESCE(n.status, '') != 'dibatalkan'
               AND COALESCE(n.status_2, '') != 'dibatalkan'
             ORDER BY n.created_at DESC
             LIMIT ?`,
            [pattern, limit]
        );

        const ids = rows.map((row) => row.id);
        const dokumentasiCount = {};
        const rincianCount = {};

        if (ids.length > 0) {
            const placeholders = ids.map(() => '?').join(',');
            const [docRows] = await db.query(
                `SELECT kegiatan_id, COUNT(*) as count FROM lpd_dokumentasi
                 WHERE kegiatan_id IN (${placeholders}) GROUP BY kegiatan_id`,
                ids
            );
            docRows.forEach((row) => { dokumentasiCount[row.kegiatan_id] = Number(row.count) || 0; });

            const [rincianRows] = await db.query(
                `SELECT kegiatan_id, COUNT(*) as count FROM lpd_rincian_kegiatan
                 WHERE kegiatan_id IN (${placeholders}) GROUP BY kegiatan_id`,
                ids
            );
            rincianRows.forEach((row) => { rincianCount[row.kegiatan_id] = Number(row.count) || 0; });
        }

        // LPD bersifat shared per No ST -> tampilkan satu baris per No ST.
        // Sumber data dipilih dari kegiatan yang LPD-nya paling siap.
        const groups = new Map();
        rows.forEach((row) => {
            const key = String(row.no_st || '').trim() || `id:${row.id}`;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(row);
        });

        const hasData = (row) => (dokumentasiCount[row.id] || 0) > 0 || (rincianCount[row.id] || 0) > 0;

        const data = [...groups.values()].map((group) => {
            const source = [...group].sort((a, b) => {
                const statusDiff = statusPriority(a.lpd_status) - statusPriority(b.lpd_status);
                if (statusDiff !== 0) return statusDiff;
                const dataDiff = Number(hasData(b)) - Number(hasData(a));
                if (dataDiff !== 0) return dataDiff;
                return Number(b.id) - Number(a.id);
            })[0];

            return {
                ...formatKegiatanRow(source),
                lpd_kegiatan_id: source.id,
                jumlah_kegiatan: group.length,
                daftar_kegiatan: group.map((row) => row.kegiatan),
                jumlah_dokumentasi: dokumentasiCount[source.id] || 0,
                jumlah_rincian: rincianCount[source.id] || 0
            };
        });

        console.log(`🔎 Admin ${getUsername(req.user)} mencari LPD No ST "${searchTerm}": ${data.length} hasil`);

        res.status(200).json({
            success: true,
            message: data.length > 0
                ? `Ditemukan ${data.length} LPD`
                : 'Tidak ada LPD yang cocok',
            data,
            meta: {
                count: data.length,
                limit,
                searchTerm
            }
        });
    } catch (error) {
        console.error('❌ Error searching LPD for perbaikan:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mencari data LPD',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
});

// ========== GET DETAIL - LPD beserta dokumentasi ==========
router.get('/:id', keycloakAuth, async (req, res) => {
    if (!requireAdmin(req, res)) return;

    const { id } = req.params;
    if (!isPositiveInt(id)) {
        return res.status(400).json({ success: false, message: 'ID kegiatan tidak valid' });
    }

    try {
        const [kegiatanRows] = await db.query(
            `SELECT
                n.id,
                n.kegiatan,
                n.no_st,
                DATE_FORMAT(n.tgl_st, '%Y-%m-%d') as tgl_st,
                n.mak,
                n.kota_kab_kecamatan,
                n.kota_kab_kecamatan_encrypted,
                DATE_FORMAT(n.rencana_tanggal_pelaksanaan, '%Y-%m-%d') as tgl_mulai,
                DATE_FORMAT(n.rencana_tanggal_pelaksanaan_akhir, '%Y-%m-%d') as tgl_selesai,
                COALESCE(l.lpd_status, 'draft') as lpd_status,
                n.created_at
             FROM nominatif_kegiatan n
             LEFT JOIN lpd_status l ON n.id = l.kegiatan_id
             WHERE n.id = ?`,
            [id]
        );

        if (kegiatanRows.length === 0) {
            return res.status(404).json({ success: false, message: 'Kegiatan tidak ditemukan' });
        }

        const [dokumentasi] = await db.query(
            `SELECT id, file_path, file_name, file_type, file_size, keterangan, created_at
             FROM lpd_dokumentasi
             WHERE kegiatan_id = ?
             ORDER BY created_at ASC`,
            [id]
        );

        res.status(200).json({
            success: true,
            message: 'Data LPD berhasil diambil',
            data: {
                ...formatKegiatanRow(kegiatanRows[0]),
                lpd_kegiatan_id: Number(id),
                dokumentasi
            }
        });
    } catch (error) {
        console.error('❌ Error fetching LPD detail for perbaikan:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal mengambil data LPD',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
});

// ========== POST - Upload foto dokumentasi LPD (tanpa batasan status) ==========
router.post('/:id/dokumentasi', keycloakAuth, (req, res) => {
    if (!requireAdmin(req, res)) return;

    uploadLpd.array('files', 20)(req, res, async (err) => {
        if (err) {
            console.error('Upload error:', err);
            return res.status(400).json({ success: false, message: err.message });
        }

        const { id } = req.params;
        if (!isPositiveInt(id)) {
            return res.status(400).json({ success: false, message: 'ID kegiatan tidak valid' });
        }

        try {
            const [kegiatan] = await db.query(
                'SELECT id FROM nominatif_kegiatan WHERE id = ?',
                [id]
            );

            if (kegiatan.length === 0) {
                return res.status(404).json({ success: false, message: 'Kegiatan tidak ditemukan' });
            }

            const files = req.files || [];
            if (files.length === 0) {
                return res.status(400).json({ success: false, message: 'Pilih minimal satu foto untuk diupload' });
            }

            let keteranganList = [];
            if (req.body?.keterangan_list) {
                try {
                    const parsed = JSON.parse(req.body.keterangan_list);
                    if (Array.isArray(parsed)) keteranganList = parsed;
                } catch (e) {
                    console.error('Error parsing keterangan_list:', e);
                }
            }

            const savedFiles = [];
            for (let i = 0; i < files.length; i++) {
                const file = files[i];
                const filePath = `/uploads/lpd-dokumentasi/${file.filename}`;
                const item = keteranganList[i];
                const keterangan = typeof item === 'object' && item !== null
                    ? (item.keterangan || '')
                    : (item || '');

                const [result] = await db.query(
                    `INSERT INTO lpd_dokumentasi
                     (kegiatan_id, file_path, file_name, file_type, file_size, keterangan)
                     VALUES (?, ?, ?, ?, ?, ?)`,
                    [id, filePath, file.originalname, file.mimetype, file.size, keterangan]
                );

                savedFiles.push({
                    id: result.insertId,
                    file_path: filePath,
                    file_name: file.originalname,
                    file_type: file.mimetype,
                    file_size: file.size,
                    keterangan
                });
            }

            console.log(`✅ Admin ${getUsername(req.user)} upload ${savedFiles.length} dokumentasi LPD untuk kegiatan ${id}`);

            res.status(200).json({
                success: true,
                message: `${savedFiles.length} foto dokumentasi berhasil diupload`,
                data: savedFiles
            });
        } catch (error) {
            console.error('❌ Error uploading dokumentasi LPD for perbaikan:', error);
            (req.files || []).forEach((file) => {
                const filePath = path.join(lpdUploadDir, file.filename);
                if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
            });
            res.status(500).json({
                success: false,
                message: 'Gagal mengupload dokumentasi LPD',
                error: process.env.NODE_ENV === 'development' ? error.message : undefined
            });
        }
    });
});

// ========== DELETE - Hapus foto dokumentasi LPD (tanpa batasan status) ==========
router.delete('/dokumentasi/:dokumentasiId', keycloakAuth, async (req, res) => {
    if (!requireAdmin(req, res)) return;

    const { dokumentasiId } = req.params;
    if (!isPositiveInt(dokumentasiId)) {
        return res.status(400).json({ success: false, message: 'ID dokumentasi tidak valid' });
    }

    try {
        const [dokumentasi] = await db.query(
            'SELECT id, file_path, file_name FROM lpd_dokumentasi WHERE id = ?',
            [dokumentasiId]
        );

        if (dokumentasi.length === 0) {
            return res.status(404).json({ success: false, message: 'Dokumentasi tidak ditemukan' });
        }

        const filePath = path.join(__dirname, '../public', dokumentasi[0].file_path || '');
        if (dokumentasi[0].file_path && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }

        await db.query('DELETE FROM lpd_dokumentasi WHERE id = ?', [dokumentasiId]);

        console.log(`🗑️ Admin ${getUsername(req.user)} menghapus dokumentasi LPD ${dokumentasiId}`);

        res.status(200).json({
            success: true,
            message: 'Dokumentasi berhasil dihapus'
        });
    } catch (error) {
        console.error('❌ Error deleting dokumentasi LPD for perbaikan:', error);
        res.status(500).json({
            success: false,
            message: 'Gagal menghapus dokumentasi LPD',
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
});

module.exports = router;
