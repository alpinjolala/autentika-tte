// Adaptor simulasi lokal di peramban untuk pengujian sebelum URL GAS diisi.
(function (global) {
  'use strict';

  var STORAGE_KEY = 'autentika_tte_sim_v1';
  var DEFAULT_RESI = [
    '[C][B]{{INSTANSI}}',
    '[C]BUKTI VERIFIKASI TTE',
    '[=]',
    '[LR]Kode TTE||{{KODE_TTE}}',
    '[LR]Tanggal||{{TANGGAL}}',
    '[LR]Status||{{STATUS}}',
    '[-]',
    '[L]Nomor: {{NOMOR_SURAT}}',
    '[L]Perihal: {{PERIHAL}}',
    '[L]Penandatangan: {{PENANDATANGAN}}',
    '[L]Jabatan: {{JABATAN}}',
    '{{?PENERIMA}}[L]Penerima: {{PENERIMA}}{{/PENERIMA}}',
    '[-]',
    '[C][QR]{{URL_VERIFIKASI}}',
    '[C]Pindai QR untuk cek keaslian',
    '[C]{{HASH_PENDEK}}',
    '[=]',
    '[C]Autentika TTE ISO 32000-1',
    '[FEED]',
    '[CUT]'
  ].join('\n');

  function seedState() {
    var today = new Date().toISOString().slice(0, 10);
    var nowStr = today + ' 09:30:00';
    return {
      users: [
        { id: 'USR-SUAMI', username: 'suami', nama_lengkap: 'Akun Suami (Simulasi)', role: 'owner', status: 'AKTIF', created_at: nowStr },
        { id: 'USR-ISTRI', username: 'istri', nama_lengkap: 'Akun Istri (Simulasi)', role: 'owner', status: 'AKTIF', created_at: nowStr }
      ],
      profils: [
        {
          id_profil: 'PRF-SUAMI-1',
          id_user_pemilik: 'USR-SUAMI',
          nama_profil_pekerjaan: 'Pekerjaan Utama Suami',
          nama_penandatangan: 'Pemilik 1 (Suami)',
          jabatan: 'Kepala Unit / Praktisi',
          instansi: 'Unit Kerja Suami',
          lokasi_default: 'Indonesia',
          paraf_file_id: '',
          paraf_data_url: '',
          sertifikat_publik_pem: '',
          encrypted_key_bundle: '',
          serial_sertifikat: '',
          valid_until: '',
          is_default: true
        },
        {
          id_profil: 'PRF-ISTRI-1',
          id_user_pemilik: 'USR-ISTRI',
          nama_profil_pekerjaan: 'Pekerjaan Utama Istri',
          nama_penandatangan: 'Pemilik 2 (Istri)',
          jabatan: 'Koordinator / Profesional',
          instansi: 'Unit Kerja Istri',
          lokasi_default: 'Indonesia',
          paraf_file_id: '',
          paraf_data_url: '',
          sertifikat_publik_pem: '',
          encrypted_key_bundle: '',
          serial_sertifikat: '',
          valid_until: '',
          is_default: true
        }
      ],
      docs: [
        {
          kode_tte: 'TTE-2026-001',
          id_user_pemilik: 'USR-SUAMI',
          id_profil: 'PRF-SUAMI-1',
          nomor_surat: '001/SIM/XII/2026',
          perihal: 'Contoh Dokumen Simulasi (Arsip Suami)',
          kategori_pekerjaan: 'Pekerjaan Utama Suami',
          nama_penandatangan: 'Pemilik 1 (Suami)',
          jabatan_penandatangan: 'Kepala Unit / Praktisi',
          instansi: 'Unit Kerja Suami',
          tanggal_terbit: today,
          nama_penerima: 'Penerima Contoh',
          email_penerima: 'penerima@example.com',
          no_wa_penerima: '081200000001',
          hash_sha256_signed: 'contoh-simulasi-belum-signed-pkcs7',
          serial_sertifikat: 'SIM-001',
          file_id_drive: 'SIM-FILE-1',
          link_pdf_signed: '',
          visibilitas_publik: 'PUBLIK',
          status_tte: 'VALID',
          created_at: nowStr,
          catatan_status: 'Data simulasi awal (ganti dengan terbitan asli)',
          hmac_qr: 'SIMHMAC00001'
        },
        {
          kode_tte: 'TTE-2026-002',
          id_user_pemilik: 'USR-ISTRI',
          id_profil: 'PRF-ISTRI-1',
          nomor_surat: '002/SIM/XII/2026',
          perihal: 'Contoh Dokumen Simulasi (Arsip Istri)',
          kategori_pekerjaan: 'Pekerjaan Utama Istri',
          nama_penandatangan: 'Pemilik 2 (Istri)',
          jabatan_penandatangan: 'Koordinator / Profesional',
          instansi: 'Unit Kerja Istri',
          tanggal_terbit: today,
          nama_penerima: 'Rekan Contoh',
          email_penerima: 'rekan@example.com',
          no_wa_penerima: '081200000002',
          hash_sha256_signed: 'contoh-simulasi-istri',
          serial_sertifikat: 'SIM-002',
          file_id_drive: 'SIM-FILE-2',
          link_pdf_signed: '',
          visibilitas_publik: 'PUBLIK',
          status_tte: 'VALID',
          created_at: nowStr,
          catatan_status: 'Data simulasi awal (terisolasi dari akun Suami)',
          hmac_qr: 'SIMHMAC00002'
        }
      ],
      pdfStore: {},
      logs: [],
      notifs: [],
      crm: [],
      deTemplates: [
        {
          id: 'DET-SIM-1',
          id_user_pemilik: 'USR-SUAMI',
          kode: 'SK-UMUM',
          nama: 'Template Surat Tugas (Contoh Doc Engine)',
          engine: 'docs',
          file_id: 'SIM_DOC_ID_1',
          bidang: [
            { key: 'NAMA_PENERIMA', label: 'NAMA PENERIMA', tipe: 'text', modifier: '' },
            { key: 'URAIAN_TUGAS', label: 'URAIAN TUGAS', tipe: 'textarea', modifier: '' }
          ],
          diperbarui: nowStr
        }
      ],
      resiTemplates: {},
      settings: {},
      rahasia: { FONNTE_TOKEN: '', APP_PUBLIC_URL: '' }
    };
  }

  function loadDb() {
    try {
      var raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (err) {
      console.warn('Status simulasi lokal direset karena storage tidak terbaca:', err);
    }
    var s = seedState();
    saveDb(s);
    return s;
  }

  function saveDb(db) {
    try {
      var copy = Object.assign({}, db);
      // Simpan biner PDF di memori agar tidak memenuhi kuota sessionStorage.
      copy.pdfStore = {};
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(copy));
    } catch (err) {
      console.warn('Penyimpanan state simulasi dilewati:', err);
    }
  }

  var memPdfStore = {};

  function resolveUser(db, token) {
    if (!token) return null;
    var uid = String(token).replace(/^SIM_/, '');
    return db.users.find(function (u) { return u.id === uid; }) || null;
  }

  function ownerSettings(db, uid) {
    return db.settings[uid] || {
      NOTIF_WA_AKTIF: 'YA',
      NOTIF_EMAIL_AKTIF: 'YA',
      matriks: {
        TTE_TERBIT: { wa: true, email: true, attachPdf: true },
        TTE_DICABUT: { wa: true, email: true, attachPdf: false },
        REMINDER_DRAFT: { wa: true, email: true, attachPdf: false },
        REMINDER_SERTIFIKAT: { wa: true, email: true, attachPdf: false }
      }
    };
  }

  function execOne(db, action, token, p) {
    p = p || {};
    var u = resolveUser(db, token);

    if (action === 'auth.login') {
      var uname = String(p.username || '').trim().toLowerCase();
      var found = db.users.find(function (x) { return x.username === uname; });
      if (!found || !p.password) {
        return { ok: false, error: { code: 'AUTH_FAILED', message: 'Masukkan username (suami / istri) dan kata sandi simulasi.' } };
      }
      var tok = 'SIM_' + found.id;
      return { ok: true, data: { token: tok, me: { id: found.id, username: found.username, nama: found.nama_lengkap, role: found.role } } };
    }

    if (action === 'verify.public') {
      var q = String(p.kode_tte || p.query || '').trim().toLowerCase();
      var sha = String(p.sha256 || '').trim().toLowerCase();
      var doc = db.docs.find(function (d) {
        if (sha && String(d.hash_sha256_signed).toLowerCase() === sha) return true;
        return q && (String(d.kode_tte).toLowerCase() === q || String(d.nomor_surat).toLowerCase() === q);
      });
      var st = 'TIDAK_TERDAFTAR';
      if (doc) {
        st = (sha && doc.hash_sha256_signed && doc.hash_sha256_signed.toLowerCase() !== sha) ? 'TAMPERED' : doc.status_tte;
      }
      db.logs.push({
        id_log: 'LOG-' + Date.now().toString().slice(-6),
        kode_tte: doc ? doc.kode_tte : (p.kode_tte || 'PDF'),
        id_user_pemilik: doc ? doc.id_user_pemilik : '',
        waktu_cek: new Date().toISOString().slice(0, 19).replace('T', ' '),
        metode_cek: p.metode || 'Kode Manual',
        hasil_status: st,
        keterangan: doc ? ('Nomor: ' + doc.nomor_surat) : 'Tidak ditemukan di simulasi'
      });
      saveDb(db);
      if (!doc) return { ok: true, data: { found: false, status: 'TIDAK_TERDAFTAR', message: 'Dokumen tidak ditemukan pada registry simulasi.' } };
      var pubOk = doc.status_tte === 'VALID' && doc.visibilitas_publik === 'PUBLIK';
      return {
        ok: true,
        data: {
          found: true,
          status: st,
          message: st === 'VALID' ? 'Dokumen terdaftar dan sah.' : (st === 'TAMPERED' ? 'Hash PDF tidak cocok dengan arsip resmi.' : 'Status dokumen: ' + st),
          document: Object.assign({}, doc, { can_download_pdf: pubOk, can_download_crt: pubOk && !!doc.serial_sertifikat })
        }
      };
    }

    if (action === 'doc.getPdf') {
      var dPdf = db.docs.find(function (d) { return d.kode_tte === String(p.kode_tte || '').toUpperCase(); });
      if (!dPdf) return { ok: false, error: { code: 'NOT_FOUND', message: 'Dokumen tidak ditemukan.' } };
      var isOwn = u && u.id === dPdf.id_user_pemilik;
      if (!isOwn && !(dPdf.status_tte === 'VALID' && dPdf.visibilitas_publik === 'PUBLIK')) {
        return { ok: false, error: { code: 'FORBIDDEN', message: 'PDF ini bersifat privat atau tidak valid.' } };
      }
      var stored = memPdfStore[dPdf.kode_tte];
      if (!stored) return { ok: false, error: { code: 'NOT_FOUND', message: 'Berkas contoh simulasi belum memiliki biner PDF. Terbitkan 1 TTE baru untuk menguji unduhan PDF asli.' } };
      return { ok: true, data: { fileName: 'TTE_' + dPdf.kode_tte + '.pdf', mimeType: 'application/pdf', pdfBase64: stored } };
    }

    if (action === 'profil.getPublicCert') {
      var prPub = db.profils.find(function (pr) {
        return (p.serial && pr.serial_sertifikat === p.serial) || (p.kode_tte && db.docs.some(function (d) { return d.kode_tte === p.kode_tte && d.id_profil === pr.id_profil; }));
      });
      if (!prPub || !prPub.sertifikat_publik_pem) {
        return { ok: false, error: { code: 'NOT_FOUND', message: 'Sertifikat publik .crt belum dibangkitkan untuk profil ini.' } };
      }
      return { ok: true, data: { serial: prPub.serial_sertifikat, penandatangan: prPub.nama_penandatangan, instansi: prPub.instansi, certPem: prPub.sertifikat_publik_pem } };
    }

    if (!u) return { ok: false, error: { code: 'AUTH_REQUIRED', message: 'Silakan masuk terlebih dahulu.' } };

    if (action === 'auth.boot') {
      var myDocs = db.docs.filter(function (d) { return d.id_user_pemilik === u.id; });
      var myProfils = db.profils.filter(function (pr) { return pr.id_user_pemilik === u.id; });
      var myResi = db.resiTemplates[u.id] || [{ id: 'ST-DEFAULT', nama: 'Resi Bukti TTE Standar', lebar_mm: 58, isi: DEFAULT_RESI, versi: 1 }];
      var myDe = db.deTemplates.filter(function (t) { return t.id_user_pemilik === u.id; });
      return {
        ok: true,
        data: {
          me: { id: u.id, username: u.username, nama: u.nama_lengkap, role: u.role },
          isolasiLabel: 'Arsip Pribadi: ' + u.nama_lengkap,
          profils: myProfils.map(function (x) { return Object.assign({}, x, { has_cert: !!x.sertifikat_publik_pem }); }),
          settings: ownerSettings(db, u.id),
          resiTemplates: myResi,
          deTemplates: myDe,
          badges: {
            totalDocs: myDocs.length,
            pendingDrafts: myDocs.filter(function (d) { return d.status_tte === 'MENUNGGU'; }).length,
            notifAntri: db.notifs.filter(function (n) { return n.id_user_pemilik === u.id && n.status === 'Antri'; }).length
          },
          rahasiaStatus: {
            fonnteConfigured: !!db.rahasia.FONNTE_TOKEN,
            fonnteMasked: db.rahasia.FONNTE_TOKEN ? 'SIM••••••OK' : '',
            appPublicUrl: db.rahasia.APP_PUBLIC_URL || ''
          },
          versi: '1.0.0-sim'
        }
      };
    }

    if (action === 'auth.logout') return { ok: true, data: { keluar: true } };
    if (action === 'auth.changePassword') return { ok: true, data: { diperbarui: true } };

    if (action === 'dash.data') {
      var dList = db.docs.filter(function (d) { return d.id_user_pemilik === u.id; });
      var nList = db.notifs.filter(function (n) { return n.id_user_pemilik === u.id; });
      var lList = db.logs.filter(function (l) { return l.id_user_pemilik === u.id; });
      var valid = dList.filter(function (d) { return d.status_tte === 'VALID'; }).length;
      var menunggu = dList.filter(function (d) { return d.status_tte === 'MENUNGGU'; }).length;
      var dicabut = dList.filter(function (d) { return d.status_tte === 'DICABUT'; }).length;
      var sent = nList.filter(function (n) { return n.status === 'Terkirim'; }).length;

      var now = new Date();
      var months = [];
      for (var m = 5; m >= 0; m--) {
        var dt = new Date(now.getFullYear(), now.getMonth() - m, 1);
        var ym = dt.toISOString().slice(0, 7);
        var lbl = dt.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' });
        var cnt = dList.filter(function (d) { return String(d.tanggal_terbit).slice(0, 7) === ym; }).length;
        months.push({ key: ym, label: lbl, total: cnt, valid: cnt });
      }

      var bpMap = {};
      dList.forEach(function (d) { var k = d.kategori_pekerjaan || 'Umum'; bpMap[k] = (bpMap[k] || 0) + 1; });
      var byProfile = Object.keys(bpMap).map(function (k) { return { label: k, count: bpMap[k] }; });

      return {
        ok: true,
        data: {
          stats: {
            total: dList.length,
            valid: valid,
            menunggu: menunggu,
            dicabut: dicabut,
            rasioValid: dList.length ? Math.round((valid / dList.length) * 100) : 0,
            notifTotal: nList.length,
            notifTerkirim: sent,
            notifAntri: nList.filter(function (n) { return n.status === 'Antri'; }).length,
            notifGagal: nList.filter(function (n) { return n.status === 'Gagal'; }).length,
            rasioNotif: nList.length ? Math.round((sent / nList.length) * 100) : 0,
            totalVerifikasi: lList.length,
            totalProfil: db.profils.filter(function (pr) { return pr.id_user_pemilik === u.id; }).length
          },
          monthlySeries: months,
          byProfile: byProfile,
          recentDocs: dList.slice().reverse().slice(0, 6),
          recentNotifs: nList.slice().reverse().slice(0, 4),
          recentLogs: lList.slice().reverse().slice(0, 5),
          pendingDrafts: dList.filter(function (d) { return d.status_tte === 'MENUNGGU'; }).slice().reverse()
        }
      };
    }

    if (action === 'doc.list') {
      var list = db.docs.filter(function (d) {
        if (d.id_user_pemilik !== u.id) return false;
        if (p.status && p.status !== 'ALL' && d.status_tte !== p.status) return false;
        if (p.id_profil && p.id_profil !== 'ALL' && d.id_profil !== p.id_profil) return false;
        if (p.dari && d.tanggal_terbit < p.dari) return false;
        if (p.sampai && d.tanggal_terbit > p.sampai) return false;
        if (p.q) {
          var hay = [d.kode_tte, d.nomor_surat, d.perihal, d.nama_penerima, d.instansi].join(' ').toLowerCase();
          if (hay.indexOf(String(p.q).toLowerCase()) === -1) return false;
        }
        return true;
      });
      return { ok: true, data: list.slice().reverse() };
    }

    if (action === 'doc.create') {
      var seq = db.docs.length + 1;
      var kode = p.kode_tte || ('TTE-' + new Date().getFullYear() + '-' + String(seq).padStart(3, '0'));
      var pr = db.profils.find(function (x) { return x.id_profil === p.id_profil && x.id_user_pemilik === u.id; });
      if (p.pdf_base64) memPdfStore[kode] = p.pdf_base64;
      var rec = {
        kode_tte: kode,
        id_user_pemilik: u.id,
        id_profil: pr ? pr.id_profil : '',
        nomor_surat: p.nomor_surat,
        perihal: p.perihal,
        kategori_pekerjaan: p.kategori_pekerjaan || (pr ? pr.nama_profil_pekerjaan : 'Umum'),
        nama_penandatangan: p.nama_penandatangan || (pr ? pr.nama_penandatangan : u.nama_lengkap),
        jabatan_penandatangan: p.jabatan_penandatangan || (pr ? pr.jabatan : ''),
        instansi: p.instansi || (pr ? pr.instansi : ''),
        tanggal_terbit: p.tanggal_terbit || new Date().toISOString().slice(0, 10),
        nama_penerima: p.nama_penerima || '',
        email_penerima: p.email_penerima || '',
        no_wa_penerima: p.no_wa_penerima || '',
        hash_sha256_signed: p.hash_sha256_signed || '',
        serial_sertifikat: p.serial_sertifikat || (pr ? pr.serial_sertifikat : ''),
        file_id_drive: p.pdf_base64 ? ('SIM-' + kode) : '',
        link_pdf_signed: '',
        visibilitas_publik: p.visibilitas_publik || 'PUBLIK',
        status_tte: p.status_tte || 'VALID',
        created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
        catatan_status: p.status_tte === 'MENUNGGU' ? 'Draf menunggu TTE' : 'Diterbitkan dengan PKCS#7 ISO 32000-1',
        hmac_qr: 'SIM' + kode.replace(/\W/g, '')
      };
      db.docs.push(rec);

      if (rec.nama_penerima && (rec.email_penerima || rec.no_wa_penerima)) {
        var adaC = db.crm.find(function (c) { return c.id_user_pemilik === u.id && ((rec.email_penerima && c.email === rec.email_penerima) || (rec.no_wa_penerima && c.no_wa === rec.no_wa_penerima)); });
        if (!adaC) {
          db.crm.push({
            kontak_id: 'KTK-' + Date.now().toString().slice(-6),
            id_user_pemilik: u.id,
            nama: rec.nama_penerima,
            email: rec.email_penerima,
            no_wa: rec.no_wa_penerima,
            segmen: rec.kategori_pekerjaan,
            tag: '',
            opt_out: 'TIDAK',
            jumlah_pesan: 1,
            terakhir_dihubungi: rec.created_at
          });
        }
      }

      if (rec.status_tte === 'VALID') {
        if (p.kirim_email && rec.email_penerima) {
          db.notifs.push({
            antrian_id: 'ANT-EM-' + Date.now().toString().slice(-5),
            id_user_pemilik: u.id, kanal: 'EMAIL', tujuan: rec.email_penerima,
            nama_penerima: rec.nama_penerima || 'Penerima', event: 'TTE_TERBIT', ref_id: kode,
            status: 'Terkirim', percobaan: 1, respon: 'Simulasi Email MailApp (+PDF)',
            dibuat_pada: rec.created_at, dikirim_pada: rec.created_at
          });
        }
        if (p.kirim_wa && rec.no_wa_penerima) {
          db.notifs.push({
            antrian_id: 'ANT-WA-' + Date.now().toString().slice(-5),
            id_user_pemilik: u.id, kanal: 'WA', tujuan: rec.no_wa_penerima,
            nama_penerima: rec.nama_penerima || 'Penerima', event: 'TTE_TERBIT', ref_id: kode,
            status: db.rahasia.FONNTE_TOKEN ? 'Terkirim' : 'Antri', percobaan: 1,
            respon: db.rahasia.FONNTE_TOKEN ? 'Simulasi Fonnte terkirim' : 'Token Fonnte kosong, tersedia tombol wa.me',
            dibuat_pada: rec.created_at, dikirim_pada: db.rahasia.FONNTE_TOKEN ? rec.created_at : ''
          });
        }
      }
      saveDb(db);
      return { ok: true, data: rec };
    }

    if (action === 'doc.approveDraft') {
      var dr = db.docs.find(function (d) { return d.kode_tte === p.kode_tte && d.id_user_pemilik === u.id; });
      if (!dr) return { ok: false, error: { code: 'NOT_FOUND', message: 'Draf tidak ditemukan.' } };
      if (p.pdf_base64) memPdfStore[dr.kode_tte] = p.pdf_base64;
      dr.status_tte = 'VALID';
      dr.hash_sha256_signed = p.hash_sha256_signed || dr.hash_sha256_signed;
      dr.serial_sertifikat = p.serial_sertifikat || dr.serial_sertifikat;
      dr.file_id_drive = 'SIM-' + dr.kode_tte;
      dr.catatan_status = 'Disetujui & ditandatangani PKCS#7';
      saveDb(db);
      return { ok: true, data: dr };
    }

    if (action === 'doc.revoke' || action === 'doc.reactivate') {
      var targetDoc = db.docs.find(function (d) { return d.kode_tte === p.kode_tte && d.id_user_pemilik === u.id; });
      if (!targetDoc) return { ok: false, error: { code: 'NOT_FOUND', message: 'Dokumen tidak ditemukan.' } };
      targetDoc.status_tte = action === 'doc.revoke' ? 'DICABUT' : 'VALID';
      targetDoc.catatan_status = action === 'doc.revoke' ? ('Dicabut: ' + (p.alasan || '-')) : 'Diaktifkan kembali';
      if (action === 'doc.revoke' && p.kirim_notif && targetDoc.email_penerima) {
        db.notifs.push({
          antrian_id: 'ANT-RV-' + Date.now().toString().slice(-5),
          id_user_pemilik: u.id, kanal: 'EMAIL', tujuan: targetDoc.email_penerima,
          nama_penerima: targetDoc.nama_penerima || 'Penerima', event: 'TTE_DICABUT', ref_id: targetDoc.kode_tte,
          status: 'Terkirim', percobaan: 1, respon: 'Simulasi pemberitahuan pencabutan',
          dibuat_pada: new Date().toISOString().slice(0, 19).replace('T', ' '), dikirim_pada: new Date().toISOString().slice(0, 19).replace('T', ' ')
        });
      }
      saveDb(db);
      return { ok: true, data: targetDoc };
    }

    if (action === 'profil.list') {
      return { ok: true, data: db.profils.filter(function (pr) { return pr.id_user_pemilik === u.id; }).map(function (x) { return Object.assign({}, x, { has_cert: !!x.sertifikat_publik_pem }); }) };
    }

    if (action === 'profil.save') {
      var isDef = !!p.is_default;
      if (isDef) {
        db.profils.forEach(function (pr) { if (pr.id_user_pemilik === u.id) pr.is_default = false; });
      }
      if (p.id_profil) {
        var ep = db.profils.find(function (pr) { return pr.id_profil === p.id_profil && pr.id_user_pemilik === u.id; });
        if (!ep) return { ok: false, error: { code: 'FORBIDDEN', message: 'Profil tidak ditemukan.' } };
        Object.assign(ep, {
          nama_profil_pekerjaan: p.nama_profil_pekerjaan,
          nama_penandatangan: p.nama_penandatangan,
          jabatan: p.jabatan,
          instansi: p.instansi,
          lokasi_default: p.lokasi_default || 'Indonesia',
          is_default: isDef || ep.is_default
        });
        if (p.hapus_paraf) { ep.paraf_data_url = ''; ep.paraf_file_id = ''; }
        else if (p.paraf_base64) { ep.paraf_data_url = p.paraf_base64; ep.paraf_file_id = 'SIM-PARAF-' + Date.now(); }
        saveDb(db);
        return { ok: true, data: ep };
      }
      var newP = {
        id_profil: 'PRF-' + Date.now().toString().slice(-6),
        id_user_pemilik: u.id,
        nama_profil_pekerjaan: p.nama_profil_pekerjaan,
        nama_penandatangan: p.nama_penandatangan,
        jabatan: p.jabatan,
        instansi: p.instansi,
        lokasi_default: p.lokasi_default || 'Indonesia',
        paraf_file_id: p.paraf_base64 ? ('SIM-PARAF-' + Date.now()) : '',
        paraf_data_url: p.paraf_base64 || '',
        sertifikat_publik_pem: '',
        encrypted_key_bundle: '',
        serial_sertifikat: '',
        valid_until: '',
        is_default: isDef
      };
      db.profils.push(newP);
      saveDb(db);
      return { ok: true, data: newP };
    }

    if (action === 'profil.delete') {
      var mine = db.profils.filter(function (pr) { return pr.id_user_pemilik === u.id; });
      if (mine.length <= 1) return { ok: false, error: { code: 'VALIDATION', message: 'Minimal harus tersisa 1 profil pekerjaan.' } };
      db.profils = db.profils.filter(function (pr) { return !(pr.id_profil === p.id_profil && pr.id_user_pemilik === u.id); });
      saveDb(db);
      return { ok: true, data: { deleted: true } };
    }

    if (action === 'profil.saveCert') {
      var pc = db.profils.find(function (pr) { return pr.id_profil === p.id_profil && pr.id_user_pemilik === u.id; });
      if (!pc) return { ok: false, error: { code: 'FORBIDDEN', message: 'Profil tidak ditemukan.' } };
      pc.sertifikat_publik_pem = p.sertifikat_publik_pem;
      pc.encrypted_key_bundle = p.encrypted_key_bundle;
      pc.serial_sertifikat = p.serial_sertifikat;
      pc.valid_until = p.valid_until;
      saveDb(db);
      return { ok: true, data: { saved: true, serial_sertifikat: pc.serial_sertifikat } };
    }

    if (action === 'profil.getParaf') {
      var pf = db.profils.find(function (pr) { return pr.id_profil === p.id_profil && pr.id_user_pemilik === u.id; });
      return { ok: true, data: { dataUrl: (pf && pf.paraf_data_url) || '' } };
    }

    if (action === 'log.list') {
      return { ok: true, data: db.logs.filter(function (l) { return l.id_user_pemilik === u.id; }).slice().reverse() };
    }
    if (action === 'notif.list') {
      return { ok: true, data: db.notifs.filter(function (n) { return n.id_user_pemilik === u.id && (!p.status || p.status === 'ALL' || n.status === p.status); }).slice().reverse() };
    }
    if (action === 'notif.resend') {
      if (p.antrian_id) {
        var an = db.notifs.find(function (n) { return n.antrian_id === p.antrian_id && n.id_user_pemilik === u.id; });
        if (an) { an.status = 'Terkirim'; an.respon = 'Dikirim ulang (simulasi)'; saveDb(db); }
      }
      return { ok: true, data: { queued: 1 } };
    }
    if (action === 'notif.cancel') {
      var ac = db.notifs.find(function (n) { return n.antrian_id === p.antrian_id && n.id_user_pemilik === u.id; });
      if (ac) { ac.status = 'Batal'; saveDb(db); }
      return { ok: true, data: { cancelled: true } };
    }
    if (action === 'notif.kuras') return { ok: true, data: { diproses: 0 } };

    if (action === 'crm.list') return { ok: true, data: db.crm.filter(function (c) { return c.id_user_pemilik === u.id; }).slice().reverse() };
    if (action === 'crm.save') {
      if (p.kontak_id) {
        var ec = db.crm.find(function (c) { return c.kontak_id === p.kontak_id && c.id_user_pemilik === u.id; });
        if (ec) Object.assign(ec, p);
      } else {
        db.crm.push(Object.assign({ kontak_id: 'KTK-' + Date.now().toString().slice(-6), id_user_pemilik: u.id, jumlah_pesan: 0, opt_out: 'TIDAK' }, p));
      }
      saveDb(db);
      return { ok: true, data: { saved: true } };
    }
    if (action === 'crm.delete') {
      db.crm = db.crm.filter(function (c) { return !(c.kontak_id === p.kontak_id && c.id_user_pemilik === u.id); });
      saveDb(db);
      return { ok: true, data: { deleted: true } };
    }

    if (action === 'de.list') return { ok: true, data: db.deTemplates.filter(function (t) { return t.id_user_pemilik === u.id; }) };
    if (action === 'de.scan') {
      var nt = {
        id: 'DET-' + Date.now().toString().slice(-5),
        id_user_pemilik: u.id,
        kode: p.kode || 'TPL-' + Date.now().toString().slice(-3),
        nama: p.nama || 'Template Google Docs (Simulasi)',
        engine: 'docs',
        file_id: p.file_id || 'SIM_ID',
        bidang: [
          { key: 'NAMA_TUJUAN', label: 'NAMA TUJUAN', tipe: 'text', modifier: '' },
          { key: 'ISI_POKOK', label: 'ISI POKOK', tipe: 'textarea', modifier: '' }
        ],
        diperbarui: new Date().toISOString().slice(0, 19).replace('T', ' ')
      };
      db.deTemplates.push(nt);
      saveDb(db);
      return { ok: true, data: nt };
    }
    if (action === 'de.delete') {
      db.deTemplates = db.deTemplates.filter(function (t) { return !(t.id === p.id && t.id_user_pemilik === u.id); });
      saveDb(db);
      return { ok: true, data: { deleted: true } };
    }

    if (action === 'resi.list') {
      return { ok: true, data: db.resiTemplates[u.id] || [{ id: 'ST-DEFAULT', nama: 'Resi Bukti TTE Standar', lebar_mm: 58, isi: DEFAULT_RESI, versi: 1 }] };
    }
    if (action === 'resi.save' || action === 'resi.reset') {
      var isi = action === 'resi.reset' ? DEFAULT_RESI : p.isi;
      db.resiTemplates[u.id] = [{ id: 'ST-' + u.id, nama: p.nama || 'Resi Bukti TTE', lebar_mm: Number(p.lebar_mm) === 80 ? 80 : 58, isi: isi, versi: 2 }];
      saveDb(db);
      return { ok: true, data: db.resiTemplates[u.id][0] };
    }

    if (action === 'reminder.preview') {
      var drafts = db.docs.filter(function (d) { return d.id_user_pemilik === u.id && d.status_tte === 'MENUNGGU'; }).map(function (d) {
        return { kunci: 'DRAFT|' + d.kode_tte, jenis: 'REMINDER_DRAFT', ref_id: d.kode_tte, judul: d.perihal, keterangan: 'Draf nomor ' + d.nomor_surat + ' menunggu ditandatangani.', sudahDikirimHariIni: false };
      });
      return { ok: true, data: drafts };
    }
    if (action === 'reminder.run') return { ok: true, data: { queued: 1, logged: 1 } };

    if (action === 'migrasi.pindai' || action === 'migrasi.jalankan') {
      if (!p.source_id) return { ok: false, error: { code: 'VALIDATION', message: 'Masukkan ID Spreadsheet SignVerify lama.' } };
      return {
        ok: true,
        data: {
          dryRun: action === 'migrasi.pindai',
          sumberNama: 'Spreadsheet SignVerify Lama (Simulasi)',
          dokumen: { inserted: 2, updated: 0, skipped: 1 },
          log: { inserted: 3, updated: 0, skipped: 0 }
        }
      };
    }

    if (action === 'pengaturan.simpan') {
      db.settings[u.id] = { NOTIF_WA_AKTIF: p.notif_wa_aktif ? 'YA' : 'TIDAK', NOTIF_EMAIL_AKTIF: p.notif_email_aktif ? 'YA' : 'TIDAK', matriks: p.matriks || ownerSettings(db, u.id).matriks };
      saveDb(db);
      return { ok: true, data: { saved: true } };
    }
    if (action === 'rahasia.simpan') {
      db.rahasia[p.kunci] = p.nilai === '__HAPUS__' ? '' : p.nilai;
      saveDb(db);
      return { ok: true, data: { saved: true, kunci: p.kunci, masked: p.nilai === '__HAPUS__' ? '' : 'SIM••••••OK' } };
    }
    if (action === 'sistem.segarkanCache') return { ok: true, data: { ok: true } };
    if (action === 'user.list') return { ok: true, data: db.users.filter(function (x) { return x.id === u.id || x.role === 'operator'; }) };
    if (action === 'user.save') {
      var nu = { id: 'USR-OP-' + Date.now().toString().slice(-4), username: p.username, nama_lengkap: p.nama_lengkap, role: 'operator', status: 'AKTIF', created_at: new Date().toISOString().slice(0, 19).replace('T', ' ') };
      db.users.push(nu);
      saveDb(db);
      return { ok: true, data: nu };
    }

    return { ok: false, error: { code: 'NOT_FOUND', message: 'Aksi tidak dikenal: ' + action } };
  }

  global.DemoMock = {
    handle: function (req) {
      return new Promise(function (resolve) {
        var t0 = Date.now();
        setTimeout(function () {
          var db = loadDb();
          if (req.action === 'batch') {
            var calls = (req.payload && req.payload.calls) || [];
            resolve({
              ok: true,
              data: calls.map(function (c) { return execOne(db, c.action, req.token, c.payload); }),
              ms: Date.now() - t0,
              v: '1.0.0-sim'
            });
            return;
          }
          var payload = Object.assign({}, req.payload || {});
          var sesudah = payload._sesudah;
          delete payload._sesudah;
          var res = execOne(db, req.action, req.token, payload);
          if (res.ok && sesudah && Array.isArray(sesudah)) {
            var tok = (res.data && res.data.token) || req.token;
            res.sesudah = sesudah.map(function (c) { return execOne(db, c[0], tok, c[1]); });
          }
          res.ms = Date.now() - t0;
          res.v = '1.0.0-sim';
          resolve(res);
        }, 35);
      });
    }
  };
})(window);
