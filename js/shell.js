/* 医学学习站 · 侧栏外壳（左侧固定导航 + 顶部 contextbar）
   ------------------------------------------------------------------
   交互与视觉沿用 StudyLab 那套成熟实现（固定左栏 194px + 62px 顶栏 +
   .sidebar-collapsed 折叠态 + transform/opacity 过渡），避免自己造轮子出 bug。

   折叠状态存 localStorage，刷新保持。
   ⌘/Ctrl + \ 快捷键折叠。
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  const COLLAPSE_KEY = 'sl:shell:collapsed';

  const NAV = [
    { k: 'home', t: '首页', h: 'index.html', icon: 'home', g: '学习' },
    { k: 'bank', t: '题库', h: 'bank.html', icon: 'book', g: '学习' },
    { k: 'paper', t: '模拟考试', h: 'paper.html', icon: 'clock', g: '学习' },
    { k: 'books', t: '教材手册', h: 'books.html', icon: 'layers', g: '学习' },
    { k: 'docs', t: '讲解', h: 'docs.html', icon: 'microscope', g: '学习' },
    { k: 'review', t: '今日复习', h: 'review.html', icon: 'clock', g: '复习' },
    { k: 'wrong', t: '错题本', h: 'wrong.html', icon: 'wrong', g: '复习' },
    { k: 'history', t: '学习记录', h: 'history.html', icon: 'list', g: '复习' },
    { k: 'settings', t: '设置', h: 'settings.html', icon: 'settings', g: '' }
  ];

  /** 按 g 分组渲染导航；g 为空的不加分组长 */
  function renderNav(cur) {
    const out = [];
    let lastG = null;
    NAV.forEach(function (n) {
      if (n.g && n.g !== lastG) {
        out.push('<div class="sh-nav-group">' + esc(n.g) + '</div>');
        lastG = n.g;
      }
      out.push('<button class="sh-link' + (n.k === cur ? ' active' : '') +
        '" data-h="' + n.h + '">' +
        icon(n.icon) + '<span class="t">' + esc(n.t) + '</span>' +
        '<span class="count" data-count="' + n.k + '" hidden></span></button>');
    });
    return out.join('');
  }

  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5.5 9.5V21h13V9.5"/>',
    book: '<path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v16H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v4H6.5A2.5 2.5 0 0 1 4 19.5z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    layers: '<path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5"/><path d="m2 12 10 5 10-5"/>',
    wrong: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
    microscope: '<path d="M6 18h8"/><path d="M14 18a4 4 0 0 0 1-7.9"/><path d="M9 14h2"/><path d="M11 4 9 6l3 3 2-2-3-3Z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z"/>',
    menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
    chevron: '<path d="m9 18 6-6-6-6"/>'
  };

  function icon(name, size) {
    const d = ICONS[name] || '';
    return '<svg class="icon" width="' + (size || 17) + '" height="' + (size || 17) +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }

  function read(k, d) {
    try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; }
  }
  function write(k, v) {
    try { localStorage.setItem(k, v); } catch (e) { /* ignore */ }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function collapsed() { return read(COLLAPSE_KEY, '0') === '1'; }

  function injectCSS() {
    if (document.getElementById('shell-css')) return;
    const s = document.createElement('style');
    s.id = 'shell-css';
    s.textContent = `
/* ---------- 侧栏外壳（沿用 StudyLab 的成熟实现） ---------- */
.sh-shell{display:flex;min-height:100vh}
.sh-side{
  position:fixed;inset:0 auto 0 0;width:194px;padding:20px 10px 14px;
  background:var(--rail,#f0f5fc);border-right:1px solid var(--border,#dbe5f3);
  display:flex;flex-direction:column;z-index:50;overflow:auto;
  transition:transform 200ms cubic-bezier(.2,.75,.25,1),opacity 180ms ease;
}
.sh-workspace{margin-left:194px;transition:margin-left 200ms cubic-bezier(.2,.75,.25,1);width:100%;min-width:0}
.sh-shell.sh-collapsed .sh-side{transform:translateX(-100%);opacity:0;pointer-events:none}
.sh-shell.sh-collapsed .sh-workspace{margin-left:0}

.sh-brand{
  display:flex;align-items:center;gap:9px;min-height:52px;
  padding:6px 6px;margin:0 0 12px;background:transparent;border:0;
  cursor:pointer;text-align:left;width:100%;color:var(--ink,#142c50);
}
.sh-brand-mark{
  width:30px;height:30px;border-radius:8px;flex:none;display:grid;place-items:center;
  background:linear-gradient(135deg,#0d5a68,#1fa0b4);color:#fff;font-weight:800;font-size:15px;
}
.sh-brand-text{display:flex;flex-direction:column;line-height:1.25;min-width:0}
.sh-brand-text b{font-size:14px;font-weight:700;letter-spacing:.2px}
.sh-brand-text span{font-size:10.5px;color:var(--ink-4,#98a7ae)}

.sh-links{display:flex;flex-direction:column;gap:1px}
.sh-link{
  display:flex;align-items:center;gap:10px;width:100%;
  padding:8px 10px;border:0;border-radius:8px;background:transparent;
  color:var(--ink-2,#40525b);font-size:13.5px;font-family:inherit;
  cursor:pointer;text-align:left;transition:background .14s,color .14s;
}
.sh-link:hover{background:var(--brand-soft-2,#f0f8fa);color:var(--brand,#0d5a68)}
.sh-link.active{background:var(--brand-soft,#e4f1f4);color:var(--brand,#0d5a68);font-weight:600}
.sh-link .icon{flex:none}
.sh-link .t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sh-link .count{
  flex:none;font-size:11px;font-weight:700;padding:1px 6px;border-radius:20px;
  background:var(--bad-soft,#fcebea);color:var(--bad,#b3261e);
}
.sh-bottom{margin-top:auto;padding-top:14px}
.sh-note{
  display:flex;align-items:center;gap:6px;margin:10px 4px 0;
  font-size:10.5px;color:var(--ink-4,#98a7ae);
}
.sh-note .dot{width:6px;height:6px;border-radius:50%;background:var(--ok,#1a7a4c)}

/* 顶部 contextbar */
.sh-context{
  height:56px;position:sticky;top:0;z-index:35;
  display:flex;align-items:center;gap:14px;padding:0 20px;
  border-bottom:1px solid var(--line,#dbe5f3);
  background:rgba(255,255,255,.94);backdrop-filter:saturate(180%) blur(12px);
}
.sh-toggle{
  display:inline-grid;place-items:center;width:30px;height:30px;padding:0;
  border:1px solid transparent;border-radius:7px;background:transparent;
  color:var(--ink-3,#6c7f88);cursor:pointer;flex:none;
}
.sh-toggle:hover{background:var(--brand-soft-2,#f0f8fa);border-color:#cfe5ea;color:var(--brand,#0d5a68)}
.sh-crumb{flex:1;min-width:0;font-size:13px;color:var(--ink-3,#6c7f88);
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sh-crumb b{color:var(--ink,#15242b);font-weight:600}
.sh-content{max-width:1180px;margin:0 auto;padding:22px 20px 96px}
/* 旧 <main class="wrap page"> 被搬进来后也套用同一套容器样式 */
.sh-workspace > main.wrap{
  max-width:1180px;margin:0 auto;padding:22px 20px 96px;
}

/* 折叠态：只留图标条 */
@media (min-width:901px){
  .sh-shell.sh-collapsed .sh-side{width:60px;padding:20px 8px 14px}
  .sh-shell.sh-collapsed .sh-brand-text,
  .sh-shell.sh-collapsed .sh-link .t,
  .sh-shell.sh-collapsed .sh-note{display:none}
  .sh-shell.sh-collapsed .sh-link{justify-content:center;padding:9px 0}
  .sh-shell.sh-collapsed .sh-brand{justify-content:center;padding:6px 0}
}
@media (max-width:900px){
  .sh-side{transform:translateX(-100%);opacity:0;pointer-events:none;width:210px;box-shadow:0 0 40px rgba(16,32,64,.2)}
  .sh-shell.sh-mobile-open .sh-side{transform:translateX(0);opacity:1;pointer-events:auto}
  .sh-workspace{margin-left:0}
  .sh-scrim{position:fixed;inset:0;background:rgba(10,18,22,.45);z-index:49;display:none}
  .sh-shell.sh-mobile-open .sh-scrim{display:block}
}
@media (prefers-reduced-motion:reduce){
  .sh-side,.sh-workspace{transition:none!important}
}
`;
    document.head.appendChild(s);
  }

  function build() {
    if (document.getElementById('sh-shell')) return;
    injectCSS();
    const shell = document.createElement('div');
    shell.className = 'sh-shell';
    shell.id = 'sh-shell';

    const cur = currentPage();
    shell.innerHTML =
      '<aside class="sh-side" id="sh-side" aria-label="学习导航">' +
        '<button class="sh-brand" id="sh-brand" title="医学学习站">' +
          '<span class="sh-brand-mark">医</span>' +
          '<span class="sh-brand-text"><b>医学学习站</b><span>Study · Practice</span></span>' +
        '</button>' +
        '<nav class="sh-links" id="sh-links">' +
          renderNav(cur) +
        '</nav>' +
        '<div class="sh-bottom">' +
          '<div class="sh-note"><span class="dot"></span>本机学习空间</div>' +
        '</div>' +
      '</aside>' +
      '<div class="sh-scrim" id="sh-scrim"></div>' +
      '<div class="sh-workspace" id="sh-workspace">' +
        '<header class="sh-context">' +
          '<button class="sh-toggle" id="sh-toggle" title="收起侧栏 (⌘\\)" aria-label="收起侧栏">' +
            icon('menu', 18) + '</button>' +
          '<div class="sh-crumb" id="sh-crumb"></div>' +
          '<div id="sh-extra"></div>' +
        '</header>' +
        '<main class="sh-content" id="sh-content"></main>' +
      '</div>';

    // 不搬动 <main> 的内容，只把 main 整个移进 workspace（保留 class 与引用）
    const oldHeader = document.querySelector('body > header#nav');
    if (oldHeader) {
      const search = oldHeader.querySelector('.nav-search');
      if (search) shell.querySelector('#sh-extra').appendChild(search);
      oldHeader.remove();
    }
    document.body.insertBefore(shell, document.body.firstChild);
    const main = document.querySelector('body > main');
    if (main) {
      shell.querySelector('#sh-workspace').appendChild(main);
      // 去掉占位用的空 main，避免多出一个空容器
      const ph = shell.querySelector('#sh-content');
      if (ph && ph !== main && !ph.children.length) ph.remove();
    }

    // 事件
    shell.querySelector('#sh-toggle').addEventListener('click', toggle);
    shell.querySelector('#sh-brand').addEventListener('click', function () {
      location.href = 'index.html';
    });
    shell.querySelector('#sh-scrim').addEventListener('click', function () {
      shell.classList.remove('sh-mobile-open');
    });
    shell.querySelector('#sh-links').addEventListener('click', function (e) {
      const b = e.target.closest('[data-h]');
      if (!b) return;
      location.href = b.dataset.h;
    });
    document.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.code === 'Backslash') {
        e.preventDefault();
        toggle();
      }
    });
    window.addEventListener('resize', function () {
      if (window.innerWidth > 900) shell.classList.remove('sh-mobile-open');
    });

    restoreCollapsed();
    updateCounts();
  }

  function currentPage() {
    const p = location.pathname.split('/').pop() || 'index.html';
    if (p === '' || p === 'index.html') return 'home';
    const n = NAV.find(function (x) { return x.h === p; });
    return n ? n.k : '';
  }

  function toggle() {
    const shell = document.getElementById('sh-shell');
    if (!shell) return;
    if (window.innerWidth <= 900) {
      shell.classList.toggle('sh-mobile-open');
      return;
    }
    const next = !shell.classList.contains('sh-collapsed');
    shell.classList.toggle('sh-collapsed', next);
    write(COLLAPSE_KEY, next ? '1' : '0');
    applyCollapsed();
  }

  function applyCollapsed() {
    const shell = document.getElementById('sh-shell');
    if (!shell) return;
    const btn = shell.querySelector('#sh-toggle');
    const c = shell.classList.contains('sh-collapsed');
    if (btn) {
      btn.setAttribute('aria-expanded', String(!c));
      btn.setAttribute('aria-label', c ? '展开侧栏' : '收起侧栏');
      btn.setAttribute('title', (c ? '展开侧栏' : '收起侧栏') + ' (⌘\\)');
    }
  }

  /** 应用记住的折叠状态（构建时调用一次） */
  function restoreCollapsed() {
    const shell = document.getElementById('sh-shell');
    if (!shell) return;
    shell.classList.toggle('sh-collapsed', collapsed());
    applyCollapsed();
  }

  /** 侧栏上的数字角标（今日复习待复习数、错题数） */
  function updateCounts() {
    try {
      // 唯一口径：全部走 SL.store3.stat()，页面和侧栏永远一致
      const S3 = window.SL && window.SL.store3;
      if (!S3) return;
      const st = S3.stat();
      const set = function (name, n) {
        const el = document.querySelector('[data-count="' + name + '"]');
        if (!el) return;
        el.textContent = n > 99 ? '99+' : String(n);
        el.hidden = !n;
      };
      set('review', st.pending);  // 今日复习 = 错题∪收藏∪到期（与复习页一致）
      set('wrong', st.wrong);    // 错题本 = 错题数
    } catch (e) { /* ignore */ }
  }

  // 数据变化时自动刷新徽标（任何页面写入都会触发）
  window.addEventListener('sl:store-change', updateCounts);
  // 页面数据加载完后（异步）再刷一次，保证徽标与页面数字同步
  window.addEventListener('load', function () { setTimeout(updateCounts, 300); setTimeout(updateCounts, 1200); });
  // 其它标签页改了数据也同步
  window.addEventListener('storage', function (e) {
    if (e.key && e.key.indexOf('sl:') === 0) updateCounts();
  });

  window.shellAPI = { toggle: toggle, updateCounts: updateCounts, build: build };

  /* ---------------- Service Worker 自更新 ----------------
     版本变了就自动跳过 waiting 并刷新，避免用户卡在旧版本。
     另外提供一个「清除缓存」入口（设置页/侧栏可用）。 */
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        // 有新版本就立刻接管
        reg.addEventListener('updatefound', function () {
          var sw = reg.installing;
          if (!sw) return;
          sw.addEventListener('statechange', function () {
            if (sw.state === 'installed' && navigator.serviceWorker.controller) {
              sw.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
        // 每次打开都检查一次更新
        reg.update().catch(function () {});
      }).catch(function () { /* ignore */ });

      // 收到 SW 的「有新版本」通知 → 提示用户刷新
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        // controller 换了说明启用了新版本，下次导航即生效
      });
    });
  }

  /** 清掉所有缓存并重新加载（解决「打不开/白屏/旧版本」） */
  window.resetCache = function () {
    if (!('caches' in window)) { location.reload(); return; }
    var names = [];
    caches.keys().then(function (ks) {
      names = ks;
      return Promise.all(ks.map(function (k) { return caches.delete(k); }));
    }).then(function () {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        return navigator.serviceWorker.getRegistrations()
          .then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); });
      }
    }).then(function () {
      try { localStorage.removeItem('sl:shell:collapsed'); } catch (e) {}
      location.reload(true);
    });
  };
  if (window.SL) window.SL.shell = window.shellAPI;

  // DOM 就绪后接管（脚本在 body 末尾，此时 <main> 已解析但 body 可能尚未闭合）
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', build);
  } else build();

  // 清掉旧版 Service Worker 缓存（改版后老资源会被 SW 缓存住）
  if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.getRegistrations().then(function (regs) {
        regs.forEach(function (r) {
          caches.keys().then(function (keys) {
            keys.forEach(function (k) { if (k.indexOf('medstudy') === 0) caches.delete(k); });
          });
          r.update();
        });
      }).catch(function () { /* ignore */ });
    });
  }
})();
