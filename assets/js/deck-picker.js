/* 電子白板「選簡報」（2026-10-31）：老師自己選要開哪份簡報，不限當節進度。
 *
 * 清單＝班網 lessons.json（Board 開頁就讀、有快取）＋下面的 EXTRAS；開啟走 lesson-mode.js 的 CMDeck.open。
 * 「今天」＝每日課程進度當天掛的單元（Board.todayLessons）；「最近」只記在這台電腦，不進跨電腦同步。
 * 依考試範圍分區（2026-12-24 老師定案）：左欄「期末考／期中考」各一塊，先課程、後複習；考完的變灰蓋「✓ 已考完」沉到下面。
 *   右欄複習先「課堂總複習」（代碼 R＝一輪一輪上）、後「考卷複習」（代碼 P）；畫面不出現 P、R 代碼。
 *   考試日期與期中考到第幾課＝班網 calendar.json（Board.exams）；讀不到就用 CUT，照樣分區、只是沒有日期。
 * 開啟前先試連，連不上就留在選單提示，不開空白頁（漸進增強）。
 */
(function () {
  'use strict';
  if (!window.Board || !window.CMDeck) return;
  var $ = function (id) { return document.getElementById(id); };
  var box = $('deck-pick');

  /* 不在 lessons.json 的教材（放公開教材庫 lessons/），新增就加一列 */
  var EXTRAS = [
    { title: '四季臺灣 3D 地圖', sub: '社會・平時卷複習', path: '/lessons/平時卷複習/四季臺灣3D地圖範本.html' },
    { title: '平時卷複習目錄', sub: '三科平時卷總複習入口', path: '/lessons/平時卷複習/index.html' }
  ];
  var STAGES = [['site', '教學'], ['pretest', '前測'], ['differentiated', '練習'], ['review', '複習'], ['exam', '評量']];
  var FILE = /\/(0\.pretest|1\.teach|2\.practice|3\.review|4\.exam)\.html$/;
  var SUBJECTS = ['國語', '數學', '社會'], OTHER = '其他';
  var RECENT_KEY = 'classManager.deckRecent.v1', RECENT_MAX = 5;
  var CN = '一二三四五六七八九十', CUT = { '國語': 6, '數學': 5, '社會': 2 };   /* 期中考到第幾課（行事曆讀不到時的預設） */
  var EXAMS = ['期中考', '期末考'];
  /* ex＝選到哪次考試（0 期中、1 期末、-1 不分範圍）；grp＝第幾課的數字、'R' 複習、'x' 不分範圍；unfold＝展開哪一塊 */
  var subj = null, ex = 1, grp = null, unfold = {}, term = '';   /* term＝年段（四上／四下）：兩學期課次同號，清單一次只列一個學期 */

  function esc(s) { return String(s == null ? '' : s).replace(/[<>&"]/g, function (c) { return { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]; }); }
  function code(L) { return String(L.title || '').split(/\s/)[0]; }
  function name(L) { return String(L.title || '').replace(/^\S+\s*/, ''); }
  /* 代碼 → 屬於哪次考試：國L1-2／社1-1＝課次；國R1-3＝期中第 3 輪、R2＝期末；國P7 看標題「｜L7～L12／單元三」的起始課 */
  function info(L) {
    var m = code(L).match(/^[^A-Z0-9]*([A-Z]?)(\d+)(?:-(\d+))?/); if (!m) return { k: 'x', e: -1, n: 0 };
    var n = +m[2], c = cutOf(L.subject);
    if (m[1] === 'R') return { k: 'R', e: n === 1 ? 0 : 1, n: +m[3] || 0 };
    if (m[1] === 'P') {
      var t = String(L.title).split('｜')[1] || String(L.title), a = t.match(/L(\d+)/), u = t.match(/單元([一二三四五六七八九十])/);
      return { k: 'P', e: (a ? +a[1] : u ? CN.indexOf(u[1]) + 1 : 0) > c ? 1 : 0, n: n };
    }
    return { k: 'L', e: n > c ? 1 : 0, n: n };
  }
  /* 這個學期的兩次考試：上學期 8～1 月、下學期 2～7 月；學年看這學期教材的日期，沒日期就看今天 */
  function examOf(i) {
    var d = Tool.todayKey(); lessons().forEach(function (L) { if (L.grade === term && L.date) d = L.date; });
    var y = +d.slice(0, 4) - (+d.slice(5, 7) < 8 ? 1 : 0), up = !/下$/.test(term);
    var from = up ? y + '-08-01' : (y + 1) + '-02-01', to = up ? (y + 1) + '-02-01' : (y + 1) + '-08-01';
    var e = Board.exams().filter(function (x) { return x.title === EXAMS[i] && x.start >= from && x.start < to; })[0];
    return e || { title: EXAMS[i], start: '', end: '', limit: to, notes: '' };
  }
  /* 沒有考試日期時：期末範圍的課已經開始上，就當期中考完了 */
  function isDone(i) {
    var e = examOf(i), t = Tool.todayKey(); if (e.end || i) return t > (e.end || e.limit);
    return t > e.limit || lessons().some(function (L) { var f = info(L); return L.grade === term && f.k === 'L' && f.e === 1 && L.date && L.date <= t; });
  }
  function cutOf(s) {
    var m = String(examOf(0).notes).match(new RegExp(s.charAt(0) + '\\s*[（(]\\s*[LU]?\\d+\\s*[-～~]\\s*[LU]?(\\d+)'));
    return m ? +m[1] : CUT[s] || 99;
  }
  function range(i) {
    var a = ofSubject(subj).map(info).filter(function (f) { return f.k === 'L' && f.e === i; }).map(function (f) { return f.n; });
    if (!a.length) return '';
    var x = Math.min.apply(0, a), y = Math.max.apply(0, a);
    return subj === '社會' ? '單元' + CN[x - 1] + (y > x ? '、' + CN[y - 1] : '') : '第 ' + x + (y > x ? '～' + y : '') + (subj === '數學' ? ' 單元' : ' 課');
  }
  /* 複習類看得懂的名稱：[標題, 補充說明] */
  function nice(L) {
    var f = info(L), a = name(L).split('｜');
    if (f.k === 'R') return ['第 ' + f.n + ' 輪', a[0].replace(/期[中末]總複習(第\d輪|總覽)?/, '') || a[1] || ''];
    if (f.k === 'P') return [a[0].replace(/^期[中末]/, '').replace(/^總複習第二份$/, '總複習（第二份）').replace(/^(L|單元)?[\d～~-]+平時卷檢討(複習)?$/, '平時卷檢討'), a[1] || ''];
    if (f.k === 'x') return [name(L), ''];
    return [code(L).replace(/^[國數社]/, ''), name(L)];
  }
  /* 快捷鈕用的全名：國語 期末第 1 輪、數學 L6-1、社會 期末相似題總複習 */
  function fullName(L) {
    var f = info(L), t = nice(L)[0], w = EXAMS[f.e] ? EXAMS[f.e].slice(0, 2) : '';
    return L.subject + ' ' + (f.k === 'R' || f.k === 'P' ? w + t : t);
  }
  function labelOf(path) {
    var out = '';
    lessons().forEach(function (L) { STAGES.forEach(function (s) { if (deckPath(L.links && L.links[s[0]]) === path) out = fullName(L) + ' ' + s[1]; }); });
    return out;
  }
  function md(d) { var p = String(d || '').split('-'); return p.length === 3 ? (+p[1]) + '/' + (+p[2]) : ''; }
  /* 只開公開教材庫的頁面，其他網域一律不開 */
  function deckPath(s) {
    var u; try { u = new URL(s, location.href); } catch (e) { return ''; }
    if (u.origin !== location.origin && u.hostname !== 'flyshan2010.github.io') return '';
    return FILE.test(u.pathname) && u.pathname.indexOf('/lessons/') === 0 ? u.pathname : '';
  }
  function lessons() { return Board.lessons(); }
  function terms() { var o = []; lessons().forEach(function (L) { if (L.grade && o.indexOf(L.grade) < 0) o.push(L.grade); }); return o.sort(); }
  function ofSubject(s) { return lessons().filter(function (L) { return L.subject === s && (!term || !L.grade || L.grade === term); }); }
  function todayCodes() { return Board.todayLessons().filter(function (L) { return !term || !L.grade || L.grade === term; }).map(code); }

  function recent() { try { var a = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function remember(path, label) {
    var a = recent().filter(function (x) { return x.path !== path; });
    a.unshift({ path: path, label: label });
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(a.slice(0, RECENT_MAX))); } catch (e) {}
  }

  /* 選到某個單元所在的那一格；沒有指定就落在還沒考的那次考試的複習，沒有複習就落在第一課 */
  function land(L) {
    unfold = {};
    if (!L) {
      var i = isDone(0) ? 1 : 0, ls = ofSubject(subj).filter(function (x) { return info(x).e === i; });
      L = ls.filter(function (x) { return info(x).k !== 'L'; })[0] || ls[0] || ofSubject(subj)[0];
    }
    if (!L) { grp = null; return; }
    var f = info(L); ex = f.e; grp = f.k === 'L' ? f.n : f.k === 'x' ? 'x' : 'R';
  }

  /* 預設落在現在進度：當節 → 今天第一筆 → 日期最近且已開始的單元 */
  function pickDefault() {
    var i = Board.periodInfo(), unit = i && i.lesson && i.lesson.unit, L = null, list = lessons(), now = Tool.todayKey();
    if (unit) L = Wall.pickLesson(list, unit, i.lesson.grade);
    if (!L) L = Board.todayLessons()[0];
    if (!L) list.forEach(function (x) { if (x.date && x.date <= now && (!L || x.date > L.date)) L = x; });
    var ts = terms(); term = (L && L.grade) || ts[ts.length - 1] || '';
    subj = L ? L.subject : SUBJECTS[0]; land(L);
  }

  function paint() {
    var tabs = SUBJECTS.concat(OTHER).map(function (s) {
      return '<button type="button" class="dp-tab' + (s === subj ? ' on' : '') + '" data-s="' + esc(s) + '" data-c="' + SUBJECTS.indexOf(s) + '">' + esc(s) + '</button>';
    }).join('');
    var ts = terms();
    if (ts.length > 1) tabs += ts.map(function (t) {
      return '<button type="button" class="dp-tab' + (t === term ? ' on' : '') + '" data-t="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
    var quick = Board.todayLessons().map(function (L) {
      var p = deckPath(L.links && L.links.site) || deckPath(L.links && L.links.review);
      return p ? '<button type="button" class="dp-q" data-open="' + esc(p) + '" data-label="' + esc(fullName(L) + ' 教學') + '">' + esc(fullName(L)) + '</button>' : '';
    }).join('');
    var rec = recent().slice(0, 3).map(function (x) {
      var t = labelOf(x.path) || x.label;
      return '<button type="button" class="dp-q rec" data-open="' + esc(x.path) + '" data-label="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
    var isOther = subj === OTHER, left = '', rows = '', done = false;
    box.dataset.c = SUBJECTS.indexOf(subj);
    if (isOther) {
      rows = EXTRAS.map(function (x) {
        return '<div class="dp-row"><div class="dp-rt"><b>' + esc(x.title) + '</b><span>' + esc(x.sub) + '</span></div><div class="dp-acts"><button type="button" class="dp-a main" data-open="' + esc(encodeURI(x.path)) + '" data-label="' + esc(x.title) + '">▶ 開啟</button></div></div>';
      }).join('');
    } else {
      var cur = todayCodes(), ls = ofSubject(subj), isNow = function (L) { return cur.indexOf(code(L)) >= 0; };
      var of = function (i) { return ls.filter(function (L) { return info(L).e === i; }); };
      var stamp = '<span class="dp-stamp">✓ 已考完</span>', now = isDone(0) ? 1 : 0;
      /* 還沒考的在上面，考完的沉到下面 */
      left = [0, 1].sort(function (a, b) { return isDone(a) - isDone(b) || (isDone(a) ? b - a : a - b); }).map(function (i) {
        var e = examOf(i), it = of(i), gs = [], rv = 0, op = unfold[i] != null ? unfold[i] : i === ex;
        if (!it.length) return '';
        it.forEach(function (L) { var f = info(L); if (f.k !== 'L') rv++; else if (gs.indexOf(f.n) < 0) gs.push(f.n); });
        gs.sort(function (a, b) { return a - b; });
        var days = e.start ? Math.round((new Date(e.start) - new Date(Tool.todayKey())) / 864e5) : null;
        var st = isDone(i) ? stamp : days == null ? '' : days > 0 ? '還有 ' + days + ' 天' : '考試中';
        return '<section class="dp-ex' + (isDone(i) ? ' done' : i !== now ? ' wait' : '') + '"><button type="button" class="dp-hd" data-x="' + i + '" aria-expanded="' + op + '"><span class="a">' + e.title + '<em>' + st + '</em></span>' +
          '<span class="b">' + range(i) + (e.start ? '　' + md(e.start) + (e.end > e.start ? '～' + md(e.end) : '') : '') + '<em>' + (op ? '收合 ▴' : '展開 ▾') + '</em></span></button>' +
          (!op ? '' : '<div class="dp-in"><div class="dp-gs">' + gs.map(function (g) {
            var on = it.some(function (L) { var f = info(L); return f.k === 'L' && f.n === g && isNow(L); });
            return '<button type="button" class="dp-g' + (i === ex && g === grp ? ' on' : '') + (on ? ' cur' : '') + '" data-e="' + i + '" data-g="' + g + '">' + (subj === '社會' ? '單元' : 'L') + g + '</button>';
          }).join('') + '</div>' + (rv ? '<button type="button" class="dp-g rv' + (i === ex && grp === 'R' ? ' on' : '') + '" data-e="' + i + '" data-g="R"><span>' + e.title.slice(0, 2) + '複習</span><small>' + rv + ' 份</small></button>' : '') + '</div>') + '</section>';
      }).join('');
      if (of(-1).length) left += '<button type="button" class="dp-g rv free' + (grp === 'x' ? ' on' : '') + '" data-e="-1" data-g="x"><span>' + esc(code(of(-1)[0])) + '</span><small>不分考試範圍</small></button>';

      var row = function (L) {
        var t = nice(L), k = 0, n = isNow(L);
        return '<div class="dp-row' + (n ? ' cur' : '') + '"><div class="dp-rt">' + (n ? '<i>今天</i>' : '') + '<b>' + esc(t[0]) + '</b><span>' + esc(t[1]) + '</span></div><div class="dp-acts">' + STAGES.map(function (s) {
          var p = deckPath(L.links && L.links[s[0]]); if (!p) return '';
          var main = k++ === 0;
          return '<button type="button" class="dp-a' + (main ? ' main' : '') + '" data-open="' + esc(p) + '" data-label="' + esc(fullName(L) + ' ' + s[1]) + '">' + (main ? '▶ ' : '') + s[1] + '</button>';
        }).join('') + '</div></div>';
      };
      var byCode = function (a, b) { return code(a).localeCompare(code(b), 'zh-Hant', { numeric: true }); };
      var pick = function (k) { return of(ex).filter(function (L) { return info(L).k === k; }).sort(byCode); };
      done = ex >= 0 && isDone(ex);
      if (grp === 'R') {
        var R = pick('R'), P = pick('P');
        rows = (R.length ? '<div class="dp-sec">課堂總複習（一輪一輪上）</div>' + R.map(row).join('') : '') + (P.length ? '<div class="dp-sec">考卷複習</div>' + P.map(row).join('') : '');
        if (rows) rows = '<div class="dp-rh">' + EXAMS[ex].slice(0, 2) + '複習・' + range(ex) + (done ? stamp : '') + '</div>' + rows;
      } else if (grp === 'x') {
        rows = '<div class="dp-rh">不分考試範圍</div>' + pick('x').map(row).join('');
      } else if (grp != null) {
        rows = '<div class="dp-rh">' + (subj === '國語' ? '第 ' + grp + ' 課' : '單元 ' + grp) + '<small>' + EXAMS[ex] + '範圍</small>' + (done ? stamp : '') + '</div>' +
          pick('L').filter(function (L) { return info(L).n === grp; }).map(row).join('');
      }
      if (!rows) rows = '<div class="dp-empty">還沒讀到單元清單。請確認網路後重新開一次白板；「其他」仍可使用。</div>';
    }
    box.innerHTML =
      '<div class="dp-top"><b>選簡報</b><span class="dp-tabs">' + tabs + '</span><button type="button" class="dp-close" data-close="1">✕ 關閉</button></div>' +
      '<div class="dp-quick">' + (quick ? '<i>今天</i>' + quick : '') + (rec ? '<i class="dim">最近</i>' + rec : '') + '</div>' +
      '<div class="dp-msg" id="dp-msg" hidden></div>' +
      '<div class="dp-body' + (isOther ? ' wide' : '') + '">' + (isOther ? '' : '<div class="dp-left">' + left + '</div>') + '<div class="dp-rows' + (done ? ' done' : '') + '">' + rows + '</div></div>';
  }

  function open(path, label) {
    var msg = $('dp-msg');
    fetch(path, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw 0;
      remember(path, label);
      box.hidden = true;
      CMDeck.open(path);
    }).catch(function () {
      msg.textContent = '連不上教材庫，這份簡報開不了。請確認網路後再按一次。';
      msg.hidden = false;
    });
  }

  function show() { if (!subj) pickDefault(); paint(); box.hidden = false; }
  box.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.close) box.hidden = true;
    else if (b.dataset.s) { subj = b.dataset.s; land(Board.todayLessons().filter(function (L) { return L.subject === subj && (!term || !L.grade || L.grade === term); })[0]); paint(); }
    else if (b.dataset.t) { term = b.dataset.t; land(); paint(); }
    else if (b.dataset.x) { var op = b.getAttribute('aria-expanded') !== 'true'; unfold = { 0: false, 1: false }; unfold[b.dataset.x] = op; paint(); }
    else if (b.dataset.g) { ex = +b.dataset.e; grp = /^\d+$/.test(b.dataset.g) ? +b.dataset.g : b.dataset.g; unfold = {}; paint(); }
    else if (b.dataset.open) open(b.dataset.open, b.dataset.label);
  });
  addEventListener('keydown', function (e) { if (e.key === 'Escape' && !box.hidden) box.hidden = true; });
  ['btn-pick', 'cm-b-pick', 'cap-pick'].forEach(function (id) { var b = $(id); if (b) b.onclick = show; });
})();
