// SPA Autentika TTE: 100% aman di iframe Google Sites/Blogger, PWA offline-ready, SWR instan, dan kriptografi PKCS#7.
(function (global) {
  'use strict';

  var STATE = {
    route: 'verifikasi',
    subTab: {},
    boot: null,
    activeProfilId: '',
    verifyMethod: 'pdf',
    verifyResult: null,
    verifyLoading: false,
    verifyError: '',
    qrStream: null,
    qrTimer: null,
    selectedPdfBytes: null,
    selectedPdfName: '',
    signSourceMode: 'upload',
    signPos: 'bottom-right',
    signSelectedDeId: '',
    archiveFilter: { q: '', status: 'ALL', id_profil: 'ALL', dari: '', sampai: '' },
    selectedProfilEditId: '',
    parafUploadB64: '',
    parafRemoved: false,
    reviewDoc: null,
    modalTrigger: null,
    seq: 0,
    deferredInstall: null
  };

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function toast(msg, kind) {
    var root = qs('#toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast-item ' + (kind || 'info');
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(function () { el.remove(); }, 3800);
  }

  function setProgress(active) {
    var bar = qs('#top-progress');
    if (!bar) return;
    if (active) {
      bar.classList.remove('done');
      bar.classList.add('on');
    } else {
      bar.classList.remove('on');
      bar.classList.add('done');
      setTimeout(function () { bar.classList.remove('done'); }, 260);
    }
  }

  function triggerDownload(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function buildWaLink(phone, text) {
    var digits = String(phone || '').replace(/\D/g, '');
    if (digits.indexOf('0') === 0) digits = '62' + digits.slice(1);
    else if (digits.indexOf('8') === 0) digits = '62' + digits;
    var base = digits ? ('https://wa.me/' + digits) : 'https://wa.me/';
    return base + '?text=' + encodeURIComponent(text);
  }

  function statusPill(st) {
    var s = String(st || '').toUpperCase();
    if (s === 'VALID' || s === 'TERKIRIM') return '<span class="pill pill-ok">' + esc(st) + '</span>';
    if (s === 'MENUNGGU' || s === 'ANTRI') return '<span class="pill pill-warn">' + esc(st) + '</span>';
    if (s === 'DICABUT' || s === 'TAMPERED' || s === 'GAGAL' || s === 'TIDAK_TERDAFTAR') return '<span class="pill pill-bad">' + esc(st) + '</span>';
    return '<span class="pill pill-neutral">' + esc(st || '-') + '</span>';
  }

  // Tema Light / Dark persisten (R-21 & R-34).
  function initTheme() {
    var saved = 'light';
    try { saved = localStorage.getItem('autentika_theme') || 'light'; } catch (err) { saved = 'light'; }
    applyTheme(saved);
  }

  function applyTheme(mode) {
    var m = mode === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', m);
    try { localStorage.setItem('autentika_theme', m); } catch (err) { console.warn('Preferensi tema tidak tersimpan:', err); }
    qsa('[data-theme-set]').forEach(function (btn) {
      var active = btn.getAttribute('data-theme-set') === m;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  // Modal dengan Escape & pemulihan fokus (R-26 & R-32).
  function openModal(title, bodyHtml, triggerEl) {
    STATE.modalTrigger = triggerEl || document.activeElement;
    var root = qs('#modal-root');
    root.innerHTML =
      '<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
        '<div class="row-between" style="margin-bottom:14px">' +
          '<h2 id="modal-title" class="section-title">' + esc(title) + '</h2>' +
          '<button type="button" class="btn btn-sm" id="modal-close-btn" aria-label="Tutup dialog">' + Ico.svg('close') + '</button>' +
        '</div>' +
        '<div id="modal-body">' + bodyHtml + '</div>' +
      '</div>';
    root.hidden = false;
    qs('#modal-close-btn').addEventListener('click', closeModal);
    root.onclick = function (e) { if (e.target === root) closeModal(); };
    var focusable = qs('#modal-body input, #modal-body textarea, #modal-body button') || qs('#modal-close-btn');
    if (focusable) focusable.focus();
  }

  function closeModal() {
    var root = qs('#modal-root');
    if (!root || root.hidden) return;
    root.hidden = true;
    root.innerHTML = '';
    if (STATE.modalTrigger && typeof STATE.modalTrigger.focus === 'function') {
      STATE.modalTrigger.focus();
    }
    STATE.modalTrigger = null;
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeModal();
  });

  function stopQrCamera() {
    if (STATE.qrTimer) { clearInterval(STATE.qrTimer); STATE.qrTimer = null; }
    if (STATE.qrStream) {
      STATE.qrStream.getTracks().forEach(function (t) { t.stop(); });
      STATE.qrStream = null;
    }
  }

  function getActiveProfil() {
    var list = (STATE.boot && STATE.boot.profils) || [];
    if (!list.length) return null;
    var found = list.find(function (p) { return p.id_profil === STATE.activeProfilId; });
    if (found) return found;
    var def = list.find(function (p) { return p.is_default; }) || list[0];
    STATE.activeProfilId = def.id_profil;
    return def;
  }

  // Definisi rute dan kebutuhan data untuk batching & prefetch.
  var ROUTES = {
    verifikasi: { auth: false, judul: 'Verifikasi Publik', muat: function () { return []; } },
    login: { auth: false, judul: 'Masuk Pemilik', muat: function () { return []; } },
    dashboard: { auth: true, judul: 'Dashboard', muat: function () { return [['dash.data', {}]]; } },
    terbitkan: { auth: true, judul: 'Terbitkan TTE', muat: function () { return [['profil.list', {}], ['crm.list', {}], ['de.list', {}]]; } },
    arsip: { auth: true, judul: 'Arsip & Laporan', muat: function () { return [['doc.list', Object.assign({}, STATE.archiveFilter)]]; } },
    profil: { auth: true, judul: 'Profil & Sertifikat', muat: function () { return [['profil.list', {}], ['de.list', {}]]; } },
    operasional: { auth: true, judul: 'Notifikasi & Audit', muat: function () { return [['notif.list', {}], ['log.list', {}], ['crm.list', {}], ['reminder.preview', {}]]; } },
    review: { auth: true, judul: 'Tinjau Draf', muat: function () { return [['doc.list', { status: 'MENUNGGU' }]]; } }
  };

  function go(routeName, opts) {
    opts = opts || {};
    stopQrCamera();
    var rDef = ROUTES[routeName] || ROUTES.verifikasi;
    if (rDef.auth && !Sesi.me) {
      routeName = 'login';
      rDef = ROUTES.login;
    }
    STATE.route = routeName;
    renderChrome();
    renderPage(routeName, opts);
  }

  function renderChrome() {
    var logged = !!Sesi.me;
    var rail = qs('#left-rail');
    var bar = qs('#top-bar');
    var dock = qs('#mobile-dock');
    var sim = qs('#sim-banner');
    var foot = qs('#app-footer');
    var badges = (STATE.boot && STATE.boot.badges) || {};
    var theme = document.documentElement.getAttribute('data-theme') || 'light';

    if (API.isMockMode()) {
      sim.hidden = false;
      sim.innerHTML =
        '<span>Mode Simulasi Lokal aktif (URL GAS belum diisi di <code>js/config.js</code>). Semua fitur dapat diuji langsung di peramban.</span>' +
        '<span class="pill pill-indigo">Versi ' + esc((global.APP_CONFIG && global.APP_CONFIG.APP_VERSION) || '1.0.0') + '</span>';
    } else {
      sim.hidden = true;
    }

    if (!logged) {
      rail.classList.add('hidden-rail');
      rail.innerHTML = '';
    } else {
      rail.classList.remove('hidden-rail');
      var navItems = [
        { id: 'dashboard', ico: 'grid', lbl: 'Dashboard' },
        { id: 'terbitkan', ico: 'penSign', lbl: 'Terbitkan TTE' },
        { id: 'arsip', ico: 'folderLock', lbl: 'Arsip Pribadi', badge: badges.totalDocs || 0 },
        { id: 'verifikasi', ico: 'scanQr', lbl: 'Verifikasi Publik' },
        { id: 'profil', ico: 'idCard', lbl: 'Profil & Sertifikat' },
        { id: 'operasional', ico: 'bell', lbl: 'Notifikasi & Audit', badge: badges.notifAntri || 0 }
      ];
      rail.innerHTML =
        '<button type="button" class="rail-brand" data-go="dashboard" aria-label="Beranda Autentika TTE">' + Ico.svg('shieldCheck') + '</button>' +
        '<nav class="rail-nav" aria-label="Menu utama">' +
          navItems.map(function (it) {
            return '<button type="button" class="rail-btn ' + (STATE.route === it.id ? 'active' : '') + '" data-go="' + it.id + '" data-prefetch="' + it.id + '" aria-label="' + esc(it.lbl) + '" title="' + esc(it.lbl) + '">' +
              Ico.svg(it.ico) +
              (it.badge > 0 ? '<span class="rail-badge">' + it.badge + '</span>' : '') +
            '</button>';
          }).join('') +
        '</nav>' +
        '<button type="button" class="rail-btn" id="rail-logout" aria-label="Keluar akun" title="Keluar">' + Ico.svg('logout') + '</button>';
    }

    var themeToggleHtml =
      '<div class="theme-pill" role="group" aria-label="Pilih tema warna">' +
        '<button type="button" class="theme-opt ' + (theme === 'light' ? 'active' : '') + '" data-theme-set="light" aria-pressed="' + (theme === 'light') + '">' + Ico.svg('sun') + '<span>Terang</span></button>' +
        '<button type="button" class="theme-opt ' + (theme === 'dark' ? 'active' : '') + '" data-theme-set="dark" aria-pressed="' + (theme === 'dark') + '">' + Ico.svg('moon') + '<span>Gelap</span></button>' +
      '</div>';

    var installBtn = STATE.deferredInstall
      ? '<button type="button" class="btn btn-soft btn-sm" id="btn-pwa-install">' + Ico.svg('download') + '<span>Pasang Aplikasi</span></button>'
      : '';

    if (!logged) {
      bar.innerHTML =
        '<div class="row-wrap">' +
          '<button type="button" class="top-brand-mobile" style="display:inline-flex" data-go="verifikasi">' +
            '<span class="brand-mark">' + Ico.svg('shieldCheck') + '</span>' +
            '<span>Autentika TTE</span>' +
          '</button>' +
          '<span class="pill pill-indigo">Portal Verifikasi Publik</span>' +
        '</div>' +
        '<div class="top-actions">' +
          installBtn +
          themeToggleHtml +
          (STATE.route === 'login'
            ? '<button type="button" class="btn btn-sm" data-go="verifikasi">' + Ico.svg('scanQr') + '<span>Verifikasi Berkas</span></button>'
            : '<button type="button" class="btn btn-dark btn-sm" data-go="login">' + Ico.svg('login') + '<span>Masuk Pemilik</span></button>') +
        '</div>';
    } else {
      bar.innerHTML =
        '<div class="row-wrap">' +
          '<button type="button" class="top-brand-mobile" data-go="dashboard">' +
            '<span class="brand-mark">' + Ico.svg('shieldCheck') + '</span>' +
            '<span>Autentika TTE</span>' +
          '</button>' +
          '<div class="top-links">' +
            ['dashboard:Dashboard', 'terbitkan:Terbitkan TTE', 'arsip:Arsip', 'profil:Profil & .crt', 'operasional:Notifikasi'].map(function (pair) {
              var sp = pair.split(':');
              return '<button type="button" class="top-link ' + (STATE.route === sp[0] ? 'active' : '') + '" data-go="' + sp[0] + '" data-prefetch="' + sp[0] + '">' + sp[1] + '</button>';
            }).join('') +
          '</div>' +
          '<span class="pill pill-indigo">' + Ico.svg('lock') + '<span>' + esc((STATE.boot && STATE.boot.isolasiLabel) || Sesi.me.nama) + '</span></span>' +
        '</div>' +
        '<form class="top-search" id="global-search-form" role="search">' +
          '<label for="global-search-input" class="sr-only">Cari kode TTE atau nomor surat</label>' +
          Ico.svg('search') +
          '<input id="global-search-input" type="search" placeholder="Cari kode TTE atau nomor surat...">' +
        '</form>' +
        '<div class="top-actions">' +
          installBtn +
          themeToggleHtml +
          '<button type="button" class="btn btn-sm" data-go="arsip">' + Ico.svg('download') + '<span>Ekspor</span></button>' +
          '<button type="button" class="btn btn-dark btn-sm" data-go="terbitkan">' + Ico.svg('plus') + '<span>Terbitkan TTE</span></button>' +
        '</div>';
    }

    var dockItems = logged
      ? [
          { id: 'dashboard', ico: 'grid', lbl: 'Beranda' },
          { id: 'terbitkan', ico: 'penSign', lbl: 'Terbitkan' },
          { id: 'arsip', ico: 'folderLock', lbl: 'Arsip' },
          { id: 'verifikasi', ico: 'scanQr', lbl: 'Verifikasi' },
          { id: 'operasional', ico: 'bell', lbl: 'Kelola' }
        ]
      : [
          { id: 'verifikasi', ico: 'scanQr', lbl: 'Verifikasi' },
          { id: 'login', ico: 'login', lbl: 'Masuk Pemilik' }
        ];

    dock.innerHTML = dockItems.map(function (it) {
      return '<button type="button" class="dock-btn ' + (STATE.route === it.id ? 'active' : '') + '" data-go="' + it.id + '">' +
        Ico.svg(it.ico) +
        '<span>' + esc(it.lbl) + '</span>' +
      '</button>';
    }).join('');

    foot.innerHTML =
      '<span>Autentika TTE v1.0.0 (ISO 32000-1 PKCS#7 Detached / X.509 RSA-2048)</span>' +
      '<span>' + (API.lastMs ? ('Respons API terakhir: ' + API.lastMs + ' ms') : 'Pemrosesan kriptografi lokal di peramban') + '</span>';

    bindChromeEvents();
  }

  function bindChromeEvents() {
    qsa('[data-go]').forEach(function (btn) {
      btn.onclick = function () { go(btn.getAttribute('data-go')); };
    });
    qsa('[data-theme-set]').forEach(function (btn) {
      btn.onclick = function () { applyTheme(btn.getAttribute('data-theme-set')); };
    });
    var logoutBtn = qs('#rail-logout');
    if (logoutBtn) logoutBtn.onclick = handleLogout;

    var pwaBtn = qs('#btn-pwa-install');
    if (pwaBtn && STATE.deferredInstall) {
      pwaBtn.onclick = async function () {
        STATE.deferredInstall.prompt();
        await STATE.deferredInstall.userChoice;
        STATE.deferredInstall = null;
        renderChrome();
      };
    }

    var sForm = qs('#global-search-form');
    if (sForm) {
      sForm.onsubmit = function (e) {
        e.preventDefault();
        var q = qs('#global-search-input').value.trim();
        if (!q) return;
        STATE.archiveFilter.q = q;
        go('arsip');
      };
    }
  }

  async function handleLogout() {
    try {
      await T('auth.logout', {}, { diam: true });
    } catch (err) {
      console.warn('Pemberitahuan logout ke server gagal, sesi lokal tetap dibersihkan:', err);
    }
    Sesi.hapus();
    STATE.boot = null;
    STATE.activeProfilId = '';
    toast('Anda telah keluar dari ruang kerja.', 'ok');
    go('verifikasi');
  }

  // Router render utama dengan skeleton tertunda 90ms (gas-scale-turbo2).
  function renderPage(routeName, opts) {
    var main = qs('#main-content');
    var mySeq = ++STATE.seq;
    var rDef = ROUTES[routeName];
    var reqs = rDef.muat ? rDef.muat(opts || {}) : [];

    if (!reqs.length) {
      drawRoute(routeName, [], opts);
      return;
    }

    var skelShown = false;
    var skelTimer = setTimeout(function () {
      if (mySeq !== STATE.seq) return;
      skelShown = true;
      setProgress(true);
      main.innerHTML =
        '<div class="card stack-md" aria-busy="true" aria-label="Memuat data halaman">' +
          '<div class="skel" style="height:28px;width:45%"></div>' +
          '<div class="skel" style="height:96px"></div>' +
          '<div class="skel" style="height:140px"></div>' +
          '<p class="muted-text">Memuat data ' + esc(rDef.judul) + '...</p>' +
        '</div>';
    }, 90);

    Promise.all(reqs.map(function (x) { return Q(x[0], x[1], opts.force ? { paksa: true } : {}); }))
      .then(function (results) {
        clearTimeout(skelTimer);
        if (skelShown) setProgress(false);
        if (mySeq !== STATE.seq) return;
        drawRoute(routeName, results, opts);
      }, function (err) {
        clearTimeout(skelTimer);
        if (skelShown) setProgress(false);
        if (mySeq !== STATE.seq) return;
        main.innerHTML =
          '<section class="card empty-box">' +
            Ico.duotone('verify') +
            '<h1 class="section-title">Gagal memuat ' + esc(rDef.judul) + '</h1>' +
            '<p class="body-text">' + esc(err.message || 'Koneksi ke server terganggu.') + '</p>' +
            '<button type="button" class="btn btn-primary" id="btn-retry-page">' + Ico.svg('refresh') + '<span>Muat Ulang</span></button>' +
          '</section>';
        qs('#btn-retry-page').onclick = function () { go(routeName, { force: true }); };
      });
  }

  function drawRoute(routeName, results, opts) {
    if (routeName === 'verifikasi') renderVerifikasiView(opts);
    else if (routeName === 'login') renderLoginView();
    else if (routeName === 'dashboard') renderDashboardView(results[0]);
    else if (routeName === 'terbitkan') renderTerbitkanView(results[0], results[1], results[2]);
    else if (routeName === 'arsip') renderArsipView(results[0]);
    else if (routeName === 'profil') renderProfilView(results[0], results[1]);
    else if (routeName === 'operasional') renderOperasionalView(results[0], results[1], results[2], results[3]);
    else if (routeName === 'review') renderReviewView(results[0]);
  }

  // Portal verifikasi publik.
  function renderVerifikasiView(opts) {
    var main = qs('#main-content');
    var m = STATE.verifyMethod;
    var autoCode = opts && opts.kode ? opts.kode : '';

    var inputPanel = '';
    if (m === 'pdf') {
      inputPanel =
        '<label for="verify-pdf-file" class="dropzone" id="verify-pdf-drop">' +
          Ico.duotone('verify') +
          '<span class="item-title">Pilih atau jatuhkan berkas PDF bertanda tangan</span>' +
          '<span class="muted-text">Pemeriksaan ByteRange PKCS#7 dilakukan lokal di peramban Anda. File tidak diunggah ke server.</span>' +
          '<span class="btn btn-primary btn-sm">' + Ico.svg('upload') + '<span>Pilih File PDF</span></span>' +
          '<input id="verify-pdf-file" type="file" accept="application/pdf,.pdf" class="sr-only">' +
        '</label>';
    } else if (m === 'kode') {
      inputPanel =
        '<form id="verify-code-form" class="stack-sm">' +
          '<div class="field">' +
            '<label for="verify-code-input">Kode TTE atau Nomor Surat</label>' +
            '<input id="verify-code-input" type="text" value="' + esc(autoCode) + '" placeholder="Contoh: TTE-2026-001" required>' +
            '<span class="field-hint">Masukkan kode persis seperti yang tertera pada spesimen dokumen.</span>' +
          '</div>' +
          '<button type="submit" class="btn btn-primary btn-full">' + Ico.svg('shieldCheck') + '<span>Periksa Keaslian</span></button>' +
        '</form>';
    } else {
      inputPanel =
        '<div class="stack-sm" style="align-items:center">' +
          '<video id="qr-video" class="qr-video" playsinline hidden></video>' +
          '<canvas id="qr-canvas" hidden></canvas>' +
          '<div id="qr-placeholder" class="dropzone" style="width:100%">' +
            Ico.svg('camera') +
            '<span class="item-title">Pindai QR Code pada Dokumen</span>' +
            '<span class="muted-text">Gunakan kamera perangkat atau unggah tangkapan layar QR Code.</span>' +
          '</div>' +
          '<div class="row-wrap" style="width:100%">' +
            '<button type="button" class="btn btn-primary" style="flex:1" id="btn-qr-cam">' + Ico.svg('camera') + '<span>Mulai Kamera</span></button>' +
            '<label for="qr-img-input" class="btn btn-soft" style="flex:1">' + Ico.svg('upload') + '<span>Unggah Gambar QR</span><input id="qr-img-input" type="file" accept="image/*" class="sr-only"></label>' +
          '</div>' +
        '</div>';
    }

    var resultPanel = '';
    if (STATE.verifyLoading) {
      resultPanel =
        '<div class="stack-md" aria-busy="true">' +
          '<div class="skel" style="height:68px"></div>' +
          '<div class="skel" style="height:90px"></div>' +
          '<p class="muted-text">Memeriksa tanda tangan PKCS#7 dan registry server...</p>' +
        '</div>';
    } else if (STATE.verifyError) {
      resultPanel =
        '<div class="empty-box">' +
          '<span class="pill pill-bad">Pemeriksaan Gagal</span>' +
          '<h2 class="section-title">Tidak dapat menyelesaikan verifikasi</h2>' +
          '<p class="body-text">' + esc(STATE.verifyError) + '</p>' +
        '</div>';
    } else if (!STATE.verifyResult) {
      resultPanel =
        '<div class="empty-box">' +
          Ico.duotone('verify') +
          '<h2 class="section-title">Siap Memeriksa Keaslian Dokumen</h2>' +
          '<p class="body-text">Unggah file PDF untuk pemeriksaan forensik ByteRange, masukkan Kode TTE, atau pindai QR Code dari dokumen yang Anda terima.</p>' +
          '<p class="muted-text">Hanya detail dokumen yang Anda periksa yang ditampilkan. Arsip pemilik tetap bersifat pribadi.</p>' +
        '</div>';
    } else {
      var r = STATE.verifyResult;
      var bannerCls = r.status === 'VALID' ? 'pill-ok' : (r.status === 'MENUNGGU' ? 'pill-warn' : 'pill-bad');
      var titleMap = {
        VALID: 'DOKUMEN SAH DAN UTUH',
        TAMPERED: 'DOKUMEN DIMODIFIKASI (TAMPERED)',
        DICABUT: 'TTE TELAH DICABUT',
        MENUNGGU: 'MENUNGGU PENANDATANGANAN',
        TIDAK_TERDAFTAR: 'TIDAK TERDAFTAR DI REGISTRY'
      };
      resultPanel =
        '<div class="stack-md">' +
          '<div class="sub-card" style="display:flex;gap:12px;align-items:flex-start">' +
            '<span class="pill ' + bannerCls + '" style="padding:8px 12px;font-size:12.5px">' + Ico.svg(r.status === 'VALID' ? 'shieldCheck' : 'shieldAlert') + '<span>' + esc(titleMap[r.status] || r.status) + '</span></span>' +
          '</div>' +
          '<p class="body-text">' + esc(r.message) + '</p>' +
          '<div class="form-grid cols-2">' +
            '<div class="sub-card">' +
              '<div class="micro-label">Integritas Kriptografi PDF</div>' +
              '<div class="item-title" style="margin-top:4px">' + esc(r.cryptoLabel) + '</div>' +
            '</div>' +
            '<div class="sub-card">' +
              '<div class="micro-label">Penandatangan (X.509 CN)</div>' +
              '<div class="item-title" style="margin-top:4px">' + esc(r.signerName || '-') + '</div>' +
              '<div class="muted-text">' + esc(r.org || '-') + '</div>' +
            '</div>' +
            '<div class="sub-card">' +
              '<div class="micro-label">Nomor Surat & Perihal</div>' +
              '<div class="item-title" style="margin-top:4px">' + esc((r.doc && r.doc.nomor_surat) || '-') + '</div>' +
              '<div class="muted-text">' + esc((r.doc && r.doc.perihal) || r.fileName || '-') + '</div>' +
            '</div>' +
            '<div class="sub-card">' +
              '<div class="micro-label">Serial Sertifikat & Status Registry</div>' +
              '<div class="item-title mono" style="margin-top:4px">' + esc(r.serial || '-') + '</div>' +
              '<div class="muted-text">' + esc((r.doc ? (r.doc.kode_tte + ' (' + r.doc.status_tte + ')') : 'Belum tercatat di registry')) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="sub-card">' +
            '<div class="micro-label">Sidik Jari Digital SHA-256</div>' +
            '<div class="mono" style="font-size:12px;margin-top:4px">' + esc(r.sha256 || '-') + '</div>' +
          '</div>' +
          (r.doc && r.doc.can_download_pdf
            ? '<div class="row-wrap">' +
                '<button type="button" class="btn btn-primary" id="btn-pub-dl-pdf">' + Ico.svg('download') + '<span>Unduh Salinan PDF Resmi</span></button>' +
                (r.doc.can_download_crt ? '<button type="button" class="btn" id="btn-pub-dl-crt">' + Ico.svg('key') + '<span>Unduh Sertifikat .crt</span></button>' : '') +
              '</div>'
            : '') +
        '</div>';
    }

    main.innerHTML =
      '<div class="bento-stack">' +
        '<div class="row-between">' +
          '<div>' +
            '<h1 class="hero-title">Verifikasi Keaslian Dokumen TTE</h1>' +
            '<p class="body-text">Periksa integritas tanda tangan elektronik PKCS#7 ISO 32000-1, kode dokumen, atau QR Code tanpa perlu login.</p>' +
          '</div>' +
          (Sesi.me ? '<button type="button" class="btn btn-soft" data-go="dashboard">Kembali ke Dashboard</button>' : '') +
        '</div>' +
        '<div class="verify-grid">' +
          '<section class="card stack-md">' +
            '<div class="seg-tabs" role="tablist" aria-label="Metode verifikasi">' +
              '<button type="button" role="tab" aria-selected="' + (m === 'pdf') + '" class="seg-tab ' + (m === 'pdf' ? 'active' : '') + '" data-vtab="pdf">Cek File PDF</button>' +
              '<button type="button" role="tab" aria-selected="' + (m === 'kode') + '" class="seg-tab ' + (m === 'kode' ? 'active' : '') + '" data-vtab="kode">Kode TTE</button>' +
              '<button type="button" role="tab" aria-selected="' + (m === 'qr') + '" class="seg-tab ' + (m === 'qr' ? 'active' : '') + '" data-vtab="qr">Scan QR</button>' +
            '</div>' +
            inputPanel +
          '</section>' +
          '<section class="card" aria-live="polite">' + resultPanel + '</section>' +
        '</div>' +
      '</div>';

    qsa('[data-go]', main).forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-go')); }; });
    qsa('[data-vtab]', main).forEach(function (b) {
      b.onclick = function () {
        stopQrCamera();
        STATE.verifyMethod = b.getAttribute('data-vtab');
        renderVerifikasiView({});
      };
    });

    var pdfInput = qs('#verify-pdf-file');
    if (pdfInput) pdfInput.onchange = handleVerifyPdfFile;

    var codeForm = qs('#verify-code-form');
    if (codeForm) {
      codeForm.onsubmit = function (e) {
        e.preventDefault();
        runVerifyCode(qs('#verify-code-input').value.trim(), 'Kode Manual');
      };
    }

    var camBtn = qs('#btn-qr-cam');
    if (camBtn) camBtn.onclick = toggleQrCamera;
    var qrImg = qs('#qr-img-input');
    if (qrImg) qrImg.onchange = handleQrImageFile;

    var dlPdf = qs('#btn-pub-dl-pdf');
    if (dlPdf && STATE.verifyResult && STATE.verifyResult.doc) {
      dlPdf.onclick = function () { downloadOriginalPdf(STATE.verifyResult.doc.kode_tte); };
    }
    var dlCrt = qs('#btn-pub-dl-crt');
    if (dlCrt && STATE.verifyResult && STATE.verifyResult.doc) {
      dlCrt.onclick = function () { downloadPublicCrtByCode(STATE.verifyResult.doc.kode_tte); };
    }

    if (autoCode) {
      runVerifyCode(autoCode, 'Scan QR');
    }
  }

  async function handleVerifyPdfFile(e) {
    var file = e.target.files[0];
    if (!file) return;
    STATE.verifyLoading = true;
    STATE.verifyError = '';
    renderVerifikasiView({});

    try {
      var buf = await file.arrayBuffer();
      var bytes = new Uint8Array(buf);
      var forensic = await CryptoPdf.inspectPdfForensics(bytes);
      var srv = await T('verify.public', {
        kode_tte: forensic.kodeTTE,
        sha256: forensic.sha256,
        metode: 'Cek PDF Forensik'
      });

      var status = 'TIDAK_TERDAFTAR';
      var msg = srv.message || '';
      if (forensic.pkcs7Found && !forensic.cryptoIntact) {
        status = 'TAMPERED';
        msg = 'Peringatan: blok ByteRange PKCS#7 tidak cocok dengan digest tanda tangan. Isi PDF telah dimodifikasi setelah ditandatangani.';
      } else if (srv.found && srv.status === 'DICABUT') {
        status = 'DICABUT';
      } else if (srv.found && srv.status === 'TAMPERED') {
        status = 'TAMPERED';
      } else if (forensic.pkcs7Found && forensic.cryptoIntact) {
        status = 'VALID';
        msg = srv.found ? 'Tanda tangan kriptografi PKCS#7 utuh dan tercatat VALID pada registry.' : 'Tanda tangan kriptografi PKCS#7 utuh (dokumen privat atau belum tercatat di registry ini).';
      } else if (srv.found) {
        status = srv.status;
      }

      STATE.verifyResult = {
        status: status,
        message: msg,
        fileName: file.name,
        sha256: forensic.sha256,
        cryptoLabel: forensic.pkcs7Found
          ? (forensic.cryptoIntact ? 'PKCS#7 Detached & ByteRange Utuh' : 'ByteRange Tidak Cocok (Tampered)')
          : 'Tidak ditemukan blok tanda tangan /FT /Sig',
        signerName: forensic.signerName || (srv.document && srv.document.nama_penandatangan) || '-',
        org: (forensic.certInfo && forensic.certInfo.org) || (srv.document && srv.document.instansi) || '-',
        serial: (forensic.certInfo && forensic.certInfo.serial) || (srv.document && srv.document.serial_sertifikat) || '-',
        doc: srv.document || null
      };
    } catch (err) {
      STATE.verifyError = err.message || 'Gagal membaca file PDF.';
    } finally {
      STATE.verifyLoading = false;
      renderVerifikasiView({});
    }
  }

  async function runVerifyCode(rawInput, metode) {
    var code = extractCodeFromQr(rawInput);
    if (!code) {
      toast('Masukkan Kode TTE atau Nomor Surat terlebih dahulu.', 'warn');
      return;
    }
    STATE.verifyLoading = true;
    STATE.verifyError = '';
    renderVerifikasiView({});
    try {
      var srv = await T('verify.public', { kode_tte: code, metode: metode || 'Kode Manual' });
      var doc = srv.document || null;
      STATE.verifyResult = {
        status: srv.status || 'TIDAK_TERDAFTAR',
        message: srv.message || '',
        fileName: code,
        sha256: (doc && doc.hash_sha256_signed) || '-',
        cryptoLabel: doc && doc.status_tte === 'VALID' ? 'Tercatat sah di Registry (unggah PDF untuk cek byte forensik)' : 'Belum diverifikasi berkas biner',
        signerName: (doc && doc.nama_penandatangan) || '-',
        org: (doc && doc.instansi) || '-',
        serial: (doc && doc.serial_sertifikat) || '-',
        doc: doc
      };
    } catch (err) {
      STATE.verifyError = err.message || 'Gagal menghubungi registry server.';
    } finally {
      STATE.verifyLoading = false;
      renderVerifikasiView({});
    }
  }

  function extractCodeFromQr(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    try {
      if (/^https?:\/\//i.test(s)) {
        var u = new URL(s);
        var k = u.searchParams.get('kode');
        if (k) return k.trim();
      }
    } catch (err) {
      console.warn('Format URL QR tidak standar, lanjut ekstraksi pola kode:', err);
    }
    if (s.indexOf('SIGNVERIFY|') === 0) return s.split('|')[1] || s;
    var m = s.match(/TTE-\d{4}-\d{3,}/i);
    return m ? m[0].toUpperCase() : s;
  }

  async function toggleQrCamera() {
    if (STATE.qrStream) {
      stopQrCamera();
      renderVerifikasiView({});
      return;
    }
    try {
      var stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      STATE.qrStream = stream;
      var video = qs('#qr-video');
      var ph = qs('#qr-placeholder');
      var btn = qs('#btn-qr-cam');
      if (video) {
        video.srcObject = stream;
        video.hidden = false;
        await video.play();
      }
      if (ph) ph.hidden = true;
      if (btn) btn.innerHTML = Ico.svg('close') + '<span>Hentikan Kamera</span>';

      var canvas = qs('#qr-canvas');
      var ctx = canvas.getContext('2d');
      STATE.qrTimer = setInterval(function () {
        if (video && video.readyState === video.HAVE_ENOUGH_DATA && global.jsQR) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          var imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          var res = global.jsQR(imgData.data, imgData.width, imgData.height);
          if (res && res.data) {
            stopQrCamera();
            STATE.verifyMethod = 'kode';
            runVerifyCode(res.data, 'Scan QR');
          }
        }
      }, 280);
    } catch (err) {
      toast('Kamera tidak tersedia atau izin ditolak. Gunakan opsi Unggah Gambar QR.', 'warn');
    }
  }

  function handleQrImageFile(e) {
    var file = e.target.files[0];
    if (!file || !global.jsQR) return;
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var canvas = qs('#qr-canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        var data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        var res = global.jsQR(data.data, data.width, data.height);
        if (res && res.data) {
          STATE.verifyMethod = 'kode';
          runVerifyCode(res.data, 'Scan QR');
        } else {
          toast('QR Code tidak terbaca pada gambar tersebut.', 'bad');
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  // Halaman masuk pemilik akun.
  function renderLoginView() {
    var main = qs('#main-content');
    API.hangatkan('login');
    var simButtons = API.isMockMode()
      ? '<div class="sub-card stack-sm">' +
          '<div class="micro-label">Pintasan Mode Simulasi Lokal</div>' +
          '<div class="row-wrap">' +
            '<button type="button" class="btn btn-soft btn-sm" style="flex:1" id="sim-suami">Masuk Simulasi Suami</button>' +
            '<button type="button" class="btn btn-soft btn-sm" style="flex:1" id="sim-istri">Masuk Simulasi Istri</button>' +
          '</div>' +
        '</div>'
      : '';

    main.innerHTML =
      '<div class="login-shell stack-md">' +
        '<button type="button" class="btn btn-sm" style="align-self:flex-start" data-go="verifikasi">Kembali ke Portal Verifikasi</button>' +
        '<section class="card stack-md" style="padding:26px">' +
          '<div class="stack-sm" style="align-items:center;text-align:center">' +
            '<span class="brand-mark" style="width:48px;height:48px;border-radius:16px">' + Ico.svg('shieldCheck') + '</span>' +
            '<h1 class="section-title" style="font-size:22px">Masuk Ruang Kerja Pemilik</h1>' +
            '<p class="muted-text">Setiap akun (Suami dan Istri) memiliki arsip, profil pekerjaan, dan sertifikat X.509 yang terpisah penuh.</p>' +
          '</div>' +
          '<div id="login-err-box" class="sub-card pill-bad" hidden></div>' +
          '<form id="login-form" class="stack-sm" novalidate>' +
            '<div class="field">' +
              '<label for="login-user">Nama Pengguna (Username)</label>' +
              '<input id="login-user" type="text" autocomplete="username" placeholder="Masukkan username Anda" required>' +
              '<span class="field-err" id="err-login-user" hidden></span>' +
            '</div>' +
            '<div class="field">' +
              '<label for="login-pass">Kata Sandi</label>' +
              '<div class="row-wrap" style="flex-wrap:nowrap">' +
                '<input id="login-pass" type="password" autocomplete="current-password" placeholder="Masukkan kata sandi" required>' +
                '<button type="button" class="btn btn-sm" id="toggle-pass-vis" aria-label="Tampilkan kata sandi">' + Ico.svg('eye') + '</button>' +
              '</div>' +
              '<span class="field-err" id="err-login-pass" hidden></span>' +
            '</div>' +
            '<button type="submit" class="btn btn-dark btn-full" id="btn-login-submit">' + Ico.svg('login') + '<span>Masuk ke Ruang Kerja</span></button>' +
          '</form>' +
          simButtons +
          '<p class="muted-text" style="text-align:center">Sesi HMAC-SHA256 stateless dengan kunci 15 menit setelah 5 kali salah sandi. Gunakan username <code>darurat</code> bila memerlukan pemulihan akses.</p>' +
        '</section>' +
      '</div>';

    qs('[data-go="verifikasi"]', main).onclick = function () { go('verifikasi'); };
    qs('#toggle-pass-vis').onclick = function () {
      var inp = qs('#login-pass');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    };

    if (qs('#sim-suami')) {
      qs('#sim-suami').onclick = function () { performLogin('suami', 'simulasi123'); };
      qs('#sim-istri').onclick = function () { performLogin('istri', 'simulasi123'); };
    }

    qs('#login-form').onsubmit = function (e) {
      e.preventDefault();
      var u = qs('#login-user').value.trim();
      var p = qs('#login-pass').value;
      var eu = qs('#err-login-user');
      var ep = qs('#err-login-pass');
      eu.hidden = !!u;
      ep.hidden = !!p;
      if (!u) eu.textContent = 'Username wajib diisi.';
      if (!p) ep.textContent = 'Kata sandi wajib diisi.';
      qs('#login-user').setAttribute('aria-invalid', String(!u));
      qs('#login-pass').setAttribute('aria-invalid', String(!p));
      if (!u || !p) return;
      performLogin(u, p);
    };
  }

  async function performLogin(username, password) {
    var btn = qs('#btn-login-submit');
    var errBox = qs('#login-err-box');
    if (btn) { btn.disabled = true; btn.textContent = 'Memverifikasi...'; }
    if (errBox) errBox.hidden = true;
    Data.hapusSemua();

    try {
      // Login 1 panggilan jaringan via _sesudah (auth.login + auth.boot + dash.data).
      var res = await T('auth.login', { username: username, password: password }, {
        lengkap: true,
        sesudah: [['auth.boot', {}], ['dash.data', {}]]
      });
      Sesi.simpan(res.data.token, res.data.me);

      var bootRes = res.sesudah && res.sesudah[0];
      if (bootRes && bootRes.ok) {
        STATE.boot = bootRes.data;
        Sesi.simpanBoot(bootRes.data);
      } else {
        STATE.boot = await Q('auth.boot', {}, { paksa: true });
        Sesi.simpanBoot(STATE.boot);
      }

      if (STATE.boot && STATE.boot.rahasiaStatus && STATE.boot.rahasiaStatus.appPublicUrl) {
        global.APP_CONFIG.PUBLIC_URL = STATE.boot.rahasiaStatus.appPublicUrl;
      }

      toast('Selamat datang, ' + (Sesi.me.nama || Sesi.me.username) + '.', 'ok');
      go('dashboard');
      Data.prefetch([['doc.list', Object.assign({}, STATE.archiveFilter)], ['profil.list', {}]]);
    } catch (err) {
      if (errBox) {
        errBox.hidden = false;
        errBox.textContent = err.message || 'Gagal masuk.';
      }
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = Ico.svg('login') + '<span>Masuk ke Ruang Kerja</span>';
      }
    }
  }

  // Dashboard Bento asimetris.
  function buildCalendarHtml() {
    var days = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
    var today = new Date();
    var jsDay = (today.getDay() + 6) % 7;
    var monday = new Date(today);
    monday.setDate(today.getDate() - jsDay);
    return '<div class="cal-strip">' + days.map(function (lbl, idx) {
      var d = new Date(monday);
      d.setDate(monday.getDate() + idx);
      var isToday = idx === jsDay;
      return '<div class="cal-day"><span>' + lbl + '</span><span class="cal-num ' + (isToday ? 'today' : '') + '">' + d.getDate() + '</span></div>';
    }).join('') + '</div>';
  }

  function buildMonthlySvgChart(series) {
    if (!series || !series.length) return '<p class="muted-text">Belum ada data bulanan.</p>';
    var maxVal = Math.max(1, Math.max.apply(null, series.map(function (s) { return s.total; })));
    var w = 440;
    var h = 152;
    var barW = 36;
    var gap = (w - 40) / series.length;
    var bars = series.map(function (s, i) {
      var bh = Math.max(4, Math.round((s.total / maxVal) * 96));
      var x = 24 + i * gap + (gap - barW) / 2;
      var y = 118 - bh;
      return '<g>' +
        '<rect x="' + x.toFixed(1) + '" y="' + y + '" width="' + barW + '" height="' + bh + '" rx="8" fill="var(--indigo)"/>' +
        '<text x="' + (x + barW / 2).toFixed(1) + '" y="' + (y - 6) + '" text-anchor="middle" font-size="11" font-weight="700" fill="var(--obsidian)">' + s.total + '</text>' +
        '<text x="' + (x + barW / 2).toFixed(1) + '" y="138" text-anchor="middle" font-size="11" font-weight="600" fill="var(--muted)">' + esc(s.label) + '</text>' +
      '</g>';
    }).join('');
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="152" role="img" aria-label="Grafik jumlah dokumen TTE per bulan dalam 6 bulan terakhir">' +
      '<line x1="16" y1="118" x2="' + (w - 16) + '" y2="118" stroke="var(--border)" stroke-width="1"/>' +
      bars +
    '</svg>';
  }

  function buildRadialDonut(pct, colorVar, label, sub) {
    var r = 26;
    var circ = 2 * Math.PI * r;
    var offset = circ - (circ * Math.min(100, Math.max(0, pct)) / 100);
    return '<div class="radial-card">' +
      '<div class="radial-wrap">' +
        '<svg class="radial-svg" viewBox="0 0 64 64" aria-hidden="true">' +
          '<circle class="radial-track" cx="32" cy="32" r="' + r + '"/>' +
          '<circle class="radial-fill" cx="32" cy="32" r="' + r + '" stroke="' + colorVar + '" stroke-dasharray="' + circ.toFixed(2) + '" stroke-dashoffset="' + offset.toFixed(2) + '"/>' +
        '</svg>' +
        '<span class="radial-val">' + pct + '%</span>' +
      '</div>' +
      '<div class="item-title">' + esc(label) + '</div>' +
      '<div class="muted-text">' + esc(sub) + '</div>' +
    '</div>';
  }

  function renderDashboardView(dash) {
    var main = qs('#main-content');
    var stats = (dash && dash.stats) || { total: 0, valid: 0, menunggu: 0, dicabut: 0, rasioValid: 0, notifTotal: 0, notifTerkirim: 0, rasioNotif: 0 };
    var profils = (STATE.boot && STATE.boot.profils) || [];
    var activeProfil = getActiveProfil();
    var recentDocs = (dash && dash.recentDocs) || [];
    var recentNotifs = (dash && dash.recentNotifs) || [];
    var topDoc = recentDocs[0] || null;
    var byProfile = (dash && dash.byProfile) || [];

    var notifHtml = recentNotifs.length
      ? recentNotifs.slice(0, 3).map(function (n, idx) {
          return '<div class="' + (idx === 0 ? 'popout-item' : 'sub-card') + ' row-between">' +
            '<div style="min-width:0">' +
              '<div class="row-wrap">' + statusPill(n.status) + '<span class="micro-label">' + esc(n.kanal) + '</span></div>' +
              '<div class="item-title" style="margin-top:4px">' + esc(n.ref_id || n.event) + '</div>' +
              '<div class="muted-text">' + esc(n.nama_penerima || n.tujuan) + ' (' + esc(n.dibuat_pada || '') + ')</div>' +
            '</div>' +
            '<button type="button" class="btn btn-soft btn-sm" data-go="operasional" aria-label="Lihat antrean notifikasi">' + Ico.svg('bell') + '</button>' +
          '</div>';
        }).join('')
      : '<div class="empty-box" style="padding:16px">' +
          '<p class="muted-text">Belum ada antrean Email atau WhatsApp. Centang opsi notifikasi saat menerbitkan TTE.</p>' +
          '<button type="button" class="btn btn-soft btn-sm" data-go="operasional">Atur Kanal Notifikasi</button>' +
        '</div>';

    var featuredHtml = topDoc
      ? '<div class="sub-card stack-sm">' +
          '<div class="row-between"><span class="micro-label" style="color:var(--indigo-text)">' + esc(topDoc.kode_tte) + '</span>' + statusPill(topDoc.status_tte) + '</div>' +
          '<h3 class="item-title">' + esc(topDoc.perihal) + '</h3>' +
          '<p class="muted-text">' + esc(topDoc.nomor_surat) + ' | ' + esc(topDoc.kategori_pekerjaan || '-') + '</p>' +
          '<div class="row-wrap" style="margin-top:6px">' +
            '<button type="button" class="btn btn-soft btn-sm" data-open-qr="' + esc(topDoc.kode_tte) + '">' + Ico.svg('qr') + '<span>QR & Resi</span></button>' +
            '<button type="button" class="btn btn-sm" data-dl-pdf="' + esc(topDoc.kode_tte) + '">' + Ico.svg('download') + '<span>PDF</span></button>' +
          '</div>' +
        '</div>'
      : '<div class="empty-box" style="padding:16px">' +
          '<p class="muted-text">Belum ada dokumen TTE pada akun ini.</p>' +
          '<button type="button" class="btn btn-primary btn-sm" data-go="terbitkan">Terbitkan TTE Pertama</button>' +
        '</div>';

    var timelineHtml = recentDocs.slice(0, 2).map(function (d) {
      return '<div class="sub-card row-between">' +
        '<div style="min-width:0">' +
          '<div class="micro-label">' + esc(d.created_at || d.tanggal_terbit) + '</div>' +
          '<div class="item-title">' + esc(d.perihal) + '</div>' +
          '<div class="muted-text">' + esc(d.kode_tte) + ' | ' + esc(d.status_tte) + '</div>' +
        '</div>' +
      '</div>';
    }).join('') || '<p class="muted-text">Aktivitas penerbitan akan tampil di sini.</p>';

    var progressRows = recentDocs.slice(0, 4).map(function (d) {
      var pct = d.status_tte === 'MENUNGGU' ? 50 : 100;
      return '<div class="sub-card row-between">' +
        '<div style="flex:1;min-width:140px">' +
          '<div class="item-title">' + esc(d.perihal) + '</div>' +
          '<div class="muted-text">' + esc(d.kode_tte) + ' | ' + esc(d.nomor_surat) + '</div>' +
        '</div>' +
        '<div style="width:120px">' +
          '<div class="row-between" style="font-size:11px;margin-bottom:4px"><span class="muted-text">' + esc(d.status_tte) + '</span><strong>' + pct + '%</strong></div>' +
          '<div class="prog-track"><div class="prog-fill ' + (d.status_tte === 'DICABUT' ? 'bad' : '') + '" style="width:' + pct + '%"></div></div>' +
        '</div>' +
        '<button type="button" class="btn btn-sm" data-dl-pdf="' + esc(d.kode_tte) + '" aria-label="Unduh PDF ' + esc(d.kode_tte) + '">' + Ico.svg('download') + '</button>' +
      '</div>';
    }).join('') || '<p class="muted-text">Belum ada dokumen untuk ditampilkan.</p>';

    var profileBreakdownHtml = byProfile.length
      ? '<div class="row-wrap">' + byProfile.slice(0, 4).map(function (bp) {
          return '<span class="pill pill-indigo">' + esc(bp.label) + ': ' + bp.count + '</span>';
        }).join('') + '</div>'
      : '';

    main.innerHTML =
      '<div class="bento-stack">' +
        '<section class="bento-row-1">' +
          '<div class="stack-sm" style="justify-content:center">' +
            '<h1 class="hero-title">Halo, ' + esc(Sesi.me.nama) + '</h1>' +
            '<p class="body-text">Kelola tanda tangan elektronik PDF ISO 32000-1 dan arsip pribadi Anda yang terpisah penuh.</p>' +
            '<div class="field" style="max-width:300px;margin-top:4px">' +
              '<label for="dash-active-profil">Profil Pekerjaan Aktif</label>' +
              '<select id="dash-active-profil">' +
                profils.map(function (p) {
                  return '<option value="' + esc(p.id_profil) + '" ' + (activeProfil && p.id_profil === activeProfil.id_profil ? 'selected' : '') + '>' + esc(p.nama_profil_pekerjaan) + ' (' + esc(p.instansi) + ')</option>';
                }).join('') +
              '</select>' +
            '</div>' +
          '</div>' +
          '<div class="quick-tiles">' +
            '<button type="button" class="quick-tile quick-tile-add card-interactive" data-go="terbitkan">' +
              '<span class="brand-mark" style="width:42px;height:42px">' + Ico.svg('plus') + '</span>' +
              '<span class="item-title">Tanda Tangan Cepat</span>' +
              '<span class="muted-text">Buat PDF TTE baru</span>' +
            '</button>' +
            '<button type="button" class="quick-tile card-interactive" data-go="terbitkan">' +
              Ico.duotone('sign') +
              '<span class="item-title">Terbitkan PDF TTE</span>' +
              '<span class="muted-text">PKCS#7 + QR + Email/WA</span>' +
            '</button>' +
            '<button type="button" class="quick-tile card-interactive" data-go="verifikasi">' +
              Ico.duotone('verify') +
              '<span class="item-title">Verifikasi Forensik</span>' +
              '<span class="muted-text">Deteksi edit 1 byte</span>' +
            '</button>' +
            '<button type="button" class="quick-tile card-interactive" data-go="profil">' +
              Ico.duotone('vault') +
              '<span class="item-title">Profil & Kunci X.509</span>' +
              '<span class="muted-text">Sertifikat .crt pribadi</span>' +
            '</button>' +
          '</div>' +
        '</section>' +

        '<section class="bento-row-2">' +
          '<div class="card stack-sm">' +
            '<div class="row-between"><h2 class="section-title">Antrean Email & WA</h2><button type="button" class="btn btn-sm" data-go="operasional">Lihat Semua</button></div>' +
            notifHtml +
          '</div>' +
          '<div class="card stack-sm">' +
            '<div class="row-between"><h2 class="section-title">Dokumen Terbaru</h2><button type="button" class="btn btn-sm" data-go="arsip">Buka Arsip</button></div>' +
            featuredHtml +
            (stats.menunggu > 0
              ? '<button type="button" class="btn btn-soft btn-full" data-go="review">Tinjau ' + stats.menunggu + ' Draf Menunggu TTE</button>'
              : '') +
          '</div>' +
          '<div class="card stack-sm">' +
            '<div class="row-between"><h2 class="section-title">Minggu Ini</h2><span class="micro-label">' + new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }) + '</span></div>' +
            buildCalendarHtml() +
            '<div class="stack-sm" style="margin-top:6px">' + timelineHtml + '</div>' +
          '</div>' +
        '</section>' +

        '<section class="bento-row-3">' +
          '<div class="card stack-md">' +
            '<div class="row-between">' +
              '<div><h2 class="section-title">Jumlah Dokumen TTE per Bulan (6 Bulan Terakhir)</h2><p class="muted-text">Distribusi terbitan khusus akun Anda</p></div>' +
              '<span class="pill pill-indigo">' + stats.total + ' Total Berkas</span>' +
            '</div>' +
            profileBreakdownHtml +
            '<div class="chart-box">' + buildMonthlySvgChart(dash && dash.monthlySeries) + '</div>' +
            '<div class="stack-sm">' + progressRows + '</div>' +
          '</div>' +

          '<div class="card card-indigo stack-md" style="justify-content:space-between">' +
            '<div class="stack-sm" style="align-items:center;text-align:center">' +
              Ico.duotone('recap') +
              '<h2 class="section-title">Sertifikat .crt & Rekap PDF</h2>' +
              '<p class="body-text" style="opacity:.92">Unduh sertifikat publik X.509 untuk centang hijau di Adobe Acrobat atau cetak laporan rekap PDF resmi.</p>' +
            '</div>' +
            '<div class="stack-sm">' +
              '<button type="button" class="btn btn-dark btn-full" id="dash-dl-crt">' + Ico.svg('key') + '<span>Unduh .crt Profil Aktif</span></button>' +
              '<button type="button" class="btn btn-full" style="background:#FFFFFF;color:#18182E;border-color:#FFFFFF" id="dash-print-recap">' + Ico.svg('printer') + '<span>Cetak Rekap PDF</span></button>' +
            '</div>' +
          '</div>' +

          '<div class="stack-md">' +
            '<div class="radial-pair">' +
              buildRadialDonut(stats.rasioValid, 'var(--ok-ring)', 'Rasio TTE Sah', stats.valid + ' dari ' + stats.total + ' berkas') +
              buildRadialDonut(stats.rasioNotif, 'var(--indigo)', 'Notif Terkirim', stats.notifTerkirim + ' dari ' + stats.notifTotal + ' antrean') +
            '</div>' +
            '<div class="card stack-sm">' +
              '<h2 class="section-title">Cek Cepat Kode TTE</h2>' +
              '<form id="dash-quick-verify" class="stack-sm">' +
                '<label for="dash-qv-in" class="sr-only">Masukkan kode TTE</label>' +
                '<input id="dash-qv-in" type="text" placeholder="Ketik kode (mis. TTE-2026-001)" style="min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--border-ctrl);background:var(--soft);color:var(--obsidian);font:inherit">' +
                '<button type="submit" class="btn btn-primary btn-full">' + Ico.svg('scanQr') + '<span>Verifikasi Sekarang</span></button>' +
              '</form>' +
            '</div>' +
          '</div>' +
        '</section>' +
      '</div>';

    bindDashboardEvents(recentDocs);
  }

  function bindDashboardEvents(recentDocs) {
    var main = qs('#main-content');
    qsa('[data-go]', main).forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-go')); }; });
    var sel = qs('#dash-active-profil');
    if (sel) {
      sel.onchange = function () {
        STATE.activeProfilId = sel.value;
        toast('Profil pekerjaan aktif diganti.', 'ok');
      };
    }
    qsa('[data-open-qr]', main).forEach(function (b) {
      b.onclick = function () {
        var doc = recentDocs.find(function (d) { return d.kode_tte === b.getAttribute('data-open-qr'); });
        if (doc) openQrAndResiModal(doc, b);
      };
    });
    qsa('[data-dl-pdf]', main).forEach(function (b) {
      b.onclick = function () { downloadOriginalPdf(b.getAttribute('data-dl-pdf')); };
    });
    var crtBtn = qs('#dash-dl-crt');
    if (crtBtn) {
      crtBtn.onclick = function () {
        var pr = getActiveProfil();
        if (!pr || !pr.sertifikat_publik_pem) {
          toast('Profil aktif belum memiliki sertifikat X.509. Buat di menu Profil & Sertifikat.', 'warn');
          go('profil');
          return;
        }
        downloadPemCert(pr.sertifikat_publik_pem, 'Sertifikat_' + (pr.serial_sertifikat || pr.id_profil) + '.crt');
      };
    }
    var recapBtn = qs('#dash-print-recap');
    if (recapBtn) {
      recapBtn.onclick = async function () {
        var allDocs = await Q('doc.list', {});
        exportRecapPdf(allDocs, 'Semua Dokumen');
      };
    }
    var qvForm = qs('#dash-quick-verify');
    if (qvForm) {
      qvForm.onsubmit = function (e) {
        e.preventDefault();
        var code = qs('#dash-qv-in').value.trim();
        if (!code) return;
        STATE.verifyMethod = 'kode';
        go('verifikasi', { kode: code });
      };
    }
  }

  // Studio penerbitan TTE.
  function renderTerbitkanView(profils, crmList, deTemplates) {
    var main = qs('#main-content');
    if (STATE.boot) STATE.boot.profils = profils;
    var activeP = getActiveProfil();
    var mode = STATE.signSourceMode;
    var today = new Date().toISOString().slice(0, 10);

    var sourceHtml = '';
    if (mode === 'upload') {
      sourceHtml =
        '<label for="sign-pdf-input" class="dropzone">' +
          Ico.svg('upload') +
          '<span class="item-title" id="sign-pdf-label">' + esc(STATE.selectedPdfName || 'Pilih file PDF siap tanda tangan (maks. 5 MB)') + '</span>' +
          '<span class="muted-text">Mendukung file PDF dari Microsoft Word, Google Docs, atau Canva.</span>' +
          '<input id="sign-pdf-input" type="file" accept="application/pdf,.pdf" class="sr-only">' +
        '</label>';
    } else if (mode === 'generate') {
      sourceHtml =
        '<div class="field">' +
          '<label for="sign-body">Isi Surat Resmi (Generator A4 Otomatis)</label>' +
          '<textarea id="sign-body" placeholder="Tulis paragraf isi surat yang akan dicetak bersama kop profil pekerjaan Anda..."></textarea>' +
        '</div>';
    } else {
      var tplOptions = (deTemplates || []).map(function (t) {
        return '<option value="' + esc(t.id) + '" ' + (STATE.signSelectedDeId === t.id ? 'selected' : '') + '>' + esc(t.nama) + ' (' + esc(t.engine) + ')</option>';
      }).join('');
      var selDe = (deTemplates || []).find(function (t) { return t.id === STATE.signSelectedDeId; }) || (deTemplates || [])[0];
      if (selDe) STATE.signSelectedDeId = selDe.id;
      var deFieldsHtml = selDe && selDe.bidang && selDe.bidang.length
        ? selDe.bidang.map(function (f) {
            return '<div class="field"><label for="de-f-' + esc(f.key) + '">' + esc(f.label) + '</label>' +
              (f.tipe === 'textarea'
                ? '<textarea id="de-f-' + esc(f.key) + '" data-de-key="' + esc(f.key) + '"></textarea>'
                : '<input id="de-f-' + esc(f.key) + '" type="' + esc(f.tipe || 'text') + '" data-de-key="' + esc(f.key) + '">') +
            '</div>';
          }).join('')
        : '<p class="muted-text">Belum ada template Google Docs terdaftar. Pindai template {{...}} di menu Profil & Sertifikat.</p>';

      sourceHtml =
        '<div class="sub-card stack-sm">' +
          '<div class="field"><label for="sign-de-select">Pilih Template Google Workspace (Doc Engine)</label>' +
            '<select id="sign-de-select">' + (tplOptions || '<option value="">Belum ada template</option>') + '</select>' +
          '</div>' +
          deFieldsHtml +
        '</div>';
    }

    var crmOptions = '<option value="">Isi manual atau pilih dari Kontak CRM...</option>' +
      (crmList || []).map(function (c) {
        return '<option value="' + esc(c.kontak_id) + '">' + esc(c.nama) + (c.email ? (' (' + esc(c.email) + ')') : '') + '</option>';
      }).join('');

    main.innerHTML =
      '<div class="bento-stack">' +
        '<div class="row-between">' +
          '<div>' +
            '<h1 class="hero-title">Terbitkan Tanda Tangan Elektronik</h1>' +
            '<p class="body-text">Sematkan sertifikat kriptografi X.509 RSA-2048 (PKCS#7 Detached), spesimen QR, dan arsipkan ke folder Drive pribadi Anda.</p>' +
          '</div>' +
          '<button type="button" class="btn btn-sm" data-go="dashboard">Kembali ke Dashboard</button>' +
        '</div>' +

        (!activeP || !activeP.has_cert
          ? '<div class="sub-card row-between" style="background:var(--warn-bg);color:var(--warn-fg)">' +
              '<span>Profil pekerjaan aktif belum memiliki sertifikat X.509 RSA-2048. Buat sertifikat dan PIN sekali sebelum menandatangani PDF.</span>' +
              '<button type="button" class="btn btn-primary btn-sm" data-go="profil">Buat Sertifikat Sekarang</button>' +
            '</div>'
          : '') +

        '<form id="form-terbitkan" class="split-grid" novalidate>' +
          '<div class="card stack-md">' +
            '<div class="field">' +
              '<label for="sign-profil">Profil Pekerjaan & Identitas Penandatangan</label>' +
              '<select id="sign-profil">' +
                (profils || []).map(function (p) {
                  return '<option value="' + esc(p.id_profil) + '" ' + (activeP && p.id_profil === activeP.id_profil ? 'selected' : '') + '>' +
                    esc(p.nama_profil_pekerjaan) + ' - ' + esc(p.nama_penandatangan) + (p.has_cert ? '' : ' [Belum ada .crt]') +
                  '</option>';
                }).join('') +
              '</select>' +
            '</div>' +

            '<div class="seg-tabs" role="tablist" aria-label="Sumber dokumen PDF">' +
              '<button type="button" role="tab" aria-selected="' + (mode === 'upload') + '" class="seg-tab ' + (mode === 'upload' ? 'active' : '') + '" data-smode="upload">Unggah PDF</button>' +
              '<button type="button" role="tab" aria-selected="' + (mode === 'generate') + '" class="seg-tab ' + (mode === 'generate' ? 'active' : '') + '" data-smode="generate">Surat Cepat</button>' +
              '<button type="button" role="tab" aria-selected="' + (mode === 'docengine') + '" class="seg-tab ' + (mode === 'docengine' ? 'active' : '') + '" data-smode="docengine">Doc Engine</button>' +
            '</div>' +
            sourceHtml +

            '<div class="form-grid cols-2">' +
              '<div class="field"><label for="sign-nomor">Nomor Surat</label><input id="sign-nomor" type="text" placeholder="Contoh: B-012/UNIT/XII/2026" required><span class="field-err" id="err-sign-nomor" hidden></span></div>' +
              '<div class="field"><label for="sign-tanggal">Tanggal Terbit</label><input id="sign-tanggal" type="date" value="' + today + '" required></div>' +
            '</div>' +
            '<div class="field"><label for="sign-perihal">Perihal / Judul Dokumen</label><input id="sign-perihal" type="text" placeholder="Contoh: Surat Tugas Pendampingan Lapangan" required><span class="field-err" id="err-sign-perihal" hidden></span></div>' +

            '<div class="sub-card stack-sm">' +
              '<h2 class="item-title">Penerima, Visibilitas & Notifikasi</h2>' +
              '<div class="field"><label for="sign-crm-pick">Ambil dari Buku Kontak CRM (Opsional)</label><select id="sign-crm-pick">' + crmOptions + '</select></div>' +
              '<div class="form-grid cols-2">' +
                '<div class="field"><label for="sign-rec-name">Nama Penerima</label><input id="sign-rec-name" type="text" placeholder="Nama penerima dokumen"></div>' +
                '<div class="field"><label for="sign-vis">Visibilitas Portal Publik</label>' +
                  '<select id="sign-vis"><option value="PUBLIK">PUBLIK (boleh unduh PDF & cek QR)</option><option value="PRIVAT">PRIVAT (kunci unduhan publik)</option></select>' +
                '</div>' +
              '</div>' +
              '<div class="form-grid cols-2">' +
                '<div class="field"><label for="sign-rec-email">Email Penerima</label><input id="sign-rec-email" type="email" placeholder="email@example.com"></div>' +
                '<div class="field"><label for="sign-rec-wa">Nomor WhatsApp Penerima</label><input id="sign-rec-wa" type="tel" placeholder="08xxxxxxxxxx"></div>' +
              '</div>' +
              '<div class="row-wrap">' +
                '<label class="check-row"><input type="checkbox" id="sign-send-email" checked><span>Kirim Email (+ lampirkan PDF)</span></label>' +
                '<label class="check-row"><input type="checkbox" id="sign-send-wa" checked><span>Antrekan WhatsApp</span></label>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="stack-md">' +
            '<div class="card stack-md">' +
              '<h2 class="section-title">Penempatan Spesimen & QR Code</h2>' +
              '<div class="row-wrap">' +
                [
                  ['bottom-right', 'Kanan Bawah'],
                  ['bottom-left', 'Kiri Bawah'],
                  ['top-right', 'Kanan Atas'],
                  ['invisible', 'Invisible PKCS#7']
                ].map(function (pos) {
                  return '<button type="button" class="btn btn-sm ' + (STATE.signPos === pos[0] ? 'btn-primary' : 'btn-soft') + '" data-pos="' + pos[0] + '">' + pos[1] + '</button>';
                }).join('') +
              '</div>' +
              '<div class="form-grid cols-2">' +
                '<div class="field"><label for="sign-page-no">Halaman Target (kosong = terakhir)</label><input id="sign-page-no" type="number" min="1" placeholder="Otomatis halaman terakhir"></div>' +
                '<div class="field" style="justify-content:flex-end"><label class="check-row"><input type="checkbox" id="sign-inc-paraf" checked><span>Sertakan Paraf PNG Profil</span></label></div>' +
              '</div>' +
              '<div class="a4-preview" aria-label="Pratinjau posisi spesimen pada halaman A4">' +
                '<div class="a4-lines"><span style="width:65%"></span><span style="width:45%"></span><span style="width:92%;margin-top:14px"></span><span style="width:88%"></span><span style="width:76%"></span><span style="width:90%"></span></div>' +
                '<div class="specimen-box pos-' + esc(STATE.signPos) + '" id="preview-spec-box">' +
                  '<div class="specimen-qr-mini">QR</div>' +
                  '<div>' +
                    '<div style="color:#5042CC;font-weight:800">DITANDATANGANI ELEKTRONIK</div>' +
                    '<div style="font-weight:800">' + esc((activeP && activeP.nama_penandatangan) || Sesi.me.nama) + '</div>' +
                    '<div>' + esc((activeP && activeP.jabatan) || '-') + '</div>' +
                    '<div>PKCS#7 X.509 | ' + today + '</div>' +
                  '</div>' +
                '</div>' +
              '</div>' +
            '</div>' +

            '<div class="card stack-sm">' +
              '<h2 class="section-title">Otorisasi Kunci Privat Lokal</h2>' +
              '<div class="field">' +
                '<label for="sign-pin">PIN Sertifikat X.509</label>' +
                '<input id="sign-pin" type="password" placeholder="Masukkan PIN kunci privat profil ini" autocomplete="off">' +
                '<span class="field-hint">PIN membuka bundel kunci AES-GCM sesaat di memori peramban. Tidak pernah dikirim ke server.</span>' +
              '</div>' +
              '<div class="row-wrap">' +
                '<button type="button" class="btn" id="btn-save-draft" style="flex:1">Simpan Draf</button>' +
                '<button type="submit" class="btn btn-dark" id="btn-do-sign" style="flex:2">' + Ico.svg('shieldCheck') + '<span>Tandatangani PKCS#7 & Simpan</span></button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</form>' +
      '</div>';

    bindTerbitkanEvents(profils, crmList, deTemplates);
  }

  function bindTerbitkanEvents(profils, crmList, deTemplates) {
    var main = qs('#main-content');
    qsa('[data-go]', main).forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-go')); }; });
    qsa('[data-smode]', main).forEach(function (b) {
      b.onclick = function () {
        STATE.signSourceMode = b.getAttribute('data-smode');
        renderTerbitkanView(profils, crmList, deTemplates);
      };
    });
    qsa('[data-pos]', main).forEach(function (b) {
      b.onclick = function () {
        STATE.signPos = b.getAttribute('data-pos');
        qsa('[data-pos]', main).forEach(function (x) {
          var on = x.getAttribute('data-pos') === STATE.signPos;
          x.classList.toggle('btn-primary', on);
          x.classList.toggle('btn-soft', !on);
        });
        var box = qs('#preview-spec-box');
        if (box) box.className = 'specimen-box pos-' + STATE.signPos;
      };
    });

    var selProfil = qs('#sign-profil');
    if (selProfil) {
      selProfil.onchange = function () {
        STATE.activeProfilId = selProfil.value;
        renderTerbitkanView(profils, crmList, deTemplates);
      };
    }

    var selDe = qs('#sign-de-select');
    if (selDe) {
      selDe.onchange = function () {
        STATE.signSelectedDeId = selDe.value;
        renderTerbitkanView(profils, crmList, deTemplates);
      };
    }

    var crmPick = qs('#sign-crm-pick');
    if (crmPick) {
      crmPick.onchange = function () {
        var found = (crmList || []).find(function (c) { return c.kontak_id === crmPick.value; });
        if (!found) return;
        qs('#sign-rec-name').value = found.nama || '';
        qs('#sign-rec-email').value = found.email || '';
        qs('#sign-rec-wa').value = found.no_wa || '';
      };
    }

    var fileIn = qs('#sign-pdf-input');
    if (fileIn) {
      fileIn.onchange = function (e) {
        var f = e.target.files[0];
        if (!f) return;
        if (f.size > 5 * 1024 * 1024) {
          toast('Ukuran file PDF melebihi batas 5 MB.', 'bad');
          return;
        }
        STATE.selectedPdfName = f.name;
        qs('#sign-pdf-label').textContent = f.name + ' (' + Math.round(f.size / 1024) + ' KB)';
        var rd = new FileReader();
        rd.onload = function () { STATE.selectedPdfBytes = new Uint8Array(rd.result); };
        rd.readAsArrayBuffer(f);
      };
    }

    qs('#btn-save-draft').onclick = function () { submitDocument(true, profils); };
    qs('#form-terbitkan').onsubmit = function (e) {
      e.preventDefault();
      submitDocument(false, profils);
    };
  }

  async function submitDocument(isDraft, profils) {
    var nomor = qs('#sign-nomor').value.trim();
    var perihal = qs('#sign-perihal').value.trim();
    var tanggal = qs('#sign-tanggal').value;
    var errN = qs('#err-sign-nomor');
    var errP = qs('#err-sign-perihal');
    errN.hidden = !!nomor;
    errP.hidden = !!perihal;
    if (!nomor) errN.textContent = 'Nomor surat wajib diisi.';
    if (!perihal) errP.textContent = 'Perihal dokumen wajib diisi.';
    if (!nomor || !perihal) return;

    var profil = (profils || []).find(function (p) { return p.id_profil === qs('#sign-profil').value; }) || getActiveProfil();
    var pin = qs('#sign-pin').value;
    if (!isDraft) {
      if (!profil || !profil.has_cert || !profil.encrypted_key_bundle) {
        toast('Profil ini belum memiliki sertifikat X.509. Buat terlebih dahulu di menu Profil & Sertifikat.', 'warn');
        go('profil');
        return;
      }
      if (!pin) {
        toast('Masukkan PIN sertifikat untuk membubuhkan tanda tangan PKCS#7.', 'warn');
        qs('#sign-pin').focus();
        return;
      }
    }

    var btn = qs('#btn-do-sign');
    btn.disabled = true;
    btn.textContent = isDraft ? 'Menyimpan draf...' : 'Menandatangani PKCS#7...';
    setProgress(true);

    try {
      var kodeTTE = 'TTE-' + new Date().getFullYear() + '-' + String(Date.now()).slice(-4);
      var meta = {
        kodeTTE: kodeTTE,
        nomorSurat: nomor,
        perihal: perihal,
        tanggalTerbit: tanggal,
        penandatangan: profil ? profil.nama_penandatangan : Sesi.me.nama,
        jabatan: profil ? profil.jabatan : '',
        instansi: profil ? profil.instansi : '',
        lokasi: profil ? profil.lokasi_default : 'Indonesia',
        posisiQR: STATE.signPos,
        targetPage: qs('#sign-page-no').value,
        includeParaf: qs('#sign-inc-paraf').checked,
        isiSurat: qs('#sign-body') ? qs('#sign-body').value : ''
      };

      var sourceBytes = STATE.selectedPdfBytes;
      if (STATE.signSourceMode === 'docengine' && STATE.signSelectedDeId) {
        var fields = {};
        qsa('[data-de-key]').forEach(function (inp) { fields[inp.getAttribute('data-de-key')] = inp.value; });
        if (API.isMockMode()) {
          meta.isiSurat = Object.keys(fields).map(function (k) { return k + ': ' + fields[k]; }).join('\n');
          sourceBytes = await CryptoPdf.createQuickLetterPdf(meta);
        } else {
          var deOut = await T('de.renderDraft', {
            template_id: STATE.signSelectedDeId,
            id_profil: profil ? profil.id_profil : '',
            nomor_surat: nomor,
            fields: fields
          });
          sourceBytes = CryptoPdf.base64ToUint8(deOut.pdfBase64);
        }
      } else if (STATE.signSourceMode === 'generate' || !sourceBytes) {
        sourceBytes = await CryptoPdf.createQuickLetterPdf(meta);
      }

      var pdfB64 = '';
      var shaHex = '';
      var serial = profil ? profil.serial_sertifikat : '';

      if (!isDraft) {
        if (profil && profil.paraf_file_id && meta.includeParaf) {
          try {
            var pf = await Q('profil.getParaf', { id_profil: profil.id_profil });
            if (pf && pf.dataUrl) meta.parafDataUrl = pf.dataUrl;
          } catch (err) {
            console.warn('Gagal mengambil gambar paraf profil, lanjut tanpa paraf:', err);
          }
        }
        var signed = await CryptoPdf.signPdfNativePKCS7(
          sourceBytes,
          meta,
          profil.sertifikat_publik_pem,
          profil.encrypted_key_bundle,
          pin
        );
        pdfB64 = signed.pdfBase64;
        shaHex = signed.sha256Hex;
        serial = signed.serialSertifikat;

        var blob = new Blob([signed.signedPdfBytes], { type: 'application/pdf' });
        triggerDownload(blob, 'TTE_' + kodeTTE + '_' + nomor.replace(/[^a-zA-Z0-9\-_]/g, '_') + '.pdf');
      } else {
        pdfB64 = CryptoPdf.uint8ToBase64(sourceBytes);
      }

      var saved = await T('doc.create', {
        kode_tte: kodeTTE,
        id_profil: profil ? profil.id_profil : '',
        nomor_surat: nomor,
        perihal: perihal,
        kategori_pekerjaan: profil ? profil.nama_profil_pekerjaan : 'Umum',
        nama_penandatangan: meta.penandatangan,
        jabatan_penandatangan: meta.jabatan,
        instansi: meta.instansi,
        tanggal_terbit: tanggal,
        nama_penerima: qs('#sign-rec-name').value.trim(),
        email_penerima: qs('#sign-rec-email').value.trim(),
        no_wa_penerima: qs('#sign-rec-wa').value.trim(),
        visibilitas_publik: qs('#sign-vis').value,
        kirim_email: qs('#sign-send-email').checked,
        kirim_wa: qs('#sign-send-wa').checked,
        lampirkan_pdf: true,
        status_tte: isDraft ? 'MENUNGGU' : 'VALID',
        hash_sha256_signed: shaHex,
        serial_sertifikat: serial,
        pdf_base64: pdfB64
      }, { sesudah: [['dash.data', {}], ['doc.list', Object.assign({}, STATE.archiveFilter)]] });

      STATE.selectedPdfBytes = null;
      STATE.selectedPdfName = '';
      toast(isDraft ? ('Draf ' + saved.kode_tte + ' tersimpan.') : ('PDF TTE ' + saved.kode_tte + ' terbit, diunduh, dan diarsipkan.'), 'ok');
      go('arsip');
    } catch (err) {
      toast('Gagal memproses TTE: ' + (err.message || err), 'bad');
    } finally {
      setProgress(false);
      btn.disabled = false;
      btn.innerHTML = Ico.svg('shieldCheck') + '<span>Tandatangani PKCS#7 & Simpan</span>';
    }
  }

  // Arsip terisolasi dan ekspor laporan.
  function renderArsipView(docs) {
    var main = qs('#main-content');
    var profils = (STATE.boot && STATE.boot.profils) || [];
    var f = STATE.archiveFilter;
    docs = docs || [];

    var rowsHtml = docs.length
      ? '<div class="tbl-wrap"><table class="data-tbl"><thead><tr>' +
          '<th>Kode & Tanggal</th><th>Nomor & Perihal</th><th>Profil & Penerima</th><th>Visibilitas</th><th>Status</th><th>Aksi</th>' +
        '</tr></thead><tbody>' +
        docs.map(function (d) {
          return '<tr>' +
            '<td><strong style="color:var(--indigo-text)">' + esc(d.kode_tte) + '</strong><div class="muted-text">' + esc(d.tanggal_terbit) + '</div></td>' +
            '<td><strong>' + esc(d.nomor_surat) + '</strong><div class="body-text">' + esc(d.perihal) + '</div></td>' +
            '<td><span class="pill pill-indigo">' + esc(d.kategori_pekerjaan || '-') + '</span><div class="muted-text" style="margin-top:4px">' + esc(d.nama_penerima || 'Tanpa penerima') + '</div></td>' +
            '<td><span class="pill ' + (d.visibilitas_publik === 'PRIVAT' ? 'pill-neutral' : 'pill-ok') + '">' + esc(d.visibilitas_publik || 'PUBLIK') + '</span></td>' +
            '<td>' + statusPill(d.status_tte) + '</td>' +
            '<td><div class="row-wrap">' +
              (d.status_tte === 'MENUNGGU'
                ? '<button type="button" class="btn btn-primary btn-sm" data-review="' + esc(d.kode_tte) + '">Tinjau & TTE</button>'
                : '<button type="button" class="btn btn-sm" data-dl-pdf="' + esc(d.kode_tte) + '">' + Ico.svg('download') + '<span>PDF</span></button>' +
                  '<button type="button" class="btn btn-soft btn-sm" data-open-qr="' + esc(d.kode_tte) + '">' + Ico.svg('qr') + '<span>QR/Resi</span></button>') +
              (d.status_tte === 'VALID'
                ? '<button type="button" class="btn btn-danger btn-sm" data-revoke="' + esc(d.kode_tte) + '">Cabut</button>'
                : (d.status_tte === 'DICABUT'
                  ? '<button type="button" class="btn btn-sm" data-reactivate="' + esc(d.kode_tte) + '">Aktifkan</button>'
                  : '')) +
            '</div></td>' +
          '</tr>';
        }).join('') +
        '</tbody></table></div>'
      : '<div class="empty-box">' +
          Ico.duotone('empty') +
          '<h2 class="section-title">Tidak ada dokumen pada filter ini</h2>' +
          '<p class="body-text">Ubah kata kunci pencarian, atur ulang filter, atau terbitkan dokumen TTE baru.</p>' +
          '<div class="row-wrap">' +
            '<button type="button" class="btn" id="btn-reset-filter">Atur Ulang Filter</button>' +
            '<button type="button" class="btn btn-primary" data-go="terbitkan">Terbitkan TTE</button>' +
          '</div>' +
        '</div>';

    main.innerHTML =
      '<div class="bento-stack">' +
        '<div class="row-between">' +
          '<div>' +
            '<h1 class="hero-title">Arsip Dokumen Pribadi</h1>' +
            '<p class="body-text">Hanya menampilkan dokumen milik akun <strong>' + esc(Sesi.me.nama) + '</strong> dari folder Google Drive terpisah.</p>' +
          '</div>' +
          '<div class="row-wrap">' +
            '<button type="button" class="btn btn-sm" id="btn-export-csv">' + Ico.svg('download') + '<span>Ekspor CSV</span></button>' +
            '<button type="button" class="btn btn-soft btn-sm" id="btn-export-pdf">' + Ico.svg('printer') + '<span>Rekap PDF</span></button>' +
            '<button type="button" class="btn btn-dark btn-sm" data-go="terbitkan">' + Ico.svg('plus') + '<span>Terbitkan TTE</span></button>' +
          '</div>' +
        '</div>' +

        '<form id="form-arsip-filter" class="card filter-bar">' +
          '<div class="field"><label for="flt-q">Pencarian</label><input id="flt-q" type="search" value="' + esc(f.q) + '" placeholder="Kode, nomor, perihal, penerima"></div>' +
          '<div class="field"><label for="flt-profil">Profil</label><select id="flt-profil"><option value="ALL">Semua Profil</option>' +
            profils.map(function (p) { return '<option value="' + esc(p.id_profil) + '" ' + (f.id_profil === p.id_profil ? 'selected' : '') + '>' + esc(p.nama_profil_pekerjaan) + '</option>'; }).join('') +
          '</select></div>' +
          '<div class="field"><label for="flt-status">Status</label><select id="flt-status">' +
            ['ALL:Semua', 'VALID:VALID', 'MENUNGGU:MENUNGGU', 'DICABUT:DICABUT'].map(function (s) {
              var p = s.split(':');
              return '<option value="' + p[0] + '" ' + (f.status === p[0] ? 'selected' : '') + '>' + p[1] + '</option>';
            }).join('') +
          '</select></div>' +
          '<div class="field"><label for="flt-dari">Dari Tanggal</label><input id="flt-dari" type="date" value="' + esc(f.dari) + '"></div>' +
          '<div class="field"><label for="flt-sampai">Sampai</label><input id="flt-sampai" type="date" value="' + esc(f.sampai) + '"></div>' +
          '<div class="row-wrap">' +
            '<button type="submit" class="btn btn-primary btn-sm">Terapkan</button>' +
            '<button type="button" class="btn btn-sm" id="btn-refresh-arsip" aria-label="Segarkan data dari server">' + Ico.svg('refresh') + '</button>' +
          '</div>' +
        '</form>' +

        '<section class="card">' + rowsHtml + '</section>' +
      '</div>';

    qsa('[data-go]', main).forEach(function (b) { b.onclick = function () { go(b.getAttribute('data-go')); }; });
    qs('#form-arsip-filter').onsubmit = function (e) {
      e.preventDefault();
      STATE.archiveFilter = {
        q: qs('#flt-q').value.trim(),
        id_profil: qs('#flt-profil').value,
        status: qs('#flt-status').value,
        dari: qs('#flt-dari').value,
        sampai: qs('#flt-sampai').value
      };
      go('arsip');
    };
    qs('#btn-refresh-arsip').onclick = function () { go('arsip', { force: true }); };
    if (qs('#btn-reset-filter')) {
      qs('#btn-reset-filter').onclick = function () {
        STATE.archiveFilter = { q: '', status: 'ALL', id_profil: 'ALL', dari: '', sampai: '' };
        go('arsip');
      };
    }

    qs('#btn-export-csv').onclick = function () { exportCsvDocs(docs); };
    qs('#btn-export-pdf').onclick = function () {
      var summary = (f.status !== 'ALL' ? f.status : 'Semua Status') + (f.dari ? (' ' + f.dari + ' s.d. ' + (f.sampai || 'kini')) : '');
      exportRecapPdf(docs, summary);
    };

    qsa('[data-dl-pdf]', main).forEach(function (b) { b.onclick = function () { downloadOriginalPdf(b.getAttribute('data-dl-pdf')); }; });
    qsa('[data-open-qr]', main).forEach(function (b) {
      b.onclick = function () {
        var doc = docs.find(function (x) { return x.kode_tte === b.getAttribute('data-open-qr'); });
        if (doc) openQrAndResiModal(doc, b);
      };
    });
    qsa('[data-revoke]', main).forEach(function (b) {
      b.onclick = function () {
        var doc = docs.find(function (x) { return x.kode_tte === b.getAttribute('data-revoke'); });
        if (doc) openRevokeModal(doc, b);
      };
    });
    qsa('[data-reactivate]', main).forEach(function (b) {
      b.onclick = async function () {
        await T('doc.reactivate', { kode_tte: b.getAttribute('data-reactivate') }, { sesudah: [['doc.list', Object.assign({}, STATE.archiveFilter)], ['dash.data', {}]] });
        toast('Dokumen diaktifkan kembali menjadi VALID.', 'ok');
        go('arsip');
      };
    });
    qsa('[data-review]', main).forEach(function (b) {
      b.onclick = function () {
        STATE.reviewDoc = docs.find(function (x) { return x.kode_tte === b.getAttribute('data-review'); });
        go('review');
      };
    });
  }

  function exportCsvDocs(docs) {
    if (!docs.length) { toast('Tidak ada data untuk diekspor.', 'warn'); return; }
    var head = ['Kode_TTE', 'Tanggal', 'Nomor_Surat', 'Perihal', 'Profil', 'Penandatangan', 'Penerima', 'Visibilitas', 'Status', 'Hash_SHA256'];
    var lines = [head.join(',')].concat(docs.map(function (d) {
      return [d.kode_tte, d.tanggal_terbit, d.nomor_surat, d.perihal, d.kategori_pekerjaan, d.nama_penandatangan, d.nama_penerima, d.visibilitas_publik, d.status_tte, d.hash_sha256_signed]
        .map(function (v) { return '"' + String(v || '').replace(/"/g, '""') + '"'; }).join(',');
    }));
    // UTF-8 BOM agar Microsoft Excel langsung membaca kolom dan karakter dengan rapi.
    var blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, 'Rekap_Autentika_TTE_' + new Date().toISOString().slice(0, 10) + '.csv');
    toast('File CSV siap dibuka di Excel.', 'ok');
  }

  async function exportRecapPdf(docs, summary) {
    if (!docs.length) { toast('Tidak ada dokumen untuk direkap ke PDF.', 'warn'); return; }
    try {
      var bytes = await CryptoPdf.generateRecapPdf(Sesi.me.nama, summary, docs);
      triggerDownload(new Blob([bytes], { type: 'application/pdf' }), 'Laporan_Rekap_TTE_' + new Date().toISOString().slice(0, 10) + '.pdf');
      toast('Laporan Rekap PDF berhasil diunduh.', 'ok');
    } catch (err) {
      toast('Gagal membuat rekap PDF: ' + err.message, 'bad');
    }
  }

  async function downloadOriginalPdf(kodeTTE) {
    setProgress(true);
    try {
      var res = await T('doc.getPdf', { kode_tte: kodeTTE });
      var bytes = CryptoPdf.base64ToUint8(res.pdfBase64);
      triggerDownload(new Blob([bytes], { type: 'application/pdf' }), res.fileName || ('TTE_' + kodeTTE + '.pdf'));
      toast('PDF asli ' + kodeTTE + ' diunduh dari arsip.', 'ok');
    } catch (err) {
      toast(err.message || 'Gagal mengunduh PDF.', 'bad');
    } finally {
      setProgress(false);
    }
  }

  async function downloadPublicCrtByCode(kodeTTE) {
    try {
      var res = await T('profil.getPublicCert', { kode_tte: kodeTTE });
      downloadPemCert(res.certPem, 'Sertifikat_' + (res.serial || kodeTTE) + '.crt');
    } catch (err) {
      toast(err.message || 'Sertifikat .crt tidak tersedia.', 'warn');
    }
  }

  function downloadPemCert(pem, fileName) {
    triggerDownload(new Blob([pem], { type: 'application/x-x509-ca-cert' }), fileName);
    toast('Sertifikat publik .crt diunduh. Impor ke Trusted Certificates Adobe/Foxit.', 'ok');
  }

  // Modal kartu QR dan resi thermal 58/80mm.
  function openQrAndResiModal(doc, triggerEl) {
    var verifyUrl = CryptoPdf.buildVerificationUrl(doc.kode_tte);
    var qrSrc = CryptoPdf.makeQrCanvasDataUrl(verifyUrl, 190);
    var resiList = (STATE.boot && STATE.boot.resiTemplates) || [];
    var tpl = resiList[0] || { lebar_mm: 58, isi: '[C][B]{{INSTANSI}}\n[C]BUKTI VERIFIKASI TTE\n[=]\n[LR]Kode||{{KODE_TTE}}\n[LR]Status||{{STATUS}}\n[C][QR]{{URL_VERIFIKASI}}\n[FEED]\n[CUT]' };
    var widthMm = tpl.lebar_mm || 58;

    var waText = 'Halo ' + (doc.nama_penerima || 'Bapak/Ibu') + ',\nDokumen "' + doc.perihal + '" (' + doc.nomor_surat + ') telah ditandatangani secara elektronik.\nKode TTE: ' + doc.kode_tte + '\nCek keaslian: ' + verifyUrl;
    var waHref = buildWaLink(doc.no_wa_penerima, waText);

    var html =
      '<div class="stack-md">' +
        '<div class="seg-tabs no-print">' +
          '<button type="button" class="seg-tab active" data-qrm="card">Kartu QR & Tautan</button>' +
          '<button type="button" class="seg-tab" data-qrm="resi">Cetak Resi 58 / 80 mm</button>' +
        '</div>' +

        '<div id="qrm-pane-card" class="stack-sm">' +
          '<div class="sub-card stack-sm" style="align-items:center;text-align:center">' +
            '<div class="micro-label">' + esc(doc.instansi || 'Autentika TTE') + '</div>' +
            '<img src="' + qrSrc + '" width="190" height="190" alt="QR verifikasi ' + esc(doc.kode_tte) + '" style="border-radius:12px;border:1px solid var(--border)">' +
            '<div class="item-title">' + esc(doc.kode_tte) + ' ' + statusPill(doc.status_tte) + '</div>' +
            '<p class="body-text">' + esc(doc.perihal) + '</p>' +
            '<div class="mono muted-text" style="font-size:11.5px">' + esc(verifyUrl) + '</div>' +
          '</div>' +
          '<div class="row-wrap">' +
            '<button type="button" class="btn btn-sm" id="qrm-copy-url">' + Ico.svg('copy') + '<span>Salin Tautan</span></button>' +
            '<button type="button" class="btn btn-soft btn-sm" id="qrm-dl-png">' + Ico.svg('download') + '<span>Simpan QR PNG</span></button>' +
            '<a class="btn btn-sm" href="' + esc(waHref) + '" target="_blank" rel="noopener">' + Ico.svg('phone') + '<span>Kirim wa.me</span></a>' +
            '<button type="button" class="btn btn-primary btn-sm" id="qrm-resend">' + Ico.svg('send') + '<span>Antrekan Ulang Notif</span></button>' +
          '</div>' +
        '</div>' +

        '<div id="qrm-pane-resi" class="stack-sm" hidden>' +
          '<div class="row-between no-print">' +
            '<span class="muted-text">Pratinjau skala 1:1 kertas thermal</span>' +
            '<div class="row-wrap">' +
              '<button type="button" class="btn btn-sm ' + (widthMm === 58 ? 'btn-primary' : '') + '" data-resi-w="58">58 mm</button>' +
              '<button type="button" class="btn btn-sm ' + (widthMm === 80 ? 'btn-primary' : '') + '" data-resi-w="80">80 mm</button>' +
            '</div>' +
          '</div>' +
          '<div id="qrm-resi-box">' + ResiPrinter.renderHtmlPreview(tpl.isi, doc, widthMm) + '</div>' +
          '<div class="row-wrap no-print">' +
            '<button type="button" class="btn btn-primary btn-sm" id="resi-print-browser">' + Ico.svg('printer') + '<span>Cetak Browser</span></button>' +
            '<button type="button" class="btn btn-soft btn-sm" id="resi-print-bt">Web Bluetooth</button>' +
            '<a class="btn btn-sm" id="resi-rawbt" href="' + esc(ResiPrinter.buildRawBtLink(tpl.isi, doc, widthMm)) + '">RawBT Android</a>' +
            '<button type="button" class="btn btn-sm" id="resi-dl-png">Unduh PNG</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    openModal('Kartu QR & Resi Verifikasi: ' + doc.kode_tte, html, triggerEl);

    qsa('[data-qrm]').forEach(function (b) {
      b.onclick = function () {
        var target = b.getAttribute('data-qrm');
        qsa('[data-qrm]').forEach(function (x) { x.classList.toggle('active', x === b); });
        qs('#qrm-pane-card').hidden = target !== 'card';
        qs('#qrm-pane-resi').hidden = target !== 'resi';
      };
    });

    qs('#qrm-copy-url').onclick = function () {
      if (navigator.clipboard) navigator.clipboard.writeText(verifyUrl).then(function () { toast('Tautan verifikasi disalin.', 'ok'); });
    };
    qs('#qrm-dl-png').onclick = function () {
      triggerDownload(new Blob([CryptoPdf.base64ToUint8(qrSrc)], { type: 'image/png' }), 'QR_' + doc.kode_tte + '.png');
    };
    qs('#qrm-resend').onclick = async function () {
      await T('notif.resend', { kode_tte: doc.kode_tte, kirim_email: true, kirim_wa: true, lampirkan_pdf: true });
      toast('Notifikasi Email/WA dimasukkan ke antrean.', 'ok');
    };

    qsa('[data-resi-w]').forEach(function (b) {
      b.onclick = function () {
        widthMm = Number(b.getAttribute('data-resi-w'));
        qsa('[data-resi-w]').forEach(function (x) { x.classList.toggle('btn-primary', x === b); });
        qs('#qrm-resi-box').innerHTML = ResiPrinter.renderHtmlPreview(tpl.isi, doc, widthMm);
        qs('#resi-rawbt').href = ResiPrinter.buildRawBtLink(tpl.isi, doc, widthMm);
      };
    });
    qs('#resi-print-browser').onclick = function () { global.print(); };
    qs('#resi-print-bt').onclick = async function () {
      try {
        await ResiPrinter.printWebBluetooth(tpl.isi, doc, widthMm);
        toast('Resi dikirim ke printer Bluetooth.', 'ok');
      } catch (err) {
        toast(err.message, 'warn');
      }
    };
    qs('#resi-dl-png').onclick = async function () {
      var pngUrl = await ResiPrinter.exportResiPng(tpl.isi, doc, widthMm);
      triggerDownload(new Blob([CryptoPdf.base64ToUint8(pngUrl)], { type: 'image/png' }), 'Resi_' + doc.kode_tte + '.png');
    };
  }

  function openRevokeModal(doc, triggerEl) {
    var html =
      '<form id="form-revoke" class="stack-md" novalidate>' +
        '<p class="body-text">Mencabut TTE akan langsung menandai dokumen <strong>' + esc(doc.kode_tte) + '</strong> sebagai <strong>DICABUT</strong> di Portal Verifikasi Publik.</p>' +
        '<div class="field">' +
          '<label for="rev-reason">Alasan Pencabutan</label>' +
          '<textarea id="rev-reason" placeholder="Contoh: Revisi isi lampiran surat" required></textarea>' +
          '<span class="field-err" id="err-rev-reason" hidden></span>' +
        '</div>' +
        '<label class="check-row"><input type="checkbox" id="rev-notif" checked><span>Kirim pemberitahuan pencabutan via Email & WhatsApp ke penerima</span></label>' +
        '<div class="row-wrap" style="justify-content:flex-end">' +
          '<button type="button" class="btn" id="rev-cancel">Batal</button>' +
          '<button type="submit" class="btn btn-danger-solid">Konfirmasi Cabut TTE</button>' +
        '</div>' +
      '</form>';

    openModal('Cabut Status TTE: ' + doc.kode_tte, html, triggerEl);
    qs('#rev-cancel').onclick = closeModal;
    qs('#form-revoke').onsubmit = async function (e) {
      e.preventDefault();
      var reason = qs('#rev-reason').value.trim();
      var err = qs('#err-rev-reason');
      if (!reason) {
        err.hidden = false;
        err.textContent = 'Alasan pencabutan wajib diisi.';
        return;
      }
      await T('doc.revoke', {
        kode_tte: doc.kode_tte,
        alasan: reason,
        kirim_notif: qs('#rev-notif').checked
      }, { sesudah: [['doc.list', Object.assign({}, STATE.archiveFilter)], ['dash.data', {}]] });
      closeModal();
      toast('Status TTE ' + doc.kode_tte + ' telah dicabut.', 'ok');
      go('arsip');
    };
  }

  // Profil pekerjaan, sertifikat X.509, dan Doc Engine.
  function renderProfilView(profils, deTemplates) {
    var main = qs('#main-content');
    if (STATE.boot) STATE.boot.profils = profils;
    profils = profils || [];
    var current = profils.find(function (p) { return p.id_profil === STATE.selectedProfilEditId; }) || profils[0] || null;
    if (current) STATE.selectedProfilEditId = current.id_profil;

    var listHtml = profils.map(function (p) {
      var active = current && p.id_profil === current.id_profil;
      return '<button type="button" class="sub-card card-interactive stack-sm" style="text-align:left;border:' + (active ? '2px solid var(--indigo)' : '1px solid var(--border)') + '" data-sel-prof="' + esc(p.id_profil) + '">' +
        '<div class="row-between">' +
          '<strong class="item-title">' + esc(p.nama_profil_pekerjaan) + '</strong>' +
          (p.is_default ? '<span class="pill pill-ok">Default</span>' : '') +
        '</div>' +
        '<span class="muted-text">' + esc(p.nama_penandatangan) + ' | ' + esc(p.instansi) + '</span>' +
        '<span class="micro-label">' + (p.has_cert ? ('Serial: ' + esc(p.serial_sertifikat)) : 'Sertifikat X.509 belum dibuat') + '</span>' +
      '</button>';
    }).join('');

    var deListHtml = (deTemplates || []).length
      ? (deTemplates || []).map(function (t) {
          return '<div class="sub-card row-between">' +
            '<div><div class="item-title">' + esc(t.nama) + ' <span class="pill pill-indigo">' + esc(t.engine) + '</span></div>' +
            '<div class="muted-text">Kode: ' + esc(t.kode) + ' | Bidang terdeteksi: ' + (t.bidang ? t.bidang.length : 0) + '</div></div>' +
            '<button type="button" class="btn btn-danger btn-sm" data-del-de="' + esc(t.id) + '">Hapus</button>' +
          '</div>';
        }).join('')
      : '<p class="muted-text">Belum ada template Google Docs/Sheets/Slides. Tempel URL file template Anda di bawah untuk memindai placeholder {{...}}.</p>';

    main.innerHTML =
      '<div class="bento-stack">' +
        '<div class="row-between">' +
          '<div><h1 class="hero-title">Profil Pekerjaan, Sertifikat X.509 & Doc Engine</h1><p class="body-text">Kelola identitas pekerjaan terpisah dan kunci kriptografi RSA-2048 pribadi milik akun Anda.</p></div>' +
          '<button type="button" class="btn btn-primary btn-sm" id="btn-new-profil">' + Ico.svg('plus') + '<span>Tambah Profil Pekerjaan</span></button>' +
        '</div>' +

        '<div class="split-grid">' +
          '<div class="stack-md">' +
            '<section class="card stack-sm">' +
              '<h2 class="section-title">Daftar Profil Pekerjaan Anda</h2>' +
              listHtml +
            '</section>' +
            '<section class="card stack-sm">' +
              '<h2 class="section-title">Template Google Workspace (Doc Engine)</h2>' +
              deListHtml +
              '<form id="form-de-scan" class="stack-sm" style="margin-top:8px">' +
                '<div class="form-grid cols-2">' +
                  '<div class="field"><label for="de-nama">Nama Template</label><input id="de-nama" type="text" placeholder="Mis. Surat Keterangan Kerja" required></div>' +
                  '<div class="field"><label for="de-kode">Kode Ringkas</label><input id="de-kode" type="text" placeholder="SK-KERJA"></div>' +
                '</div>' +
                '<div class="field"><label for="de-url">ID atau Tautan Google Docs / Sheets / Slides</label><input id="de-url" type="text" placeholder="https://docs.google.com/document/d/..." required></div>' +
                '<button type="submit" class="btn btn-soft btn-sm">' + Ico.svg('search') + '<span>Pindai Placeholder {{...}}</span></button>' +
              '</form>' +
            '</section>' +
          '</div>' +

          '<div class="stack-md">' +
            '<form id="form-profil-edit" class="card stack-sm">' +
              '<div class="row-between"><h2 class="section-title">' + (current ? 'Edit Profil Pekerjaan' : 'Profil Pekerjaan Baru') + '</h2>' +
                (current && profils.length > 1 ? '<button type="button" class="btn btn-danger btn-sm" id="btn-del-profil">Hapus</button>' : '') +
              '</div>' +
              '<div class="field"><label for="pr-label">Label Pekerjaan</label><input id="pr-label" type="text" value="' + esc(current ? current.nama_profil_pekerjaan : '') + '" placeholder="Mis. Kantor Utama / Praktik Mandiri" required></div>' +
              '<div class="form-grid cols-2">' +
                '<div class="field"><label for="pr-cn">Nama Lengkap Penandatangan (X.509 CN)</label><input id="pr-cn" type="text" value="' + esc(current ? current.nama_penandatangan : Sesi.me.nama) + '" required></div>' +
                '<div class="field"><label for="pr-ou">Jabatan / Profesi (OU)</label><input id="pr-ou" type="text" value="' + esc(current ? current.jabatan : '') + '" required></div>' +
              '</div>' +
              '<div class="form-grid cols-2">' +
                '<div class="field"><label for="pr-org">Instansi / Organisasi (O)</label><input id="pr-org" type="text" value="' + esc(current ? current.instansi : '') + '" required></div>' +
                '<div class="field"><label for="pr-loc">Lokasi Default</label><input id="pr-loc" type="text" value="' + esc(current ? current.lokasi_default : 'Indonesia') + '"></div>' +
              '</div>' +
              '<div class="sub-card row-between">' +
                '<div><div class="item-title">Gambar Paraf / TTD PNG Transparan (Opsional)</div><div class="muted-text" id="pr-paraf-status">' + (current && current.paraf_file_id ? 'Paraf PNG tersimpan pada profil ini.' : 'Belum ada gambar paraf.') + '</div></div>' +
                '<div class="row-wrap">' +
                  '<label for="pr-paraf-in" class="btn btn-soft btn-sm">Unggah PNG<input id="pr-paraf-in" type="file" accept="image/png" class="sr-only"></label>' +
                  (current && current.paraf_file_id ? '<button type="button" class="btn btn-danger btn-sm" id="pr-paraf-del">Hapus</button>' : '') +
                '</div>' +
              '</div>' +
              '<label class="check-row"><input type="checkbox" id="pr-default" ' + (current && current.is_default ? 'checked' : '') + '><span>Jadikan profil pekerjaan default</span></label>' +
              '<button type="submit" class="btn btn-dark btn-full">Simpan Perubahan Profil</button>' +
            '</form>' +

            (current
              ? '<section class="card stack-sm">' +
                  '<div class="row-between"><h2 class="section-title">Brankas Sertifikat X.509 RSA-2048</h2>' +
                    (current.has_cert ? '<span class="pill pill-ok">Aktif (Terenkripsi AES-GCM)</span>' : '<span class="pill pill-warn">Belum Dibuat</span>') +
                  '</div>' +
                  '<div class="form-grid cols-2">' +
                    '<div class="sub-card"><div class="micro-label">Serial Sertifikat</div><div class="item-title mono">' + esc(current.serial_sertifikat || '-') + '</div></div>' +
                    '<div class="sub-card"><div class="micro-label">Berlaku Hingga</div><div class="item-title">' + esc(current.valid_until || '-') + '</div></div>' +
                  '</div>' +
                  '<div class="row-wrap">' +
                    '<button type="button" class="btn btn-primary btn-sm" id="btn-gen-cert">' + Ico.svg('key') + '<span>' + (current.has_cert ? 'Rotasi Sertifikat (PIN Baru)' : 'Buat Sertifikat X.509') + '</span></button>' +
                    (current.has_cert ? '<button type="button" class="btn btn-soft btn-sm" id="btn-dl-my-crt">' + Ico.svg('download') + '<span>Unduh .crt Publik</span></button>' : '') +
                    (current.has_cert ? '<button type="button" class="btn btn-sm" id="btn-backup-vault">Cadangkan Bundel Terenkripsi</button>' : '') +
                  '</div>' +
                '</section>'
              : '') +
          '</div>' +
        '</div>' +
      '</div>';

    bindProfilEvents(profils, current, deTemplates);
  }

  function bindProfilEvents(profils, current, deTemplates) {
    var main = qs('#main-content');
    qsa('[data-sel-prof]', main).forEach(function (b) {
      b.onclick = function () {
        STATE.selectedProfilEditId = b.getAttribute('data-sel-prof');
        STATE.parafUploadB64 = '';
        STATE.parafRemoved = false;
        renderProfilView(profils, deTemplates);
      };
    });
    qs('#btn-new-profil').onclick = function () {
      STATE.selectedProfilEditId = '__NEW__';
      STATE.parafUploadB64 = '';
      STATE.parafRemoved = false;
      renderProfilView(profils, deTemplates);
    };

    var parafIn = qs('#pr-paraf-in');
    if (parafIn) {
      parafIn.onchange = function (e) {
        var f = e.target.files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          STATE.parafUploadB64 = rd.result;
          STATE.parafRemoved = false;
          qs('#pr-paraf-status').textContent = 'Siap disimpan: ' + f.name;
        };
        rd.readAsDataURL(f);
      };
    }
    if (qs('#pr-paraf-del')) {
      qs('#pr-paraf-del').onclick = function () {
        STATE.parafRemoved = true;
        STATE.parafUploadB64 = '';
        qs('#pr-paraf-status').textContent = 'Paraf akan dihapus saat profil disimpan.';
      };
    }

    qs('#form-profil-edit').onsubmit = async function (e) {
      e.preventDefault();
      try {
        var out = await T('profil.save', {
          id_profil: current ? current.id_profil : '',
          nama_profil_pekerjaan: qs('#pr-label').value.trim(),
          nama_penandatangan: qs('#pr-cn').value.trim(),
          jabatan: qs('#pr-ou').value.trim(),
          instansi: qs('#pr-org').value.trim(),
          lokasi_default: qs('#pr-loc').value.trim(),
          is_default: qs('#pr-default').checked,
          paraf_file_id: current ? current.paraf_file_id : '',
          paraf_base64: STATE.parafUploadB64,
          hapus_paraf: STATE.parafRemoved
        }, { sesudah: [['profil.list', {}], ['auth.boot', {}]] });
        STATE.selectedProfilEditId = out.id_profil;
        STATE.parafUploadB64 = '';
        STATE.parafRemoved = false;
        toast('Profil pekerjaan berhasil disimpan.', 'ok');
        go('profil', { force: true });
      } catch (err) {
        toast(err.message, 'bad');
      }
    };

    if (qs('#btn-del-profil') && current) {
      qs('#btn-del-profil').onclick = async function () {
        try {
          await T('profil.delete', { id_profil: current.id_profil }, { sesudah: [['profil.list', {}]] });
          STATE.selectedProfilEditId = '';
          toast('Profil dihapus.', 'ok');
          go('profil', { force: true });
        } catch (err) {
          toast(err.message, 'bad');
        }
      };
    }

    if (qs('#btn-gen-cert') && current) {
      qs('#btn-gen-cert').onclick = function () { openCertGenModal(current, this); };
    }
    if (qs('#btn-dl-my-crt') && current) {
      qs('#btn-dl-my-crt').onclick = function () {
        downloadPemCert(current.sertifikat_publik_pem, 'Sertifikat_' + current.serial_sertifikat + '.crt');
      };
    }
    if (qs('#btn-backup-vault') && current) {
      qs('#btn-backup-vault').onclick = function () {
        var jsonStr = JSON.stringify({
          profil: current.nama_profil_pekerjaan,
          serial: current.serial_sertifikat,
          certPem: current.sertifikat_publik_pem,
          encryptedKeyBundle: current.encrypted_key_bundle
        }, null, 2);
        triggerDownload(new Blob([jsonStr], { type: 'application/json' }), 'Vault_X509_' + current.serial_sertifikat + '.json');
        toast('Bundel kunci terenkripsi diunduh.', 'ok');
      };
    }

    qs('#form-de-scan').onsubmit = async function (e) {
      e.preventDefault();
      try {
        await T('de.scan', {
          nama: qs('#de-nama').value.trim(),
          kode: qs('#de-kode').value.trim(),
          url: qs('#de-url').value.trim()
        }, { sesudah: [['de.list', {}]] });
        toast('Template Google Workspace berhasil dipindai.', 'ok');
        go('profil', { force: true });
      } catch (err) {
        toast(err.message, 'bad');
      }
    };

    qsa('[data-del-de]', main).forEach(function (b) {
      b.onclick = async function () {
        await T('de.delete', { id: b.getAttribute('data-del-de') }, { sesudah: [['de.list', {}]] });
        toast('Template dihapus.', 'ok');
        go('profil', { force: true });
      };
    });
  }

  function openCertGenModal(profil, triggerEl) {
    var html =
      '<form id="form-gen-cert" class="stack-md" novalidate>' +
        '<p class="body-text">Sistem akan membangkitkan pasangan kunci <strong>RSA-2048 & sertifikat X.509</strong> untuk <strong>' + esc(profil.nama_penandatangan) + '</strong> langsung di peramban Anda. Kunci privat dienkripsi dengan PIN ini (PBKDF2 + AES-GCM) agar konsisten dipakai di HP maupun laptop.</p>' +
        '<div class="field"><label for="cert-pin-1">PIN Sertifikat (minimal 6 karakter)</label><input id="cert-pin-1" type="password" required></div>' +
        '<div class="field"><label for="cert-pin-2">Ulangi PIN Sertifikat</label><input id="cert-pin-2" type="password" required><span class="field-err" id="err-cert-pin" hidden></span></div>' +
        '<div class="row-wrap" style="justify-content:flex-end">' +
          '<button type="button" class="btn" id="cert-cancel">Batal</button>' +
          '<button type="submit" class="btn btn-primary" id="cert-submit">Bangkitkan Sertifikat RSA-2048</button>' +
        '</div>' +
      '</form>';

    openModal('Buat Sertifikat X.509: ' + profil.nama_profil_pekerjaan, html, triggerEl);
    qs('#cert-cancel').onclick = closeModal;
    qs('#form-gen-cert').onsubmit = async function (e) {
      e.preventDefault();
      var p1 = qs('#cert-pin-1').value;
      var p2 = qs('#cert-pin-2').value;
      var err = qs('#err-cert-pin');
      if (p1.length < 6 || p1 !== p2) {
        err.hidden = false;
        err.textContent = p1.length < 6 ? 'PIN minimal 6 karakter.' : 'Konfirmasi PIN tidak cocok.';
        return;
      }
      var btn = qs('#cert-submit');
      btn.disabled = true;
      btn.textContent = 'Membangkitkan RSA-2048...';
      try {
        var certBundle = await CryptoPdf.generateProfileCertificate(profil, p1);
        await T('profil.saveCert', Object.assign({ id_profil: profil.id_profil }, certBundle), { sesudah: [['profil.list', {}], ['auth.boot', {}]] });
        closeModal();
        toast('Sertifikat X.509 RSA-2048 aktif (Serial: ' + certBundle.serial_sertifikat + ').', 'ok');
        go('profil', { force: true });
      } catch (ex) {
        toast(ex.message, 'bad');
        btn.disabled = false;
        btn.textContent = 'Bangkitkan Sertifikat RSA-2048';
      }
    };
  }

  // Operasional: notifikasi, kontak CRM, pengingat, log audit, dan migrasi.
  function renderOperasionalView(notifs, logs, crmList, reminders) {
    var main = qs('#main-content');
    var sub = STATE.subTab.operasional || 'notif';
    var setg = (STATE.boot && STATE.boot.settings) || {};
    var mat = setg.matriks || { TTE_TERBIT: { wa: true, email: true, attachPdf: true }, TTE_DICABUT: { wa: true, email: true, attachPdf: false } };
    var sec = (STATE.boot && STATE.boot.rahasiaStatus) || {};
    var resiTpl = ((STATE.boot && STATE.boot.resiTemplates) || [])[0] || { nama: 'Resi Bukti TTE', lebar_mm: 58, isi: '' };

    var contentHtml = '';
    if (sub === 'notif') {
      var qRows = (notifs || []).length
        ? '<div class="tbl-wrap"><table class="data-tbl"><thead><tr><th>Waktu</th><th>Kanal</th><th>Tujuan</th><th>Dokumen</th><th>Status</th><th>Respon</th><th>Aksi</th></tr></thead><tbody>' +
          notifs.map(function (n) {
            return '<tr>' +
              '<td class="muted-text">' + esc(n.dibuat_pada) + '</td>' +
              '<td><span class="pill ' + (n.kanal === 'WA' ? 'pill-ok' : 'pill-indigo') + '">' + esc(n.kanal) + '</span></td>' +
              '<td><strong>' + esc(n.nama_penerima) + '</strong><div class="muted-text">' + esc(n.tujuan) + '</div></td>' +
              '<td>' + esc(n.ref_id) + '<div class="muted-text">' + esc(n.event) + '</div></td>' +
              '<td>' + statusPill(n.status) + '</td>' +
              '<td class="muted-text">' + esc(n.respon || '-') + '</td>' +
              '<td><div class="row-wrap">' +
                '<button type="button" class="btn btn-sm" data-retry-notif="' + esc(n.antrian_id) + '">Ulang</button>' +
                (n.kanal === 'WA' ? '<a class="btn btn-soft btn-sm" href="' + esc(buildWaLink(n.tujuan, n.pesan || ('Dokumen ' + n.ref_id))) + '" target="_blank" rel="noopener">wa.me</a>' : '') +
              '</div></td>' +
            '</tr>';
          }).join('') +
          '</tbody></table></div>'
        : '<div class="empty-box"><p class="muted-text">Antrean notifikasi bersih. Pesan Email dan WhatsApp dari terbitan TTE akan tampil di sini.</p></div>';

      contentHtml =
        '<div class="form-grid cols-2">' +
          '<form id="form-notif-cfg" class="card stack-sm">' +
            '<h2 class="section-title">Saklar Notifikasi & Matriks Kejadian</h2>' +
            '<label class="check-row"><input type="checkbox" id="cfg-wa-on" ' + (setg.NOTIF_WA_AKTIF === 'YA' ? 'checked' : '') + '><span>Aktifkan kanal WhatsApp</span></label>' +
            '<label class="check-row"><input type="checkbox" id="cfg-em-on" ' + (setg.NOTIF_EMAIL_AKTIF === 'YA' ? 'checked' : '') + '><span>Aktifkan kanal Email (MailApp)</span></label>' +
            '<div class="sub-card stack-sm">' +
              '<div class="micro-label">Saat TTE Terbit</div>' +
              '<div class="row-wrap">' +
                '<label class="check-row"><input type="checkbox" id="m-terbit-wa" ' + (mat.TTE_TERBIT && mat.TTE_TERBIT.wa ? 'checked' : '') + '><span>WA</span></label>' +
                '<label class="check-row"><input type="checkbox" id="m-terbit-em" ' + (mat.TTE_TERBIT && mat.TTE_TERBIT.email ? 'checked' : '') + '><span>Email</span></label>' +
                '<label class="check-row"><input type="checkbox" id="m-terbit-pdf" ' + (mat.TTE_TERBIT && mat.TTE_TERBIT.attachPdf ? 'checked' : '') + '><span>Lampirkan PDF</span></label>' +
              '</div>' +
            '</div>' +
            '<div class="sub-card stack-sm">' +
              '<div class="micro-label">Saat TTE Dicabut</div>' +
              '<div class="row-wrap">' +
                '<label class="check-row"><input type="checkbox" id="m-cabut-wa" ' + (mat.TTE_DICABUT && mat.TTE_DICABUT.wa ? 'checked' : '') + '><span>WA</span></label>' +
                '<label class="check-row"><input type="checkbox" id="m-cabut-em" ' + (mat.TTE_DICABUT && mat.TTE_DICABUT.email ? 'checked' : '') + '><span>Email</span></label>' +
              '</div>' +
            '</div>' +
            '<button type="submit" class="btn btn-dark">Simpan Setelan Notifikasi</button>' +
          '</form>' +

          '<div class="card stack-sm">' +
            '<h2 class="section-title">Gateway Fonnte & URL Publik (Script Properties)</h2>' +
            '<p class="muted-text">Token Fonnte disimpan khusus di Script Properties dan tidak pernah ditulis ke Google Sheets. Jika kosong, aplikasi otomatis memakai tombol gratis wa.me.</p>' +
            '<form id="form-fonnte" class="stack-sm">' +
              '<div class="field">' +
                '<label for="in-fonnte">Token API Fonnte ' + (sec.fonnteConfigured ? '<span class="pill pill-ok">' + esc(sec.fonnteMasked) + '</span>' : '<span class="pill pill-warn">Mode wa.me gratis</span>') + '</label>' +
                '<input id="in-fonnte" type="password" placeholder="Masukkan token Fonnte baru (biarkan kosong jika tetap)">' +
              '</div>' +
              '<div class="row-wrap">' +
                '<button type="submit" class="btn btn-primary btn-sm">Simpan Token</button>' +
                (sec.fonnteConfigured ? '<button type="button" class="btn btn-danger btn-sm" id="btn-clear-fonnte">Hapus Token</button>' : '') +
              '</div>' +
            '</form>' +
            '<form id="form-app-url" class="stack-sm" style="margin-top:8px">' +
              '<div class="field"><label for="in-pub-url">Alamat Situs Publik (untuk tautan QR di Email/WA)</label><input id="in-pub-url" type="url" value="' + esc(sec.appPublicUrl || '') + '" placeholder="https://nama-app.vercel.app"></div>' +
              '<button type="submit" class="btn btn-soft btn-sm">Simpan Alamat Publik</button>' +
            '</form>' +
          '</div>' +
        '</div>' +

        '<section class="card stack-sm">' +
          '<div class="row-between"><h2 class="section-title">Antrean Pengiriman Email & WhatsApp</h2><button type="button" class="btn btn-soft btn-sm" id="btn-kuras-now">' + Ico.svg('send') + '<span>Proses Antrean Sekarang</span></button></div>' +
          qRows +
        '</section>' +

        '<form id="form-resi-tpl" class="card stack-sm">' +
          '<div class="row-between"><h2 class="section-title">Editor Template Resi Verifikasi QR (58 / 80 mm)</h2>' +
            '<button type="button" class="btn btn-sm" id="btn-resi-reset">Reset Default</button>' +
          '</div>' +
          '<div class="form-grid cols-2">' +
            '<div class="field"><label for="resi-nama">Nama Template</label><input id="resi-nama" type="text" value="' + esc(resiTpl.nama) + '"></div>' +
            '<div class="field"><label for="resi-lebar">Lebar Kertas Thermal</label><select id="resi-lebar"><option value="58" ' + (resiTpl.lebar_mm === 58 ? 'selected' : '') + '>58 mm (32 kolom)</option><option value="80" ' + (resiTpl.lebar_mm === 80 ? 'selected' : '') + '>80 mm (48 kolom)</option></select></div>' +
          '</div>' +
          '<div class="field"><label for="resi-isi">Direktif Resi ([C], [B], [LR]a||b, [-], [=], [QR], [FEED], [CUT])</label><textarea id="resi-isi" class="mono" style="min-height:140px">' + esc(resiTpl.isi) + '</textarea></div>' +
          '<button type="submit" class="btn btn-dark" style="align-self:flex-start">Simpan Template Resi</button>' +
        '</form>';
    } else if (sub === 'crm') {
      var remHtml = (reminders || []).length
        ? (reminders || []).map(function (r) {
            return '<div class="sub-card row-between">' +
              '<div><div class="item-title">' + esc(r.judul) + '</div><div class="muted-text">' + esc(r.keterangan) + '</div></div>' +
              (r.sudahDikirimHariIni ? '<span class="pill pill-ok">Terkirim hari ini</span>' : '<span class="pill pill-warn">Siap diingatkan</span>') +
            '</div>';
          }).join('')
        : '<p class="muted-text">Tidak ada draf tertunda atau sertifikat X.509 yang mendekati masa kedaluwarsa 30 hari.</p>';

      var crmRows = (crmList || []).length
        ? '<div class="tbl-wrap"><table class="data-tbl"><thead><tr><th>Nama</th><th>Email</th><th>WhatsApp</th><th>Segmen</th><th>Aksi</th></tr></thead><tbody>' +
          crmList.map(function (c) {
            return '<tr><td><strong>' + esc(c.nama) + '</strong></td><td>' + esc(c.email || '-') + '</td><td class="mono">' + esc(c.no_wa || '-') + '</td><td>' + esc(c.segmen || '-') + '</td>' +
              '<td><button type="button" class="btn btn-danger btn-sm" data-del-crm="' + esc(c.kontak_id) + '">Hapus</button></td></tr>';
          }).join('') +
          '</tbody></table></div>'
        : '<p class="muted-text">Belum ada kontak tersimpan. Kontak penerima juga otomatis masuk saat Anda menerbitkan TTE.</p>';

      contentHtml =
        '<div class="form-grid cols-2">' +
          '<section class="card stack-sm">' +
            '<h2 class="section-title">Pengingat TTE & Masa Berlaku Sertifikat</h2>' +
            remHtml +
            '<form id="form-run-rem" class="stack-sm" style="margin-top:8px">' +
              '<div class="field"><label for="rem-em">Email Tujuan Pengingat</label><input id="rem-em" type="email" placeholder="email-anda@example.com"></div>' +
              '<div class="field"><label for="rem-wa">WhatsApp Tujuan Pengingat</label><input id="rem-wa" type="tel" placeholder="08xxxxxxxxxx"></div>' +
              '<button type="submit" class="btn btn-primary btn-sm">' + Ico.svg('bell') + '<span>Kirim Pengingat Sekarang</span></button>' +
            '</form>' +
          '</section>' +

          '<form id="form-crm-add" class="card stack-sm">' +
            '<h2 class="section-title">Tambah Kontak Penerima Dokumen</h2>' +
            '<div class="field"><label for="crm-nama">Nama Penerima</label><input id="crm-nama" type="text" required></div>' +
            '<div class="field"><label for="crm-email">Email</label><input id="crm-email" type="email" placeholder="email@example.com"></div>' +
            '<div class="field"><label for="crm-wa">No. WhatsApp</label><input id="crm-wa" type="tel" placeholder="08xxxxxxxxxx"></div>' +
            '<div class="field"><label for="crm-seg">Segmen / Relasi</label><input id="crm-seg" type="text" placeholder="Klien / Instansi / Rekan"></div>' +
            '<button type="submit" class="btn btn-dark">Simpan Kontak</button>' +
          '</form>' +
        '</div>' +
        '<section class="card stack-sm"><h2 class="section-title">Buku Kontak Pribadi Anda</h2>' + crmRows + '</section>';
    } else {
      var logRows = (logs || []).length
        ? '<div class="tbl-wrap"><table class="data-tbl"><thead><tr><th>Waktu</th><th>Kode TTE</th><th>Metode</th><th>Hasil</th><th>Keterangan</th></tr></thead><tbody>' +
          logs.map(function (l) {
            return '<tr><td class="muted-text">' + esc(l.waktu_cek) + '</td><td><strong>' + esc(l.kode_tte) + '</strong></td><td>' + esc(l.metode_cek) + '</td><td>' + statusPill(l.hasil_status) + '</td><td class="muted-text">' + esc(l.keterangan) + '</td></tr>';
          }).join('') +
          '</tbody></table></div>'
        : '<p class="muted-text">Belum ada aktivitas verifikasi publik atas dokumen Anda.</p>';

      contentHtml =
        '<section class="card stack-sm"><h2 class="section-title">Log Verifikasi Publik (Terisolasi)</h2>' + logRows + '</section>' +
        '<div class="form-grid cols-2">' +
          '<section class="card stack-sm">' +
            '<h2 class="section-title">Migrasi Database SignVerify Lama</h2>' +
            '<p class="muted-text">Impor data dari spreadsheet lama tanpa mengubah spreadsheet sumber. Pindai terlebih dahulu (dry-run) sebelum menulis.</p>' +
            '<div class="field"><label for="mig-src">ID atau URL Spreadsheet SignVerify Lama</label><input id="mig-src" type="text" placeholder="https://docs.google.com/spreadsheets/d/..."></div>' +
            '<div class="row-wrap">' +
              '<button type="button" class="btn btn-soft btn-sm" id="btn-mig-scan">' + Ico.svg('database') + '<span>Pindai (Dry-Run)</span></button>' +
              '<button type="button" class="btn btn-primary btn-sm" id="btn-mig-run">Jalankan Migrasi Delta</button>' +
            '</div>' +
            '<div id="mig-out" class="sub-card muted-text" hidden></div>' +
          '</section>' +

          '<form id="form-chg-pass" class="card stack-sm">' +
            '<h2 class="section-title">Ganti Kata Sandi Akun</h2>' +
            '<div class="field"><label for="pw-old">Kata Sandi Lama</label><input id="pw-old" type="password" required></div>' +
            '<div class="field"><label for="pw-new">Kata Sandi Baru (min. 8 karakter)</label><input id="pw-new" type="password" minlength="8" required></div>' +
            '<button type="submit" class="btn btn-dark">Perbarui Kata Sandi</button>' +
          '</form>' +
        '</div>';
    }

    main.innerHTML =
      '<div class="bento-stack">' +
        '<div class="row-between">' +
          '<div><h1 class="hero-title">Notifikasi, Kontak, Audit & Migrasi</h1><p class="body-text">Kelola pengiriman Email/WA, buku kontak penerima, pengingat TTE, log audit, dan migrasi database.</p></div>' +
        '</div>' +
        '<div class="seg-tabs" role="tablist">' +
          '<button type="button" role="tab" aria-selected="' + (sub === 'notif') + '" class="seg-tab ' + (sub === 'notif' ? 'active' : '') + '" data-opsub="notif">Notifikasi & Resi</button>' +
          '<button type="button" role="tab" aria-selected="' + (sub === 'crm') + '" class="seg-tab ' + (sub === 'crm' ? 'active' : '') + '" data-opsub="crm">Kontak CRM & Pengingat</button>' +
          '<button type="button" role="tab" aria-selected="' + (sub === 'audit') + '" class="seg-tab ' + (sub === 'audit' ? 'active' : '') + '" data-opsub="audit">Log Audit, Migrasi & Sandi</button>' +
        '</div>' +
        contentHtml +
      '</div>';

    bindOperasionalEvents(notifs, logs, crmList, reminders);
  }

  function bindOperasionalEvents(notifs, logs, crmList, reminders) {
    var main = qs('#main-content');
    qsa('[data-opsub]', main).forEach(function (b) {
      b.onclick = function () {
        STATE.subTab.operasional = b.getAttribute('data-opsub');
        renderOperasionalView(notifs, logs, crmList, reminders);
      };
    });

    if (qs('#form-notif-cfg')) {
      qs('#form-notif-cfg').onsubmit = async function (e) {
        e.preventDefault();
        var matriks = {
          TTE_TERBIT: { wa: qs('#m-terbit-wa').checked, email: qs('#m-terbit-em').checked, attachPdf: qs('#m-terbit-pdf').checked },
          TTE_DICABUT: { wa: qs('#m-cabut-wa').checked, email: qs('#m-cabut-em').checked, attachPdf: false },
          REMINDER_DRAFT: { wa: true, email: true, attachPdf: false },
          REMINDER_SERTIFIKAT: { wa: true, email: true, attachPdf: false }
        };
        await T('pengaturan.simpan', {
          notif_wa_aktif: qs('#cfg-wa-on').checked,
          notif_email_aktif: qs('#cfg-em-on').checked,
          matriks: matriks
        }, { sesudah: [['auth.boot', {}]] });
        STATE.boot = await Q('auth.boot', {}, { paksa: true });
        toast('Setelan notifikasi diperbarui.', 'ok');
      };
    }

    if (qs('#form-fonnte')) {
      qs('#form-fonnte').onsubmit = async function (e) {
        e.preventDefault();
        var val = qs('#in-fonnte').value.trim();
        if (!val) { toast('Masukkan token Fonnte terlebih dahulu.', 'warn'); return; }
        await T('rahasia.simpan', { kunci: 'FONNTE_TOKEN', nilai: val }, { sesudah: [['auth.boot', {}]] });
        STATE.boot = await Q('auth.boot', {}, { paksa: true });
        toast('Token Fonnte tersimpan aman di Script Properties.', 'ok');
        go('operasional', { force: true });
      };
    }
    if (qs('#btn-clear-fonnte')) {
      qs('#btn-clear-fonnte').onclick = async function () {
        await T('rahasia.simpan', { kunci: 'FONNTE_TOKEN', nilai: '__HAPUS__' }, { sesudah: [['auth.boot', {}]] });
        STATE.boot = await Q('auth.boot', {}, { paksa: true });
        toast('Token Fonnte dihapus. Beralih ke mode wa.me gratis.', 'ok');
        go('operasional', { force: true });
      };
    }
    if (qs('#form-app-url')) {
      qs('#form-app-url').onsubmit = async function (e) {
        e.preventDefault();
        var url = qs('#in-pub-url').value.trim();
        await T('rahasia.simpan', { kunci: 'APP_PUBLIC_URL', nilai: url || '__HAPUS__' }, { sesudah: [['auth.boot', {}]] });
        global.APP_CONFIG.PUBLIC_URL = url;
        toast('Alamat situs publik disimpan.', 'ok');
      };
    }
    if (qs('#btn-kuras-now')) {
      qs('#btn-kuras-now').onclick = async function () {
        var r = await T('notif.kuras', {}, { sesudah: [['notif.list', {}]] });
        toast('Antrean diproses (' + (r.diproses || 0) + ' pesan).', 'ok');
        go('operasional', { force: true });
      };
    }
    qsa('[data-retry-notif]', main).forEach(function (b) {
      b.onclick = async function () {
        await T('notif.resend', { antrian_id: b.getAttribute('data-retry-notif') }, { sesudah: [['notif.list', {}]] });
        toast('Pesan dijadwalkan kirim ulang.', 'ok');
        go('operasional', { force: true });
      };
    });

    if (qs('#form-resi-tpl')) {
      qs('#form-resi-tpl').onsubmit = async function (e) {
        e.preventDefault();
        await T('resi.save', {
          nama: qs('#resi-nama').value.trim(),
          lebar_mm: Number(qs('#resi-lebar').value),
          isi: qs('#resi-isi').value
        }, { sesudah: [['auth.boot', {}]] });
        STATE.boot = await Q('auth.boot', {}, { paksa: true });
        toast('Template resi thermal 58/80mm disimpan.', 'ok');
      };
      qs('#btn-resi-reset').onclick = async function () {
        await T('resi.reset', {}, { sesudah: [['auth.boot', {}]] });
        STATE.boot = await Q('auth.boot', {}, { paksa: true });
        toast('Template resi dikembalikan ke bawaan.', 'ok');
        go('operasional', { force: true });
      };
    }

    if (qs('#form-crm-add')) {
      qs('#form-crm-add').onsubmit = async function (e) {
        e.preventDefault();
        await T('crm.save', {
          nama: qs('#crm-nama').value.trim(),
          email: qs('#crm-email').value.trim(),
          no_wa: qs('#crm-wa').value.trim(),
          segmen: qs('#crm-seg').value.trim()
        }, { sesudah: [['crm.list', {}]] });
        toast('Kontak penerima ditambahkan.', 'ok');
        go('operasional', { force: true });
      };
    }
    qsa('[data-del-crm]', main).forEach(function (b) {
      b.onclick = async function () {
        await T('crm.delete', { kontak_id: b.getAttribute('data-del-crm') }, { sesudah: [['crm.list', {}]] });
        toast('Kontak dihapus.', 'ok');
        go('operasional', { force: true });
      };
    });
    if (qs('#form-run-rem')) {
      qs('#form-run-rem').onsubmit = async function (e) {
        e.preventDefault();
        var r = await T('reminder.run', { email_tujuan: qs('#rem-em').value.trim(), wa_tujuan: qs('#rem-wa').value.trim() }, { sesudah: [['reminder.preview', {}]] });
        toast('Pengingat diproses (' + (r.queued || 0) + ' antrean baru).', 'ok');
        go('operasional', { force: true });
      };
    }

    if (qs('#btn-mig-scan')) {
      var runMig = async function (act) {
        var src = qs('#mig-src').value.trim();
        var outEl = qs('#mig-out');
        try {
          var res = await T(act, { source_id: src });
          outEl.hidden = false;
          outEl.innerHTML =
            '<strong>' + esc(res.sumberNama) + (res.dryRun ? ' (Hasil Pindai Dry-Run)' : ' (Migrasi Selesai)') + '</strong><br>' +
            'Dokumen: +' + res.dokumen.inserted + ' baru, ' + res.dokumen.updated + ' diperbarui, ' + res.dokumen.skipped + ' dilewati.<br>' +
            'Log Verifikasi: +' + res.log.inserted + ' baru, ' + res.log.skipped + ' dilewati.';
          if (!res.dryRun) toast('Migrasi database selesai tanpa duplikat.', 'ok');
        } catch (err) {
          toast(err.message, 'bad');
        }
      };
      qs('#btn-mig-scan').onclick = function () { runMig('migrasi.pindai'); };
      qs('#btn-mig-run').onclick = function () { runMig('migrasi.jalankan'); };
    }

    if (qs('#form-chg-pass')) {
      qs('#form-chg-pass').onsubmit = async function (e) {
        e.preventDefault();
        try {
          await T('auth.changePassword', { passwordLama: qs('#pw-old').value, passwordBaru: qs('#pw-new').value });
          qs('#form-chg-pass').reset();
          toast('Kata sandi akun berhasil diperbarui.', 'ok');
        } catch (err) {
          toast(err.message, 'bad');
        }
      };
    }
  }

  // Tinjau dan setujui draf menunggu TTE.
  function renderReviewView(pendingDocs) {
    var main = qs('#main-content');
    var doc = STATE.reviewDoc || (pendingDocs && pendingDocs[0]) || null;
    if (!doc) {
      main.innerHTML =
        '<section class="card empty-box">' +
          Ico.duotone('empty') +
          '<h1 class="section-title">Tidak ada draf menunggu penandatanganan</h1>' +
          '<p class="body-text">Semua dokumen Anda sudah ditandatangani.</p>' +
          '<button type="button" class="btn btn-primary" data-go="dashboard">Kembali ke Dashboard</button>' +
        '</section>';
      qs('[data-go="dashboard"]', main).onclick = function () { go('dashboard'); };
      return;
    }

    main.innerHTML =
      '<div class="bento-stack">' +
        '<div class="row-between">' +
          '<div><h1 class="hero-title">Tinjau & Tandatangani Draf: ' + esc(doc.kode_tte) + '</h1><p class="body-text">' + esc(doc.perihal) + '</p></div>' +
          '<button type="button" class="btn btn-sm" data-go="arsip">Kembali ke Arsip</button>' +
        '</div>' +
        '<div class="split-grid">' +
          '<section class="card stack-sm">' +
            '<h2 class="section-title">Ringkasan Draf Dokumen</h2>' +
            '<div class="sub-card"><div class="micro-label">Nomor Surat</div><div class="item-title">' + esc(doc.nomor_surat) + '</div></div>' +
            '<div class="sub-card"><div class="micro-label">Perihal</div><div class="item-title">' + esc(doc.perihal) + '</div></div>' +
            '<div class="sub-card"><div class="micro-label">Penerima</div><div class="item-title">' + esc(doc.nama_penerima || '-') + ' (' + esc(doc.email_penerima || '-') + ')</div></div>' +
            '<button type="button" class="btn btn-soft btn-sm" id="rev-dl-draft">' + Ico.svg('download') + '<span>Unduh Draf PDF Asli</span></button>' +
          '</section>' +
          '<form id="form-approve-draft" class="card stack-md">' +
            '<h2 class="section-title">Keputusan & Tanda Tangan PKCS#7</h2>' +
            '<div class="field"><label for="rev-pin">PIN Sertifikat X.509 Profil Aktif</label><input id="rev-pin" type="password" required></div>' +
            '<label class="check-row"><input type="checkbox" id="rev-send-notif" checked><span>Kirim Email & WA setelah disetujui</span></label>' +
            '<div class="row-wrap">' +
              '<button type="button" class="btn btn-danger" id="btn-reject-draft" style="flex:1">Tolak / Cabut</button>' +
              '<button type="submit" class="btn btn-primary" id="btn-approve-draft" style="flex:2">Setujui & Tandatangani PKCS#7</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</div>';

    qs('[data-go="arsip"]', main).onclick = function () { go('arsip'); };
    qs('#rev-dl-draft').onclick = function () { downloadOriginalPdf(doc.kode_tte); };
    qs('#btn-reject-draft').onclick = function () { openRevokeModal(doc, this); };
    qs('#form-approve-draft').onsubmit = async function (e) {
      e.preventDefault();
      var profil = getActiveProfil();
      var pin = qs('#rev-pin').value;
      if (!profil || !profil.has_cert) { toast('Buat sertifikat X.509 di Profil terlebih dahulu.', 'warn'); go('profil'); return; }
      try {
        var srcBytes;
        try {
          var fetched = await T('doc.getPdf', { kode_tte: doc.kode_tte });
          srcBytes = CryptoPdf.base64ToUint8(fetched.pdfBase64);
        } catch (err) {
          srcBytes = await CryptoPdf.createQuickLetterPdf({
            nomorSurat: doc.nomor_surat,
            perihal: doc.perihal,
            tanggalTerbit: doc.tanggal_terbit,
            instansi: profil.instansi,
            jabatan: profil.jabatan
          });
        }
        var signed = await CryptoPdf.signPdfNativePKCS7(srcBytes, {
          kodeTTE: doc.kode_tte,
          nomorSurat: doc.nomor_surat,
          perihal: doc.perihal,
          tanggalTerbit: doc.tanggal_terbit,
          penandatangan: profil.nama_penandatangan,
          jabatan: profil.jabatan,
          instansi: profil.instansi,
          lokasi: profil.lokasi_default,
          posisiQR: 'bottom-right'
        }, profil.sertifikat_publik_pem, profil.encrypted_key_bundle, pin);

        triggerDownload(new Blob([signed.signedPdfBytes], { type: 'application/pdf' }), 'TTE_' + doc.kode_tte + '.pdf');
        await T('doc.approveDraft', {
          kode_tte: doc.kode_tte,
          pdf_base64: signed.pdfBase64,
          hash_sha256_signed: signed.sha256Hex,
          serial_sertifikat: signed.serialSertifikat,
          kirim_email: qs('#rev-send-notif').checked,
          kirim_wa: qs('#rev-send-notif').checked,
          lampirkan_pdf: true
        }, { sesudah: [['dash.data', {}], ['doc.list', Object.assign({}, STATE.archiveFilter)]] });

        STATE.reviewDoc = null;
        toast('Draf ' + doc.kode_tte + ' kini VALID dan telah ditandatangani.', 'ok');
        go('arsip');
      } catch (err) {
        toast(err.message, 'bad');
      }
    };
  }

  // Prefetch saat kursor/sentuhan mendekati tombol navigasi (gas-scale-turbo2).
  var intentLast = {};
  ['mouseover', 'touchstart', 'focusin'].forEach(function (ev) {
    document.addEventListener(ev, function (e) {
      if (!Sesi.me) return;
      var btn = e.target && e.target.closest ? e.target.closest('[data-prefetch]') : null;
      if (!btn) return;
      var id = btn.getAttribute('data-prefetch');
      var def = ROUTES[id];
      if (!def || !def.muat || (Date.now() - (intentLast[id] || 0)) < 30000) return;
      intentLast[id] = Date.now();
      Data.prefetch(def.muat({}), true);
    }, { passive: true });
  });

  // Boot aplikasi: F5 tanpa menunggu bila sesi ada, dukung parameter ?kode=... untuk QR deep-link.
  function bootApp() {
    initTheme();
    Sesi.onExpire = function (msg) {
      STATE.boot = null;
      toast(msg, 'warn');
      go('login');
    };
    Data.onSilentUpdate = debounce(function () {
      if (STATE.route !== 'terbitkan' && STATE.route !== 'login') {
        renderPage(STATE.route, {});
      }
    }, 150);

    if ('serviceWorker' in navigator && global.location.protocol !== 'file:') {
      navigator.serviceWorker.register('./sw.js').catch(function (err) {
        console.warn('Registrasi Service Worker dilewati:', err);
      });
    }
    global.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      STATE.deferredInstall = e;
      renderChrome();
    });

    var urlKode = '';
    try {
      var sp = new URLSearchParams(global.location.search);
      urlKode = (sp.get('kode') || '').trim();
    } catch (err) {
      urlKode = '';
    }

    if (urlKode) {
      STATE.verifyMethod = 'kode';
      Sesi.muatDariStorage();
      if (Sesi.me) STATE.boot = Sesi.bootTersimpan();
      go('verifikasi', { kode: urlKode });
      return;
    }

    if (Sesi.muatDariStorage()) {
      var savedBoot = Sesi.bootTersimpan();
      if (savedBoot) {
        STATE.boot = savedBoot;
        Data.pulihkanSesi();
        go('dashboard');
        // Revalidasi boot secara diam-diam di latar (F5 0ms menunggu).
        API.panggil('auth.boot', {}, { diam: true }).then(function (freshBoot) {
          if (hashData(freshBoot) !== hashData(savedBoot)) {
            STATE.boot = freshBoot;
            Sesi.simpanBoot(freshBoot);
            renderChrome();
          }
        }).catch(function (err) {
          console.warn('Revalidasi boot latar tertunda:', err);
        });
        return;
      }
      Q('auth.boot', {}).then(function (b) {
        STATE.boot = b;
        Sesi.simpanBoot(b);
        go('dashboard');
      }, function () {
        Sesi.hapus();
        go('verifikasi');
      });
      return;
    }

    API.hangatkan('publik');
    go('verifikasi');
  }

  document.addEventListener('DOMContentLoaded', bootApp);
})(window);
