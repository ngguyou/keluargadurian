'use client';

import { useEffect, useRef, useState } from 'react';
import { getDb } from '../lib/firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  where,
  serverTimestamp,
  increment,
  writeBatch,
} from 'firebase/firestore';

/* ================= Keluarga Durian — Jualan (tanpa login) =================
   UI/UX mengikuti referensi DurianKu: splash, beranda + banner, kategori,
   daftar produk + cari/filter, detail produk, keranjang, checkout (alamat,
   ongkir, bayar), lacak pesanan, profil + saldo. Judul diganti Keluarga Durian.
   Data produk/pesanan/pengaturan di Firestore proyek keluarga-durian — SAMA
   dengan dashboard admin Keluarga Durian, supaya order dari aplikasi ini
   masuk ke tempat yang sama. Yang tetap di localStorage perangkat: keranjang,
   saldo, profil, favorit, dan daftar nomor order.
   Harga Super Tembaga Rp179.000/kg adalah ASUMSI — perlu konfirmasi user. */

const LS_SALDO = 'kd-jualan_saldo';
const LS_KERANJANG = 'kd-jualan_keranjang';
const LS_PROFIL = 'kd-jualan_profil';
const LS_FAVORIT = 'kd-jualan_favorit';
const LS_ORDER = 'kd-jualan_order';
const DEFAULT_SALDO = 50000;
const WA_DEFAULT = '6285640066545';
const ALAMAT_DEFAULT = 'Purworejo, Jawa Tengah (alamat lengkap menyusul)';
const GRATIS_ONGKIR_MIN = 500000;

const KATEGORI = [
  'Semua',
  'Musang King',
  'Montong',
  'Duren Lokal',
  'Super Tembaga',
  'Paket Hemat',
];

function formatIDR(n) {
  return 'Rp' + Number(n || 0).toLocaleString('id-ID');
}

function formatTerjual(n) {
  if (!n) return '0';
  if (n >= 1000) {
    const rb = n / 1000;
    const s = rb % 1 === 0 ? String(rb) : rb.toFixed(1).replace('.', ',');
    return s + 'rb+';
  }
  return String(n);
}

function formatTanggal(iso) {
  try {
    const d = new Date(iso);
    if (isNaN(d)) return iso || '';
    return d.toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso || '';
  }
}

/* Tanggal pesanan: utamakan dibuatPada (serverTimestamp), apapun bentuknya —
   Firestore Timestamp (toDate / {seconds, nanoseconds}), angka milidetik,
   atau string ISO — lalu tanggalISO lokal, lalu tanggal + jam. Jangan pernah
   tampil "Invalid Date" atau "undefined". */
function tanggalPesanan(o) {
  if (!o) return '';
  const d = o.dibuatPada;
  let dt = null;
  if (d) {
    if (typeof d.toDate === 'function') {
      try {
        dt = d.toDate();
      } catch {
        dt = null;
      }
    } else if (typeof d.seconds === 'number') {
      dt = new Date(d.seconds * 1000 + Math.floor((d.nanoseconds || 0) / 1e6));
    } else if (typeof d === 'number') {
      dt = new Date(d);
    } else if (typeof d === 'string') {
      dt = new Date(d);
    }
  }
  if ((!dt || isNaN(dt)) && o.tanggalISO) dt = new Date(o.tanggalISO);
  if (dt && !isNaN(dt)) {
    return dt.toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (o.tanggal) return o.tanggal + ' ' + (o.jam || '');
  return '';
}

function hariIni() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function jamSekarang() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function sapaan() {
  const jam = new Date().getHours();
  if (jam < 11) return 'Selamat pagi';
  if (jam < 15) return 'Selamat siang';
  if (jam < 19) return 'Selamat sore';
  return 'Selamat malam';
}

function labelBayar(bayar) {
  if (bayar === 'saldo') return 'Saldo Dompet';
  if (bayar === 'dana') return 'DANA';
  if (bayar === 'ovo') return 'OVO';
  if (bayar === 'gopay') return 'GoPay';
  return 'Tunai';
}

function labelKirim(kirim) {
  return kirim === 'sameday' ? 'Same Day Delivery' : 'Reguler';
}

function fotoKategori(kat, produk) {
  const p = produk.find((x) => x.kategori === kat);
  return p ? p.foto : '/produk/musang-king.webp';
}

/* ================= Ikon SVG inline ================= */

function Svg({ children, size = 22, color = 'currentColor' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const IcoHome = (p) => (
  <Svg {...p}>
    <path d="M3 9.5 12 3l9 6.5V21h-6v-6H9v6H3z" />
  </Svg>
);
const IcoGrid = (p) => (
  <Svg {...p}>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </Svg>
);
const IcoCart = (p) => (
  <Svg {...p}>
    <circle cx="9" cy="21" r="1.5" />
    <circle cx="19" cy="21" r="1.5" />
    <path d="M2 3h3l2.6 12.5a2 2 0 0 0 2 1.5h8.8a2 2 0 0 0 2-1.6L22 7H6" />
  </Svg>
);
const IcoPesanan = (p) => (
  <Svg {...p}>
    <path d="M6 2h12v20l-3-2-3 2-3-2-3 2z" />
    <path d="M9 7h6M9 11h6" />
  </Svg>
);
const IcoUser = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" />
  </Svg>
);
const IcoBack = (p) => (
  <Svg {...p}>
    <path d="M15 5l-7 7 7 7" />
  </Svg>
);
const IcoBell = (p) => (
  <Svg {...p}>
    <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8" />
    <path d="M13.7 20a2 2 0 0 1-3.4 0" />
  </Svg>
);
const IcoPin = (p) => (
  <Svg {...p}>
    <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </Svg>
);
const IcoSearch = (p) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="7" />
    <path d="m21 21-4.3-4.3" />
  </Svg>
);
const IcoHeart = ({ filled, ...p }) => (
  <svg
    width={p.size || 20}
    height={p.size || 20}
    viewBox="0 0 24 24"
    fill={filled ? '#e53935' : 'none'}
    stroke={filled ? '#e53935' : 'currentColor'}
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 21s-7.5-4.6-9.5-9C1 8.5 3 5 6.5 5c2 0 3.5 1 4.5 2.5L12 9l1-1.5C14 6 15.5 5 17.5 5 21 5 23 8.5 21.5 12c-2 4.4-9.5 9-9.5 9z" />
  </svg>
);
const IcoStar = (p) => (
  <svg width={p.size || 14} height={p.size || 14} viewBox="0 0 24 24" fill="#f59e0b" aria-hidden="true">
    <path d="M12 2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.2 5.9 20.6l1.4-6.8L2.2 9.1l6.9-.8z" />
  </svg>
);
const IcoTruck = (p) => (
  <Svg {...p}>
    <path d="M1 8h13v8H1zM14 11h4l3 3v2h-7z" />
    <circle cx="6" cy="18.5" r="1.8" />
    <circle cx="17.5" cy="18.5" r="1.8" />
  </Svg>
);
const IcoCrown = (p) => (
  <Svg {...p}>
    <path d="M3 8l4 4 5-6 5 6 4-4v9H3z" />
  </Svg>
);
const IcoTag = (p) => (
  <Svg {...p}>
    <path d="M20.6 13.4 12 22 2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z" />
    <circle cx="7.5" cy="7.5" r="1.5" />
  </Svg>
);
const IcoPlay = (p) => (
  <Svg {...p}>
    <rect x="2" y="5" width="14" height="14" rx="3" />
    <path d="m10 9 5 3-5 3z" />
    <path d="m22 8-6 4 6 4z" />
  </Svg>
);
const IcoShare = (p) => (
  <Svg {...p}>
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
  </Svg>
);
const IcoTrash = (p) => (
  <Svg {...p}>
    <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" />
  </Svg>
);
const IcoWallet = (p) => (
  <Svg {...p}>
    <rect x="2" y="6" width="20" height="14" rx="3" />
    <path d="M2 10h20M16 15h2" />
  </Svg>
);
const IcoGear = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.24.6.86 1 1.55 1H21a2 2 0 1 1 0 4h-.09c-.69 0-1.31.4-1.51 1z" />
  </Svg>
);
const IcoPhone = (p) => (
  <Svg {...p}>
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.13.96.36 1.9.7 2.8a2 2 0 0 1-.45 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.45c.9.34 1.84.57 2.8.7A2 2 0 0 1 22 16.9z" />
  </Svg>
);
const IcoCheck = (p) => (
  <Svg {...p}>
    <path d="M20 6 9 17l-5-5" />
  </Svg>
);
const IcoInfo = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4M12 8h.01" />
  </Svg>
);
const IcoHelp = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="10" />
    <path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" />
  </Svg>
);
const IcoPromo = (p) => (
  <Svg {...p}>
    <path d="M20.6 13.4 12 22 2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z" />
    <circle cx="7.5" cy="7.5" r="1.5" />
  </Svg>
);
const IcoBox = (p) => (
  <Svg {...p}>
    <path d="M21 8 12 3 3 8v8l9 5 9-5z" />
    <path d="M3 8l9 5 9-5M12 13v8" />
  </Svg>
);

export default function Home() {
  const [splash, setSplash] = useState(true);
  const [tab, setTab] = useState('beranda');
  const [produk, setProduk] = useState([]);
  const [pengaturan, setPengaturan] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [saldo, setSaldo] = useState(DEFAULT_SALDO);
  const [keranjang, setKeranjang] = useState({});
  const [favorit, setFavorit] = useState([]);
  const [profil, setProfil] = useState({ nama: '', hp: '', email: '', alamat: '' });
  const [nomorOrderSaya, setNomorOrderSaya] = useState([]);
  const [pesananSaya, setPesananSaya] = useState([]);
  const [search, setSearch] = useState('');
  const [filterKat, setFilterKat] = useState('Semua');
  const [sortBy, setSortBy] = useState('terlaris');
  const [detailId, setDetailId] = useState(null);
  const [detailQty, setDetailQty] = useState(1);
  const [checkout, setCheckout] = useState(false);
  const [coNama, setCoNama] = useState('');
  const [coHp, setCoHp] = useState('');
  const [coAlamat, setCoAlamat] = useState('');
  const [editAlamat, setEditAlamat] = useState(false);
  const [kirim, setKirim] = useState('sameday');
  const [bayar, setBayar] = useState('saldo');
  const [errCo, setErrCo] = useState('');
  const [memproses, setMemproses] = useState(false);
  const [sukses, setSukses] = useState(null);
  const [lacakNomor, setLacakNomor] = useState(null);
  const [lacakOrder, setLacakOrder] = useState(null);
  const [tampilDetailOrder, setTampilDetailOrder] = useState(false);
  const [modal, setModal] = useState(null);
  const [topupNominal, setTopupNominal] = useState(50000);
  const [topupCustom, setTopupCustom] = useState('');
  const [toast, setToast] = useState('');
  const [installEvt, setInstallEvt] = useState(null);
  const toastTimer = useRef(null);

  function showToast(msg) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2600);
  }

  /* ----- Muat data tersimpan di perangkat ----- */
  useEffect(() => {
    try {
      const s = window.localStorage.getItem(LS_SALDO);
      if (s !== null) setSaldo(Number(s) || DEFAULT_SALDO);
      const k = window.localStorage.getItem(LS_KERANJANG);
      if (k) setKeranjang(JSON.parse(k));
      const p = window.localStorage.getItem(LS_PROFIL);
      if (p) setProfil(JSON.parse(p));
      const f = window.localStorage.getItem(LS_FAVORIT);
      if (f) setFavorit(JSON.parse(f));
      const o = window.localStorage.getItem(LS_ORDER);
      if (o) setNomorOrderSaya(JSON.parse(o));
    } catch {}
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) window.localStorage.setItem(LS_SALDO, String(saldo));
  }, [saldo, loaded]);
  useEffect(() => {
    if (loaded) window.localStorage.setItem(LS_KERANJANG, JSON.stringify(keranjang));
  }, [keranjang, loaded]);
  useEffect(() => {
    if (loaded) window.localStorage.setItem(LS_PROFIL, JSON.stringify(profil));
  }, [profil, loaded]);
  useEffect(() => {
    if (loaded) window.localStorage.setItem(LS_FAVORIT, JSON.stringify(favorit));
  }, [favorit, loaded]);
  useEffect(() => {
    if (loaded) window.localStorage.setItem(LS_ORDER, JSON.stringify(nomorOrderSaya));
  }, [nomorOrderSaya, loaded]);

  useEffect(() => {
    const onBefore = (e) => {
      e.preventDefault();
      setInstallEvt(e);
    };
    window.addEventListener('beforeinstallprompt', onBefore);
    return () => window.removeEventListener('beforeinstallprompt', onBefore);
  }, []);

  /* ----- Muat produk + pengaturan dari Firestore (realtime) ----- */
  useEffect(() => {
    const db = getDb();
    if (!db) return;
    const unsubProduk = onSnapshot(
      query(collection(db, 'produk'), orderBy('urutan')),
      (snap) => setProduk(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => {}
    );
    const unsubPengaturan = onSnapshot(
      doc(db, 'pengaturan', 'utama'),
      (snap) => {
        if (snap.exists()) setPengaturan(snap.data());
      },
      () => {}
    );
    return () => {
      unsubProduk();
      unsubPengaturan();
    };
  }, []);

  /* ----- Muat pesanan milik perangkat ini ----- */
  useEffect(() => {
    const db = getDb();
    if (!db || nomorOrderSaya.length === 0) {
      setPesananSaya([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'pesanan'), where('nomor', 'in', nomorOrderSaya.slice(0, 30))),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => String(b.nomor).localeCompare(String(a.nomor)));
        setPesananSaya(list);
      },
      () => {}
    );
    return () => unsub();
  }, [nomorOrderSaya]);

  /* ----- Lacak: ikuti satu pesanan secara realtime ----- */
  useEffect(() => {
    if (!lacakNomor) {
      setLacakOrder(null);
      return;
    }
    const db = getDb();
    if (!db) return;
    const dariList = pesananSaya.find((p) => p.nomor === lacakNomor);
    if (dariList) setLacakOrder(dariList);
    const unsub = onSnapshot(
      doc(db, 'pesanan', lacakNomor),
      (snap) => {
        if (snap.exists()) setLacakOrder({ id: snap.id, ...snap.data() });
      },
      () => {}
    );
    return () => unsub();
  }, [lacakNomor]);

  const waPenjual = (pengaturan && pengaturan.waPenjual) || WA_DEFAULT;
  const alamatToko = (pengaturan && pengaturan.alamat) || ALAMAT_DEFAULT;
  const ongkirSameDay =
    pengaturan && pengaturan.ongkirSameDay != null ? pengaturan.ongkirSameDay : 25000;
  const ongkirReguler =
    pengaturan && pengaturan.ongkirReguler != null ? pengaturan.ongkirReguler : 15000;
  const namaToko = (pengaturan && pengaturan.namaToko) || 'Keluarga Durian';
  const kotaToko = alamatToko.split(',')[0];

  const produkById = {};
  produk.forEach((p) => {
    produkById[p.id] = p;
  });

  const jmlKeranjang = Object.values(keranjang).reduce((a, b) => a + b, 0);
  const isiKeranjang = Object.entries(keranjang)
    .map(([id, qty]) => ({ p: produkById[id], qty }))
    .filter((x) => x.p);
  const subtotal = isiKeranjang.reduce((a, x) => a + x.p.harga * x.qty, 0);
  const ongkirKirim = kirim === 'sameday' ? ongkirSameDay : ongkirReguler;
  const ongkir = subtotal >= GRATIS_ONGKIR_MIN ? 0 : ongkirKirim;
  const totalBayar = subtotal + ongkir;

  /* ----- Keranjang & favorit ----- */
  function tambahKeranjang(id, qty = 1) {
    const p = produkById[id];
    if (!p) return;
    const sudah = keranjang[id] || 0;
    if (sudah + qty > (p.stok || 0)) {
      showToast('Stok ' + p.nama + ' tersisa ' + (p.stok || 0) + '.');
      return;
    }
    setKeranjang((prev) => ({ ...prev, [id]: (prev[id] || 0) + qty }));
    showToast(p.nama + ' masuk keranjang.');
  }

  function ubahQty(id, qty) {
    const p = produkById[id];
    if (!p) return;
    if (qty <= 0) {
      setKeranjang((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      return;
    }
    if (qty > (p.stok || 0)) {
      showToast('Stok ' + p.nama + ' tersisa ' + (p.stok || 0) + '.');
      return;
    }
    setKeranjang((prev) => ({ ...prev, [id]: qty }));
  }

  function toggleFavorit(id) {
    setFavorit((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function bukaDetail(p) {
    setDetailId(p.id);
    setDetailQty(1);
    setTab('beranda');
  }

  function beliSekarang(p) {
    const qtyBaru = Math.min((keranjang[p.id] || 0) + detailQty, p.stok || 0);
    const next = { ...keranjang, [p.id]: qtyBaru };
    setKeranjang(next);
    mulaiCheckout(next);
  }

  /* ----- Checkout ----- */
  function mulaiCheckout(overrideKeranjang) {
    const k = overrideKeranjang || keranjang;
    const items = Object.entries(k)
      .map(([id, qty]) => ({ p: produkById[id], qty }))
      .filter((x) => x.p);
    if (items.length === 0) {
      showToast('Keranjang masih kosong.');
      return;
    }
    setCoNama(profil.nama || '');
    setCoHp(profil.hp || '');
    setCoAlamat(profil.alamat || '');
    setEditAlamat(false);
    setErrCo('');
    setCheckout(true);
    setTab('keranjang');
  }

  async function konfirmasiPesanan() {
    if (memproses) return;
    const nama = coNama.trim();
    const hp = coHp.replace(/[^0-9]/g, '');
    const alamat = coAlamat.trim();
    if (!nama) {
      setErrCo('Isi Nama kamu.');
      return;
    }
    if (hp.length < 9) {
      setErrCo('Isi Nomor HP yang benar (minimal 9 digit).');
      return;
    }
    if (!alamat) {
      setErrCo('Isi Alamat pengiriman.');
      return;
    }
    if (bayar === 'saldo' && saldo < totalBayar) {
      setErrCo('Saldo tidak cukup, silakan top up dulu.');
      return;
    }
    for (const x of isiKeranjang) {
      if (x.qty > (x.p.stok || 0)) {
        setErrCo('Stok ' + x.p.nama + ' tidak mencukupi.');
        return;
      }
    }
    const db = getDb();
    if (!db) {
      setErrCo('Tidak tersambung ke server. Periksa koneksi lalu coba lagi.');
      return;
    }
    setMemproses(true);
    setErrCo('');
    try {
      // Nomor order: lanjut dari urutan terakhir hari ini.
      const tgl = hariIni();
      const snapHariIni = await getDocs(
        query(collection(db, 'pesanan'), where('tanggal', '==', tgl))
      );
      const urutan = snapHariIni.size + 1;
      const nomor = `KD-${tgl.replace(/-/g, '')}-${String(urutan).padStart(3, '0')}`;
      const items = isiKeranjang.map((x) => ({
        produkId: x.p.id,
        nama: x.p.nama,
        harga: x.p.harga,
        qty: x.qty,
        satuan: x.p.satuan || 'kg',
      }));
      const order = {
        nomor,
        tanggal: tgl,
        jam: jamSekarang(),
        pelanggan: { nama, hp, alamat },
        items,
        subtotal,
        ongkir,
        total: totalBayar,
        metodePengiriman: labelKirim(kirim),
        metodePembayaran: labelBayar(bayar),
        status: 'Diproses',
        kurir: '',
        dibuatPada: serverTimestamp(),
      };
      // Pesanan langsung terkonfirmasi: order + kurangi stok dalam satu batch.
      // TIDAK membuka WhatsApp — pesanan masuk ke dashboard admin dulu.
      const batch = writeBatch(db);
      batch.set(doc(db, 'pesanan', nomor), order);
      for (const x of isiKeranjang) {
        batch.update(doc(db, 'produk', x.p.id), { stok: increment(-x.qty) });
      }
      await batch.commit();
      if (bayar === 'saldo') setSaldo((prev) => prev - totalBayar);
      setProfil((prev) => ({ ...prev, nama, hp, alamat }));
      setNomorOrderSaya((prev) => [nomor, ...prev.filter((n) => n !== nomor)]);
      setKeranjang({});
      setCheckout(false);
      setSukses({ ...order, tanggalISO: new Date().toISOString() });
      showToast('Pesanan berhasil dibuat!');
    } catch (e) {
      console.log('Gagal membuat pesanan:', e);
      setErrCo('Gagal membuat pesanan. Periksa koneksi lalu coba lagi.');
    }
    setMemproses(false);
  }

  /* ----- Top up & akun ----- */
  function konfirmasiTopup() {
    const nominal = topupCustom ? Number(topupCustom) : topupNominal;
    if (!nominal || nominal < 10000) {
      showToast('Minimal top up Rp10.000.');
      return;
    }
    setSaldo((prev) => prev + nominal);
    setModal(null);
    setTopupCustom('');
    showToast('Top up ' + formatIDR(nominal) + ' berhasil!');
  }

  function simpanProfil() {
    setModal(null);
    showToast('Profil tersimpan.');
  }

  function resetData() {
    if (
      !window.confirm(
        'Reset data perangkat? Saldo, keranjang, dan riwayat pesanan di HP ini akan kembali ke awal. Pesanan di server tidak ikut terhapus.'
      )
    ) {
      return;
    }
    window.localStorage.removeItem(LS_SALDO);
    window.localStorage.removeItem(LS_KERANJANG);
    window.localStorage.removeItem(LS_PROFIL);
    window.localStorage.removeItem(LS_FAVORIT);
    window.localStorage.removeItem(LS_ORDER);
    setSaldo(DEFAULT_SALDO);
    setKeranjang({});
    setProfil({ nama: '', hp: '', email: '', alamat: '' });
    setFavorit([]);
    setNomorOrderSaya([]);
    setPesananSaya([]);
    showToast('Data perangkat berhasil direset.');
  }

  function pasangAplikasi() {
    if (!installEvt) return;
    installEvt.prompt();
    installEvt.userChoice.then(() => setInstallEvt(null));
  }

  function linkMaps() {
    return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(alamatToko);
  }

  function linkWA() {
    const teks = 'Halo ' + namaToko + ', saya mau tanya-tanya durian.';
    return 'https://wa.me/' + waPenjual + '?text=' + encodeURIComponent(teks);
  }

  /* ----- Daftar produk tampil (cari + kategori + urut) ----- */
  const produkTampil = produk
    .filter((p) => (filterKat === 'Semua' ? true : p.kategori === filterKat))
    .filter((p) => p.nama.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => {
      if (sortBy === 'terlaris') return (b.terjual || 0) - (a.terjual || 0);
      if (sortBy === 'terbaru') return (b.urutan || 0) - (a.urutan || 0);
      if (sortBy === 'harga') return (a.harga || 0) - (b.harga || 0);
      if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      return 0;
    });

  const produkTerlaris = [...produk]
    .sort((a, b) => (b.terjual || 0) - (a.terjual || 0))
    .slice(0, 4);

  const detailProduk = produkById[detailId] || null;

  const langkahStatus = ['Diproses', 'Dikemas', 'Dikirim', 'Selesai'];
  const idxStatus = lacakOrder ? langkahStatus.indexOf(lacakOrder.status) : -1;
  const judulLacak =
    !lacakOrder
      ? 'Memuat pesanan…'
      : lacakOrder.status === 'Diproses'
        ? 'Pesanan Diproses'
        : lacakOrder.status === 'Dikemas'
          ? 'Pesanan Sedang Dikemas'
          : lacakOrder.status === 'Dikirim'
            ? 'Pesanan Sedang Dikirim'
            : lacakOrder.status === 'Selesai'
              ? 'Pesanan Selesai'
              : 'Pesanan Dibatalkan';

  function KartuProduk({ p }) {
    const diskon =
      p.hargaCoret && p.hargaCoret > p.harga
        ? Math.round((1 - p.harga / p.hargaCoret) * 100)
        : 0;
    return (
      <div className="kartu">
        <button className="kartu-gambar" onClick={() => bukaDetail(p)} style={{ width: '100%' }}>
          <img src={p.foto} alt={p.nama} />
          {diskon > 0 && <span className="badge-diskon">-{diskon}%</span>}
        </button>
        <button
          className={'btn-fav' + (favorit.includes(p.id) ? ' aktif' : '')}
          onClick={() => toggleFavorit(p.id)}
          aria-label="Favorit"
        >
          <IcoHeart filled={favorit.includes(p.id)} size={17} />
        </button>
        <div className="kartu-body">
          <button className="kartu-nama" onClick={() => bukaDetail(p)}>
            {p.nama}
          </button>
          <div className="kartu-harga">
            {formatIDR(p.harga)}
            <small>/{p.satuan || 'kg'}</small>
          </div>
          <div className="kartu-meta">
            <span className="kartu-rating">
              <IcoStar size={13} /> {p.rating || '-'}
            </span>
            <button
              className="btn-tambah"
              onClick={() => tambahKeranjang(p.id, 1)}
              aria-label="Tambah ke keranjang"
            >
              +
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ================= RENDER ================= */

  if (splash) {
    return (
      <div className="app">
        <div className="splash">
          <div className="splash-hero">
            <img src="/produk/musang-king.webp" alt="Durian Musang King" />
            <div className="splash-logo">
              <img src="/logo-durian.png" alt="Keluarga Durian" />
              <h1>
                Keluarga <span>Durian</span>
              </h1>
              <p>Segar, Manis, Berkualitas</p>
            </div>
            <div className="splash-tag">
              <div className="t1">
                Nikmatnya Durian
                <br />
                Langsung <em>dari Kebun!</em>
              </div>
              <div className="t2">Musang King, Montong, Lokal — diantar sampai rumah.</div>
            </div>
          </div>
          <div className="splash-cta">
            <button className="btn-mulai" onClick={() => setSplash(false)}>
              Mulai Belanja →
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ----- Layar sukses ----- */
  if (sukses) {
    return (
      <div className="app">
        <div className="sukses">
          <div className="cek">✓</div>
          <h3>Pesanan Berhasil Dibuat!</h3>
          <p>
            Terima kasih! Pesananmu sudah masuk ke {namaToko} dan sedang disiapkan.
            <br />
            Total pembayaran {formatIDR(sukses.total)} ({labelBayar(bayar)}).
          </p>
          <div className="nomor">{sukses.nomor}</div>
          <div className="cta">
            <button
              className="btn-hijau"
              onClick={() => {
                setLacakNomor(sukses.nomor);
                setSukses(null);
                setTab('pesanan');
              }}
            >
              Lacak Pesanan
            </button>
            <button
              className="btn-outline"
              onClick={() => {
                setSukses(null);
                setTab('beranda');
              }}
            >
              Beranda
            </button>
          </div>
        </div>
        {toast && <div className="toast">{toast}</div>}
      </div>
    );
  }

  /* ----- Layar lacak pesanan ----- */
  if (lacakNomor) {
    const o = lacakOrder;
    return (
      <div className="app">
        <div className="page-head">
          <button className="btn-kembali" onClick={() => setLacakNomor(null)}>
            <IcoBack size={20} />
          </button>
          <h2>Lacak Pesanan</h2>
        </div>
        <div className="lacak-judul">
          <div className="cek">{o && o.status === 'Dibatalkan' ? '✕' : '✓'}</div>
          <h3>{judulLacak}</h3>
          <p>
            {o ? o.nomor + ' • ' + o.tanggal + ' ' + (o.jam || '') : lacakNomor}
          </p>
        </div>
        {o && o.status !== 'Dibatalkan' && (
          <div className="timeline">
            {['Pesanan Diproses', 'Sedang Dikemas', 'Dalam Pengiriman', 'Selesai'].map(
              (label, i) => (
                <div key={label} className={'tl-step' + (idxStatus >= i ? ' done' : '')}>
                  <div className="tl-dot">{idxStatus >= i ? '✓' : i + 1}</div>
                  <span>{label}</span>
                </div>
              )
            )}
          </div>
        )}
        <div className="peta">
          <svg viewBox="0 0 400 170" preserveAspectRatio="none" aria-hidden="true">
            <rect width="400" height="170" fill="#dcead9" />
            <path d="M0 120 H400 M0 60 H400 M80 0 V170 M200 0 V170 M320 0 V170" stroke="#fff" strokeWidth="10" />
            <path d="M0 120 H400 M0 60 H400 M80 0 V170 M200 0 V170 M320 0 V170" stroke="#c8dcc8" strokeWidth="1" />
            <path d="M60 140 C 120 100, 180 130, 240 80 S 330 60, 350 40" stroke="#15803d" strokeWidth="4" fill="none" strokeDasharray="8 6" />
            <circle cx="60" cy="140" r="10" fill="#15803d" />
            <circle cx="350" cy="40" r="10" fill="#facc15" stroke="#15803d" strokeWidth="3" />
          </svg>
          <div className="peta-label">📍 {kotaToko} — Rute pengiriman</div>
        </div>
        <div className="kurir-card">
          <div className="avatar">🛵</div>
          <div className="k-info">
            <b>{o && o.kurir ? o.kurir : 'Kurir akan dihubungi penjual'}</b>
            <span>
              {o && o.kurir
                ? 'Kurir ' + namaToko
                : 'Penjual akan mengabari kurir & estimasi tiba via WhatsApp.'}
            </span>
          </div>
          <a className="btn-wa-kecil" href={linkWA()} target="_blank" rel="noreferrer">
            <IcoPhone size={19} />
          </a>
        </div>
        {o && (
          <div className="detail-order">
            <h4>Detail Pesanan</h4>
            {o.items &&
              o.items.map((it, i) => (
                <div className="row" key={i}>
                  <span>
                    {it.nama} × {it.qty} {it.satuan}
                  </span>
                  <span>{formatIDR(it.harga * it.qty)}</span>
                </div>
              ))}
            <div className="row">
              <span>Subtotal</span>
              <span>{formatIDR(o.subtotal)}</span>
            </div>
            <div className="row">
              <span>Ongkir ({o.metodePengiriman})</span>
              <span>{o.ongkir === 0 ? 'Gratis' : formatIDR(o.ongkir)}</span>
            </div>
            <div className="row" style={{ fontWeight: 800, color: '#1c1c1c' }}>
              <span>Total</span>
              <span>{formatIDR(o.total)}</span>
            </div>
            <div className="row">
              <span>Pembayaran</span>
              <span>{o.metodePembayaran}</span>
            </div>
            <div className="row">
              <span>Alamat</span>
              <span style={{ textAlign: 'right', maxWidth: '60%' }}>
                {o.pelanggan ? o.pelanggan.alamat : '-'}
              </span>
            </div>
          </div>
        )}
        <div style={{ height: 20 }} />
        {toast && <div className="toast">{toast}</div>}
        <NavBar />
      </div>
    );
  }

  /* ----- Layar detail produk ----- */
  if (detailProduk) {
    const p = detailProduk;
    const diskon =
      p.hargaCoret && p.hargaCoret > p.harga
        ? Math.round((1 - p.harga / p.hargaCoret) * 100)
        : 0;
    return (
      <div className="app">
        <div className="page-head">
          <button
            className="btn-kembali"
            onClick={() => {
              setDetailId(null);
              setTab('kategori');
            }}
          >
            <IcoBack size={20} />
          </button>
          <h2>Detail Produk</h2>
        </div>
        <div className="page-body">
          <div className="detail-gambar">
            <img src={p.foto} alt={p.nama} />
            <button
              className="btn-share"
              onClick={() => showToast('Bagikan: ' + p.nama + ' — ' + formatIDR(p.harga) + '/' + (p.satuan || 'kg'))}
            >
              <IcoShare size={19} />
            </button>
            <button
              className={'btn-fav' + (favorit.includes(p.id) ? ' aktif' : '')}
              onClick={() => toggleFavorit(p.id)}
              aria-label="Favorit"
            >
              <IcoHeart filled={favorit.includes(p.id)} size={20} />
            </button>
          </div>
          <h2 className="detail-nama">{p.nama}</h2>
          <div className="detail-meta">
            <span className="rating">★ {p.rating || '-'}</span>
            <span>({formatTerjual(Math.round((p.terjual || 0) / 4))} ulasan)</span>
            <span className="badge-terjual">Terjual {formatTerjual(p.terjual || 0)}</span>
          </div>
          <div className="detail-harga">
            {formatIDR(p.harga)}
            <small>/{p.satuan || 'kg'}</small>
            {p.hargaCoret && p.hargaCoret > p.harga && (
              <>
                <span className="detail-coret">{formatIDR(p.hargaCoret)}</span>
                <span className="detail-diskon">-{diskon}%</span>
              </>
            )}
          </div>
          <p className="detail-desc">{p.deskripsi}</p>
          <div className="detail-stok">
            Stok tersedia: <b>{p.stok || 0}</b> {p.satuan || 'kg'}
          </div>
          <div className="qty-row">
            <span className="lbl">Jumlah</span>
            <div className="stepper">
              <button onClick={() => setDetailQty((q) => Math.max(1, q - 1))} disabled={detailQty <= 1}>
                −
              </button>
              <b>{detailQty}</b>
              <button
                onClick={() => setDetailQty((q) => Math.min(p.stok || 1, q + 1))}
                disabled={detailQty >= (p.stok || 1)}
              >
                +
              </button>
            </div>
          </div>
          <div className="detail-cta">
            <button
              className="btn-hijau"
              onClick={() => {
                tambahKeranjang(p.id, detailQty);
                setDetailId(null);
                setTab('keranjang');
              }}
            >
              🛒 Tambah ke Keranjang
            </button>
            <button
              className="btn-outline"
              onClick={() => {
                setDetailId(null);
                beliSekarang(p);
              }}
            >
              Beli Sekarang
            </button>
          </div>
          <div style={{ height: 24 }} />
        </div>
        {toast && <div className="toast">{toast}</div>}
        <NavBar />
      </div>
    );
  }

  /* ----- Tab Beranda ----- */
  if (tab === 'beranda') {
    const hero = produkById['prod-01'] || produkTerlaris[0];
    return (
      <div className="app">
        <div className="header">
          <div className="header-top">
            <div className="header-loc">
              <IcoPin size={18} />
              <span>
                <small>Lokasi kamu</small>
                {kotaToko} ▾
              </span>
            </div>
            <button
              className="icon-btn"
              onClick={() => showToast('Belum ada notifikasi baru.')}
              aria-label="Notifikasi"
            >
              <IcoBell size={20} />
            </button>
          </div>
          <div className="header-greet">
            {sapaan()},
            <b>{profil.nama ? profil.nama.split(' ')[0] : 'Pecinta Durian'} 🍈</b>
          </div>
        </div>

        {hero && (
          <div className="hero">
            <img src={hero.foto} alt={hero.nama} />
            <div className="hero-text">
              <h2>{hero.nama}</h2>
              <p>Rasa istimewa, kualitas terbaik!</p>
              <button className="btn-kuning" onClick={() => bukaDetail(hero)}>
                Pesan Sekarang →
              </button>
            </div>
          </div>
        )}

        <div className="quick">
          <button
            className="quick-item"
            onClick={() => {
              setSortBy('terlaris');
              setTab('kategori');
            }}
          >
            <span className="qi-ico">
              <IcoCrown size={22} />
            </span>
            Produk
            <br />
            Unggulan
          </button>
          <button
            className="quick-item"
            onClick={() => {
              setSortBy('terlaris');
              setFilterKat('Semua');
              setTab('kategori');
              showToast('Promo: Musang King coret Rp299.000 jadi Rp249.000!');
            }}
          >
            <span className="qi-ico">
              <IcoTag size={22} />
            </span>
            Promo
            <br />
            Spesial
          </button>
          <button
            className="quick-item"
            onClick={() =>
              showToast('Gratis ongkir untuk pembelian di atas ' + formatIDR(GRATIS_ONGKIR_MIN) + '!')
            }
          >
            <span className="qi-ico">
              <IcoTruck size={22} />
            </span>
            Gratis
            <br />
            Ongkir
          </button>
          <button className="quick-item" onClick={() => showToast('Live shopping segera hadir!')}>
            <span className="qi-ico">
              <IcoPlay size={22} />
            </span>
            Live
            <br />
            Shopping
          </button>
        </div>

        <div className="seksi">
          <div className="seksi-head">
            <h3>Kategori</h3>
            <button
              className="link-hijau"
              onClick={() => setTab('kategori')}
            >
              Lihat Semua →
            </button>
          </div>
          <div className="kat-row">
            {KATEGORI.filter((k) => k !== 'Semua').map((k) => (
              <button
                key={k}
                className="kat-item"
                onClick={() => {
                  setFilterKat(k);
                  setTab('kategori');
                }}
              >
                <img src={fotoKategori(k, produk)} alt={k} />
                <span>{k}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="seksi">
          <div className="seksi-head">
            <h3>Produk Terlaris</h3>
            <button
              className="link-hijau"
              onClick={() => {
                setSortBy('terlaris');
                setTab('kategori');
              }}
            >
              Lihat Semua →
            </button>
          </div>
          <div className="grid-produk">
            {produkTerlaris.map((p) => (
              <KartuProduk key={p.id} p={p} />
            ))}
          </div>
        </div>

        <div style={{ height: 16 }} />
        {toast && <div className="toast">{toast}</div>}
        <NavBar />
      </div>
    );
  }

  /* ----- Tab Kategori / Semua Produk ----- */
  if (tab === 'kategori') {
    return (
      <div className="app">
        <div className="page-head">
          <button className="btn-kembali" onClick={() => setTab('beranda')}>
            <IcoBack size={20} />
          </button>
          <h2>Semua Produk</h2>
        </div>
        <div className="page-body">
          <div className="cari">
            <IcoSearch size={19} color="#9ca3af" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari durian favorit..."
            />
          </div>
          <div className="chip-row">
            {[
              { id: 'terlaris', label: 'Terlaris' },
              { id: 'terbaru', label: 'Terbaru' },
              { id: 'harga', label: 'Harga ↑' },
              { id: 'rating', label: 'Rating' },
            ].map((s) => (
              <button
                key={s.id}
                className={'chip' + (sortBy === s.id ? ' aktif' : '')}
                onClick={() => setSortBy(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="chip-row">
            {KATEGORI.map((k) => (
              <button
                key={k}
                className={'chip' + (filterKat === k ? ' aktif' : '')}
                onClick={() => setFilterKat(k)}
              >
                {k}
              </button>
            ))}
          </div>
          <div style={{ height: 14 }} />
          {produkTampil.length === 0 ? (
            <div className="kosong">
              <div className="ico">🔍</div>
              <p>Produk tidak ditemukan. Coba kata kunci atau kategori lain.</p>
            </div>
          ) : (
            <div className="grid-produk">
              {produkTampil.map((p) => (
                <KartuProduk key={p.id} p={p} />
              ))}
            </div>
          )}
          <div style={{ height: 16 }} />
        </div>
        {toast && <div className="toast">{toast}</div>}
        <NavBar />
      </div>
    );
  }

  /* ----- Tab Keranjang / Checkout ----- */
  if (tab === 'keranjang') {
    if (checkout) {
      return (
        <div className="app">
          <div className="page-head">
            <button className="btn-kembali" onClick={() => setCheckout(false)}>
              <IcoBack size={20} />
            </button>
            <h2>Checkout</h2>
          </div>
          <div className="page-body">
            <div className="co-card">
              <h4>
                <IcoPin size={18} color="#15803d" /> Alamat Pengiriman
                <button className="ubah" onClick={() => setEditAlamat((v) => !v)}>
                  {editAlamat ? 'Selesai' : 'Ubah'}
                </button>
              </h4>
              {editAlamat ? (
                <>
                  <div className="form-field">
                    <label>Nama penerima</label>
                    <input value={coNama} onChange={(e) => setCoNama(e.target.value)} placeholder="Nama kamu" />
                  </div>
                  <div className="form-field">
                    <label>Nomor HP</label>
                    <input value={coHp} onChange={(e) => setCoHp(e.target.value)} placeholder="08xxxxxxxxxx" inputMode="tel" />
                  </div>
                  <div className="form-field">
                    <label>Alamat lengkap</label>
                    <textarea
                      value={coAlamat}
                      onChange={(e) => setCoAlamat(e.target.value)}
                      placeholder="Jalan, nomor rumah, desa/kecamatan, kota"
                      rows={3}
                    />
                  </div>
                </>
              ) : (
                <div className="co-alamat">
                  <b>{coNama || '(nama belum diisi)'}</b>
                  <br />
                  {coHp || '(HP belum diisi)'}
                  <br />
                  {coAlamat || '(alamat belum diisi)'}
                </div>
              )}
            </div>

            <div className="co-card">
              <h4>
                <IcoTruck size={18} color="#15803d" /> Metode Pengiriman
              </h4>
              <button
                className={'opsi' + (kirim === 'sameday' ? ' aktif' : '')}
                onClick={() => setKirim('sameday')}
              >
                <span className="radio" />
                <span className="o-teks">
                  <b>Same Day Delivery</b>
                  <span>Sampai 2–4 jam • {kotaToko} dan sekitarnya</span>
                </span>
                <span className="o-harga">{formatIDR(ongkirSameDay)}</span>
              </button>
              <button
                className={'opsi' + (kirim === 'reguler' ? ' aktif' : '')}
                onClick={() => setKirim('reguler')}
              >
                <span className="radio" />
                <span className="o-teks">
                  <b>Reguler</b>
                  <span>Estimasi 1–2 hari</span>
                </span>
                <span className="o-harga">{formatIDR(ongkirReguler)}</span>
              </button>
            </div>

            <div className="co-card">
              <h4>
                <IcoWallet size={18} color="#15803d" /> Metode Pembayaran
              </h4>
              {[
                { id: 'saldo', nama: 'Saldo Dompet', ket: 'Saldo kamu ' + formatIDR(saldo) },
                { id: 'dana', nama: 'DANA', ket: 'E-Wallet', logo: 'DANA' },
                { id: 'ovo', nama: 'OVO', ket: 'E-Wallet', logo: 'OVO' },
                { id: 'gopay', nama: 'GoPay', ket: 'E-Wallet', logo: 'GoPay' },
                { id: 'tunai', nama: 'Tunai', ket: 'Bayar saat durian diterima' },
              ].map((m) => (
                <button
                  key={m.id}
                  className={'opsi' + (bayar === m.id ? ' aktif' : '')}
                  onClick={() => setBayar(m.id)}
                >
                  <span className="radio" />
                  <span className="o-teks">
                    <b>{m.nama}</b>
                    <span>{m.ket}</span>
                  </span>
                  {m.logo && <span className="o-logo">{m.logo}</span>}
                </button>
              ))}
            </div>

            <div className="ringkasan">
              <div className="row">
                <span>Subtotal</span>
                <span>{formatIDR(subtotal)}</span>
              </div>
              <div className="row">
                <span>Ongkos Kirim</span>
                <span className={ongkir === 0 ? 'gratis' : ''}>
                  {ongkir === 0 ? 'Gratis' : formatIDR(ongkir)}
                </span>
              </div>
              <div className="row total">
                <span>Total</span>
                <b>{formatIDR(totalBayar)}</b>
              </div>
            </div>
            {errCo && <p className="err">{errCo}</p>}
            <div style={{ height: 12 }} />
            <button className="btn-hijau" style={{ width: '100%' }} onClick={konfirmasiPesanan} disabled={memproses}>
              {memproses ? 'Memproses…' : '🔒 Bayar Sekarang'}
            </button>
            <div style={{ height: 16 }} />
          </div>
          {toast && <div className="toast">{toast}</div>}
          <NavBar />
        </div>
      );
    }

    return (
      <div className="app">
        <div className="page-head">
          <button className="btn-kembali" onClick={() => setTab('beranda')}>
            <IcoBack size={20} />
          </button>
          <h2>Keranjang</h2>
        </div>
        <div className="page-body">
          {isiKeranjang.length === 0 ? (
            <div className="kosong">
              <div className="ico">🛒</div>
              <p>Keranjangmu masih kosong. Yuk pilih durian favoritmu!</p>
              <button
                className="btn-hijau"
                style={{ flex: 'none', padding: '13px 28px' }}
                onClick={() => setTab('kategori')}
              >
                Lihat Produk
              </button>
            </div>
          ) : (
            <>
              {isiKeranjang.map(({ p, qty }) => (
                <div className="item-keranjang" key={p.id}>
                  <img src={p.foto} alt={p.nama} />
                  <div className="ik-info">
                    <div className="ik-nama">{p.nama}</div>
                    <div className="ik-harga">
                      {formatIDR(p.harga)}/{p.satuan || 'kg'}
                    </div>
                    <div className="ik-bawah">
                      <div className="stepper kecil">
                        <button onClick={() => ubahQty(p.id, qty - 1)}>−</button>
                        <b>{qty}</b>
                        <button onClick={() => ubahQty(p.id, qty + 1)}>+</button>
                      </div>
                      <span className="ik-total">{formatIDR(p.harga * qty)}</span>
                    </div>
                  </div>
                  <button className="btn-hapus" onClick={() => ubahQty(p.id, 0)} aria-label="Hapus">
                    ×
                  </button>
                </div>
              ))}
              <div className="ringkasan">
                <div className="row">
                  <span>Subtotal</span>
                  <span>{formatIDR(subtotal)}</span>
                </div>
                <div className="row">
                  <span>Ongkos Kirim</span>
                  <span className={ongkir === 0 ? 'gratis' : ''}>
                    {ongkir === 0 ? 'Gratis' : formatIDR(ongkir)}
                  </span>
                </div>
                {subtotal < GRATIS_ONGKIR_MIN && (
                  <div className="row" style={{ fontSize: 12.5, color: '#15803d' }}>
                    <span>Belanja {formatIDR(GRATIS_ONGKIR_MIN - subtotal)} lagi, gratis ongkir!</span>
                  </div>
                )}
                <div className="row total">
                  <span>Total Pembayaran</span>
                  <b>{formatIDR(totalBayar)}</b>
                </div>
              </div>
              <div style={{ height: 12 }} />
              <button className="btn-hijau" style={{ width: '100%' }} onClick={() => mulaiCheckout()}>
                Lanjut Checkout →
              </button>
              <div style={{ height: 16 }} />
            </>
          )}
        </div>
        {toast && <div className="toast">{toast}</div>}
        <NavBar />
      </div>
    );
  }

  /* ----- Tab Pesanan ----- */
  if (tab === 'pesanan') {
    return (
      <div className="app">
        <div className="page-head">
          <button className="btn-kembali" onClick={() => setTab('beranda')}>
            <IcoBack size={20} />
          </button>
          <h2>Pesanan Saya</h2>
        </div>
        <div className="page-body">
          {pesananSaya.length === 0 ? (
            <div className="kosong">
              <div className="ico">📦</div>
              <p>Belum ada pesanan. Pesananmu akan tampil di sini dan bisa dilacak.</p>
              <button
                className="btn-hijau"
                style={{ flex: 'none', padding: '13px 28px' }}
                onClick={() => setTab('kategori')}
              >
                Belanja Durian
              </button>
            </div>
          ) : (
            pesananSaya.map((o) => (
              <button key={o.nomor} className="order-item" onClick={() => setLacakNomor(o.nomor)}>
                <div className="oi-top">
                  <span className="oi-nomor">{o.nomor}</span>
                  <span className={'badge-status ' + o.status}>{o.status}</span>
                </div>
                <div className="oi-tgl">{tanggalPesanan(o)}</div>
                <div className="oi-bawah">
                  <span style={{ color: '#757575' }}>
                    {o.items ? o.items.length : 0} item • {o.metodePembayaran || ''}
                  </span>
                  <b>{formatIDR(o.total)}</b>
                </div>
              </button>
            ))
          )}
          <div style={{ height: 16 }} />
        </div>
        {toast && <div className="toast">{toast}</div>}
        <NavBar />
      </div>
    );
  }

  /* ----- Tab Profil ----- */
  const inisial = (profil.nama || 'D').trim().charAt(0).toUpperCase();
  return (
    <div className="app">
      <div className="page-head">
        <h2 style={{ flex: 1 }}>Profil</h2>
        <button className="icon-btn" style={{ background: '#fff', color: '#1c1c1c', border: '1px solid #e8ece8' }} onClick={() => setModal('tentang')} aria-label="Pengaturan">
          <IcoGear size={20} />
        </button>
      </div>

      <div className="profil-head">
        <div className="avatar">{inisial}</div>
        <h3>{profil.nama || 'Pecinta Durian'}</h3>
        <p>{profil.email || 'Lengkapi profilmu di bawah'}</p>
        <span className="badge-premium">👑 Premium Member</span>
      </div>

      <div className="saldo-card">
        <div>
          <small>Saldo Dompet</small>
          <b>{formatIDR(saldo)}</b>
        </div>
        <button className="btn-topup" onClick={() => setModal('topup')}>
          Top Up
        </button>
      </div>

      <div className="menu-list">
        <button className="menu-item" onClick={() => setTab('pesanan')}>
          <span className="mi-ico">
            <IcoPesanan size={19} />
          </span>
          Pesanan Saya <span className="mi-chev">›</span>
        </button>
        <button className="menu-item" onClick={() => setModal('alamat')}>
          <span className="mi-ico">
            <IcoPin size={19} />
          </span>
          Alamat Saya <span className="mi-chev">›</span>
        </button>
        <button className="menu-item" onClick={() => setModal('bayar')}>
          <span className="mi-ico">
            <IcoWallet size={19} />
          </span>
          Metode Pembayaran <span className="mi-chev">›</span>
        </button>
        <button
          className="menu-item"
          onClick={() => showToast('Promo: gratis ongkir belanja di atas ' + formatIDR(GRATIS_ONGKIR_MIN) + '!')}
        >
          <span className="mi-ico">
            <IcoPromo size={19} />
          </span>
          Promo &amp; Voucher <span className="mi-chev">›</span>
        </button>
        <button className="menu-item" onClick={() => showToast('Belum ada notifikasi baru.')}>
          <span className="mi-ico">
            <IcoBell size={19} />
          </span>
          Notifikasi <span className="mi-chev">›</span>
        </button>
        <button className="menu-item" onClick={() => setModal('bantuan')}>
          <span className="mi-ico">
            <IcoHelp size={19} />
          </span>
          Bantuan <span className="mi-chev">›</span>
        </button>
        <button className="menu-item" onClick={() => setModal('tentang')}>
          <span className="mi-ico">
            <IcoInfo size={19} />
          </span>
          Tentang Aplikasi <span className="mi-chev">›</span>
        </button>
      </div>

      <a className="btn-wa-besar" href={linkWA()} target="_blank" rel="noreferrer">
        <IcoPhone size={20} /> Chat Penjual
      </a>

      {installEvt && (
        <button
          className="btn-wa-besar"
          style={{ background: '#15803d', boxShadow: '0 6px 16px rgba(21,128,61,.35)' }}
          onClick={pasangAplikasi}
        >
          ⬇ Pasang Aplikasi
        </button>
      )}

      <button
        className="menu-item danger"
        style={{ margin: '12px 18px 0', border: '1px solid #e8ece8', borderRadius: 16, background: '#fff' }}
        onClick={resetData}
      >
        <span className="mi-ico">
          <IcoTrash size={19} />
        </span>
        Reset Data Perangkat
      </button>

      <div className="versi">
        {namaToko} v1.0 • {alamatToko}
      </div>

      {modal === 'topup' && (
        <div className="modal-bg" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Top Up Saldo</h3>
            <p className="sub">Saldo saat ini: {formatIDR(saldo)}</p>
            <div className="chip-nominal">
              {[20000, 50000, 100000, 200000].map((n) => (
                <button
                  key={n}
                  className={topupNominal === n && !topupCustom ? 'aktif' : ''}
                  onClick={() => {
                    setTopupNominal(n);
                    setTopupCustom('');
                  }}
                >
                  {formatIDR(n)}
                </button>
              ))}
            </div>
            <div className="form-field">
              <label>Nominal lain (min. Rp10.000)</label>
              <input
                value={topupCustom}
                onChange={(e) => setTopupCustom(e.target.value.replace(/[^0-9]/g, ''))}
                placeholder="Contoh: 75000"
                inputMode="numeric"
              />
            </div>
            <button className="btn-hijau" onClick={konfirmasiTopup}>
              Konfirmasi Top Up
            </button>
            <button className="btn-tutup" onClick={() => setModal(null)}>
              Batal
            </button>
          </div>
        </div>
      )}

      {modal === 'alamat' && (
        <div className="modal-bg" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Alamat Saya</h3>
            <p className="sub">Alamat ini dipakai otomatis saat checkout.</p>
            <div className="form-field">
              <label>Nama</label>
              <input value={profil.nama} onChange={(e) => setProfil((p) => ({ ...p, nama: e.target.value }))} placeholder="Nama kamu" />
            </div>
            <div className="form-field">
              <label>Nomor HP</label>
              <input value={profil.hp} onChange={(e) => setProfil((p) => ({ ...p, hp: e.target.value }))} placeholder="08xxxxxxxxxx" inputMode="tel" />
            </div>
            <div className="form-field">
              <label>Email</label>
              <input value={profil.email} onChange={(e) => setProfil((p) => ({ ...p, email: e.target.value }))} placeholder="email@contoh.com" inputMode="email" />
            </div>
            <div className="form-field">
              <label>Alamat lengkap</label>
              <textarea value={profil.alamat} onChange={(e) => setProfil((p) => ({ ...p, alamat: e.target.value }))} placeholder="Jalan, nomor rumah, desa/kecamatan, kota" rows={3} />
            </div>
            <button className="btn-hijau" onClick={simpanProfil}>
              Simpan
            </button>
            <button className="btn-tutup" onClick={() => setModal(null)}>
              Batal
            </button>
          </div>
        </div>
      )}

      {modal === 'bayar' && (
        <div className="modal-bg" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Metode Pembayaran</h3>
            <p className="sub">Saldo Dompet, DANA, OVO, GoPay, dan Tunai tersedia saat checkout.</p>
            <div className="co-card" style={{ marginBottom: 0 }}>
              <div className="row" style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
                <span>Saldo Dompet</span>
                <b>{formatIDR(saldo)}</b>
              </div>
              <div className="row" style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
                <span>DANA / OVO / GoPay</span>
                <span>E-Wallet</span>
              </div>
              <div className="row" style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}>
                <span>Tunai</span>
                <span>Bayar saat diterima</span>
              </div>
            </div>
            <button className="btn-tutup" onClick={() => setModal(null)}>
              Tutup
            </button>
          </div>
        </div>
      )}

      {modal === 'bantuan' && (
        <div className="modal-bg" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Bantuan</h3>
            <p className="sub">
              Ada kendala pesanan? Hubungi penjual {namaToko} lewat WhatsApp {waPenjual}.
            </p>
            <a className="btn-hijau" style={{ display: 'block', textAlign: 'center', textDecoration: 'none' }} href={linkWA()} target="_blank" rel="noreferrer">
              Chat Penjual via WhatsApp
            </a>
            <button className="btn-tutup" onClick={() => setModal(null)}>
              Tutup
            </button>
          </div>
        </div>
      )}

      {modal === 'tentang' && (
        <div className="modal-bg" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Tentang Aplikasi</h3>
            <p className="sub">
              {namaToko} v1.0 — toko durian online. Durian Musang King, Montong,
              Lokal, Super Tembaga, dan Paket Hemat. Pesan cepat, bayar saldo /
              DANA / OVO / GoPay / tunai, lacak pesanan sampai rumah.
              <br />
              <br />
              Alamat: {alamatToko}
              <br />
              WhatsApp penjual: {waPenjual}
            </p>
            <button className="btn-tutup" onClick={() => setModal(null)}>
              Tutup
            </button>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
      <NavBar />
    </div>
  );

  function NavBar() {
    const items = [
      { id: 'beranda', label: 'Beranda', ico: <IcoHome size={22} /> },
      { id: 'kategori', label: 'Kategori', ico: <IcoGrid size={22} /> },
      { id: 'keranjang', label: 'Keranjang', ico: <IcoCart size={22} /> },
      { id: 'pesanan', label: 'Pesanan', ico: <IcoPesanan size={22} /> },
      { id: 'profil', label: 'Profil', ico: <IcoUser size={22} /> },
    ];
    return (
      <nav className="nav">
        {items.map((it) => (
          <button
            key={it.id}
            className={tab === it.id && !detailId && !checkout && !lacakNomor && !sukses ? 'aktif' : ''}
            onClick={() => {
              setDetailId(null);
              setCheckout(false);
              setLacakNomor(null);
              setSukses(null);
              setTab(it.id);
            }}
          >
            {it.ico}
            {it.label}
            {it.id === 'keranjang' && jmlKeranjang > 0 && (
              <span className="nav-badge">{jmlKeranjang}</span>
            )}
          </button>
        ))}
      </nav>
    );
  }
}
