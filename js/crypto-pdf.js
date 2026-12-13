// Mesin kriptografi PDF ISO 32000-1 (PKCS#7 Detached, X.509 RSA-2048, AES-GCM vault, forensik ByteRange, rekap PDF).
(function (global) {
  'use strict';

  function bytesToLatin1(bytes) {
    var str = '';
    var chunk = 8192;
    for (var i = 0; i < bytes.length; i += chunk) {
      str += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return str;
  }

  function latin1ToBytes(str) {
    var out = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
    return out;
  }

  function writeAscii(bytes, offset, str) {
    for (var i = 0; i < str.length; i++) bytes[offset + i] = str.charCodeAt(i) & 0xff;
  }

  function uint8ToBase64(bytes) {
    return btoa(bytesToLatin1(bytes));
  }

  function base64ToUint8(b64) {
    var clean = String(b64 || '').replace(/^data:[^;]+;base64,/, '');
    return latin1ToBytes(atob(clean));
  }

  async function computeSha256Hex(uint8) {
    var buf = await crypto.subtle.digest('SHA-256', uint8);
    return Array.from(new Uint8Array(buf)).map(function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }

  // Enkripsi kunci privat RSA-2048 dengan PBKDF2 + AES-GCM 256-bit sebelum dikirim ke server.
  async function encryptPrivateKey(privateKeyPem, pin) {
    var enc = new TextEncoder();
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var baseKey = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveKey']);
    var aesKey = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: 120000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );
    var cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, aesKey, enc.encode(privateKeyPem));
    return JSON.stringify({
      v: 1,
      alg: 'PBKDF2-SHA256-AES256GCM',
      iter: 120000,
      salt: uint8ToBase64(salt),
      iv: uint8ToBase64(iv),
      ct: uint8ToBase64(new Uint8Array(cipherBuf))
    });
  }

  async function decryptPrivateKey(bundleStr, pin) {
    var bundle = typeof bundleStr === 'string' ? JSON.parse(bundleStr) : bundleStr;
    var enc = new TextEncoder();
    var salt = base64ToUint8(bundle.salt);
    var iv = base64ToUint8(bundle.iv);
    var ct = base64ToUint8(bundle.ct);
    var baseKey = await crypto.subtle.importKey('raw', enc.encode(String(pin)), 'PBKDF2', false, ['deriveKey']);
    var aesKey = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt, iterations: bundle.iter || 120000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    try {
      var plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, aesKey, ct);
      return new TextDecoder().decode(plainBuf);
    } catch (err) {
      throw new Error('PIN sertifikat salah atau bundel kunci tidak valid.');
    }
  }

  async function generateProfileCertificate(profil, pin) {
    if (!global.forge) throw new Error('Pustaka kriptografi node-forge belum termuat.');
    if (!pin || String(pin).length < 6) throw new Error('PIN sertifikat minimal 6 karakter.');
    var pki = global.forge.pki;
    var keys = await new Promise(function (resolve, reject) {
      pki.rsa.generateKeyPair({ bits: 2048, workers: -1 }, function (err, kp) {
        if (err) reject(err);
        else resolve(kp);
      });
    });

    var cert = pki.createCertificate();
    cert.publicKey = keys.publicKey;
    var serialHex = Date.now().toString(16).toUpperCase() + Math.floor(Math.random() * 9000 + 1000).toString(16).toUpperCase();
    cert.serialNumber = serialHex;
    cert.validity.notBefore = new Date();
    cert.validity.notAfter = new Date();
    cert.validity.notAfter.setFullYear(cert.validity.notBefore.getFullYear() + 2);

    var attrs = [
      { name: 'commonName', value: profil.nama_penandatangan || 'Penandatangan' },
      { name: 'countryName', value: 'ID' },
      { name: 'organizationName', value: profil.instansi || 'Autentika TTE' },
      { shortName: 'OU', value: profil.jabatan || 'Penandatangan Elektronik' }
    ];
    cert.setSubject(attrs);
    cert.setIssuer(attrs);
    cert.setExtensions([
      { name: 'basicConstraints', cA: true },
      { name: 'keyUsage', keyCertSign: true, digitalSignature: true, nonRepudiation: true },
      { name: 'subjectKeyIdentifier' }
    ]);
    cert.sign(keys.privateKey, global.forge.md.sha256.create());

    var certPem = pki.certificateToPem(cert);
    var privPem = pki.privateKeyToPem(keys.privateKey);
    var encryptedBundle = await encryptPrivateKey(privPem, pin);

    return {
      sertifikat_publik_pem: certPem,
      encrypted_key_bundle: encryptedBundle,
      serial_sertifikat: serialHex,
      valid_until: cert.validity.notAfter.toISOString().slice(0, 10)
    };
  }

  function makeQrCanvasDataUrl(text, size) {
    size = size || 220;
    if (!global.qrcode) throw new Error('Pustaka qrcode-generator belum termuat.');
    var qr = global.qrcode(0, 'M');
    qr.addData(String(text || ''));
    qr.make();
    var count = qr.getModuleCount();
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    var pad = Math.round(size * 0.06);
    var cell = (size - pad * 2) / count;
    ctx.fillStyle = '#18182E';
    for (var r = 0; r < count; r++) {
      for (var c = 0; c < count; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect(Math.floor(pad + c * cell), Math.floor(pad + r * cell), Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
    return canvas.toDataURL('image/png');
  }

  function buildVerificationUrl(kodeTTE) {
    var cfgUrl = String((global.APP_CONFIG && global.APP_CONFIG.PUBLIC_URL) || '').replace(/\/+$/, '');
    var origin = cfgUrl || (global.location.origin !== 'null' ? (global.location.origin + global.location.pathname.replace(/\/index\.html$/, '')) : '');
    origin = origin.replace(/\/+$/, '');
    return origin ? (origin + '/?kode=' + encodeURIComponent(kodeTTE)) : ('?kode=' + encodeURIComponent(kodeTTE));
  }

  async function createQuickLetterPdf(meta) {
    if (!global.PDFLib) throw new Error('Pustaka pdf-lib belum termuat.');
    var PDFDocument = global.PDFLib.PDFDocument;
    var StandardFonts = global.PDFLib.StandardFonts;
    var rgb = global.PDFLib.rgb;

    var pdfDoc = await PDFDocument.create();
    var page = pdfDoc.addPage([595.28, 841.89]);
    var fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    var fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

    page.drawText(String(meta.instansi || 'DOKUMEN RESMI').toUpperCase().slice(0, 56), { x: 50, y: 785, size: 14, font: fontBold, color: rgb(0.09, 0.09, 0.18) });
    page.drawText(String(meta.jabatan || 'Dokumen Elektronik Resmi'), { x: 50, y: 767, size: 9.5, font: fontReg, color: rgb(0.36, 0.37, 0.48) });
    page.drawRectangle({ x: 50, y: 755, width: 495, height: 2.5, color: rgb(0.41, 0.36, 0.92) });

    page.drawText('Nomor   : ' + String(meta.nomorSurat || '-'), { x: 50, y: 720, size: 11, font: fontBold, color: rgb(0.09, 0.09, 0.18) });
    page.drawText('Perihal : ' + String(meta.perihal || '-'), { x: 50, y: 702, size: 11, font: fontBold, color: rgb(0.09, 0.09, 0.18) });
    page.drawText('Tanggal : ' + String(meta.tanggalTerbit || '-'), { x: 50, y: 684, size: 10, font: fontReg, color: rgb(0.29, 0.3, 0.4) });

    var paragraphs = String(meta.isiSurat || 'Dokumen ini diterbitkan dan ditandatangani secara elektronik.').split(/\n+/);
    var yPos = 642;
    paragraphs.forEach(function (para) {
      var words = para.trim().split(/\s+/);
      var line = '';
      words.forEach(function (w) {
        var test = line ? (line + ' ' + w) : w;
        if (test.length > 76) {
          if (yPos > 140) {
            page.drawText(line, { x: 50, y: yPos, size: 11, font: fontReg, color: rgb(0.15, 0.16, 0.24) });
            yPos -= 17;
          }
          line = w;
        } else {
          line = test;
        }
      });
      if (line && yPos > 140) {
        page.drawText(line, { x: 50, y: yPos, size: 11, font: fontReg, color: rgb(0.15, 0.16, 0.24) });
        yPos -= 24;
      }
    });

    page.drawText('Dokumen ini ditandatangani secara elektronik dengan standar PKCS#7 / X.509 ISO 32000-1.', {
      x: 50, y: 38, size: 8, font: fontReg, color: rgb(0.45, 0.47, 0.58)
    });
    return await pdfDoc.save({ useObjectStreams: false });
  }

  async function signPdfNativePKCS7(inputPdfBytes, meta, certPem, encryptedKeyBundle, pin) {
    if (!global.PDFLib || !global.forge) {
      throw new Error('Pustaka pdf-lib atau node-forge belum termuat.');
    }
    var privPem = await decryptPrivateKey(encryptedKeyBundle, pin);
    var PDFLib = global.PDFLib;
    var pdfDoc = await PDFLib.PDFDocument.load(inputPdfBytes, { ignoreEncryption: true });
    var pages = pdfDoc.getPages();
    var targetIdx = pages.length - 1;
    if (meta.targetPage && Number(meta.targetPage) >= 1 && Number(meta.targetPage) <= pages.length) {
      targetIdx = Number(meta.targetPage) - 1;
    }
    var targetPage = pages[targetIdx];
    var size = targetPage.getSize();
    var width = size.width;
    var height = size.height;

    var boxW = 248;
    var boxH = 78;
    var boxX = width - boxW - 36;
    var boxY = 58;
    if (meta.posisiQR === 'bottom-left') { boxX = 36; boxY = 58; }
    else if (meta.posisiQR === 'top-right') { boxX = width - boxW - 36; boxY = height - boxH - 36; }

    var isInvisible = meta.posisiQR === 'invisible';

    if (!isInvisible) {
      var verifyUrl = buildVerificationUrl(meta.kodeTTE);
      var qrDataUrl = makeQrCanvasDataUrl(verifyUrl, 200);
      var qrImage = await pdfDoc.embedPng(base64ToUint8(qrDataUrl));
      var fontBold = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);
      var fontReg = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);

      targetPage.drawRectangle({
        x: boxX, y: boxY, width: boxW, height: boxH,
        color: PDFLib.rgb(0.97, 0.97, 0.99),
        borderColor: PDFLib.rgb(0.41, 0.36, 0.92),
        borderWidth: 1.1
      });
      targetPage.drawRectangle({
        x: boxX, y: boxY, width: 4, height: boxH,
        color: PDFLib.rgb(0.41, 0.36, 0.92)
      });
      targetPage.drawImage(qrImage, { x: boxX + 10, y: boxY + 11, width: 56, height: 56 });

      if (meta.parafDataUrl && meta.includeParaf !== false) {
        try {
          var parafImg = await pdfDoc.embedPng(base64ToUint8(meta.parafDataUrl));
          targetPage.drawImage(parafImg, { x: boxX + boxW - 58, y: boxY + 26, width: 48, height: 28, opacity: 0.9 });
        } catch (err) {
          console.warn('Gambar paraf gagal disematkan, lanjut tanpa paraf:', err);
        }
      }

      var tx = boxX + 74;
      targetPage.drawText('DITANDATANGANI SECARA ELEKTRONIK', { x: tx, y: boxY + 61, size: 6.4, font: fontBold, color: PDFLib.rgb(0.41, 0.36, 0.92) });
      targetPage.drawText(String(meta.penandatangan || '').slice(0, 28), { x: tx, y: boxY + 47, size: 8.4, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
      targetPage.drawText(String(meta.jabatan || '').slice(0, 32), { x: tx, y: boxY + 35, size: 6.9, font: fontReg, color: PDFLib.rgb(0.29, 0.3, 0.4) });
      targetPage.drawText('Kode: ' + String(meta.kodeTTE || ''), { x: tx, y: boxY + 23, size: 7, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
      targetPage.drawText(String(meta.tanggalTerbit || '') + ' | PKCS#7 X.509', { x: tx, y: boxY + 11, size: 6.2, font: fontReg, color: PDFLib.rgb(0.45, 0.47, 0.58) });
    }

    pdfDoc.setTitle(String(meta.perihal || meta.kodeTTE));
    pdfDoc.setAuthor(String(meta.penandatangan || 'Autentika TTE'));
    pdfDoc.setSubject('TTE Resmi: ' + meta.kodeTTE + ' | ' + meta.nomorSurat);
    pdfDoc.setKeywords([meta.kodeTTE, meta.nomorSurat, 'Autentika TTE', 'PKCS#7', 'ISO 32000-1']);
    pdfDoc.setCreator('Autentika TTE v1.0.0 (ISO 32000-1)');

    var PLACEHOLDER_HEX_LEN = 16384;
    var now = new Date();
    var pad = function (n) { return String(n).padStart(2, '0'); };
    var pdfDate = 'D:' + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + "+08'00'";

    var brArr = PDFLib.PDFArray.withContext(pdfDoc.context);
    brArr.push(PDFLib.PDFNumber.of(0));
    brArr.push(PDFLib.PDFNumber.of(1111111111));
    brArr.push(PDFLib.PDFNumber.of(2222222222));
    brArr.push(PDFLib.PDFNumber.of(3333333333));

    var sigDict = pdfDoc.context.obj({
      Type: PDFLib.PDFName.of('Sig'),
      Filter: PDFLib.PDFName.of('Adobe.PPKLite'),
      SubFilter: PDFLib.PDFName.of('adbe.pkcs7.detached'),
      ByteRange: brArr,
      Contents: PDFLib.PDFHexString.of('0'.repeat(PLACEHOLDER_HEX_LEN)),
      Reason: PDFLib.PDFString.of('Ditandatangani secara elektronik (' + meta.kodeTTE + ') - ' + (meta.jabatan || '')),
      Location: PDFLib.PDFString.of(meta.lokasi || 'Indonesia'),
      Name: PDFLib.PDFString.of(meta.penandatangan || ''),
      M: PDFLib.PDFString.of(pdfDate)
    });
    var sigRef = pdfDoc.context.register(sigDict);

    var widgetDict = pdfDoc.context.obj({
      Type: PDFLib.PDFName.of('Annot'),
      Subtype: PDFLib.PDFName.of('Widget'),
      FT: PDFLib.PDFName.of('Sig'),
      Rect: isInvisible ? [0, 0, 0, 0] : [boxX, boxY, boxX + boxW, boxY + boxH],
      V: sigRef,
      T: PDFLib.PDFString.of('Autentika_TTE_' + meta.kodeTTE),
      F: 4,
      P: targetPage.ref
    });
    var widgetRef = pdfDoc.context.register(widgetDict);

    var existingAnnots = targetPage.node.lookup(PDFLib.PDFName.of('Annots'));
    if (existingAnnots && existingAnnots instanceof PDFLib.PDFArray) {
      existingAnnots.push(widgetRef);
    } else {
      targetPage.node.set(PDFLib.PDFName.of('Annots'), pdfDoc.context.obj([widgetRef]));
    }

    var acroForm = pdfDoc.context.obj({ Fields: [widgetRef], SigFlags: 3 });
    pdfDoc.catalog.set(PDFLib.PDFName.of('AcroForm'), pdfDoc.context.register(acroForm));

    var pdfBytes = await pdfDoc.save({ useObjectStreams: false });
    var pdfLatin1 = bytesToLatin1(pdfBytes);
    var placeholderToken = '<' + '0'.repeat(PLACEHOLDER_HEX_LEN) + '>';
    var ltIndex = pdfLatin1.indexOf(placeholderToken);
    if (ltIndex === -1) throw new Error('Placeholder /Contents PDF tidak ditemukan.');
    var gtIndex = ltIndex + placeholderToken.length - 1;

    var brMatch = pdfLatin1.match(/\[\s*0\s+1111111111\s+2222222222\s+3333333333\s*\]/);
    if (!brMatch) throw new Error('Placeholder /ByteRange PDF tidak ditemukan.');

    var b0 = 0;
    var b1 = ltIndex;
    var b2 = gtIndex + 1;
    var b3 = pdfBytes.length - b2;
    var actualBr = '[' + b0 + ' ' + b1 + ' ' + b2 + ' ' + b3 + ']';
    writeAscii(pdfBytes, brMatch.index, actualBr + ' '.repeat(brMatch[0].length - actualBr.length));

    var p1 = pdfBytes.slice(b0, b0 + b1);
    var p2 = pdfBytes.slice(b2, b2 + b3);
    var dataToSign = new Uint8Array(p1.length + p2.length);
    dataToSign.set(p1, 0);
    dataToSign.set(p2, p1.length);

    var forge = global.forge;
    var certObj = forge.pki.certificateFromPem(certPem);
    var privKeyObj = forge.pki.privateKeyFromPem(privPem);
    var p7 = forge.pkcs7.createSignedData();
    p7.content = forge.util.createBuffer(bytesToLatin1(dataToSign));
    p7.addCertificate(certObj);
    p7.addSigner({
      key: privKeyObj,
      certificate: certObj,
      digestAlgorithm: forge.pki.oids.sha256,
      authenticatedAttributes: [
        { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
        { type: forge.pki.oids.messageDigest },
        { type: forge.pki.oids.signingTime, value: new Date() }
      ]
    });
    p7.sign({ detached: true });

    var rawDer = forge.asn1.toDer(p7.toAsn1()).getBytes();
    var hexSig = forge.util.bytesToHex(rawDer).toUpperCase();
    if (hexSig.length > PLACEHOLDER_HEX_LEN) {
      throw new Error('Ukuran tanda tangan PKCS#7 melebihi kapasitas placeholder.');
    }
    writeAscii(pdfBytes, ltIndex + 1, hexSig + '0'.repeat(PLACEHOLDER_HEX_LEN - hexSig.length));

    var finalSha256 = await computeSha256Hex(pdfBytes);
    return {
      signedPdfBytes: pdfBytes,
      pdfBase64: uint8ToBase64(pdfBytes),
      sha256Hex: finalSha256,
      serialSertifikat: certObj.serialNumber
    };
  }

  function extractMessageDigestFromP7(asn1Obj) {
    var forge = global.forge;
    var mdOidBytes = forge.asn1.oidToDer(forge.pki.oids.messageDigest).getBytes();
    var foundHex = null;
    function walk(node) {
      if (foundHex || !node || !Array.isArray(node.value)) return;
      if (node.value.length >= 2 && node.value[0].type === forge.asn1.Type.OID && node.value[0].value === mdOidBytes) {
        var setNode = node.value[1];
        if (setNode && Array.isArray(setNode.value) && setNode.value[0]) {
          foundHex = forge.util.bytesToHex(setNode.value[0].value);
          return;
        }
      }
      for (var i = 0; i < node.value.length; i++) walk(node.value[i]);
    }
    walk(asn1Obj);
    return foundHex;
  }

  async function inspectPdfForensics(pdfBytes) {
    var fileSha256 = await computeSha256Hex(pdfBytes);
    var pdfStr = bytesToLatin1(pdfBytes);
    var hasPkcs7 = pdfStr.indexOf('/adbe.pkcs7.detached') > -1;
    var brMatch = pdfStr.match(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/);
    var contentsMatch = pdfStr.match(/\/Contents\s*<([0-9A-Fa-f\s]+)>/);
    var nameMatch = pdfStr.match(/\/Name\s*\(([^)]+)\)/);
    var reasonMatch = pdfStr.match(/\/Reason\s*\(([^)]+)\)/);
    var locMatch = pdfStr.match(/\/Location\s*\(([^)]+)\)/);
    var codeMatch = pdfStr.match(/TTE-\d{4}-\d{3,}/);

    var pkcs7Found = false;
    var cryptoIntact = false;
    var certInfo = null;

    if (hasPkcs7 && brMatch && contentsMatch && global.forge) {
      pkcs7Found = true;
      try {
        var b0 = parseInt(brMatch[1], 10);
        var b1 = parseInt(brMatch[2], 10);
        var b2 = parseInt(brMatch[3], 10);
        var b3 = parseInt(brMatch[4], 10);
        var cleanHex = contentsMatch[1].replace(/\s+/g, '');
        var rawBytes = global.forge.util.hexToBytes(cleanHex);
        var asn1 = global.forge.asn1.fromDer(global.forge.util.createBuffer(rawBytes));
        var p7 = global.forge.pkcs7.messageFromAsn1(asn1);

        if (p7.certificates && p7.certificates.length > 0) {
          var c = p7.certificates[0];
          var getAttr = function (short) {
            var f = c.subject.attributes.find(function (a) { return a.shortName === short || a.name === short; });
            return f ? f.value : '-';
          };
          certInfo = {
            cn: getAttr('CN'),
            org: getAttr('O'),
            ou: getAttr('OU'),
            serial: c.serialNumber,
            notAfter: c.validity.notAfter.toISOString().slice(0, 10)
          };
        }

        var s1 = pdfBytes.slice(b0, b0 + b1);
        var s2 = pdfBytes.slice(b2, b2 + b3);
        var combined = new Uint8Array(s1.length + s2.length);
        combined.set(s1, 0);
        combined.set(s2, s1.length);
        var actualDigest = await computeSha256Hex(combined);
        var embeddedDigest = extractMessageDigestFromP7(asn1);
        if (embeddedDigest && embeddedDigest.toLowerCase() === actualDigest.toLowerCase()) {
          cryptoIntact = true;
        }
      } catch (err) {
        cryptoIntact = false;
      }
    }

    return {
      sha256: fileSha256,
      kodeTTE: codeMatch ? codeMatch[0] : '',
      pkcs7Found: pkcs7Found,
      cryptoIntact: cryptoIntact,
      certInfo: certInfo,
      signerName: nameMatch ? nameMatch[1] : (certInfo ? certInfo.cn : ''),
      reason: reasonMatch ? reasonMatch[1] : '',
      location: locMatch ? locMatch[1] : ''
    };
  }

  // Laporan Rekap PDF resmi langsung di browser via pdf-lib (0 kuota Drive).
  async function generateRecapPdf(ownerName, filterSummary, docs) {
    if (!global.PDFLib) throw new Error('Pustaka pdf-lib belum termuat.');
    var PDFLib = global.PDFLib;
    var pdfDoc = await PDFLib.PDFDocument.create();
    var fontBold = await pdfDoc.embedFont(PDFLib.StandardFonts.HelveticaBold);
    var fontReg = await pdfDoc.embedFont(PDFLib.StandardFonts.Helvetica);

    var page = pdfDoc.addPage([595.28, 841.89]);
    var y = 790;
    var drawHeader = function (pg, pageNo) {
      pg.drawText('LAPORAN REKAP DOKUMEN TTE', { x: 42, y: 800, size: 14, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
      pg.drawText('Pemilik: ' + ownerName + ' | Filter: ' + filterSummary + ' | Hal. ' + pageNo, {
        x: 42, y: 782, size: 8.5, font: fontReg, color: PDFLib.rgb(0.36, 0.37, 0.48)
      });
      pg.drawRectangle({ x: 42, y: 772, width: 511, height: 2, color: PDFLib.rgb(0.41, 0.36, 0.92) });

      pg.drawRectangle({ x: 42, y: 744, width: 511, height: 20, color: PDFLib.rgb(0.95, 0.95, 0.98) });
      pg.drawText('Kode TTE', { x: 48, y: 751, size: 8, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
      pg.drawText('Tanggal', { x: 122, y: 751, size: 8, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
      pg.drawText('Nomor & Perihal', { x: 184, y: 751, size: 8, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
      pg.drawText('Profil', { x: 392, y: 751, size: 8, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
      pg.drawText('Status', { x: 496, y: 751, size: 8, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
    };

    var validCnt = docs.filter(function (d) { return d.status_tte === 'VALID'; }).length;
    var waitCnt = docs.filter(function (d) { return d.status_tte === 'MENUNGGU'; }).length;
    var revCnt = docs.filter(function (d) { return d.status_tte === 'DICABUT'; }).length;

    var pageNo = 1;
    drawHeader(page, pageNo);
    y = 728;

    docs.forEach(function (d) {
      if (y < 70) {
        pageNo++;
        page = pdfDoc.addPage([595.28, 841.89]);
        drawHeader(page, pageNo);
        y = 728;
      }
      page.drawText(String(d.kode_tte || '').slice(0, 14), { x: 48, y: y, size: 8, font: fontBold, color: PDFLib.rgb(0.41, 0.36, 0.92) });
      page.drawText(String(d.tanggal_terbit || '').slice(0, 10), { x: 122, y: y, size: 8, font: fontReg, color: PDFLib.rgb(0.29, 0.3, 0.4) });
      page.drawText(String(d.nomor_surat || '').slice(0, 34), { x: 184, y: y, size: 8, font: fontBold, color: PDFLib.rgb(0.09, 0.09, 0.18) });
      page.drawText(String(d.perihal || '').slice(0, 40), { x: 184, y: y - 10, size: 7.5, font: fontReg, color: PDFLib.rgb(0.36, 0.37, 0.48) });
      page.drawText(String(d.kategori_pekerjaan || '-').slice(0, 18), { x: 392, y: y, size: 7.8, font: fontReg, color: PDFLib.rgb(0.29, 0.3, 0.4) });
      var stColor = d.status_tte === 'VALID' ? PDFLib.rgb(0.11, 0.41, 0.24) : (d.status_tte === 'DICABUT' ? PDFLib.rgb(0.65, 0.17, 0.17) : PDFLib.rgb(0.54, 0.31, 0));
      page.drawText(String(d.status_tte || ''), { x: 496, y: y, size: 8, font: fontBold, color: stColor });
      page.drawLine({ start: { x: 42, y: y - 16 }, end: { x: 553, y: y - 16 }, thickness: 0.5, color: PDFLib.rgb(0.9, 0.91, 0.95) });
      y -= 26;
    });

    page.drawText('Ringkasan: Total ' + docs.length + ' dokumen (VALID: ' + validCnt + ', MENUNGGU: ' + waitCnt + ', DICABUT: ' + revCnt + ') | Dicetak: ' + new Date().toLocaleString('id-ID'), {
      x: 42, y: 36, size: 8, font: fontBold, color: PDFLib.rgb(0.29, 0.3, 0.4)
    });

    return await pdfDoc.save();
  }

  global.CryptoPdf = {
    computeSha256Hex: computeSha256Hex,
    uint8ToBase64: uint8ToBase64,
    base64ToUint8: base64ToUint8,
    encryptPrivateKey: encryptPrivateKey,
    decryptPrivateKey: decryptPrivateKey,
    generateProfileCertificate: generateProfileCertificate,
    makeQrCanvasDataUrl: makeQrCanvasDataUrl,
    buildVerificationUrl: buildVerificationUrl,
    createQuickLetterPdf: createQuickLetterPdf,
    signPdfNativePKCS7: signPdfNativePKCS7,
    inspectPdfForensics: inspectPdfForensics,
    generateRecapPdf: generateRecapPdf
  };
})(window);
