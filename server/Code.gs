/* خادم لعبة الرياضيات: رموز الدخول، والأجهزة، وحفظ النتائج.
   يعمل داخل حساب Gmail الخاص بالموقع. لا توجد فيه كلمات سر. شغّل setup مرة واحدة ثم انشر. */
var DB = 'https://alfursanmath-default-rtdb.europe-west1.firebasedatabase.app';
var PUB = 'P19a51be64932926b4686d0e93f71e573';                       // لوحة المراكز العامة
/* أول تشغيل فقط. بعدها تُعدّل من داخل الموقع: وضع المشرف ثم «المشرفون والمعلمون» */
var FIRST_STAFF = [
  { n: 'عبدالرحمن عبيد', e: 'EMAIL_1' },
  { n: 'أحمد أبو النظر', e: '' }
];
var DAY = 86400000, OWN_DAYS = 30, SHARED_HOURS = 12, STUDENT_DAYS = 120;

function doGet() { return out({ ok: 1, v: 9 }); }
function doPost(e) {
  var r;
  try {
    var q = JSON.parse(e.postData.contents), f = API[q.a];
    r = Object.prototype.hasOwnProperty.call(API, q.a) ? f(q) : { ok: 0, e: 'bad' };
  } catch (x) {
    if (x && x.api) r = { ok: 0, e: x.api, w: x.w };
    else { console.error(String(x && x.stack || x)); r = { ok: 0, e: 'srv' }; }
  }
  return out(r);
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function fail(code, w) { throw { api: code, w: w }; }

/* ----- قاعدة البيانات ----- */
function db(method, path, body) {
  var o = { method: method, muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() } };
  if (body !== undefined) { o.contentType = 'application/json'; o.payload = JSON.stringify(body); }
  var r = UrlFetchApp.fetch(DB + '/' + path, o), c = r.getResponseCode();
  if (c < 200 || c > 299) throw new Error('db ' + c + ' ' + method + ' ' + path.split('/')[0] + ' ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText() || 'null');
}
function get(p) { return db('get', p + '.json'); }
function put(p, v) { return db('put', p + '.json', v); }
function patch(p, v) { return db('patch', p + '.json', v); }
function del(p) { return db('delete', p + '.json'); }
function hash(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(function(b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function secret() { return hash(Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid()); }
function locked(fn) {
  var l = LockService.getScriptLock();
  if (!l.tryLock(15000)) fail('busy');
  try { return fn(); } finally { l.releaseLock(); }
}
/* حد المحاولات: n مرات كل sec ثانية */
function limit(key, n, sec) {
  var c = CacheService.getScriptCache(), k = 'l' + hash(key).slice(0, 30), v = +c.get(k) || 0;
  if (v >= n) fail('many');
  return { hit: function() { c.put(k, String(v + 1), sec); }, clear: function() { c.remove(k); } };
}
function str(v, n) { return String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n); }
function num(v, a, b) { v = Math.round(+v); return v >= a ? Math.min(v, b) : a; }
function okKey(k) { return typeof k === 'string' && /^[A-Za-z0-9_\-]{1,90}$/.test(k); }

/* ----- الجلسات والأجهزة ----- */
function info(q) { return { ip: /^[0-9a-fA-F.:]{3,45}$/.test(q.ip || '') ? q.ip : '', d: str(q.d, 60) }; }
function open(role, id, n, k, ms, q) {
  var t = secret(), i = info(q), now = Date.now();
  put('srv/dev/' + hash(t), { r: role, id: id, n: n, k: k || '', ip: i.ip, d: i.d, t0: now, t1: now, x: now + ms, own: role === 's' || q.own ? 1 : 0 });
  return t;
}
function who(q, roles) {
  if (typeof q.tok !== 'string' || !/^[0-9a-f]{64}$/.test(q.tok)) fail('auth');
  var h = hash(q.tok), s = get('srv/dev/' + h);
  if (!s) fail('auth');
  if (s.x < Date.now()) { del('srv/dev/' + h); fail('auth'); }
  if (roles.indexOf(s.r) < 0) fail('role');
  s.h = h;
  return s;
}
function roomCode() { return get('srv/room') || ''; }

var API = {
  /* الأسماء فقط. الإيميلات لا تخرج من الخادم إلا للمشرف */
  staff: function() {
    var s = get('srv/staff') || {};
    return { ok: 1, s: Object.keys(s).map(function(id) { var p = s[id]; return { id: id, n: p.n, a: p.a ? 1 : 0, t: p.t ? 1 : 0, m: p.e ? 1 : 0, o: p.o || 0 }; }).sort(function(a, b) { return a.o - b.o; }) };
  },
  start: function(q) {
    if (!okKey(q.id) || (q.r !== 'a' && q.r !== 't')) fail('bad');
    var p = get('srv/staff/' + q.id);
    if (!p || !p[q.r]) fail('bad');
    if (!p.e) fail('nomail');
    var c = CacheService.getScriptCache(), last = +c.get('w' + q.id) || 0, wait = Math.ceil((last + 60000 - Date.now()) / 1000);
    if (wait > 0) fail('wait', wait);
    var a = limit('mail|' + q.id, 8, 3600), b = limit('mail|all', 60, 21600);
    if (MailApp.getRemainingDailyQuota() < 2) fail('quota');
    var ch = secret().slice(0, 32), code = String(parseInt(secret().slice(0, 12), 16) % 1000000);
    while (code.length < 6) code = '0' + code;
    send(p.e, 'رمز الدخول إلى لعبة الرياضيات', mailText(p.n, code, q.r), mailHtml(p.n, code, q.r, info(q)));
    a.hit(); b.hit();
    c.put('w' + q.id, String(Date.now()), 60);
    c.put('o' + ch, JSON.stringify({ h: hash(ch + code), id: q.id, r: q.r, e: p.e, n: 0, x: Date.now() + 600000 }), 600);
    return { ok: 1, ch: ch, to: mask(p.e) };
  },
  verify: function(q) {
    if (!/^[0-9a-f]{32}$/.test(q.ch || '') || !/^\d{6}$/.test(q.c || '')) fail('bad');
    return locked(function() {
      var c = CacheService.getScriptCache(), k = 'o' + q.ch, o = JSON.parse(c.get(k) || 'null');
      if (!o || o.x < Date.now()) fail('old');
      if (o.h !== hash(q.ch + q.c)) {
        o.n++;
        if (o.n >= 5) { c.remove(k); fail('old'); }
        c.put(k, JSON.stringify(o), Math.max(1, Math.ceil((o.x - Date.now()) / 1000)));
        fail('code', 5 - o.n);
      }
      c.remove(k);
      var p = get('srv/staff/' + o.id);
      if (!p || !p[o.r] || p.e !== o.e) fail('old');
      return { ok: 1, tok: open(o.r, o.id, p.n, '', q.own ? OWN_DAYS * DAY : SHARED_HOURS * 3600000, q), id: o.id, n: p.n, r: o.r, room: roomCode() };
    });
  },
  /* دخول الطالب: فصله واسمه ورمزه */
  slogin: function(q) {
    var n = str(q.n, 60), k = str(q.k, 20), l = limit('s|' + k + '|' + n, 8, 900), all, id;
    if (!/^\d{8}$/.test(q.c || '')) fail('code');
    all = get('srv/codes') || {};
    for (id in all) if (all[id].c === q.c && all[id].n === n && all[id].k === k) {
      l.clear();
      return { ok: 1, tok: open('s', id, n, k, STUDENT_DAYS * DAY, q), p: id, n: n, k: k, room: roomCode() };
    }
    l.hit();
    fail('code');
  },
  me: function(q) {
    var s = who(q, 'ats'), i = info(q), now = Date.now(), ch = {}, r = { ok: 1, r: s.r, id: s.id, n: s.n, k: s.k, room: roomCode() };
    if (now - s.t1 > 300000) ch.t1 = now;
    if (i.ip && i.ip !== s.ip) ch.ip = i.ip;
    if (s.r === 's') {
      var p = get('srv/codes/' + s.id);
      if (!p) { del('srv/dev/' + s.h); fail('auth'); }
      r.n = p.n; r.k = p.k;
      if (p.n !== s.n) ch.n = p.n;
      if (p.k !== s.k) ch.k = p.k;
    }
    if (Object.keys(ch).length) patch('srv/dev/' + s.h, ch);
    return r;
  },
  out: function(q) { del('srv/dev/' + who(q, 'ats').h); return { ok: 1 }; },

  /* ----- النتائج ----- */
  ev: function(q) {
    var s = who(q, 'ats'), room = roomCode(), base = 'rooms/' + room;
    if (!room) fail('room');
    var ep = get(base + '/epoch');
    if (q.ep !== ep) fail('epoch');
    var L = (q.e instanceof Array ? q.e : []).slice(0, 25).map(function(e) { return clean(e, s); }).filter(Boolean);
    if (!L.length) return { ok: 1, n: 0 };
    L.forEach(function(e) { db('post', base + '/ev/' + ep + '.json', { i: e.id, d: JSON.stringify(e) }); });
    /* تعثر اللوحة العامة لا يُضيع النتيجة: تُصلحها إعادة البناء كل ساعة */
    try { locked(function() { var p = readPub(room, ep); L.forEach(function(e) { apply(p, e); }); writePub(room, ep, p); }); } catch (x) { console.error(String(x && x.stack || JSON.stringify(x))); }
    return { ok: 1, n: L.length };
  },
  epoch: function(q) {
    var s = who(q, 'a'), room = roomCode(), b = q.b;
    if (!room) fail('room');
    if (!b || b.k !== 'base' || !(b.pl instanceof Array)) fail('bad');
    return { ok: 1, ep: newEpoch(room, b) };
  },
  /* أول دخول للمشرف: ربط النتائج القديمة أو بدء مدرسة جديدة */
  claim: function(q) {
    who(q, 'a');
    return locked(function() {
      if (roomCode()) fail('done');
      var room = str(q.room, 16), codes = {}, used = {};
      if (room) { if (!/^\d{16}$/.test(room) || !get('rooms/' + room + '/epoch')) fail('noroom'); }
      else {
        if (!q.b || q.b.k !== 'base' || !(q.b.pl instanceof Array)) fail('bad');
        while (room.length < 16) room += String(parseInt(secret().slice(0, 8), 16) % 10);
        newEpoch(room, q.b);
      }
      (q.codes instanceof Array ? q.codes : []).slice(0, 2000).forEach(function(x) {
        if (okKey(x.p) && /^\d{8}$/.test(x.c) && !used[x.c]) { used[x.c] = 1; codes[x.p] = { c: x.c, n: str(x.n, 60), k: str(x.k, 20) }; }
      });
      put('srv/codes', codes);
      put('srv/room', room);
      /* الرموز القديمة كانت مقروءة لمن يعرف عنوانها: تُحذف بعد نقلها */
      var all = db('get', 'rooms.json?shallow=true') || {}, rm = {};
      Object.keys(all).forEach(function(k) { if (/^[LV]/.test(k)) rm[k] = null; });
      if (Object.keys(rm).length) patch('rooms', rm);
      rebuild();
      return { ok: 1, room: room };
    });
  },

  /* ----- المشرف: رموز الطلاب ----- */
  vget: function(q) {
    who(q, 'a');
    var c = get('srv/codes') || {}, s = {};
    Object.keys(c).forEach(function(k) { s[k] = c[k].c; });
    return { ok: 1, s: s };
  },
  vput: function(q) {
    who(q, 'a');
    return locked(function() {
      var c = get('srv/codes') || {}, used = {}, up = {}, dead = {}, bad = false;
      (q.del instanceof Array ? q.del : []).forEach(function(p) { if (c[p]) { up[p] = null; dead[p] = 1; delete c[p]; } });
      (q.set instanceof Array ? q.set : []).slice(0, 2000).forEach(function(x) {
        if (!okKey(x.p) || !/^\d{8}$/.test(x.c)) { bad = true; return; }
        if (c[x.p] && c[x.p].c !== x.c) dead[x.p] = 1;
        c[x.p] = up[x.p] = { c: x.c, n: str(x.n, 60), k: str(x.k, 20) };
      });
      Object.keys(c).forEach(function(p) { if (used[c[p].c]) bad = true; used[c[p].c] = 1; });
      if (bad) fail('dup');
      if (Object.keys(up).length) patch('srv/codes', up);
      /* تغيّر الرمز يُخرج أجهزة الطالب القديمة */
      dropDev(function(d) { return d.r === 's' && dead[d.id]; });
      return { ok: 1 };
    });
  },

  /* ----- المشرف: الأجهزة ----- */
  devs: function(q) {
    var me = who(q, 'a'), d = get('srv/dev') || {}, now = Date.now(), old = {};
    var L = Object.keys(d).filter(function(h) { if (d[h].x < now) { old[h] = null; return false; } return true; }).map(function(h) {
      var x = d[h];
      return { h: h, r: x.r, n: x.n, k: x.k, ip: x.ip, d: x.d, t0: x.t0, t1: x.t1, own: x.own, me: h === me.h ? 1 : 0 };
    });
    if (Object.keys(old).length) patch('srv/dev', old);
    return { ok: 1, d: L };
  },
  devdel: function(q) {
    var me = who(q, 'a');
    if (q.all) return { ok: 1, n: dropDev(function(d, h) { return h !== me.h && (q.all === 'all' || d.r === q.all); }) };
    if (!/^[0-9a-f]{64}$/.test(q.h || '')) fail('bad');
    del('srv/dev/' + q.h);
    return { ok: 1, n: 1 };
  },

  /* ----- المشرف: المشرفون والمعلمون ----- */
  sget: function(q) {
    who(q, 'a');
    var s = get('srv/staff') || {};
    return { ok: 1, s: Object.keys(s).map(function(id) { var p = s[id]; return { id: id, n: p.n, e: p.e || '', a: p.a ? 1 : 0, t: p.t ? 1 : 0, o: p.o || 0 }; }).sort(function(a, b) { return a.o - b.o; }) };
  },
  sput: function(q) {
    who(q, 'a');
    return locked(function() {
      var s = get('srv/staff') || {}, id = q.id || 'p' + secret().slice(0, 12), old = s[id], e = str(q.e, 120).toLowerCase(), n = str(q.n, 60);
      if (!okKey(id) || (q.id && !old) || !n) fail('bad');
      if (e && !/^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/.test(e)) fail('mail');
      s[id] = { n: n, e: e, a: q.ra ? 1 : 0, t: q.rt ? 1 : 0, o: old ? old.o || 0 : Date.now() };
      if (!Object.keys(s).some(function(k) { return s[k].a && s[k].e; })) fail('last');
      put('srv/staff/' + id, s[id]);
      if (old && old.e !== e) dropDev(function(d) { return d.r !== 's' && d.id === id; });
      else if (old) dropDev(function(d) { return d.r !== 's' && d.id === id && !s[id][d.r]; });
      return { ok: 1 };
    });
  },
  sdel: function(q) {
    who(q, 'a');
    return locked(function() {
      var s = get('srv/staff') || {};
      if (!s[q.id]) return { ok: 1 };
      delete s[q.id];
      if (!Object.keys(s).some(function(k) { return s[k].a && s[k].e; })) fail('last');
      del('srv/staff/' + q.id);
      dropDev(function(d) { return d.r !== 's' && d.id === q.id; });
      return { ok: 1 };
    });
  }
};
function dropDev(f) {
  var d = get('srv/dev') || {}, rm = {};
  Object.keys(d).forEach(function(h) { if (f(d[h], h)) rm[h] = null; });
  if (Object.keys(rm).length) patch('srv/dev', rm);
  return Object.keys(rm).length;
}

/* لا يُقبل من الطالب إلا جولته الفردية باسمه، وبأرقام معقولة. المعلم: الجولات. المشرف: كل شيء */
function clean(e, s) {
  if (!e || typeof e !== 'object' || typeof e.id !== 'string' || !/^[\w\-]{3,90}$/.test(e.id)) return null;
  var now = Date.now();
  e.t = num(e.t, 0, now);
  if (e.k === 'm') {
    if (!(e.r instanceof Array) || !e.r.length) return null;
    if (s.r === 's') {
      var r = e.r[0];
      if (e.r.length !== 1 || !(r instanceof Array) || r[0] !== s.id) return null;
      var asked = num(r[5], 0, 100), ok = num(r[4], 0, asked), sc = num(r[3], 0, ok * 600), nn = num(r[7], 0, asked);
      return { k: 'm', id: e.id, t: Math.max(e.t, now - 30 * DAY), mode: 1, team: 0, tour: 0, kd: '', label: str(e.label, 120), r: [[s.id, s.n, s.k, sc, ok, asked, num(r[6], 0, nn * 600000), nn, 1, 0]],
        q: (e.q instanceof Array ? e.q : []).slice(0, asked).filter(function(x) { return x instanceof Array; }).map(function(x) { return [str(x[0], 40), x[1] ? 1 : 0, 0]; }) };
    }
    e.r = e.r.slice(0, 40);
    return e;
  }
  return s.r === 'a' && ['add', 'edit', 'del', 'base'].indexOf(e.k) >= 0 ? e : null;
}
function newEpoch(room, b) {
  var ep = 'e' + Date.now();
  b.id = 'b_' + secret().slice(0, 16); b.t = Date.now() + 1;
  var o = {}; o['-0base'] = { i: b.id, d: JSON.stringify(b) };
  put('rooms/' + room + '/ev/' + ep, o);
  put('rooms/' + room + '/epoch', ep);
  var p = blank(); apply(p, b); writePub(room, ep, p);
  return ep;
}

/* ----- لوحة المراكز العامة ----- */
function blank() { return { n: 0, cw: {}, p: [], ids: [] }; }
function readPub(room, ep) {
  var r = JSON.parse(get('rooms/' + PUB) || 'null');
  if (!r || r.h !== hash('pub|' + room) || r.e !== ep) return build(room, ep);
  r.ids = r.ids || [];
  return r;
}
function writePub(room, ep, p) { put('rooms/' + PUB, JSON.stringify({ h: hash('pub|' + room), e: ep, n: p.n, cw: p.cw, p: p.p, ids: p.ids.slice(-400) })); }
function find(p, id, n, k) {
  var i;
  for (i = 0; i < p.p.length; i++) if (p.p[i][0] === id) return p.p[i];
  for (i = 0; i < p.p.length; i++) if (p.p[i][1] === n && p.p[i][2] === k) return p.p[i];
  return null;
}
function add(p, id, n, k, a) {
  n = str(n, 60); k = str(k, 20) || 'زوار';
  if (!n || typeof id !== 'string' || !id) return;
  var x = find(p, id, n, k);
  if (!x) { x = [id.slice(0, 80), n, k, 0, 0, 0, 0, 0]; p.p.push(x); }
  a.forEach(function(v, i) { x[3 + i] += +v > 0 ? +v : 0; });
}
function apply(p, e) {
  if (p.ids.indexOf(e.id) >= 0) return;
  p.ids.push(e.id);
  if (e.k === 'm' && e.r instanceof Array) {
    e.r.slice(0, 40).forEach(function(r) { if (r instanceof Array) add(p, r[0], r[1], r[2], [r[3], r[4], r[5], 1, r[9] ? 1 : 0]); });
    (e.cl instanceof Array ? e.cl : []).slice(0, 4).forEach(function(c) { if (c instanceof Array && c[0]) cw(p, str(c[0], 20), 1, c[4] === 1 ? 1 : 0); });
    p.n++;
  } else if (e.k === 'base') {
    (e.pl || []).forEach(function(a) { if (a instanceof Array && +a[6] > 0) add(p, a[0], a[1], a[2], [a[3], a[4], a[5], a[6], a[7]]); });
    Object.keys(e.cw || {}).forEach(function(c) { cw(p, str(c, 20), +e.cw[c][0] || 0, +e.cw[c][1] || 0); });
    p.n += +e.rounds || 0;
  } else if (e.k === 'edit') { var x = find(p, e.p, e.on, e.oc); if (x && str(e.n, 60)) { x[1] = str(e.n, 60); x[2] = str(e.c, 20) || 'زوار'; } }
  else if (e.k === 'del') { var y = find(p, e.p, e.n, e.c); p.p = p.p.filter(function(z) { return z !== y; }); }
}
function cw(p, c, n, w) { if (!/[.#$\/\[\]]/.test(c)) { var x = p.cw[c] = p.cw[c] || [0, 0]; x[0] += n; x[1] += w; } }
function build(room, ep) {
  var ev = get('rooms/' + room + '/ev/' + ep) || {}, p = blank();
  Object.keys(ev).sort().forEach(function(k) { try { apply(p, JSON.parse(ev[k].d)); } catch (x) {} });
  return p;
}
function rebuild() {
  var room = roomCode();
  if (!room) return;
  var ep = get('rooms/' + room + '/epoch');
  if (ep) writePub(room, ep, build(room, ep));
}
function hourly() { locked(rebuild); }

/* ----- نسخة احتياطية يومية إلى بريد الموقع نفسه: النتائج فقط، بلا رموز ----- */
function backup() {
  var room = roomCode();
  if (!room) return;
  var ep = get('rooms/' + room + '/epoch'), day = Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd');
  var ev = get('rooms/' + room + '/ev/' + ep) || {}, last = Object.keys(ev).sort().pop() || '';
  if (get('srv/bk') === ep + last) return;       // لا جديد منذ آخر نسخة
  MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: 'نسخة احتياطية: لعبة الرياضيات ' + day, body: 'نسخة النتائج. لاستعادتها: وضع المشرف، ثم «النسخ والتصفير»، ثم استيراد ملف.',
    attachments: [Utilities.newBlob(JSON.stringify({ type: 'math-events', ev: ev }), 'application/json', 'math-results-' + day + '.json')] });
  put('srv/bk', ep + last);
}

/* ----- يُشغَّل مرة واحدة من المحرر ----- */
function setup() {
  if (!get('srv/staff')) FIRST_STAFF.forEach(function(p, i) { put('srv/staff/p' + secret().slice(0, 12), { n: p.n, e: p.e, a: 1, t: 1, o: i }); });
  ScriptApp.getProjectTriggers().forEach(function(t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('hourly').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('backup').timeBased().everyDays(1).atHour(3).create();
  console.log('OK: ' + API.staff().s.map(function(x) { return x.n + (x.m ? ' (إيميل)' : ' (بلا إيميل)'); }).join('، '));
}

/* إرسال مباشر من حساب Gmail. خدمة MailApp حفظت الرسالة في «المرسل» ولم تصل */
function b64(t) { return Utilities.base64Encode(t, Utilities.Charset.UTF_8); }
function send(to, subject, text, html) {
  var b = 'b' + secret().slice(0, 20), lines = function(t) { return b64(t).replace(/.{76}/g, '$&\r\n'); };
  var m = ['From: =?UTF-8?B?' + b64('لعبة الرياضيات') + '?= <' + Session.getEffectiveUser().getEmail() + '>', 'To: ' + to, 'Subject: ' + '=?UTF-8?B?' + b64(subject) + '?=', 'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="' + b + '"', '',
    '--' + b, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lines(text),
    '--' + b, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', lines(html), '--' + b + '--', ''].join('\r\n');
  Gmail.Users.Messages.send({ raw: Utilities.base64EncodeWebSafe(m, Utilities.Charset.UTF_8) }, 'me');
}
/* تجربة من المحرر: ترسل رسالة إلى أول شخص له بريد */
function testMail() {
  var s = get('srv/staff') || {}, L = Object.keys(s).map(function(k) { return s[k]; }).filter(function(p) { return p.e; }).sort(function(a, b) { return a.o - b.o; });
  send(L[0].e, 'تجربة بريد لعبة الرياضيات', 'وصلت رسالة التجربة. البريد يعمل.', '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:18px">وصلت رسالة التجربة. البريد يعمل.</div>');
  console.log('OK: أُرسلت إلى ' + mask(L[0].e));
}

function mask(e) { var a = e.split('@'); return a[0].slice(0, 2) + '•••' + a[0].slice(-2) + '@' + a[1]; }
function roleName(r) { return r === 'a' ? 'المشرف' : 'المعلم'; }
function mailText(n, c, r) { return 'أهلًا ' + n + '،\n\nرمز الدخول إلى وضع ' + roleName(r) + ': ' + c + '\n\nصالح 10 دقائق. إذا لم تطلبه فتجاهل الرسالة، ولا تعطه أحدًا.'; }
function mailHtml(n, c, r, i) {
  function h(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  return '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;max-width:460px;margin:auto;background:#151e4e;color:#fff;border-radius:16px;padding:28px;text-align:center">' +
    '<div style="font-size:22px;font-weight:bold;color:#ffcf5c">لعبة الرياضيات</div><p style="font-size:16px">أهلًا ' + h(n) + '، هذا رمز الدخول إلى وضع ' + roleName(r) + '</p>' +
    '<div dir="ltr" style="font-size:40px;font-weight:bold;letter-spacing:10px;background:#0a1030;border-radius:12px;padding:16px">' + c + '</div>' +
    '<p style="font-size:14px;color:#c9d2f5">صالح ' + '10 دقائق.' + (i.d ? '<br>الجهاز: ' + h(i.d) : '') + '<br>إذا لم تطلبه فتجاهل الرسالة، ولا تعطه أحدًا.</p></div>';
}
