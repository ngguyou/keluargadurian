// Inisialisasi Firebase (Cloud Firestore) untuk aplikasi jualan Keluarga Durian
// (tanpa login).
//
// Proyek Firebase "Keluarga Durian" — proyek TERPISAH dari Absensi dan dari
// Gudang Obat / Tahu Bakso (Project ID keluarga-durian, Firestore
// asia-southeast2 (Jakarta), rules terbuka). Koleksi yang dipakai: produk,
// pesanan, pengaturan — supaya order dari aplikasi ini masuk ke dashboard
// admin Keluarga Durian yang sama. Yang tetap di localStorage: keranjang,
// saldo, profil, favorit, dan daftar nomor order perangkat ini.

import { initializeApp, getApps } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';

// Config Web App Firebase asli — proyek keluarga-durian
// (akun Google: bagusvian774@gmail.com, plan Spark, Analytics OFF).
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCCKiu3GC1xle7-mfchEUDSD5-mRy8EtGI',
  authDomain: 'keluarga-durian.firebaseapp.com',
  projectId: 'keluarga-durian',
  storageBucket: 'keluarga-durian.firebasestorage.app',
  messagingSenderId: '449485567003',
  appId: '1:449485567003:web:de095ca998f9909ea034be',
};

let dbInstance = null;

// Mengembalikan instance Firestore (satu aplikasi saja).
export function getDb() {
  try {
    if (dbInstance) return dbInstance;
    const existing = getApps();
    const app = existing.length
      ? existing[0]
      : initializeApp(FIREBASE_CONFIG, 'keluarga-durian-jualan');
    dbInstance = getFirestore(app);
    return dbInstance;
  } catch (e) {
    return null;
  }
}
