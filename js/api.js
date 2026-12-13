// Klien API gas-scale-turbo2: POST text/plain tanpa preflight, batcher, SWR sessionStorage, _sesudah, prefetch.
(function (global) {
  'use strict';

  var BACA = {};
  'auth.boot dash.data doc.list profil.list profil.getParaf profil.getPublicCert doc.getPdf verify.public log.list notif.list crm.list de.list resi.list resi.verify reminder.preview user.list migrasi.pindai'
    .split(/\s+/).forEach(function (a) { if (a) BACA[a] = 1; });

  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments;
      var self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  function hashData(d) {
    var s = JSON.stringify(d || '');
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return h;
  }

  function jeda(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function ApiError(code, message, fields) {
    this.code = code || 'SERVER';
    this.message = message || 'Terjadi kesalahan saat menghubungi server.';
    this.fields = fields || null;
  }
  ApiError.prototype = Object.create(Error.prototype);

  var Sesi = {
    uid: 'guest',
    token: '',
    me: null,
    onExpire: null,
    muatDariStorage: function () {
      try {
        var raw = sessionStorage.getItem('autentika_sesi');
        if (!raw) return false;
        var o = JSON.parse(raw);
        if (!o || !o.token || !o.me) return false;
        this.token = o.token;
        this.me = o.me;
        this.uid = o.me.id || 'guest';
        API.token = o.token;
        return true;
      } catch (err) {
        return false;
      }
    },
    simpan: function (token, me) {
      this.token = token;
      this.me = me;
      this.uid = (me && me.id) || 'guest';
      API.token = token;
      try {
        sessionStorage.setItem('autentika_sesi', JSON.stringify({ token: token, me: me }));
      } catch (err) {
        console.warn('Penyimpanan sesi dibatasi peramban:', err);
      }
    },
    simpanToken: function (tokenBaru) {
      if (!tokenBaru) return;
      this.token = tokenBaru;
      API.token = tokenBaru;
      try {
        var raw = sessionStorage.getItem('autentika_sesi');
        if (raw) {
          var o = JSON.parse(raw);
          o.token = tokenBaru;
          sessionStorage.setItem('autentika_sesi', JSON.stringify(o));
        }
      } catch (err) {
        console.warn('Gagal memperbarui token di sessionStorage:', err);
      }
    },
    simpanBoot: function (bootData) {
      try {
        sessionStorage.setItem('autentika_boot_' + this.uid, JSON.stringify(bootData));
      } catch (err) {
        console.warn('Gagal menyimpan cache boot:', err);
      }
    },
    bootTersimpan: function () {
      try {
        var raw = sessionStorage.getItem('autentika_boot_' + this.uid);
        return raw ? JSON.parse(raw) : null;
      } catch (err) {
        return null;
      }
    },
    hapus: function () {
      var prevUid = this.uid;
      this.token = '';
      this.me = null;
      this.uid = 'guest';
      API.token = '';
      Data.hapusSemua(prevUid);
      try {
        sessionStorage.removeItem('autentika_sesi');
        sessionStorage.removeItem('autentika_boot_' + prevUid);
      } catch (err) {
        console.warn('Gagal membersihkan sessionStorage saat keluar:', err);
      }
    },
    berakhir: function (pesan) {
      this.hapus();
      if (typeof this.onExpire === 'function') this.onExpire(pesan || 'Sesi berakhir. Silakan masuk kembali.');
    }
  };

  var API = {
    token: '',
    putus: false,
    lastMs: 0,
    versiServer: '',
    isMockMode: function () {
      var cfg = global.APP_CONFIG || {};
      var url = String(cfg.GAS_API_URL || '').trim();
      return !url || url.indexOf('TEMPEL_URL') > -1 || cfg.USE_MOCK === true;
    },
    panggil: function (action, payload, opsi) {
      opsi = opsi || {};
      var self = this;
      var req = { action: action, token: this.token, payload: Object.assign({}, payload || {}) };
      if (opsi.sesudah) req.payload._sesudah = opsi.sesudah;

      var promise;
      if (this.isMockMode() && global.DemoMock) {
        promise = global.DemoMock.handle(req);
      } else {
        promise = this._kirim(req, opsi, 0);
      }

      return promise.then(function (res) {
        if (res.tokenBaru) { self.token = res.tokenBaru; Sesi.simpanToken(res.tokenBaru); }
        if (res.ms != null) self.lastMs = res.ms;
        if (res.v) self.versiServer = res.v;
        if (res.nq > 0) kurasNotif();
        if (!res.ok) {
          var er = res.error || {};
          if (er.code === 'AUTH_REQUIRED' && action !== 'auth.login') Sesi.berakhir(er.message);
          throw new ApiError(er.code, er.message || res.message, er.fields);
        }
        if (!BACA[action] && action !== 'batch') {
          Data.setelahTulis(opsi.sesudah, res.sesudah);
        }
        return opsi.lengkap ? res : res.data;
      }, function (err) {
        throw err instanceof ApiError ? err : new ApiError('JARINGAN', (err && err.message) || 'Koneksi gagal.');
      });
    },
    _kirim: function (req, opsi, coba) {
      var self = this;
      var cfg = global.APP_CONFIG || {};
      var ctrl = global.AbortController ? new AbortController() : null;
      var batas = setTimeout(function () { if (ctrl) ctrl.abort(); }, opsi.batasMs || 45000);
      var bolehUlang = !!BACA[req.action] || req.action === 'batch';

      return fetch(cfg.GAS_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(req),
        redirect: 'follow',
        signal: ctrl ? ctrl.signal : undefined
      })
        .then(function (r) {
          clearTimeout(batas);
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.text();
        })
        .then(function (t) {
          try { return JSON.parse(t); }
          catch (err) { throw new Error('Respons server bukan JSON. Periksa URL /exec dan akses Siapa saja.'); }
        })
        .then(function (res) {
          self.putus = false;
          if (!res.ok && res.error && res.error.code === 'SERVER_BUSY' && coba < 2) {
            return jeda(700 * (coba + 1)).then(function () { return self._kirim(req, opsi, coba + 1); });
          }
          return res;
        }, function (err) {
          clearTimeout(batas);
          if (bolehUlang && coba < 2) {
            return jeda(600 * (coba + 1)).then(function () { return self._kirim(req, opsi, coba + 1); });
          }
          self.putus = true;
          throw new ApiError(
            'JARINGAN',
            err && err.name === 'AbortError'
              ? 'Server tidak merespons dalam batas waktu. Coba lagi.'
              : 'Tidak dapat terhubung ke server GAS.'
          );
        });
    },
    hangatkan: function (lingkup) {
      if (this.isMockMode()) return;
      var cfg = global.APP_CONFIG || {};
      try {
        var k = 'warm_' + lingkup;
        var t = Number(sessionStorage.getItem(k) || '0');
        if (Date.now() - t < 240000) return;
        sessionStorage.setItem(k, String(Date.now()));
        fetch(cfg.GAS_API_URL + '?w=' + encodeURIComponent(lingkup), { mode: 'no-cors' }).catch(function (err) {
          console.warn('Pemanasan server dilewati:', err);
        });
      } catch (err) {
        console.warn('Gagal mencatat waktu pemanasan:', err);
      }
    }
  };

  var kurasNotif = debounce(function () {
    API.panggil('notif.kuras', {}, { diam: true }).catch(function (err) {
      console.warn('Kuras antrean latar tertunda:', err);
    });
  }, 600);

  var Data = {
    c: {},
    inflight: {},
    epoch: 0,
    dipakai: {},
    antre: null,
    SEGAR: 30000,
    onSilentUpdate: null,
    kunci: function (a, p) { return a + '|' + JSON.stringify(p || {}); },
    ambil: function (a, p, opsi) {
      opsi = opsi || {};
      var k = this.kunci(a, p);
      var e = this.c[k];
      var segar = opsi.ttl == null ? this.SEGAR : opsi.ttl;
      this.dipakai[k] = 1;
      if (e && !opsi.paksa && !e.tulis) {
        if (e.basi || (Date.now() - e.t) > segar) {
          this._jaringan(a, p, k, true);
        }
        return Promise.resolve(e.d);
      }
      return this._jaringan(a, p, k, false, opsi.paksa);
    },
    _jaringan: function (a, p, k, latar, fresh) {
      var self = this;
      var ep = this.epoch;
      if (this.inflight[k]) return this.inflight[k];
      var payload = Object.assign({}, p || {});
      if (fresh) payload._fresh = true;

      var pr = this._antre(a, payload, latar).then(function (d) {
        delete self.inflight[k];
        if (ep !== self.epoch && latar) return d;
        var lama = self.c[k];
        var h = hashData(d);
        self.c[k] = { d: d, t: Date.now(), h: h };
        self.simpanSesi();
        if (latar && lama && lama.h !== h && self.dipakai[k] && typeof self.onSilentUpdate === 'function') {
          self.onSilentUpdate();
        }
        return d;
      }, function (er) {
        delete self.inflight[k];
        if (latar) return null;
        throw er;
      });
      this.inflight[k] = pr;
      return pr;
    },
    _antre: function (a, p, diam) {
      var self = this;
      return new Promise(function (ok, gagal) {
        if (!self.antre) {
          self.antre = [];
          setTimeout(function () { self._kirimAntre(); }, 0);
        }
        self.antre.push({ a: a, p: p, ok: ok, gagal: gagal, diam: diam });
      });
    },
    _kirimAntre: function () {
      var q = this.antre;
      this.antre = null;
      while (q && q.length) {
        var paket = q.splice(0, 10);
        if (paket.length === 1) {
          var j = paket[0];
          API.panggil(j.a, j.p, { diam: j.diam }).then(j.ok, j.gagal);
          continue;
        }
        (function (grp) {
          API.panggil('batch', {
            calls: grp.map(function (item) { return { action: item.a, payload: item.p }; })
          }, { diam: grp.every(function (item) { return item.diam; }) })
            .then(function (hasil) {
              grp.forEach(function (item, idx) {
                var r = hasil[idx] || {};
                if (r.tokenBaru) { API.token = r.tokenBaru; Sesi.simpanToken(r.tokenBaru); }
                if (r.ok) item.ok(r.data);
                else {
                  if (r.error && r.error.code === 'AUTH_REQUIRED') Sesi.berakhir(r.error.message);
                  item.gagal(new ApiError((r.error || {}).code, (r.error || {}).message));
                }
              });
            }, function (er) {
              grp.forEach(function (item) { item.gagal(er); });
            });
        })(paket);
      }
    },
    setelahTulis: function (minta, hasil) {
      this.epoch++;
      var c = this.c;
      var self = this;
      Object.keys(c).forEach(function (k) { c[k].basi = true; c[k].tulis = true; });
      (hasil || []).forEach(function (r, i) {
        var q = minta && minta[i];
        if (r && r.ok && q) {
          self.c[self.kunci(q[0], q[1])] = { d: r.data, t: Date.now(), h: hashData(r.data) };
        }
      });
      this.simpanSesi();
    },
    hapusSemua: function (uidOverride) {
      this.c = {};
      this.inflight = {};
      this.dipakai = {};
      this.epoch++;
      try {
        sessionStorage.removeItem('autentika_swr_' + (uidOverride || Sesi.uid));
      } catch (err) {
        console.warn('Gagal menghapus cache SWR:', err);
      }
    },
    prefetch: function (daftar, segera) {
      var self = this;
      var run = function () {
        (daftar || []).forEach(function (x) {
          var k = self.kunci(x[0], x[1]);
          if (!self.c[k] && !self.inflight[k]) self._jaringan(x[0], x[1] || {}, k, true);
        });
      };
      if (segera) run();
      else if (global.requestIdleCallback) global.requestIdleCallback(run, { timeout: 2000 });
      else setTimeout(run, 800);
    },
    simpanSesi: debounce(function () {
      try {
        var out = {};
        Object.keys(Data.c)
          .sort(function (a, b) { return Data.c[b].t - Data.c[a].t; })
          .slice(0, 30)
          .forEach(function (k) { out[k] = Data.c[k]; });
        sessionStorage.setItem('autentika_swr_' + Sesi.uid, JSON.stringify(out));
      } catch (err) {
        console.warn('Kuota sessionStorage SWR penuh:', err);
      }
    }, 800),
    pulihkanSesi: function () {
      try {
        var o = JSON.parse(sessionStorage.getItem('autentika_swr_' + Sesi.uid) || '{}');
        Object.keys(o).forEach(function (k) { o[k].basi = true; Data.c[k] = o[k]; });
      } catch (err) {
        console.warn('Gagal memulihkan cache SWR:', err);
      }
    }
  };

  global.Sesi = Sesi;
  global.API = API;
  global.Data = Data;
  global.Q = function (a, p, o) { return Data.ambil(a, p, o); };
  global.T = function (a, p, o) { return API.panggil(a, p, o); };
  global.ApiError = ApiError;
  global.hashData = hashData;
  global.debounce = debounce;
})(window);
