/* ==================================================================
   医学学习站 · v31 外壳增强
   ==================================================================
   三件事：
     1. 主题切换（浅 / 深），侧栏底部一个按钮，记住偏好；
        首次访问跟随系统。资料页（books/book/docs/patho）不应用深色，
        因为病理切片是白底显微图，黑底会把图片衬成刺眼白块。
     2. 命令面板扩到 18 个科目 + 常用动作（原来的 16 项只是页面级，
        进某一科要点「题库 → 找卡 → 点」三步，这里压成一次键击）。
     3. 记录「最近学习位置」以外的少量跨页状态（无）。

   不改任何既有业务逻辑，只做外壳。
   ================================================================== */
(function () {
  'use strict';

  var THEME_KEY = 'sl:theme';
  /* 资料页：病理切片/教材扫描是白底显微图，深色底会把它们衬成刺眼白块，
     所以这几页强制浅色。patho.html 是个跳转页，也一并算资料页。 */
  var LITE_PAGES = { 'books.html': 1, 'book.html': 1, 'docs.html': 1 };

  function pageName() {
    return (location.pathname.split('/').pop() || 'index.html').split('?')[0] || 'index.html';
  }
  /* 资料页判定：除了教材三页，病理学（slug=patho）的科目页里嵌着
     376 道切片识图题，也属于「白底显微图」场景，一样强制浅色。
     patho.html 本身是跳转页，不必列。 */
  function isLite() {
    if (LITE_PAGES[pageName()]) return true;
    if (pageName() === 'subject.html') {
      try {
        var slug = new URLSearchParams(location.search).get('slug');
        if (slug === 'patho') return true;
      } catch (e) {}
    }
    return false;
  }

  function readTheme() {
    try { return localStorage.getItem(THEME_KEY) || ''; } catch (e) { return ''; }
  }
  function writeTheme(v) {
    try { localStorage.setItem(THEME_KEY, v); } catch (e) {}
  }
  function systemDark() {
    try { return matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) { return false; }
  }

  /* 应用主题。lite 页（资料页）永远不进入深色。 */
  function applyTheme(mode) {
    var root = document.documentElement;
    var want = mode || readTheme();
    if (!want) want = systemDark() ? 'dark' : 'light';
    var effective = (want === 'dark' && !isLite()) ? 'dark' : 'light';
    if (effective === 'dark') root.setAttribute('data-theme', 'dark');
    else root.removeAttribute('data-theme');
    // 同步移动端浏览器的地址栏配色
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', effective === 'dark' ? '#14181a' : '#0d5a68');
    // 按钮文案
    document.querySelectorAll('.sh-theme').forEach(function (b) {
      b.setAttribute('title', effective === 'dark' ? '切换到浅色' : '切换到深色');
      b.setAttribute('aria-pressed', effective === 'dark' ? 'true' : 'false');
      var lbl = b.querySelector('.lbl');
      if (lbl) lbl.textContent = effective === 'dark' ? '浅色' : '深色';
    });
    return effective;
  }

  function toggleTheme() {
    var cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    var next = cur === 'dark' ? 'light' : 'dark';
    writeTheme(next);
    if (next === 'dark' && isLite()) {
      toast('这个页面保持浅色：病理切片和白底图在深色下更难看清');
    }
    applyTheme(next);
  }

  function toast(msg) {
    var t = document.getElementById('v31-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'v31-toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);' +
        'background:rgba(28,43,49,.94);color:#fff;font-size:13px;line-height:1.6;' +
        'padding:10px 16px;border-radius:8px;z-index:90;max-width:82vw;text-align:center;' +
        'opacity:0;transition:opacity .18s;pointer-events:none';
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.style.opacity = '1';
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.style.opacity = '0'; }, 2600);
  }

  /* 侧栏底部插入切换按钮（shell.js 建好侧栏后才有节点） */
  function mountThemeBtn() {
    var side = document.getElementById('sh-side');
    if (!side || side.querySelector('.sh-theme')) return;
    var bottom = side.querySelector('.sh-bottom');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sh-theme';
    btn.innerHTML = '<span class="sw" aria-hidden="true"></span><span class="lbl">深色</span>';
    btn.addEventListener('click', toggleTheme);
    if (bottom) bottom.insertBefore(btn, bottom.firstChild);
    else side.appendChild(btn);
    applyTheme();
  }

  /* ================= 科目清单（给命令面板用） ================= */
  var SUBJ_CACHE = null;
  function loadSubjects() {
    if (SUBJ_CACHE) return Promise.resolve(SUBJ_CACHE);
    return fetch('assets/data/index.json').then(function (r) { return r.json(); })
      .then(function (j) {
        SUBJ_CACHE = (j.subjects || []).map(function (s) {
          return { slug: s.slug, name: s.name, count: s.count, group: s.group };
        });
        return SUBJ_CACHE;
      }).catch(function () { return []; });
  }

  /* 覆盖 v30 的命令面板：清掉旧实例，注册到 window.SL.v31cmdk */
  function buildCmdk() {
    var old = document.querySelector('.v30-cmdk');
    if (old) old.remove();

    var box = document.createElement('div');
    box.className = 'v30-cmdk';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', '快速跳转');
    box.innerHTML =
      '<div class="v30-cmdk-box">' +
        '<input class="v30-cmdk-in" type="text" autocomplete="off" spellcheck="false" ' +
          'placeholder="输科目名、页面或动作…" aria-label="搜索科目、页面或动作">' +
        '<div class="v30-cmdk-list" role="listbox"></div>' +
        '<div class="v30-cmdk-foot"><span>↑↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span></div>' +
      '</div>';
    document.body.appendChild(box);

    var input = box.querySelector('.v30-cmdk-in');
    var list = box.querySelector('.v30-cmdk-list');
    var items = [], cursor = 0;

    function pages() {
      return [
        { t: '首页', m: '页面', u: 'index.html', kw: 'home 主页' },
        { t: '题库', m: '页面', u: 'bank.html', kw: 'bank 科目 章节' },
        { t: '模拟考试', m: '页面', u: 'paper.html', kw: 'exam 组卷 考试' },
        { t: '教材手册', m: '页面', u: 'books.html', kw: 'books 人卫 教材' },
        { t: '讲解', m: '页面', u: 'docs.html', kw: 'docs 图 切片 讲解' },
        { t: '今日复习', m: '页面', u: 'review.html', kw: 'review 复习' },
        { t: '错题本', m: '页面', u: 'wrong.html', kw: 'wrong 错题' },
        { t: '学习记录', m: '页面', u: 'history.html', kw: 'history 记录 统计' },
        { t: '设置', m: '页面', u: 'settings.html', kw: 'settings 设置' },
        { t: '搜索', m: '页面', u: 'search.html', kw: 'search 搜索' },
        { t: '病理识图', m: '页面', u: 'patho.html', kw: 'patho 识图 切片' },
        { t: '数据救援', m: '页面', u: 'rescue.html', kw: 'rescue 救援 备份' }
      ];
    }
    function acts() {
      var out = [];
      if (window.shellAPI && window.shellAPI.toggle) {
        out.push({ t: '收起 / 展开侧栏', m: '⌘\\', kw: 'sidebar 侧栏', run: function () { window.shellAPI.toggle(); } });
      }
      out.push({ t: '切换深色 / 浅色', m: '主题', kw: 'theme dark 深色 夜间', run: toggleTheme });
      out.push({ t: '聚焦搜索框', m: '/', kw: 'search 搜索', run: function () {
        var q = document.getElementById('navQ');
        if (q) { q.focus(); q.select(); } else location.href = 'search.html';
      } });
      if (typeof window.resetCache === 'function') {
        out.push({ t: '清除缓存并重新加载', m: '动作', kw: 'cache 缓存', run: function () {
          if (window.confirm('清除本机缓存并重新加载？学习记录不受影响。')) window.resetCache();
        } });
      }
      out.push({ t: '导出学习记录', m: '动作', kw: 'export 备份 导出', run: function () {
        location.href = 'settings.html#data';
      } });
      out.push({ t: '回到顶部', m: '动作', kw: 'top 顶部', run: function () {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } });
      return out;
    }

    function collect(all) {
      var out = [];
      acts().forEach(function (a) {
        out.push({ t: a.t, m: a.m, kw: (a.t + ' ' + (a.kw || '')).toLowerCase(), run: a.run });
      });
      pages().forEach(function (p) {
        out.push({ t: p.t, m: p.m, kw: (p.t + ' ' + p.kw).toLowerCase(), run: function () { location.href = p.u; } });
      });
      (all || []).forEach(function (s) {
        out.push({
          t: s.name,
          m: s.count + ' 题',
          kw: (s.name + ' ' + s.slug + ' ' + (s.group || '')).toLowerCase(),
          run: function () { location.href = 'subject.html?slug=' + encodeURIComponent(s.slug); }
        });
      });
      return out;
    }

    var ALL = [];
    function render(q) {
      var kw = String(q || '').trim().toLowerCase();
      items = ALL.filter(function (it) { return !kw || it.kw.indexOf(kw) >= 0; });
      cursor = 0;
      if (!items.length) {
        list.innerHTML = '<div class="v30-cmdk-empty">没有匹配的科目、页面或动作</div>';
        return;
      }
      list.innerHTML = items.slice(0, 30).map(function (it, i) {
        return '<div class="v30-cmdk-item' + (i === 0 ? ' on' : '') + '" role="option" data-i="' + i + '">' +
          '<span>' + esc(it.t) + '</span><span class="k">' + esc(it.m) + '</span></div>';
      }).join('');
    }
    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
    function paint() {
      Array.prototype.forEach.call(list.children, function (el) {
        if (el.dataset && el.dataset.i != null) el.classList.toggle('on', +el.dataset.i === cursor);
      });
      var el = list.children[cursor];
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    }
    function close() { box.classList.remove('open'); input.blur(); }
    function open() {
      box.classList.add('open');
      input.value = '';
      render('');
      if (!ALL.length) {
        // 科目异步到达后重绘一次，避免第一次打开只有页面项
        loadSubjects().then(function (list2) {
          ALL = collect(list2);
          if (box.classList.contains('open')) render(input.value);
        });
      }
      setTimeout(function () { input.focus(); }, 0);
    }

    input.addEventListener('input', function () { render(input.value); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { cursor = (cursor + 1) % items.length; paint(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { cursor = (cursor - 1 + items.length) % items.length; paint(); } }
      else if (e.key === 'Enter') { e.preventDefault(); var it = items[cursor]; if (it) { close(); it.run(); } }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    box.addEventListener('click', function (e) { if (e.target === box) close(); });
    list.addEventListener('click', function (e) {
      var row = e.target.closest('[data-i]');
      if (!row) return;
      var it = items[+row.dataset.i];
      if (!it) return;
      close(); it.run();
    });
    list.addEventListener('mousemove', function (e) {
      var row = e.target.closest('[data-i]');
      if (!row) return;
      cursor = +row.dataset.i;
      paint();
    });

    // 先建好页面+动作，科目到了再补
    ALL = collect([]);
    loadSubjects().then(function (list2) { ALL = collect(list2); });

    window.SL = window.SL || {};
    window.SL.cmdk = { open: open, close: close };

    /* 用捕获阶段接管快捷键，并阻止 v30.js 的冒泡监听重复开面板。
       v30.js 在冒泡阶段也绑了 Ctrl+K；若不 stopPropagation，
       两套面板会同时 open，键盘输入写进先聚焦的那个。 */
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) ||
        (document.activeElement && document.activeElement.isContentEditable);
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        e.stopPropagation();
        if (box.classList.contains('open')) close(); else open();
        return;
      }
      if (e.key === '?' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        open();
      }
    }, true);
  }

  /* ================= 启动 ================= */
  function boot() {
    // 资料页打标记，供 CSS/JS 判断
    if (isLite()) document.body.setAttribute('data-lite', '1');
    applyTheme();
    // shell.js 是同步脚本，DOM 就绪时侧栏已建好
    mountThemeBtn();
    // 保险：shell 若晚一拍，再试一次
    setTimeout(mountThemeBtn, 300);
    // 命令面板：等 v30.js 注册完再替换
    setTimeout(buildCmdk, 0);
    // 系统主题变化时，仅在用户未手动指定时跟随
    try {
      matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
        if (!readTheme()) applyTheme();
      });
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.SL = window.SL || {};
  window.SL.v31 = { toggleTheme: toggleTheme, theme: applyTheme, toast: toast };
})();