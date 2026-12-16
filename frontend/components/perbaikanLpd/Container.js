// components/perbaikanLpd/Container.js
// Fitur terpisah dari modul LPD: PERBAIKAN LPD (khusus Admin).
// Alur: cari LPD berdasarkan No ST, lalu kelola upload/hapus foto dokumentasi LPD
// tanpa dibatasi status LPD.
import React, { useState, useRef } from 'react';
import axios from 'axios';
import { FaCamera, FaEdit, FaRedo, FaSearch, FaTimes, FaTrash } from 'react-icons/fa';
import LpdModal from '../lpd/LpdModal';
import { formatDateForDisplay } from '../../utils/formatters';

const STATUS_LABELS = {
    draft: { text: 'Draft', color: 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200' },
    menunggu_katim: { text: 'Menunggu Katim', color: 'bg-amber-100 text-amber-800' },
    menunggu_kabalai: { text: 'Menunggu Ka. Balai', color: 'bg-blue-100 text-blue-800' },
    ditolak_katim: { text: 'Ditolak Katim', color: 'bg-red-100 text-red-800' },
    ditolak_kabalai: { text: 'Ditolak Ka. Balai', color: 'bg-red-100 text-red-800' },
    selesai: { text: 'Selesai', color: 'bg-green-100 text-green-800' }
};

const getStatusInfo = (status) => STATUS_LABELS[status] || STATUS_LABELS.draft;

export default function PerbaikanLpdContainer({ session }) {
    const [searchTerm, setSearchTerm] = useState('');
    const [activeSearchTerm, setActiveSearchTerm] = useState('');
    const [results, setResults] = useState([]);
    const [hasSearched, setHasSearched] = useState(false);
    const [searching, setSearching] = useState(false);

    const [detail, setDetail] = useState(null);
    const [openingId, setOpeningId] = useState(null);

    const [showUploadModal, setShowUploadModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [selectedItem, setSelectedItem] = useState(null);
    const [modalKey, setModalKey] = useState(0);

    const [notification, setNotification] = useState({ show: false, message: '', type: 'info' });
    const detailSectionRef = useRef(null);

    const notify = (message, type = 'info') => setNotification({ show: true, message, type });

    const resolveApiUrl = () => {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL;
        if (!apiUrl) {
            throw new Error('API URL tidak ditemukan. Periksa konfigurasi environment.');
        }
        return apiUrl;
    };

    const runSearch = async (term, { silent = false } = {}) => {
        if (!session?.accessToken) {
            notify('Sesi tidak ditemukan. Silakan login kembali.', 'error');
            return;
        }

        try {
            setSearching(true);
            if (!silent) {
                setNotification((prev) => ({ ...prev, show: false }));
            }

            const response = await axios.get(`${resolveApiUrl()}/lpd-perbaikan`, {
                headers: { Authorization: `Bearer ${session.accessToken}` },
                params: { q: term, limit: 100 }
            });

            const rows = response.data?.data || [];
            setResults(rows);
            setHasSearched(true);
            setActiveSearchTerm(term);

            if (rows.length === 0 && !silent) {
                notify(`Tidak ada LPD yang cocok dengan No ST "${term}"`, 'info');
            }
        } catch (error) {
            console.error('Error searching LPD:', error);
            setResults([]);
            setHasSearched(true);
            setActiveSearchTerm(term);
            if (!silent) {
                notify(error.response?.data?.message || 'Gagal mencari data LPD', 'error');
            }
        } finally {
            setSearching(false);
        }
    };

    const handleSearch = (e) => {
        e?.preventDefault();
        const term = searchTerm.trim();

        if (!term) {
            notify('Masukkan nomor surat tugas terlebih dahulu', 'warning');
            return;
        }

        runSearch(term);
    };

    const loadDetail = async (id) => {
        const response = await axios.get(`${resolveApiUrl()}/lpd-perbaikan/${id}`, {
            headers: { Authorization: `Bearer ${session.accessToken}` }
        });
        const data = response.data?.data;
        if (!data) {
            throw new Error('Data LPD tidak ditemukan');
        }
        return data;
    };

    const handleOpenDetail = async (id) => {
        if (!session?.accessToken) {
            notify('Sesi tidak ditemukan. Silakan login kembali.', 'error');
            return;
        }

        try {
            setOpeningId(id);
            setNotification((prev) => ({ ...prev, show: false }));
            const data = await loadDetail(id);
            setDetail(data);

            setTimeout(() => {
                detailSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 100);
        } catch (error) {
            console.error('Error loading LPD detail:', error);
            notify(error.response?.data?.message || 'Gagal memuat data LPD', 'error');
        } finally {
            setOpeningId(null);
        }
    };

    const refreshDetail = async () => {
        if (!detail?.lpd_kegiatan_id) return;
        try {
            const data = await loadDetail(detail.lpd_kegiatan_id);
            setDetail(data);
        } catch (error) {
            console.error('Error refreshing LPD detail:', error);
        }
        if (activeSearchTerm) {
            await runSearch(activeSearchTerm, { silent: true });
        }
    };

    const openUploadModal = () => {
        setModalKey((prev) => prev + 1);
        setShowUploadModal(true);
    };

    const openDeleteModal = (doc) => {
        setSelectedItem(doc);
        setModalKey((prev) => prev + 1);
        setShowDeleteModal(true);
    };

    const closeDetail = () => {
        setDetail(null);
        setSelectedItem(null);
    };

    const handleUploadDokumentasi = async (files, keteranganList) => {
        if (!detail?.lpd_kegiatan_id) return { success: false };

        try {
            const formData = new FormData();
            files.forEach((file) => formData.append('files', file));

            const keteranganArray = (keteranganList || []).map((item) => (
                typeof item === 'object' && item?.keterangan ? item.keterangan : (item || '')
            ));
            formData.append('keterangan_list', JSON.stringify(keteranganArray));

            const response = await axios.post(
                `${resolveApiUrl()}/lpd-perbaikan/${detail.lpd_kegiatan_id}/dokumentasi`,
                formData,
                {
                    headers: {
                        Authorization: `Bearer ${session.accessToken}`,
                        'Content-Type': 'multipart/form-data'
                    }
                }
            );

            if (response.data?.success) {
                await refreshDetail();
                notify(response.data.message || 'Foto dokumentasi berhasil diupload', 'success');
                return { success: true };
            }

            notify(response.data?.message || 'Gagal upload dokumentasi', 'error');
            return { success: false };
        } catch (error) {
            console.error('Error uploading dokumentasi LPD:', error);
            const message = error.response?.data?.message || error.message || 'Gagal upload dokumentasi';
            notify(message, 'error');
            return { success: false, message };
        }
    };

    const handleDeleteDokumentasi = async (dokumentasiId) => {
        try {
            const response = await axios.delete(`${resolveApiUrl()}/lpd-perbaikan/dokumentasi/${dokumentasiId}`, {
                headers: { Authorization: `Bearer ${session.accessToken}` }
            });

            if (response.data?.success) {
                await refreshDetail();
                notify(response.data.message || 'Dokumentasi berhasil dihapus', 'success');
                return { success: true };
            }

            notify(response.data?.message || 'Gagal menghapus dokumentasi', 'error');
            return { success: false };
        } catch (error) {
            console.error('Error deleting dokumentasi LPD:', error);
            const message = error.response?.data?.message || error.message || 'Gagal menghapus dokumentasi';
            notify(message, 'error');
            return { success: false, message };
        }
    };

    const renderDokumentasiPreview = (doc) => {
        const filename = (doc.file_path || '').split('/').pop();
        const fileUrl = `${resolveApiUrl()}/uploads/lpd-dokumentasi/${filename}`;
        const isImage = doc.file_type?.startsWith('image/');

        if (isImage) {
            return (
                <img
                    src={fileUrl}
                    alt={doc.keterangan || doc.file_name || 'Dokumentasi'}
                    className="w-full h-36 object-cover rounded-lg border border-gray-200 dark:border-gray-600 cursor-pointer hover:opacity-75 transition"
                    onClick={() => window.open(fileUrl, '_blank')}
                    onError={(e) => {
                        e.target.onerror = null;
                        e.target.style.display = 'none';
                    }}
                />
            );
        }

        const fileExtension = doc.file_name?.split('.').pop()?.toUpperCase() || 'FILE';
        return (
            <button
                type="button"
                onClick={() => window.open(fileUrl, '_blank')}
                className="w-full h-36 bg-blue-50 dark:bg-blue-900/40 rounded-lg flex flex-col items-center justify-center border border-blue-200 dark:border-blue-700"
            >
                <span className="text-sm font-semibold text-blue-600 dark:text-blue-300">{fileExtension}</span>
                <span className="text-xs text-gray-500 dark:text-gray-400 mt-1">Lihat file</span>
            </button>
        );
    };

    const notificationStyles = {
        error: 'bg-red-50 dark:bg-red-900/30 border-red-200 dark:border-red-800 text-red-700 dark:text-red-200',
        warning: 'bg-amber-50 dark:bg-amber-900/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200',
        success: 'bg-green-50 dark:bg-green-900/30 border-green-200 dark:border-green-800 text-green-700 dark:text-green-200',
        info: 'bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
    };

    return (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-md overflow-hidden">
                <div className="bg-gradient-to-r from-indigo-600 to-indigo-700 px-6 py-4">
                    <h1 className="text-2xl font-bold text-white flex items-center gap-3">
                        <FaCamera />
                        Perbaikan LPD
                    </h1>
                    <p className="text-indigo-100 mt-1">
                        Cari LPD berdasarkan nomor surat tugas, lalu kelola foto dokumentasi LPD tersebut.
                    </p>
                </div>

                <div className="p-6 space-y-6">
                    <div className="p-4 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg text-sm text-blue-800 dark:text-blue-200">
                        <p className="font-medium">Fitur khusus Admin.</p>
                        <p className="mt-1">
                            Admin dapat mengupload dan menghapus foto dokumentasi LPD tanpa dibatasi status LPD,
                            termasuk LPD yang sudah selesai.
                        </p>
                    </div>

                    {notification.show && (
                        <div className={`p-4 border rounded-lg text-sm ${notificationStyles[notification.type] || notificationStyles.info}`}>
                            {notification.message}
                        </div>
                    )}

                    <form onSubmit={handleSearch} className="flex flex-col sm:flex-row gap-3">
                        <div className="relative flex-1">
                            <FaSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Nomor surat tugas..."
                                className="w-full pl-9 pr-3 py-2.5 border border-gray-300 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-100 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                                disabled={searching}
                            />
                        </div>
                        <button
                            type="submit"
                            disabled={searching || !searchTerm.trim()}
                            className="px-5 py-2.5 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                        >
                            {searching ? 'Mencari...' : (<><FaSearch /> Cari</>)}
                        </button>
                        {hasSearched && (
                            <button
                                type="button"
                                onClick={() => runSearch(activeSearchTerm)}
                                disabled={searching || !activeSearchTerm}
                                className="px-4 py-2.5 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm rounded-lg hover:bg-gray-50 dark:hover:bg-gray-600 disabled:opacity-50 flex items-center justify-center gap-2"
                            >
                                <FaRedo /> Muat Ulang
                            </button>
                        )}
                    </form>

                    {hasSearched && (
                        results.length === 0 ? (
                            <div className="py-12 text-center text-gray-500 dark:text-gray-400">
                                Tidak ada LPD yang cocok dengan No ST tersebut.
                            </div>
                        ) : (
                            <>
                                <p className="text-sm text-gray-600 dark:text-gray-400">
                                    Ditemukan <span className="font-semibold text-gray-900 dark:text-gray-100">{results.length}</span> LPD
                                    untuk No ST <span className="font-semibold text-indigo-600 dark:text-indigo-400">{activeSearchTerm}</span>.
                                </p>
                                <div className="overflow-x-auto border border-gray-200 dark:border-gray-700 rounded-lg">
                                    <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                                        <thead className="bg-gray-50 dark:bg-gray-900">
                                            <tr>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">No</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">No. Surat Tugas</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Kegiatan</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Periode</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Status LPD</th>
                                                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Dokumentasi</th>
                                                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase">Aksi</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-800">
                                            {results.map((item, index) => {
                                                const status = getStatusInfo(item.lpd_status);
                                                return (
                                                    <tr key={item.lpd_kegiatan_id} className="hover:bg-gray-50 dark:hover:bg-gray-700/50 align-top">
                                                        <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400">{index + 1}</td>
                                                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">
                                                            <p className="font-medium text-gray-800 dark:text-gray-100">{item.no_st || '-'}</p>
                                                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                                                {item.tgl_st ? formatDateForDisplay(item.tgl_st) : '-'}
                                                            </p>
                                                        </td>
                                                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">
                                                            <p className="font-medium">{item.kegiatan}</p>
                                                            {item.jumlah_kegiatan > 1 && (
                                                                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                                                    {item.jumlah_kegiatan} kegiatan dalam No ST ini
                                                                </p>
                                                            )}
                                                            {item.kota_kab_kecamatan ? (
                                                                <p className="text-xs text-gray-500 dark:text-gray-400">{item.kota_kab_kecamatan}</p>
                                                            ) : null}
                                                        </td>
                                                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300 whitespace-nowrap">
                                                            <p>{formatDateForDisplay(item.tgl_mulai)}</p>
                                                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                                                s/d {formatDateForDisplay(item.tgl_selesai)}
                                                            </p>
                                                        </td>
                                                        <td className="px-4 py-3">
                                                            <span className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-medium ${status.color}`}>
                                                                {status.text}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-3 text-sm text-gray-600 dark:text-gray-300">
                                                            {item.jumlah_dokumentasi ?? 0} foto
                                                        </td>
                                                        <td className="px-4 py-3 text-right">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleOpenDetail(item.lpd_kegiatan_id)}
                                                                disabled={openingId === item.lpd_kegiatan_id}
                                                                className="inline-flex items-center gap-2 px-3 py-1.5 bg-indigo-600 text-white text-xs font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50"
                                                            >
                                                                <FaEdit />
                                                                {openingId === item.lpd_kegiatan_id ? 'Memuat...' : 'Kelola Foto'}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </>
                        )
                    )}

                    {!hasSearched && (
                        <div className="py-10 text-center text-gray-500 dark:text-gray-400">
                            Masukkan nomor surat tugas lalu tekan <strong>Cari</strong> untuk mulai perbaikan LPD.
                        </div>
                    )}
                </div>
            </div>

            {detail && (
                <div ref={detailSectionRef} className="bg-white dark:bg-gray-800 rounded-lg shadow-md overflow-hidden">
                    <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-4 border-b border-gray-200 dark:border-gray-700">
                        <div>
                            <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Dokumentasi LPD</h2>
                            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                                {detail.kegiatan} • No ST: {detail.no_st || '-'}
                            </p>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                Status LPD: {getStatusInfo(detail.lpd_status).text}
                                {detail.tgl_st ? ` • Tanggal ST: ${formatDateForDisplay(detail.tgl_st)}` : ''}
                            </p>
                        </div>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={openUploadModal}
                                className="inline-flex items-center gap-2 px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700"
                            >
                                <FaCamera /> Upload Foto
                            </button>
                            <button
                                type="button"
                                onClick={closeDetail}
                                className="inline-flex items-center gap-2 px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
                            >
                                <FaTimes /> Tutup
                            </button>
                        </div>
                    </div>

                    <div className="p-6">
                        {detail.dokumentasi?.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                {detail.dokumentasi.map((doc) => (
                                    <div key={doc.id} className="border border-gray-200 dark:border-gray-700 rounded-lg p-3">
                                        {renderDokumentasiPreview(doc)}
                                        <p className="text-xs text-gray-600 dark:text-gray-300 truncate mt-2" title={doc.file_name}>
                                            {doc.file_name}
                                        </p>
                                        {doc.keterangan && (
                                            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 break-words">{doc.keterangan}</p>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => openDeleteModal(doc)}
                                            className="mt-2 w-full inline-flex items-center justify-center gap-1 text-xs text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300"
                                        >
                                            <FaTrash /> Hapus
                                        </button>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="text-center py-10 text-gray-500 dark:text-gray-400">
                                <p>Belum ada foto dokumentasi untuk LPD ini.</p>
                                <button
                                    type="button"
                                    onClick={openUploadModal}
                                    className="mt-2 text-sm text-indigo-600 dark:text-indigo-400 hover:text-indigo-800"
                                >
                                    + Upload Foto
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {showUploadModal && detail && (
                <LpdModal
                    key={`upload-${modalKey}`}
                    isOpen={showUploadModal}
                    onClose={() => setShowUploadModal(false)}
                    type="dokumentasi"
                    title="Upload Foto Dokumentasi LPD"
                    kegiatanId={detail.lpd_kegiatan_id}
                    existingData={detail.dokumentasi || []}
                    onSave={handleUploadDokumentasi}
                    onDelete={handleDeleteDokumentasi}
                />
            )}

            {showDeleteModal && selectedItem && (
                <LpdModal
                    key={`delete-${modalKey}`}
                    isOpen={showDeleteModal}
                    onClose={() => setShowDeleteModal(false)}
                    type="delete"
                    title="Hapus Foto Dokumentasi"
                    selectedItem={selectedItem}
                    onDelete={handleDeleteDokumentasi}
                />
            )}
        </div>
    );
}
