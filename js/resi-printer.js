// Adaptasi gas-struk-resi-printer: engine direktif 58/80mm, pratinjau HTML, ESC/POS Web Bluetooth, RawBT, PNG, & wa.me.
(function (global) {
  'use strict';

  function escHtml(s) {
    return String(s || '').replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function applyVar(tpl, data) {
    var out = String(tpl || '').replace(/\{\{\?(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, function (_m, k, inner) {
      return data[k] ? inner : '';
    });
    return out.replace(/\{\{(\w+)(?:\|(\w+))?\}\}/g, function (_m, k, mod) {
      var val = data[k] !== undefined && data[k] !== null ? String(data[k]) : '';
      if (mod === 'kapital') return val.toUpperCase();
      if (mod === 'kecil') return val.toLowerCase();
      return val;
    });
  }

  function buildDataDict(doc, verifyUrl) {
    var hash = String(doc.hash_sha256_signed || '');
    return {
      INSTANSI: doc.instansi || 'Autentika TTE',
      KODE_TTE: doc.kode_tte || '-',
      NOMOR_SURAT: doc.nomor_surat || '-',
      PERIHAL: doc.perihal || '-',
      PENANDATANGAN: doc.nama_penandatangan || '-',
      JABATAN: doc.jabatan_penandatangan || '-',
      TANGGAL: doc.tanggal_terbit || '-',
      STATUS: doc.status_tte || 'VALID',
      PENERIMA: doc.nama_penerima || '',
      URL_VERIFIKASI: verifyUrl || (global.CryptoPdf ? global.CryptoPdf.buildVerificationUrl(doc.kode_tte) : ''),
      HASH_PENDEK: hash ? ('SHA256: ' + hash.slice(0, 18) + '...') : 'SHA256: -'
    };
  }

  function parseLines(templateText, data, widthMm) {
    var cols = Number(widthMm) === 80 ? 48 : 32;
    var rendered = applyVar(templateText, data);
    var lines = rendered.split(/\r?\n/);
    var ops = [];

    lines.forEach(function (raw) {
      var l = raw.trim();
      if (!l || l.indexOf('//') === 0) return;
      if (l === '[-]') { ops.push({ type: 'rule', char: '-', cols: cols }); return; }
      if (l === '[=]') { ops.push({ type: 'rule', char: '=', cols: cols }); return; }
      if (l === '[FEED]') { ops.push({ type: 'feed' }); return; }
      if (l === '[CUT]') { ops.push({ type: 'cut' }); return; }
      if (l.indexOf('[QR]') === 0 || l.indexOf('[C][QR]') === 0) {
        var qrVal = l.replace(/^\[C\]/, '').slice(4).trim() || data.URL_VERIFIKASI;
        ops.push({ type: 'qr', text: qrVal });
        return;
      }
      if (l.indexOf('[LR]') === 0) {
        var parts = l.slice(4).split('||');
        ops.push({ type: 'lr', left: (parts[0] || '').trim(), right: (parts[1] || '').trim(), cols: cols });
        return;
      }
      var align = 'left';
      var bold = false;
      var big = false;
      var box = false;
      var text = l;
      while (/^\[(C|L|R|B|2|BOX)\]/.test(text)) {
        var tag = text.match(/^\[(C|L|R|B|2|BOX)\]/)[1];
        text = text.slice(tag.length + 2);
        if (tag === 'C') align = 'center';
        else if (tag === 'R') align = 'right';
        else if (tag === 'L') align = 'left';
        else if (tag === 'B') bold = true;
        else if (tag === '2') big = true;
        else if (tag === 'BOX') box = true;
      }
      ops.push({ type: 'text', align: align, bold: bold, big: big, box: box, text: text.trim() });
    });
    return ops;
  }

  function renderHtmlPreview(templateText, doc, widthMm) {
    var data = buildDataDict(doc);
    var ops = parseLines(templateText, data, widthMm);
    var clsWidth = Number(widthMm) === 80 ? 'resi-80' : 'resi-58';
    var chunks = ['<div class="resi-paper ' + clsWidth + '" id="resi-preview-sheet">'];

    ops.forEach(function (op) {
      if (op.type === 'rule') {
        chunks.push('<div class="resi-rule">' + op.char.repeat(op.cols) + '</div>');
      } else if (op.type === 'lr') {
        chunks.push('<div class="resi-lr"><span>' + escHtml(op.left) + '</span><span>' + escHtml(op.right) + '</span></div>');
      } else if (op.type === 'qr') {
        var src = global.CryptoPdf ? global.CryptoPdf.makeQrCanvasDataUrl(op.text, 160) : '';
        chunks.push('<div class="resi-qr"><img src="' + src + '" width="136" height="136" alt="QR verifikasi dokumen ' + escHtml(doc.kode_tte) + '"/></div>');
      } else if (op.type === 'feed') {
        chunks.push('<div class="resi-feed"></div>');
      } else if (op.type === 'text') {
        var cls = 'resi-line resi-' + op.align + (op.bold ? ' resi-bold' : '') + (op.big ? ' resi-big' : '') + (op.box ? ' resi-box' : '');
        chunks.push('<div class="' + cls + '">' + escHtml(op.text) + '</div>');
      }
    });
    chunks.push('</div>');
    return chunks.join('');
  }

  function buildPlainText(templateText, doc, widthMm) {
    var data = buildDataDict(doc);
    var ops = parseLines(templateText, data, widthMm);
    var out = [];
    ops.forEach(function (op) {
      if (op.type === 'rule') out.push(op.char.repeat(Math.min(28, op.cols)));
      else if (op.type === 'lr') out.push(op.left + ': ' + op.right);
      else if (op.type === 'qr') out.push('Link Verifikasi: ' + op.text);
      else if (op.type === 'text') out.push(op.text);
    });
    return out.join('\n');
  }

  function buildEscPosBytes(templateText, doc, widthMm) {
    var data = buildDataDict(doc);
    var ops = parseLines(templateText, data, widthMm);
    var bytes = [0x1B, 0x40]; // ESC @ init
    var pushStr = function (s) {
      for (var i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i) & 0x7f);
    };

    ops.forEach(function (op) {
      if (op.type === 'rule') {
        bytes.push(0x1B, 0x61, 0x00);
        pushStr(op.char.repeat(op.cols) + '\n');
      } else if (op.type === 'lr') {
        bytes.push(0x1B, 0x61, 0x00);
        var gap = Math.max(1, op.cols - op.left.length - op.right.length);
        pushStr(op.left + ' '.repeat(gap) + op.right + '\n');
      } else if (op.type === 'text') {
        var al = op.align === 'center' ? 1 : (op.align === 'right' ? 2 : 0);
        bytes.push(0x1B, 0x61, al);
        bytes.push(0x1B, 0x45, op.bold ? 1 : 0);
        pushStr(op.text + '\n');
        bytes.push(0x1B, 0x45, 0);
      } else if (op.type === 'qr') {
        bytes.push(0x1B, 0x61, 0x01);
        var qLen = op.text.length + 3;
        var pL = qLen & 0xff;
        var pH = (qLen >> 8) & 0xff;
        bytes.push(0x1D, 0x28, 0x6B, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);
        bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x43, 0x05);
        bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x45, 0x31);
        bytes.push(0x1D, 0x28, 0x6B, pL, pH, 0x31, 0x50, 0x30);
        pushStr(op.text);
        bytes.push(0x1D, 0x28, 0x6B, 0x03, 0x00, 0x31, 0x51, 0x30);
        pushStr('\n');
      } else if (op.type === 'feed') {
        pushStr('\n\n');
      } else if (op.type === 'cut') {
        bytes.push(0x1D, 0x56, 0x42, 0x00);
      }
    });
    return new Uint8Array(bytes);
  }

  async function printWebBluetooth(templateText, doc, widthMm) {
    if (!navigator.bluetooth) {
      throw new Error('Web Bluetooth tidak tersedia di browser ini. Gunakan Cetak Browser atau RawBT.');
    }
    var device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2']
    });
    var server = await device.gatt.connect();
    var services = await server.getPrimaryServices();
    var targetChar = null;
    for (var i = 0; i < services.length && !targetChar; i++) {
      var chars = await services[i].getCharacteristics();
      for (var j = 0; j < chars.length; j++) {
        if (chars[j].properties.write || chars[j].properties.writeWithoutResponse) {
          targetChar = chars[j];
          break;
        }
      }
    }
    if (!targetChar) throw new Error('Karakteristik tulis printer ESC/POS tidak ditemukan.');
    var payload = buildEscPosBytes(templateText, doc, widthMm);
    var chunk = 128;
    for (var offset = 0; offset < payload.length; offset += chunk) {
      await targetChar.writeValue(payload.slice(offset, offset + chunk));
    }
    return true;
  }

  function buildRawBtLink(templateText, doc, widthMm) {
    var bytes = buildEscPosBytes(templateText, doc, widthMm);
    var b64 = global.CryptoPdf ? global.CryptoPdf.uint8ToBase64(bytes) : '';
    return 'rawbt:base64,' + b64;
  }

  function exportResiPng(templateText, doc, widthMm) {
    var data = buildDataDict(doc);
    var ops = parseLines(templateText, data, widthMm);
    var w = Number(widthMm) === 80 ? 480 : 360;
    var canvas = document.createElement('canvas');
    var estH = 120 + ops.length * 24 + 170;
    canvas.width = w;
    canvas.height = estH;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, estH);
    ctx.fillStyle = '#18182E';

    var y = 34;
    var qrPromises = [];
    ops.forEach(function (op) {
      if (op.type === 'rule') {
        ctx.font = '13px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(op.char.repeat(Math.floor((w - 32) / 8)), 16, y);
        y += 20;
      } else if (op.type === 'lr') {
        ctx.font = '13px monospace';
        ctx.textAlign = 'left';
        ctx.fillText(op.left, 16, y);
        ctx.textAlign = 'right';
        ctx.fillText(op.right, w - 16, y);
        y += 22;
      } else if (op.type === 'text') {
        ctx.font = (op.bold ? 'bold ' : '') + (op.big ? '18px' : '13px') + ' monospace';
        ctx.textAlign = op.align;
        var x = op.align === 'center' ? w / 2 : (op.align === 'right' ? w - 16 : 16);
        ctx.fillText(op.text.slice(0, 44), x, y);
        y += op.big ? 26 : 21;
      } else if (op.type === 'qr' && global.CryptoPdf) {
        var qrY = y + 6;
        var src = global.CryptoPdf.makeQrCanvasDataUrl(op.text, 150);
        qrPromises.push(new Promise(function (resolve) {
          var img = new Image();
          img.onload = function () {
            ctx.drawImage(img, Math.round((w - 150) / 2), qrY, 150, 150);
            resolve();
          };
          img.src = src;
        }));
        y += 168;
      } else if (op.type === 'feed') {
        y += 16;
      }
    });

    return Promise.all(qrPromises).then(function () {
      var cropped = document.createElement('canvas');
      cropped.width = w;
      cropped.height = Math.min(estH, y + 24);
      cropped.getContext('2d').drawImage(canvas, 0, 0);
      return cropped.toDataURL('image/png');
    });
  }

  global.ResiPrinter = {
    renderHtmlPreview: renderHtmlPreview,
    buildPlainText: buildPlainText,
    printWebBluetooth: printWebBluetooth,
    buildRawBtLink: buildRawBtLink,
    exportResiPng: exportResiPng
  };
})(window);
