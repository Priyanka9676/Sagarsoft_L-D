"""The SCORM 1.2 runtime page template, and the API bridge injected into package pages.

The template is filled in by app/services/player_page.py (served by the LMS content routes). It hosts the package in
an iframe, exposes the synchronous `window.API` object SCORM 1.2 content looks for, and saves the learner's progress
(bookmark, status, score, suspend_data) back to the server, so a course resumes where the learner left off - across
reloads, logouts, browsers and devices.

Whatever the packaged content caches in browser storage itself (bypassing the SCORM API) is wiped on each load and
replaced by this learner's own saved copy: storage is partitioned by origin, not by who is signed in, so it would
otherwise leak between users.
"""
import codecs
import re

# The SCORM spec has content look for `API` by walking up its parent windows, and the player provides it on
# the page that hosts the iframe. Plenty of real courses skip the walk and read only `window.API` in their
# own page - they never find the API, and every save is silently skipped. Running this first in each
# package page makes the player's API visible there too, whichever way the course looks for it.
_API_BRIDGE = (
    b"<script>try{if(!window.API&&window.parent&&window.parent!==window&&window.parent.API)"
    b"window.API=window.parent.API}catch(e){}</script>"
)
_HEAD_TAG = re.compile(rb"<head(?:\s[^>]*)?>", re.IGNORECASE)
_HTML_TAG = re.compile(rb"<html(?:\s[^>]*)?>", re.IGNORECASE)


def inject_api_bridge(html: bytes) -> bytes:
    """`html` with the API bridge placed right after its opening <head> (or <html>) tag, so it runs before any
    of the page's own scripts. A page with neither tag, or in UTF-16 (a BOM, not ASCII-compatible), is
    returned unchanged."""
    if html.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return html
    match = _HEAD_TAG.search(html) or _HTML_TAG.search(html)
    return html if match is None else html[: match.end()] + _API_BRIDGE + html[match.end():]


_TEMPLATE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>__TITLE__</title>
<style>html,body{margin:0;height:100%;background:#fff}iframe{border:0;width:100%;display:block}</style>
</head><body>
__MENUBAR__<iframe id="content" title="SCORM content" allow="fullscreen" __IFRAME_STYLE__></iframe>
<script>
(function () {
  var CFG = __CFG__;
  var saved = CFG.saved;  // this user's progress from the server, or null (first launch / no token)

  // Browser-side copy of this learner's latest state (CFG.localBackup, the LMS only). A save can be lost while the
  // learner is leaving (the tab closes, the iframe is removed, the network drops); the copy is written locally at once
  // and, when it is newer than what the server has and was never acknowledged, it is what the course resumes from -
  // and is sent again. Only this learner's own entry survives the storage clean-up below.
  var scrollOn = !!(CFG.resumeScroll && CFG.launchToken);  // resume inside a long lesson, see "Resume inside a lesson"
  var BK_PREFIX = 'kanvas.scorm.bk|', bkKey = '', bkRaw = null, resendBackup = false;
  try {
    if (CFG.localBackup && CFG.launchToken) {
      bkKey = BK_PREFIX + CFG.packageId + '|' + CFG.studentId + '|' + (new URL(CFG.progressUrl, location.href).searchParams.get('m') || '');
      bkRaw = localStorage.getItem(bkKey);
    }
  } catch (e) { bkKey = ''; bkRaw = null; }

  // Anything the packaged content itself wrote to storage (bypassing the SCORM API) gets a clean slate -
  // then this user's own copy of the content's localStorage (saved with their progress) is put back, since
  // many packages keep their bookmark there instead of reading cmi.suspend_data.
  try { localStorage.clear(); sessionStorage.clear(); } catch (e) { /* storage blocked (e.g. private mode) */ }
  try { if (bkKey && bkRaw) localStorage.setItem(bkKey, bkRaw); } catch (e) { /* storage blocked */ }
  try {
    var bk = bkRaw ? JSON.parse(bkRaw) : null;
    if (bk && !bk.acked && bk.body && bk.t > ((saved && saved.savedAt) || 0)) {
      saved = Object.assign({}, saved || {}, JSON.parse(bk.body));
      resendBackup = true;
    }
  } catch (e) { /* unreadable copy - use the server's */ }
  try {
    if (window.indexedDB && indexedDB.databases) {
      indexedDB.databases().then(function (dbs) {
        dbs.forEach(function (db) { if (db.name) indexedDB.deleteDatabase(db.name); });
      });
    }
  } catch (e) { /* not supported - ignore */ }
  try {
    var restored = saved && saved.localStorage ? JSON.parse(saved.localStorage) : null;
    if (restored && typeof restored === 'object') {
      Object.keys(restored).forEach(function (k) {
        if (typeof restored[k] === 'string') localStorage.setItem(k, restored[k]);
      });
    }
  } catch (e) { /* corrupt or storage blocked - start fresh */ }

  function storageSnapshot() {
    try {
      var out = {};
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k.indexOf(BK_PREFIX) !== 0) out[k] = localStorage.getItem(k);  // not our own backup entry
      }
      var json = JSON.stringify(out);
      return json.length <= 256 * 1024 ? json : null;  // too big to keep: skip it rather than fail the save
    } catch (e) { return null; }
  }

  // Event based, no polling: saves are debounced while the course is busy calling LMSSetValue, sent at once on
  // LMSFinish, when the page is hidden/closed and on every LMSCommit, and chained so they always reach the server
  // in order.
  // Content calls LMSSetValue constantly (Rise: suspend_data / session_time on every interaction). The first change
  // saves at once; further changes are held for SAVE_MIN_GAP_MS after a send and go out together in one trailing
  // save, so every activity reaches the server without one request per call. LMSCommit, LMSFinish and page hide
  // save at once.
  var SAVE_MIN_GAP_MS = 1500, lastSentAt = 0;
  var saveTimer = null, saving = Promise.resolve(), lastSent = null;
  function snapshot() {
    return JSON.stringify({
      lessonLocation: store['cmi.core.lesson_location'],
      lessonStatus: store['cmi.core.lesson_status'],
      scoreRaw: store['cmi.core.score.raw'],
      scoreMin: store['cmi.core.score.min'],
      scoreMax: store['cmi.core.score.max'],
      // time spent this session counts even if the course is closed without calling LMSFinish
      totalTime: sessionTime ? fromCs(toCs(store['cmi.core.total_time']) + toCs(sessionTime)) : store['cmi.core.total_time'],
      suspendData: store['cmi.suspend_data'],
      localStorage: storageSnapshot()
    });
  }
  var bkTimer = null;
  function writeBackup(body, acked) {
    if (!bkKey) return;
    try { localStorage.setItem(bkKey, JSON.stringify({ t: Date.now(), body: body, acked: !!acked })); } catch (e) { /* full or blocked */ }
  }
  function ackBackup(body) {  // the server confirmed this body: only mark the copy if it is still the same state
    if (!bkKey) return;
    try { var b = JSON.parse(localStorage.getItem(bkKey)); if (b && b.body === body) writeBackup(body, true); } catch (e) { /* ignore */ }
  }
  // every SetValue is kept locally within half a second, even if the request cannot go out
  function scheduleBackup() {
    if (!bkKey || bkTimer) return;
    bkTimer = setTimeout(function () { bkTimer = null; writeBackup(snapshot(), false); }, 500);
  }
  function retryable(body) { if (lastSent === body) lastSent = null; }  // so the next change (or page hide) sends it again
  function persist(now, leaving) {
    if (!CFG.launchToken) return;  // no signed-in user: play, but don't save
    if (now) flushScroll();  // the scroll position travels in the saved localStorage, so write it before the snapshot
    if (!now) {
      // a change right after a send waits for the rest of the gap (one trailing save carries everything since)
      var wait = SAVE_MIN_GAP_MS - (Date.now() - lastSentAt);
      if (wait > 0) { if (!saveTimer) saveTimer = setTimeout(function () { saveTimer = null; persist(true); }, wait); return; }
    }
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    var body = snapshot();
    if (body === lastSent) return;  // nothing changed since the last save: skip the request (commits often repeat)
    lastSent = body; lastSentAt = Date.now();
    writeBackup(body, false);  // before anything can fail on the way to the server
    // The learner is leaving (Back to My Learning unmounts this iframe): a beacon is the browser's own way to get a
    // request out of a page that is going away, and it is sent at once instead of behind the queued saves. It is
    // capped at 64 KiB; a bigger body falls through to the normal save.
    if (leaving && navigator.sendBeacon && body.length < 60000) {
      try { if (navigator.sendBeacon(CFG.progressUrl, new Blob([body], { type: 'application/json' }))) return; } catch (e) { /* fall back to fetch */ }
    }
    saving = saving.then(function () {
      return fetch(CFG.progressUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        // keepalive requests are capped at 64 KiB by browsers (a bigger one throws and the save is lost)
        body: body, keepalive: body.length < 40000 })
        .then(function (res) {
          // The LMS answers {status, progressPct}; relay it to the page so it needs no separate request (Kanvas: 204; the LMS: 200 = nothing changed, 201 = something was saved).
          if (res && (res.status === 200 || res.status === 201)) { ackBackup(body); return res.json().then(function (d) { notify('progress', d); }); }
          if (!res || res.status >= 500) retryable(body);
        })
        .catch(function () { retryable(body); });  // offline / unreadable
    });
  }
  // Content may update localStorage without any SCORM call, so also save when that changes - at the moments
  // the page can go away (hidden / closed); there is no timer.
  function saveIfChanged(leaving) { flushScroll(); if (CFG.launchToken && (saveTimer || snapshot() !== lastSent)) persist(true, leaving === true); }
  // Safety net, as in the original player: every 10 seconds send anything that changed without a SCORM call (the
  // content writing to localStorage, a scroll) or whose save was missed. Nothing is sent when nothing changed.
  setInterval(function () { saveIfChanged(false); }, 10000);
  // Every way a page can go away: tab/window closed or navigated (pagehide, beforeunload), the iframe removed by the
  // app, the tab or app sent to the background (visibilitychange - the last event a mobile browser reliably gives
  // before it may kill the page) and the browser freezing the page (freeze). Saves are skipped when nothing changed.
  window.addEventListener('pagehide', function () { saveIfChanged(true); });
  window.addEventListener('beforeunload', function () { saveIfChanged(true); });
  document.addEventListener('freeze', function () { saveIfChanged(true); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') saveIfChanged(true); });

  // SCORM 1.2 CMITimespan (HHHH:MM:SS.SS) <-> hundredths of a second, to add session_time to total_time.
  function toCs(t) {
    var m = /^(\d{2,4}):(\d{2}):(\d{2})(\.(\d{1,2}))?$/.exec(t || '');
    if (!m) return 0;
    return ((+m[1] * 60 + +m[2]) * 60 + +m[3]) * 100 + (m[5] ? +(m[5] + '0').slice(0, 2) : 0);
  }
  function fromCs(cs) {
    function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
    var h = Math.floor(cs / 360000), mi = Math.floor(cs / 6000) % 60, se = Math.floor(cs / 100) % 60;
    return pad(Math.min(h, 9999), 4) + ':' + pad(mi, 2) + ':' + pad(se, 2) + '.' + pad(cs % 100, 2);
  }

  var store = {
    'cmi.core.student_id': CFG.studentId,
    'cmi.core.student_name': CFG.studentName,
    'cmi.core.lesson_location': saved ? saved.lessonLocation : '',
    'cmi.core.credit': 'credit',
    'cmi.core.lesson_status': saved ? saved.lessonStatus : 'not attempted',
    'cmi.core.entry': saved ? 'resume' : 'ab-initio',
    'cmi.core.score.raw': saved ? saved.scoreRaw : '',
    'cmi.core.score.max': saved ? saved.scoreMax : '',
    'cmi.core.score.min': saved ? saved.scoreMin : '',
    'cmi.core.total_time': saved ? saved.totalTime : '0000:00:00.00',
    // 'normal' (not 'browse'): many packages only bookmark and record status in normal mode.
    'cmi.core.lesson_mode': 'normal',
    'cmi.suspend_data': saved ? saved.suspendData : '',
    'cmi.launch_data': '',
    'cmi.comments': '',
    'cmi.comments_from_lms': ''
  };
  var readOnly = { 'cmi.core.student_id': 1, 'cmi.core.student_name': 1, 'cmi.core.credit': 1, 'cmi.core.entry': 1,
    'cmi.core.total_time': 1, 'cmi.core.lesson_mode': 1, 'cmi.launch_data': 1, 'cmi.comments_from_lms': 1 };
  var writeOnly = { 'cmi.core.session_time': 1, 'cmi.core.exit': 1 };
  var keywords = {
    'cmi._version': '3.4',
    'cmi.core._children': 'student_id,student_name,lesson_location,credit,lesson_status,entry,score,total_time,lesson_mode,exit,session_time',
    'cmi.core.score._children': 'raw,min,max'
  };
  var STATUSES = ['passed', 'completed', 'failed', 'incomplete', 'browsed', 'not attempted'];
  var EXITS = ['time-out', 'suspend', 'logout', ''];
  var ERRORS = { 0: 'No error', 101: 'General exception', 201: 'Invalid argument error', 301: 'Not initialized',
    401: 'Not implemented error', 402: 'Invalid set value, element is a keyword', 403: 'Element is read only',
    404: 'Element is write only', 405: 'Incorrect Data Type' };
  var initialized = false, err = 0, sessionTime = '', exitValue = '';

  function notify(type, progress) {
    try {
      parent.postMessage({ source: 'kanvas-scorm', type: type, packageId: CFG.packageId, progress: progress || null, data: {
        lessonStatus: store['cmi.core.lesson_status'], scoreRaw: store['cmi.core.score.raw'],
        lessonLocation: store['cmi.core.lesson_location'], sessionTime: sessionTime, exit: exitValue,
        hasSuspendData: store['cmi.suspend_data'] !== ''
      } }, '*');
    } catch (e) { /* no parent to notify */ }
  }
  function isScore(v) { return /^\s*-?\d+(\.\d+)?\s*$/.test(v) && parseFloat(v) >= 0 && parseFloat(v) <= 100; }

  window.API = {
    LMSInitialize: function (p) {
      if (p !== '') { err = 201; return 'false'; }
      if (initialized) { err = 101; return 'false'; }
      initialized = true; err = 0; notify('initialize'); return 'true';
    },
    LMSFinish: function (p) {
      if (p !== '') { err = 201; return 'false'; }
      if (!initialized) { err = 301; return 'false'; }
      initialized = false; err = 0;
      if (sessionTime) { store['cmi.core.total_time'] = fromCs(toCs(store['cmi.core.total_time']) + toCs(sessionTime)); sessionTime = ''; }
      persist(true); notify('finish'); return 'true';
    },
    LMSGetValue: function (el) {
      if (!initialized) { err = 301; return ''; }
      err = 0;
      if (writeOnly[el]) { err = 404; return ''; }
      if (Object.prototype.hasOwnProperty.call(keywords, el)) return keywords[el];
      if (Object.prototype.hasOwnProperty.call(store, el)) return String(store[el]);
      err = 401; return '';
    },
    LMSSetValue: function (el, value) {
      if (!initialized) { err = 301; return 'false'; }
      err = 0; value = String(value);
      if (Object.prototype.hasOwnProperty.call(keywords, el)) { err = 402; return 'false'; }
      if (readOnly[el]) { err = 403; return 'false'; }
      if (el === 'cmi.core.session_time') {
        if (!/^\d{2,4}:\d{2}:\d{2}(\.\d{1,2})?$/.test(value)) { err = 405; return 'false'; }
        sessionTime = value; return 'true';
      }
      if (el === 'cmi.core.exit') {
        if (EXITS.indexOf(value) < 0) { err = 405; return 'false'; }
        exitValue = value; return 'true';
      }
      if (!Object.prototype.hasOwnProperty.call(store, el)) { err = 401; return 'false'; }
      if (el === 'cmi.core.lesson_status' && STATUSES.indexOf(value) < 0) { err = 405; return 'false'; }
      if (/^cmi\.core\.score\.(raw|min|max)$/.test(el) && value !== '' && !isScore(value)) { err = 405; return 'false'; }
      if (el === 'cmi.core.lesson_location' && value.length > 255) { err = 405; return 'false'; }
      if (el === 'cmi.suspend_data' && value.length > 64000) { err = 405; return 'false'; }
      store[el] = value; persist(false); scheduleBackup(); if (scrollOn) attachScrollListeners(); notify('update'); return 'true';
    },
    LMSCommit: function (p) {
      if (p !== '') { err = 201; return 'false'; }
      if (!initialized) { err = 301; return 'false'; }
      err = 0;
      // a commit is the content asking to persist now (e.g. after a slide change), so save at once whenever anything
      // differs from the last send; persist() skips the request when nothing changed
      persist(true);
      notify('commit'); return 'true';
    },
    LMSGetLastError: function () { return String(err); },
    LMSGetErrorString: function (code) { return ERRORS[parseInt(code, 10)] || ''; },
    LMSGetDiagnostic: function (code) { return ERRORS[parseInt(code || err, 10)] || ''; }
  };

  if (resendBackup) persist(true);  // the server never got the last state of the previous visit: send it now
  var frame = document.getElementById('content');

  // ---- Resume inside a lesson -----------------------------------------------------------------------------------
  // SCORM only bookmarks the lesson, so a long lesson reopens at its top. The content is served from this origin,
  // so the player can watch how far the learner scrolled the lesson, keep it with the rest of the saved state (the
  // localStorage that is saved with the progress) and scroll back there when the course is opened again.
  var SCROLL_KEY = 'kanvas.scroll', want = null, restoring = false, pendingScroll = null, scrollWriteTimer = null, scrollSendTimer = null;
  if (scrollOn) {
    try {
      var sv = JSON.parse(localStorage.getItem(SCROLL_KEY) || 'null');
      if (sv && typeof sv.y === 'number' && sv.y > 150 && typeof sv.h === 'string') { want = sv; restoring = true; }
    } catch (e) { /* no usable position */ }
  }
  function contentWindows(w, out) {  // every same-origin window inside the content frame
    out = out || [];
    try { for (var i = 0; i < w.frames.length; i++) { var c = w.frames[i]; void c.document; out.push(c); contentWindows(c, out); } } catch (e) { /* cross-origin */ }
    return out;
  }
  function isPageScroller(el, w) {  // the lesson's own scroll area, not a sidebar or a small widget
    return el.id === 'page-wrap' || (el.clientHeight > 150 && el.clientWidth >= 0.5 * w.innerWidth && el.scrollHeight > el.clientHeight + 40);
  }
  function pageScroller(w) {
    var d = w.document, el = d.getElementById('page-wrap');
    if (!el) {
      var all = d.querySelectorAll('*'), best = null;
      for (var i = 0; i < all.length; i++) {
        var e = all[i];
        if (!isPageScroller(e, w) || (best && e.clientWidth * e.clientHeight <= best.clientWidth * best.clientHeight)) continue;
        var ov = w.getComputedStyle(e).overflowY;
        if (ov === 'auto' || ov === 'scroll') best = e;
      }
      el = best || (w !== window && d.scrollingElement && isPageScroller(d.scrollingElement, w) ? d.scrollingElement : null);
    }
    return el && el.scrollHeight > el.clientHeight + 40 ? el : null;
  }
  function onScroll(ev) {
    if (restoring) return;  // the content's own scrolling while it opens must not overwrite the saved position
    var t = ev.target, el = t && t.nodeType === 9 ? t.scrollingElement : t;
    if (!el || el.nodeType !== 1) return;
    var w = el.ownerDocument.defaultView;
    if (!w || !isPageScroller(el, w)) return;
    pendingScroll = { h: w.location.pathname + w.location.hash, y: Math.round(el.scrollTop) };
    if (!scrollWriteTimer) scrollWriteTimer = setTimeout(flushScroll, 400);
  }
  function flushScroll() {
    if (scrollWriteTimer) { clearTimeout(scrollWriteTimer); scrollWriteTimer = null; }
    if (!pendingScroll) return;
    try { localStorage.setItem(SCROLL_KEY, JSON.stringify(pendingScroll)); } catch (e) { /* full or blocked */ }
    pendingScroll = null;
    scheduleBackup();
    // scrolling alone sends at most one save every few seconds; leaving the page sends at once (saveIfChanged)
    if (!scrollSendTimer) scrollSendTimer = setTimeout(function () { scrollSendTimer = null; persist(false); }, 3000);
  }
  function stopRestoring() { restoring = false; }  // the learner took over: never fight their scrolling
  function attachScrollListeners() {
    if (!scrollOn) return;
    contentWindows(frame.contentWindow).forEach(function (w) {
      if (w.__kanvasScroll) return;
      w.__kanvasScroll = true;
      try {
        w.document.addEventListener('scroll', onScroll, true);
        ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (n) { w.document.addEventListener(n, stopRestoring, true); });
      } catch (e) { /* not reachable */ }
    });
  }
  // The lesson is rendered late, so scroll back once it is tall enough; stop when it has stayed put for a moment, the
  // learner scrolls, the lesson is another one, or after about 40 seconds.
  var restoreTries = 0, stableCount = 0;
  function tryRestore() {
    if (!restoring) return;
    if (++restoreTries > 100) { restoring = false; return; }
    contentWindows(frame.contentWindow).some(function (w) {
      var el;
      try { el = pageScroller(w); } catch (e) { return false; }
      if (!el) return false;
      if (w.location.pathname + w.location.hash !== want.h) { if (restoreTries > 25) restoring = false; return true; }
      if (el.scrollHeight - el.clientHeight < want.y - 5) return true;  // not fully rendered yet
      if (Math.abs(el.scrollTop - want.y) > 20) { el.scrollTop = want.y; stableCount = 0; }
      else if (++stableCount >= 3) restoring = false;
      return true;
    });
    if (restoring) setTimeout(tryRestore, 400);
  }
  if (scrollOn) {
    frame.addEventListener('load', attachScrollListeners);
    [1000, 3000, 8000, 20000].forEach(function (ms) { setTimeout(attachScrollListeners, ms); });
    if (want) setTimeout(tryRestore, 1000);
  }

  frame.src = CFG.launchUrl;
  notify('ready');
})();
</script></body></html>
"""


def player_template() -> str:
    """The SCORM player page template. Placeholders: __CFG__ (JSON config), __TITLE__, __MENUBAR__, __IFRAME_STYLE__.
    A public accessor so other packages (the LMS) do not import the private `_TEMPLATE`."""
    return _TEMPLATE
