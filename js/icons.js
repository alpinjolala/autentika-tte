// Sprite ikon SVG inline dan ilustrasi duotone khusus domain TTE tanpa CDN eksternal.
(function (global) {
  'use strict';

  var PATHS = {
    shieldCheck: '<path d="M12 3l7 3v5c0 5-3.2 8.7-7 10-3.8-1.3-7-5-7-10V6l7-3z"/><path d="M9 12.2l2 2 4.2-4.4"/>',
    shieldAlert: '<path d="M12 3l7 3v5c0 5-3.2 8.7-7 10-3.8-1.3-7-5-7-10V6l7-3z"/><path d="M12 8.5v4.5"/><circle cx="12" cy="15.8" r=".7" fill="currentColor" stroke="none"/>',
    grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.8"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.8"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.8"/>',
    penSign: '<path d="M4 19.5h16"/><path d="M14.8 4.8l4.4 4.4-8.8 8.8H6v-4.4l8.8-8.8z"/>',
    folderLock: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4.2l2 2h6.8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10z"/><rect x="9.5" y="12" width="5" height="4" rx="1"/><path d="M10.7 12v-1.2a1.3 1.3 0 0 1 2.6 0V12"/>',
    scanQr: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8"/><path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8"/><path d="M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16"/><path d="M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M7 12h10"/>',
    idCard: '<rect x="3" y="5" width="18" height="14" rx="2.2"/><circle cx="9" cy="11" r="2"/><path d="M6.2 15.8c.7-1.4 1.8-2 2.8-2s2.1.6 2.8 2"/><path d="M14.5 10h3.5"/><path d="M14.5 13.5h3.5"/>',
    bell: '<path d="M6.5 15.5h11l-1.4-2.2V10a4.1 4.1 0 0 0-8.2 0v3.3l-1.4 2.2z"/><path d="M10 18a2 2 0 0 0 4 0"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
    download: '<path d="M12 4v11"/><path d="M7.8 11.2L12 15.4l4.2-4.2"/><path d="M4.5 19h15"/>',
    upload: '<path d="M12 15V4"/><path d="M7.8 8.2L12 4l4.2 4.2"/><path d="M4.5 19h15"/>',
    printer: '<path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="8" rx="2"/><path d="M7 13h10v7H7z"/>',
    qr: '<rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><path d="M14 14h2v2h-2zM18 14h2v6h-6v-2h4z"/>',
    key: '<circle cx="8.5" cy="12" r="4"/><path d="M12.5 12H20"/><path d="M17 12v3"/><path d="M20 12v2.2"/>',
    send: '<path d="M20 4L10 14"/><path d="M20 4l-6 16-4-6-6-4 16-6z"/>',
    mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4.5 7l7.5 5.5L19.5 7"/>',
    phone: '<path d="M6.5 4.5h3l1.3 3.6-2 1.5a11 11 0 0 0 5.6 5.6l1.5-2 3.6 1.3v3A1.5 1.5 0 0 1 18 19 13.5 13.5 0 0 1 5 6a1.5 1.5 0 0 1 1.5-1.5z"/>',
    ban: '<circle cx="12" cy="12" r="8"/><path d="M6.4 6.4l11.2 11.2"/>',
    check: '<path d="M5.5 12.5l4.2 4.2L18.5 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    logout: '<path d="M9.5 4.5h-4a1.5 1.5 0 0 0-1.5 1.5v12a1.5 1.5 0 0 0 1.5 1.5h4"/><path d="M14.5 16l4-4-4-4"/><path d="M18.5 12H9"/>',
    login: '<path d="M14.5 4.5h4a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-4"/><path d="M10.5 16l4-4-4-4"/><path d="M14.5 12H5"/>',
    refresh: '<path d="M19 8.5A7.5 7.5 0 0 0 6.2 6.8"/><path d="M5 4v3.5h3.5"/><path d="M5 15.5a7.5 7.5 0 0 0 12.8 1.7"/><path d="M19 20v-3.5h-3.5"/>',
    fileText: '<path d="M6.5 3.5h7.5L18.5 8v12.5h-12z"/><path d="M14 3.5V8h4.5"/><path d="M9.5 12.5h5M9.5 16h5"/>',
    camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2.3l1.4-2h5.6l1.4 2h2.3A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-9z"/><circle cx="12" cy="13" r="3"/>',
    lock: '<rect x="5" y="10.5" width="14" height="9" rx="2"/><path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7"/>',
    database: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6"/><path d="M5 12v6c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-6"/>',
    users: '<circle cx="9" cy="8.5" r="2.8"/><path d="M4 18c.8-2.6 2.8-4 5-4s4.2 1.4 5 4"/><circle cx="16.5" cy="9.5" r="2.1"/><path d="M15.5 14.3c1.8.3 3.3 1.5 4 3.7"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    copy: '<rect x="9" y="9" width="10.5" height="10.5" rx="2"/><path d="M5.5 15H5a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 5 3.5h8.5A1.5 1.5 0 0 1 15 5v.5"/>',
    eye: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/>',
    trash: '<path d="M4.5 6.5h15"/><path d="M9.5 4h5"/><path d="M6.5 6.5l1 13h9l1-13"/><path d="M10 10.5v5.5M14 10.5v5.5"/>'
  };

  function svg(name, cls) {
    var d = PATHS[name] || PATHS.fileText;
    return '<svg class="ico ' + (cls || '') + '" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }

  // Ilustrasi duotone line-art (Indigo + Obsidian) khusus untuk kartu aksi & empty state TTE.
  function duotone(kind) {
    if (kind === 'sign') {
      return '<svg class="duo-art" viewBox="0 0 96 72" width="84" height="62" fill="none" aria-hidden="true">' +
        '<rect x="18" y="8" width="46" height="56" rx="8" fill="#ECEAFE" stroke="#18182E" stroke-width="2"/>' +
        '<path d="M28 22h26M28 31h20M28 40h14" stroke="#18182E" stroke-width="2" stroke-linecap="round"/>' +
        '<rect x="50" y="34" width="28" height="28" rx="8" fill="#685CEB" stroke="#18182E" stroke-width="2"/>' +
        '<path d="M58 48l4 4 8-8" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';
    }
    if (kind === 'verify') {
      return '<svg class="duo-art" viewBox="0 0 96 72" width="84" height="62" fill="none" aria-hidden="true">' +
        '<path d="M48 8L22 18v18c0 14 11 24 26 29 15-5 26-15 26-29V18L48 8z" fill="#ECEAFE" stroke="#18182E" stroke-width="2"/>' +
        '<circle cx="48" cy="35" r="11" fill="#685CEB"/>' +
        '<path d="M43 35l3.2 3.2L53.5 31" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';
    }
    if (kind === 'vault') {
      return '<svg class="duo-art" viewBox="0 0 96 72" width="84" height="62" fill="none" aria-hidden="true">' +
        '<rect x="14" y="14" width="68" height="44" rx="10" fill="#ECEAFE" stroke="#18182E" stroke-width="2"/>' +
        '<circle cx="38" cy="36" r="10" fill="#685CEB" stroke="#18182E" stroke-width="2"/>' +
        '<path d="M48 36h22M62 36v6M68 36v4" stroke="#18182E" stroke-width="2.2" stroke-linecap="round"/>' +
        '</svg>';
    }
    if (kind === 'recap') {
      return '<svg class="duo-art" viewBox="0 0 96 72" width="84" height="62" fill="none" aria-hidden="true">' +
        '<rect x="20" y="10" width="56" height="52" rx="10" fill="#FFFFFF" fill-opacity="0.18" stroke="#FFFFFF" stroke-width="2"/>' +
        '<rect x="30" y="36" width="8" height="16" rx="2" fill="#FFFFFF"/>' +
        '<rect x="44" y="26" width="8" height="26" rx="2" fill="#ECEAFE"/>' +
        '<rect x="58" y="20" width="8" height="32" rx="2" fill="#FFFFFF"/>' +
        '</svg>';
    }
    return '<svg class="duo-art" viewBox="0 0 96 72" width="84" height="62" fill="none" aria-hidden="true">' +
      '<rect x="18" y="14" width="60" height="44" rx="10" fill="#ECEAFE" stroke="#18182E" stroke-width="2"/>' +
      '<path d="M30 28h36M30 38h24M30 48h16" stroke="#685CEB" stroke-width="2.2" stroke-linecap="round"/>' +
      '</svg>';
  }

  global.Ico = { svg: svg, duotone: duotone };
})(window);
