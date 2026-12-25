// Emulador mínimo de Apps Script (en memoria, persistido a JSON) para la maqueta.
'use strict';
var fs = require('fs'), path = require('path'), crypto = require('crypto');

module.exports = function crearGas(opts) {
  var REPO = opts.repo, DB = opts.db;
  var st = { ss: {}, props: { user: {}, script: { CCAA: 'andalucia' }, doc: {} }, cache: {} };
  // Contadores de llamadas caras (para las pruebas de arranque: ¿se abrió la hoja?).
  // batchGet/get: servicio avanzado de Sheets; fetchAll/rest: rondas de UrlFetchApp.fetchAll
  // con peticiones a la API REST de Sheets y cuántas peticiones REST hubo (en total).
  var cont = { openById: 0, batchGet: 0, get: 0, fetchAll: 0, rest: 0 };
  var porRest = false; // la llamada en curso viene de la API REST (no cuenta como servicio avanzado)

  // ---- persistencia (Dates marcadas) ----
  function guardar() {
    fs.writeFileSync(DB, JSON.stringify({ ss: st.ss, props: st.props, drive: st.drive }, function (k, v) {
      return (this[k] instanceof Date) ? { __d: this[k].toISOString() } : v;
    }));
  }
  if (fs.existsSync(DB)) {
    var o = JSON.parse(fs.readFileSync(DB, 'utf8'), function (k, v) {
      return v && typeof v === 'object' && v.__d ? new Date(v.__d) : v;
    });
    st.ss = o.ss; st.props = o.props; st.drive = o.drive || {};
  }

  // Objeto «comodín»: cualquier método desconocido es un no-op encadenable.
  function comodin(base) {
    return new Proxy(base || {}, {
      get: function (t, k, rec) {
        if (k in t) return t[k];
        if (k === 'then' || typeof k === 'symbol') return undefined;
        return function () { return rec; };
      }
    });
  }

  function quien() { return opts.usuario ? opts.usuario() : 'profe@demo.es'; }

  // ---- Hojas ----
  function hacerRange(sh, r, c, nr, nc) {
    function fila(i) { return sh.data[i] || (sh.data[i] = []); }
    function val(i, j) { var f = sh.data[i]; var v = f ? f[j] : undefined; return v === undefined || v === null ? '' : v; }
    function norm(v) {
      // Como Sheets: ninguna celda admite más de 50.000 caracteres.
      if (typeof v === 'string' && v.length > 50000) throw new Error('Your input contains more than the maximum of 50000 characters in a single cell.');
      if (typeof v === 'string' && v.charAt(0) === "'") return v.slice(1); // apóstrofo inicial = texto (no se ve)
      if (typeof v === 'string' && v.charAt(0) === '=') return '#ERROR!'; // sería una fórmula: aquí no se calculan
      return v === undefined || v === null ? '' : v;
    }
    var R = {
      getRow: function () { return r; }, getColumn: function () { return c; },
      getNumRows: function () { return nr; }, getNumColumns: function () { return nc; },
      getLastRow: function () { return r + nr - 1; }, getLastColumn: function () { return c + nc - 1; },
      getValues: function () {
        var out = [];
        for (var i = 0; i < nr; i++) { var f = []; for (var j = 0; j < nc; j++) f.push(val(r - 1 + i, c - 1 + j)); out.push(f); }
        return out;
      },
      getDisplayValues: function () { return R.getValues().map(function (f) { return f.map(String); }); },
      getValue: function () { return val(r - 1, c - 1); },
      setValues: function (vs) {
        for (var i = 0; i < vs.length; i++) for (var j = 0; j < vs[i].length; j++) fila(r - 1 + i)[c - 1 + j] = norm(vs[i][j]);
        return P;
      },
      setValue: function (v) {
        for (var i = 0; i < nr; i++) for (var j = 0; j < nc; j++) fila(r - 1 + i)[c - 1 + j] = norm(v);
        return P;
      },
      clearContent: function () { return R.setValue(''); },
      clear: function () { return R.setValue(''); },
      getCell: function (i, j) { return hacerRange(sh, r + i - 1, c + j - 1, 1, 1); },
      getSheet: function () { return hacerSheet(sh); },
      getA1Notation: function () { return 'R' + r + 'C' + c; }
    };
    var P = comodin(R);
    return P;
  }
  function a1(s) {
    var fl = /^(\d+):(\d+)$/.exec(String(s)); // «ini:fin»: filas enteras
    if (fl) return [+fl[1], 1, fl[2] - fl[1] + 1, 26];
    var m = /^([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/.exec(String(s).split('!').pop());
    function col(x) { var n = 0; for (var i = 0; i < x.length; i++) n = n * 26 + x.charCodeAt(i) - 64; return n; }
    var c1 = col(m[1]), r1 = +(m[2] || 1), c2 = m[3] ? col(m[3]) : c1, r2 = m[4] ? +m[4] : (m[3] ? 1e4 : r1);
    return [r1, c1, r2 - r1 + 1, c2 - c1 + 1];
  }
  function lastRow(sh) {
    for (var i = sh.data.length - 1; i >= 0; i--) {
      var f = sh.data[i]; if (f && f.some(function (v) { return v !== '' && v != null; })) return i + 1;
    }
    return 0;
  }
  function lastCol(sh) {
    var n = 0;
    sh.data.forEach(function (f) { if (!f) return; for (var j = f.length - 1; j >= 0; j--) if (f[j] !== '' && f[j] != null) { n = Math.max(n, j + 1); break; } });
    return n;
  }
  // Filas que tiene la hoja (getMaxRows), como en Sheets: nace con 1000 (o las que
  // traiga ya), appendRow e insertRows* la amplían y deleteRows la reduce; setValues
  // no añade filas, así que un rango que se salga lanza el error de Sheets.
  function maxF(sh) { if (sh.max == null) sh.max = Math.max(1000, sh.data.length); return sh.max; }
  function hacerSheet(sh, ssObj) {
    var S = {
      getName: function () { return sh.name; },
      setName: function (n) { sh.name = n; return P; },
      getSheetId: function () { return sh.id; },
      getLastRow: function () { return lastRow(sh); },
      getLastColumn: function () { return lastCol(sh); },
      getMaxRows: function () { return maxF(sh); },
      getMaxColumns: function () { return Math.max(26, lastCol(sh)); },
      getRange: function (a, b, nr, nc) {
        if (typeof a === 'string') { var x = a1(a); return hacerRange(sh, x[0], x[1], x[2], x[3]); }
        if (a + (nr || 1) - 1 > maxF(sh)) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
        return hacerRange(sh, a, b, nr || 1, nc || 1);
      },
      getDataRange: function () { return hacerRange(sh, 1, 1, Math.max(1, lastRow(sh)), Math.max(1, lastCol(sh))); },
      appendRow: function (f) { if (lastRow(sh) + 1 > maxF(sh)) sh.max++; hacerRange(sh, lastRow(sh) + 1, 1, 1, f.length).setValues([f]); return P; },
      deleteRow: function (i) { return S.deleteRows(i, 1); },
      setFrozenRows: function (n) { sh.fijas = n; return P; },
      deleteRows: function (i, n) {
        if (maxF(sh) - n <= (sh.fijas || 0)) throw new Error('Sorry, it is not possible to delete all non-frozen rows.');
        sh.data.splice(i - 1, n); sh.max -= n; return P;
      },
      insertRowBefore: function (i) { return S.insertRowsBefore(i, 1); },
      insertRowsBefore: function (i, n) { return S.insertRowsAfter(i - 1, n); },
      insertRowAfter: function (i) { return S.insertRowsAfter(i, 1); },
      insertRowsAfter: function (i, n) {
        maxF(sh); if (sh.data.length > i) for (var k = 0; k < n; k++) sh.data.splice(i, 0, []);
        sh.max += n; return P;
      },
      clear: function () { sh.data = []; return P; },
      clearContents: function () { sh.data = []; return P; },
      getParent: function () { return ssObj; },
      copyTo: function (dst) {
        var s = dst.insertSheet('Copia de ' + sh.name), d = st.ss[dst.getId()].sheets.slice(-1)[0];
        d.data = JSON.parse(JSON.stringify(sh.data)); d.max = sh.max; d.fijas = sh.fijas; return s;
      },
      isSheetHidden: function () { return false; }
    };
    var P = comodin(S);
    return P;
  }
  function hacerSS(id) {
    var d = st.ss[id];
    var O = {
      getId: function () { return id; },
      // Propietario: '' en `dueno` = Unidad compartida (null, como en la API).
      getOwner: function () { return d.dueno === '' ? null : comodin({ getEmail: function () { return d.dueno || 'profe@demo.es'; } }); },
      getName: function () { return d.name; },
      getUrl: function () { return 'https://docs.google.com/spreadsheets/d/' + id; },
      getSpreadsheetTimeZone: function () { return d.timeZone || 'Europe/Madrid'; },
      getSheets: function () { return d.sheets.map(function (s) { return hacerSheet(s, P); }); },
      getSheetByName: function (n) {
        var s = d.sheets.filter(function (x) { return x.name === n; })[0];
        return s ? hacerSheet(s, P) : null;
      },
      insertSheet: function (n) {
        var s = { name: n || ('Hoja' + (d.sheets.length + 1)), id: d.sheets.length + 1, data: [] };
        d.sheets.push(s); return hacerSheet(s, P);
      },
      deleteSheet: function (sh) { d.sheets = d.sheets.filter(function (x) { return x.name !== sh.getName(); }); },
      getSheetById: function (i) { var s = d.sheets.filter(function (x) { return x.id === i; })[0]; return s ? hacerSheet(s, P) : null; },
      rename: function (n) { d.name = n; }
    };
    var P = comodin(O);
    return P;
  }
  var SpreadsheetApp = comodin({
    openById: function (id) { cont.openById++; if (!st.ss[id] || (st.ss[id].editores && st.ss[id].editores.indexOf(quien()) < 0)) throw new Error('No existe ' + id); return hacerSS(id); },
    create: function (name) {
      var id = 'ss_' + crypto.randomBytes(6).toString('hex');
      st.ss[id] = { name: name, sheets: [{ name: 'Hoja 1', id: 0, data: [] }] };
      if (opts.usuario) { st.ss[id].dueno = quien(); st.ss[id].editores = [quien()]; }
      return hacerSS(id);
    },
    flush: function () {}
  });

  // ---- Propiedades, caché, bloqueos ----
  function propStore(k) {
    if (k === 'user' && opts.usuario) k = 'user:' + quien();
    var m = st.props[k] = st.props[k] || {};
    return comodin({
      getProperty: function (x) { return Object.prototype.hasOwnProperty.call(m, x) ? m[x] : null; },
      setProperty: function (x, v) { m[x] = String(v); return this; },
      setProperties: function (o, borrar) { if (borrar) Object.keys(m).forEach(function (x) { delete m[x]; }); for (var x in o) m[x] = String(o[x]); return this; },
      getProperties: function () { return Object.assign({}, m); },
      getKeys: function () { return Object.keys(m); },
      deleteProperty: function (x) { delete m[x]; return this; },
      deleteAllProperties: function () { Object.keys(m).forEach(function (x) { delete m[x]; }); return this; }
    });
  }
  var PropertiesService = {
    getUserProperties: function () { return propStore('user'); },
    getScriptProperties: function () { return propStore('script'); },
    getDocumentProperties: function () { return propStore('doc'); }
  };
  var cacheObj = comodin({
    get: function (k) { return st.cache[k] == null ? null : st.cache[k]; },
    put: function (k, v) { st.cache[k] = String(v); },
    getAll: function (ks) { var o = {}; ks.forEach(function (k) { if (st.cache[k] != null) o[k] = st.cache[k]; }); return o; },
    putAll: function (o) { for (var k in o) st.cache[k] = String(o[k]); },
    remove: function (k) { delete st.cache[k]; },
    removeAll: function (ks) { ks.forEach(function (k) { delete st.cache[k]; }); }
  });
  function cacheUsuario_() {
    var pre = quien() + '|';
    return comodin({ get: function (k) { return cacheObj.get(pre + k); }, put: function (k, v) { cacheObj.put(pre + k, v); },
      remove: function (k) { cacheObj.remove(pre + k); } });
  }
  // Drive: crear, consultar, mover y tirar a la papelera, y permisos. Como con 'drive.file', solo ve lo
  // creado con ella: de lo que nace con SpreadsheetApp.create responde «no encontrado».
  function enDrive(id) {
    if (!st.drive || !st.drive[id]) throw new Error('API call to drive.files failed with error: File not found: ' + id + '.');
    return st.drive[id];
  }
  var Drive = comodin({
    Files: comodin({
      create: function (f) {
        var id = f.mimeType === 'application/vnd.google-apps.folder' ? 'dir_' + crypto.randomBytes(6).toString('hex') : SpreadsheetApp.create(f.name).getId();
        (st.drive = st.drive || {})[id] = { name: f.name, parents: f.parents || ['root'], trashed: false };
        return { id: id };
      },
      get: function (id) {
        if (st.ss[id] && st.ss[id].dueno === '') return { id: id, driveId: 'uc', trashed: false };
        var f = enDrive(id); return { id: id, driveId: '', parents: f.parents, trashed: f.trashed };
      },
      update: function (r, id, blob, o) {
        var f = enDrive(id);
        if (r.trashed != null) f.trashed = r.trashed;
        if (o && o.addParents) f.parents = [o.addParents];
        return { id: id };
      }
    }),
    Permissions: comodin({
      create: function (p, id) {
        var d = st.ss[id];
        if (d.editores && d.editores.indexOf(p.emailAddress) < 0) d.editores.push(p.emailAddress);
        if (p.role === 'owner') d.dueno = p.emailAddress;
      },
      list: function (id) { return { permissions: (st.ss[id].editores || []).map(function (e) { return { id: e, emailAddress: e }; }) }; },
      remove: function (id, e) { var d = st.ss[id]; if (d.editores) d.editores = d.editores.filter(function (x) { return x !== e; }); }
    })
  });
  var CacheService = { getScriptCache: function () { return cacheObj; }, getUserCache: function () { return opts.usuario ? cacheUsuario_() : cacheObj; }, getDocumentCache: function () { return cacheObj; } };
  var lock = comodin({ waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {}, hasLock: function () { return true; } });
  var LockService = { getUserLock: function () { return lock; }, getScriptLock: function () { return lock; }, getDocumentLock: function () { return lock; } };
  // opts.usuario() (opcional): cuenta que hace la llamada. Con ella, propiedades y caché de
  // usuario van por cuenta y openById respeta `editores` del cuaderno (los comparte Drive.Permissions).
  var usuario = comodin({ getEmail: quien });
  var Session = comodin({
    getActiveUser: function () { return usuario; }, getEffectiveUser: function () { return usuario; },
    getScriptTimeZone: function () { return 'Europe/Madrid'; }, getTemporaryActiveUserKey: function () { return 'k'; }
  });

  // ---- Utilities ----
  function firm(buf) { return Array.from(buf).map(function (x) { return x > 127 ? x - 256 : x; }); }
  function bytes(x) { return typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(x.map(function (b) { return b & 0xff; })); }
  function blob(data, type, name) {
    var buf = data == null ? Buffer.alloc(0) : bytes(data);
    return comodin({
      getBytes: function () { return firm(buf); }, getDataAsString: function () { return buf.toString('utf8'); },
      getContentType: function () { return type || 'text/plain'; }, getName: function () { return name || ''; },
      setName: function (n) { name = n; return this; }, setContentType: function (t) { type = t; return this; },
      getBlob: function () { return this; }
    });
  }
  /** Zona IANA válida (la que se pida) o, si no lo es, la del script (Europe/Madrid). */
  function zona(tz) {
    if (tz === 'GMT') return 'UTC';
    try { if (typeof tz === 'string' && tz) { new Intl.DateTimeFormat('en-GB', { timeZone: tz }); return tz; } } catch (e) {}
    return 'Europe/Madrid';
  }
  /** Reloj de pared de `d` en la zona `tz`: {year, month, day, hour, minute, second, weekday}. */
  function pared(d, tz) {
    return new Intl.DateTimeFormat('en-GB', { timeZone: zona(tz),
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hour12: false })
      .formatToParts(d).reduce(function (o, p) { o[p.type] = p.value; return o; }, {});
  }
  /** Milisegundos del reloj de pared de `d` en `tz`, contados como si fuera UTC. */
  function paredMs(d, tz) {
    var p = pared(d, tz);
    return Date.UTC(+p.year, +p.month - 1, +p.day, p.hour === '24' ? 0 : +p.hour, +p.minute, +p.second, d.getUTCMilliseconds());
  }
  function formatDate(d, tz, fmt) {
    var parts = pared(d, tz);
    var off = Math.round((paredMs(d, tz) - d.getTime()) / 60000), ao = Math.abs(off);
    var map = { yyyy: parts.year, yy: parts.year.slice(2), MM: parts.month, M: String(+parts.month), dd: parts.day, d: String(+parts.day),
      HH: parts.hour === '24' ? '00' : parts.hour, mm: parts.minute, ss: parts.second, EEE: parts.weekday, u: String(d.getDay() || 7),
      Z: (off < 0 ? '-' : '+') + String(Math.floor(ao / 60)).padStart(2, '0') + String(ao % 60).padStart(2, '0') };
    return fmt.replace(/'([^']*)'|yyyy|yy|MM|M|dd|d|HH|mm|ss|EEE|u|Z/g, function (t, lit) { return lit !== undefined ? lit : map[t]; });
  }

  // ---- API avanzada de Sheets (solo lo que usa la app: Values.batchGet y la zona horaria) ----
  // Semántica de la API real (spreadsheets.values): los rangos son nombres de pestaña
  // (la hoja entera) o A1 sobre ella (columnas «Hoja!A:A», filas «Hoja!5:7» o un bloque
  // «Hoja!A2:C9»), y los valores empiezan en la esquina del rango; se omiten las filas vacías del final y, en cada fila, las celdas
  // vacías del final; una fila vacía intermedia llega como []; un rango sin datos llega
  // sin `values`. Con UNFORMATTED_VALUE los números y booleanos llegan tal cual. Las
  // FECHAS (aquí, celdas con un Date) dependen de dateTimeRenderOption: SERIAL_NUMBER =
  // días desde el 30/12/1899 en la zona horaria DEL CUADERNO; FORMATTED_STRING = texto
  // con el formato de la celda (aquí, «d/M/yyyy»). Un nombre de pestaña inexistente hace
  // fallar TODA la llamada («Unable to parse range»), como en la API real.
  function serieDe(d, tz) { return (paredMs(d, tz) - Date.UTC(1899, 11, 30)) / 864e5; }
  function valorApi(v, render, tz) {
    // (toString y no instanceof: las fechas escritas por los .gs son del Date del contexto vm)
    if (Object.prototype.toString.call(v) !== '[object Date]') return v === undefined || v === null ? '' : v;
    if (render === 'SERIAL_NUMBER') return serieDe(v, tz);
    return formatDate(v, tz, 'd/M/yyyy');
  }
  // `z` (opcional): el recorte A1 del rango {r1, r2, c1, c2} (1-based, inclusivo; r2/c2
  // Infinity = sin límite), como «_notas!A:A» (columna) o «_notas!5:7» (filas enteras).
  function filasApi(sh, render, tz, z) {
    z = z || { r1: 1, r2: Infinity, c1: 1, c2: Infinity };
    var filas = (sh.data || []).slice(z.r1 - 1, z.r2 === Infinity ? undefined : z.r2).map(function (f) {
      var r = (f || []).slice(z.c1 - 1, z.c2 === Infinity ? undefined : z.c2).map(function (v) { return valorApi(v, render, tz); });
      while (r.length && r[r.length - 1] === '') r.pop();
      return r;
    });
    while (filas.length && !filas[filas.length - 1].length) filas.pop();
    return filas;
  }
  /** «Hoja», «'Hoja'», «Hoja!A:C» (columnas), «Hoja!5:7» (filas) o «Hoja!A2:C9» → {hoja, a1, z}; null si no se entiende. */
  function rangoApi(n) {
    var m = /^(?:'((?:[^']|'')+)'|([^!']+))(?:!(.+))?$/.exec(String(n));
    if (!m) return null;
    var hoja = m[1] != null ? m[1].replace(/''/g, "'") : m[2], a1 = m[3] || '';
    if (!a1) return { hoja: hoja, a1: '', z: null };
    function col(x) { var k = 0; for (var i = 0; i < x.length; i++) k = k * 26 + x.charCodeAt(i) - 64; return k; }
    var c = /^([A-Z]+):([A-Z]+)$/.exec(a1), f = /^(\d+):(\d+)$/.exec(a1), b = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(a1);
    var z = c ? { r1: 1, r2: Infinity, c1: col(c[1]), c2: col(c[2]) }
      : f ? { r1: +f[1], r2: +f[2], c1: 1, c2: Infinity }
      : b ? { r1: +b[2], r2: +b[4], c1: col(b[1]), c2: col(b[3]) } : null;
    return z && z.r1 <= z.r2 && z.c1 <= z.c2 && z.r1 >= 1 && z.c1 >= 1 ? { hoja: hoja, a1: a1, z: z } : null;
  }
  var Sheets = {
    Spreadsheets: {
      get: function (id, o) {
        if (!porRest) cont.get++;
        if (!st.ss[id]) throw new Error('Requested entity was not found.');
        return { spreadsheetId: id, properties: { timeZone: st.ss[id].timeZone || 'Europe/Madrid' } };
      },
      Values: {
        batchGet: function (id, o) {
          if (!porRest) cont.batchGet++;
          o = o || {};
          var d = st.ss[id];
          if (!d) throw new Error('Requested entity was not found.');
          var tz = d.timeZone || 'Europe/Madrid', render = o.dateTimeRenderOption || 'SERIAL_NUMBER';
          if (o.valueRenderOption !== 'UNFORMATTED_VALUE') throw new Error('Maqueta: solo se emula UNFORMATTED_VALUE.');
          return { spreadsheetId: id, valueRanges: (o.ranges || []).map(function (n) {
            var q = rangoApi(n), sh = q && d.sheets.filter(function (x) { return x.name === q.hoja; })[0];
            if (!sh) throw new Error('Unable to parse range: ' + n);
            var vr = { range: "'" + q.hoja + "'" + (q.a1 ? '!' + q.a1 : ''), majorDimension: 'ROWS' }, filas = filasApi(sh, render, tz, q.z);
            if (filas.length) vr.values = filas;
            return vr;
          }) };
        }
      }
    }
  };
  var Utilities = comodin({
    base64Encode: function (x) { return bytes(x).toString('base64'); },
    base64EncodeWebSafe: function (x) { return bytes(x).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'); },
    base64Decode: function (s) { return firm(Buffer.from(s, 'base64')); },
    base64DecodeWebSafe: function (s) { return firm(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')); },
    computeHmacSha256Signature: function (m, k) { return firm(crypto.createHmac('sha256', typeof k === 'string' ? k : bytes(k)).update(bytes(m)).digest()); },
    computeDigest: function (alg, m) { return firm(crypto.createHash(/MD5/.test(alg) ? 'md5' : /SHA_1$/.test(alg) ? 'sha1' : 'sha256').update(bytes(m)).digest()); },
    DigestAlgorithm: { MD5: 'MD5', SHA_1: 'SHA_1', SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
    getUuid: function () { return crypto.randomUUID(); },
    formatDate: formatDate,
    newBlob: blob, sleep: function () {},
    jsonStringify: JSON.stringify, jsonParse: JSON.parse
  });

  // ---- Red: el mapa curricular sale de data/ ----
  function resp(code, txt) { return comodin({ getResponseCode: function () { return code; }, getContentText: function () { return txt; }, getBlob: function () { return blob(txt); } }); }
  function fetch1(u) {
    u = typeof u === 'string' ? u : u.url;
    var m = /\/([\w-]+\.json)(\?|$)/.exec(u);
    if (m && fs.existsSync(path.join(REPO, 'data', m[1]))) return resp(200, fs.readFileSync(path.join(REPO, 'data', m[1]), 'utf8'));
    return resp(404, '');
  }
  // API REST de Sheets (https://sheets.googleapis.com/v4/spreadsheets/{id}/values:batchGet?ranges=…
  // y …/{id}?fields=properties.timeZone): responde lo MISMO que el servicio avanzado de arriba
  // —lo llama tal cual, también si una prueba lo ha sustituido—, en JSON, con el código HTTP de
  // la API real (400 rango que no se entiende, 404 cuaderno inexistente, 500 otro error) y
  // 401 sin «Authorization: Bearer tok» (el token de ScriptApp.getOAuthToken()).
  var REST = /^https:\/\/sheets\.googleapis\.com\/v4\/spreadsheets\/([^/?]+)(\/values:batchGet)?\?(.*)$/;
  function sheetsRest(u, o) {
    var m = REST.exec(u);
    if (!m) return null;
    cont.rest++;
    var auth = o && o.headers && o.headers.Authorization;
    if (auth !== 'Bearer tok') return resp(401, JSON.stringify({ error: { code: 401 } }));
    var id = decodeURIComponent(m[1]), q = {};
    m[3].split('&').forEach(function (kv) {
      var i = kv.indexOf('='), k = decodeURIComponent(kv.slice(0, i)), v = decodeURIComponent(kv.slice(i + 1));
      if (k === 'ranges') (q.ranges = q.ranges || []).push(v); else q[k] = v;
    });
    porRest = true;
    try {
      var r;
      if (m[2]) {
        if (q.majorDimension && q.majorDimension !== 'ROWS') throw new Error('Maqueta: solo se emula majorDimension=ROWS.');
        r = Sheets.Spreadsheets.Values.batchGet(id, { ranges: q.ranges || [], valueRenderOption: q.valueRenderOption,
          dateTimeRenderOption: q.dateTimeRenderOption });
      } else {
        if (q.fields !== 'properties.timeZone') throw new Error('Maqueta: solo se emula fields=properties.timeZone.');
        r = { properties: Sheets.Spreadsheets.get(id, { fields: q.fields }).properties };
      }
      return resp(200, JSON.stringify(r));
    } catch (e) {
      var msg = String(e && e.message || e), code = /Unable to parse range/.test(msg) ? 400 : /not found/.test(msg) ? 404 : 500;
      return resp(code, JSON.stringify({ error: { code: code, message: msg } }));
    } finally { porRest = false; }
  }
  function fetchUno(u) {
    var url = typeof u === 'string' ? u : u.url;
    return sheetsRest(url, typeof u === 'string' ? null : u) || fetch1(u);
  }
  var UrlFetchApp = { fetch: function (u, o) { return sheetsRest(u, o) || fetch1(u); }, fetchAll: function (rs) {
    if (rs.some(function (q) { return REST.test(typeof q === 'string' ? q : q.url); })) cont.fetchAll++;
    return rs.map(fetchUno);
  } };

  // ---- HtmlService ----
  function leerHtml(n) { return fs.readFileSync(path.join(REPO, n + '.html'), 'utf8'); }
  function htmlOut(s) { return comodin({ getContent: function () { return s; }, setTitle: function () { return this; } }); }
  var HtmlService = comodin({
    createHtmlOutputFromFile: function (n) { return htmlOut(leerHtml(n)); },
    createHtmlOutput: function (s) { return htmlOut(s || ''); },
    XFrameOptionsMode: { DEFAULT: 1, ALLOWALL: 2 }
  });

  var ScriptApp = comodin({
    getOAuthToken: function () { return 'tok'; },
    getService: function () { return comodin({ getUrl: function () { return 'http://localhost:8080/'; } }); },
    getAuthorizationInfo: function () { return comodin({ getAuthorizationStatus: function () { return 'NOT_REQUIRED'; } }); },
    AuthorizationStatus: { REQUIRED: 'REQUIRED', NOT_REQUIRED: 'NOT_REQUIRED' }, AuthMode: { FULL: 'FULL' },
    getProjectTriggers: function () { return []; }, getScriptId: function () { return 'script'; }
  });

  return {
    guardar: guardar,
    contadores: cont,   // {openById, batchGet, get, fetchAll, rest}: llamadas caras hechas (pruebas)
    datos: st,          // estado en memoria (cuadernos y propiedades)
    globals: {
      SpreadsheetApp: SpreadsheetApp, PropertiesService: PropertiesService, CacheService: CacheService,
      LockService: LockService, Session: Session, Utilities: Utilities, UrlFetchApp: UrlFetchApp,
      HtmlService: HtmlService, ScriptApp: ScriptApp,
      Logger: { log: function () { if (process.env.LOG) console.log.apply(console, arguments); } },
      console: console,
      DriveApp: comodin(), Drive: Drive, DocumentApp: comodin(), Classroom: comodin(),
      MailApp: comodin(), GmailApp: comodin(), CalendarApp: comodin(), ContentService: comodin(), Sheets: Sheets
    }
  };
};
