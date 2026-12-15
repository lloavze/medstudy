/* ==================================================================
   医学学习站 · 操作便捷性增强 v30
   ==================================================================
   只做「减少操作成本」这件事，不改动任何既有逻辑：

     1. 阅读进度条 —— 长页面（题库 18 个科目区、教材 31 本）滚动时
        知道自己在哪，避免反复刷回去找位置。
     2. 回到顶部 —— 只在下滑超过一屏后出现，不占常驻视觉。
     3. 命令面板 ⌘/Ctrl + K —— 一次键击跳到任意页面或执行常用动作，
        不用先回首页再点侧栏。这是本次「便捷性」的主要增量。
     4. 全局快捷键：? 打开命令面板；Esc 关闭面板。

   设计约束：
     · 不复用 "/"（core.js 已绑给顶栏搜索框）
     · 不劫持答题页的 1-4 / A-D / 方向键（只在面板打开时拦截按键）
     · 所有注入都在 DOM 就绪后，失败静默，绝不让页面白屏
   ================================================================== */
(function () {
  'use strict';

  var VERSION = 'v30';

  /* ---------- 目的地清单：与 shell.js 的 NAV 保持同一顺序 ---------- */
  var ROUTES = [
    { t: '首页', h: 'index.html', g: '学习', kw: 'home 主页 概览' },
    { t: '题库', h: 'bank.html', g: '学习', kw: 'bank 科目 章节 刷题' },
    { t: '模拟考试', h: 'paper.html', g: '学习', kw: 'exam 组卷 考试 计时' },
    { t: '教材手册', h: 'books.html', g: '学习', kw: 'books 人卫 教材 手册' },
    { t: '讲解', h: 'docs.html', g: '学习', kw: 'docs 图 切片 讲解' },
    { t: '今日复习', h: 'review.html', g: '复习', kw: 'review 复习 到期 今日' },
    { t: '错题本', h: 'wrong.html', g: '复习', kw: 'wrong 错题 错误' },
    { t: '学习记录', h: 'history.html', g: '复习', kw: 'history 记录 历史 统计' },
    { t: '设置', h: 'settings.html', g: '系统', kw: 'settings 设置 配置 偏好' },
    { t: '搜索', h: 'search.html', g: '系统', kw: 'search 搜索 查' },
    { t: '病理识图', h: 'patho.html', g: '系统', kw: 'patho 识图 切片' },
    { t: '数据救援', h: 'rescue.html', g: '系统', kw: 'rescue 救援 恢复 备份 导出' }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function reduced() {
    try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  /* ================= 一、阅读进度条 ================= */
  function mountProgress() {
    var bar = document.createElement('div');
    bar.className = 'v30-progress';
    bar.setAttribute('aria-hidden', 'true');
    document.body.appendChild(bar);
    var ticking = false;
    function paint() {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var p = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
      bar.style.width = (p * 100).toFixed(1) + '%';
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(paint);
    }, { passive: true });
    window.addEventListener('resize', paint, { passive: true });
    paint();
  }

  /* ================= 二、回到顶部 ================= */
  function mountTop() {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'v30-top';
    btn.title = '回到顶部';
    btn.setAttribute('aria-label', '回到顶部');
    btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
    document.body.appendChild(btn);
    btn.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    });
    var ticking = false;
    function paint() {
      btn.classList.toggle('show', window.scrollY > window.innerHeight * 0.9);
      ticking = false;
    }
    window.addEventListener('scroll', function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(paint);
    }, { passive: true });
    paint();
  }

  /* ================= 三、命令面板 ================= */
  var cmdk = null, input = null, list = null, items = [], cursor = 0;

  function buildCmdk() {
    cmdk = document.createElement('div');
    cmdk.className = 'v30-cmdk';
    cmdk.setAttribute('role', 'dialog');
    cmdk.setAttribute('aria-modal', 'true');
    cmdk.setAttribute('aria-label', '快速跳转');
    cmdk.innerHTML =
      '<div class="v30-cmdk-box">' +
        '<input class="v30-cmdk-in" type="text" autocomplete="off" spellcheck="false" ' +
          'placeholder="跳转到页面，或输入动作名称…" aria-label="搜索页面或动作">' +
        '<div class="v30-cmdk-list" role="listbox"></div>' +
        '<div class="v30-cmdk-foot"><span>↑↓ 选择</span><span>Enter 打开</span><span>Esc 关闭</span></div>' +
      '</div>';
    document.body.appendChild(cmdk);
    input = cmdk.querySelector('.v30-cmdk-in');
    list = cmdk.querySelector('.v30-cmdk-list');

    cmdk.addEventListener('click', function (e) {
      if (e.target === cmdk) closeCmdk();
    });
    input.addEventListener('input', function () { render(input.value); });
    input.addEventListener('keydown', onKey);
    render('');
  }

  /* 动作：执行当前页就能做的事，不跳页 */
  function actions() {
    var out = [];
    if (window.shellAPI && window.shellAPI.toggle) {
      out.push({ t: '收起 / 展开侧栏', k: '⌘\\', run: function () { window.shellAPI.toggle(); } });
    }
    out.push({ t: '聚焦顶栏搜索框', k: '/', run: function () {
      var q = document.getElementById('navQ');
      if (q) { q.focus(); q.select(); } else location.href = 'search.html';
    } });
    if (typeof window.resetCache === 'function') {
      out.push({ t: '清除缓存并重新加载', run: function () {
        if (window.confirm('清除本机缓存并重新加载？学习记录不受影响。')) window.resetCache();
      } });
    }
    out.push({ t: '回到顶部', run: function () {
      window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    } });
    return out;
  }

  function allEntries() {
    var r = ROUTES.map(function (x) {
      return { t: x.t, meta: x.g, kw: (x.t + ' ' + x.g + ' ' + x.kw).toLowerCase(),
        run: function () { location.href = x.h; } };
    });
    return actions().map(function (a) {
      return { t: a.t, meta: a.k || '动作', kw: (a.t + ' ' + (a.k || '')).toLowerCase(), run: a.run };
    }).concat(r);
  }

  function render(q) {
    var kw = String(q || '').trim().toLowerCase();
    items = allEntries().filter(function (it) {
      return !kw || it.kw.indexOf(kw) >= 0;
    });
    cursor = 0;
    if (!items.length) {
      list.innerHTML = '<div class="v30-cmdk-empty">没有匹配的页面或动作</div>';
      return;
    }
    list.innerHTML = items.map(function (it, i) {
      return '<div class="v30-cmdk-item' + (i === 0 ? ' on' : '') + '" role="option" data-i="' + i + '">' +
        '<span>' + esc(it.t) + '</span><span class="k">' + esc(it.meta) + '</span></div>';
    }).join('');
  }

  function paintCursor() {
    Array.prototype.forEach.call(list.children, function (el, i) {
      if (el.dataset && el.dataset.i != null) el.classList.toggle('on', +el.dataset.i === cursor);
    });
    var el = list.children[cursor];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }

  function onKey(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!items.length) return;
      cursor = (cursor + 1) % items.length; paintCursor();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      cursor = (cursor - 1 + items.length) % items.length; paintCursor();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      var it = items[cursor];
      if (it) { closeCmdk(); it.run(); }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeCmdk();
    }
  }

  function openCmdk() {
    if (!cmdk) buildCmdk();
    cmdk.classList.add('open');
    input.value = '';
    render('');
    setTimeout(function () { input.focus(); }, 0);
  }
  function closeCmdk() {
    if (!cmdk) return;
    cmdk.classList.remove('open');
    input.blur();
  }

  function bindListClick() {
    if (!list || list.dataset.bound) return;
    list.dataset.bound = '1';
    list.addEventListener('click', function (e) {
      var row = e.target.closest('[data-i]');
      if (!row) return;
      var it = items[+row.dataset.i];
      if (!it) return;
      closeCmdk();
      it.run();
    });
    list.addEventListener('mousemove', function (e) {
      var row = e.target.closest('[data-i]');
      if (!row) return;
      cursor = +row.dataset.i;
      paintCursor();
    });
  }

  function mountKeys() {
    document.addEventListener('keydown', function (e) {
      var tag = (document.activeElement && document.activeElement.tagName) || '';
      var typing = /^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (document.activeElement && document.activeElement.isContentEditable);
      // ⌘/Ctrl + K：任何位置都能打开
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (cmdk && cmdk.classList.contains('open')) closeCmdk(); else openCmdk();
        bindListClick();
        return;
      }
      // ? ：不打断输入
      if (e.key === '?' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        openCmdk();
        bindListClick();
      }
    });
  }

  /* ================= 四、启动 ================= */
  function boot() {
    try { mountProgress(); } catch (e) {}
    try { mountTop(); } catch (e) {}
    try { mountKeys(); } catch (e) {}
    try {
      // 命令面板按需构建，但要先绑一次列表点击（openCmdk 内部也会绑）
      if (cmdk) bindListClick();
    } catch (e) {}
  }

  window.SL = window.SL || {};
  window.SL.cmdk = { open: function () { openCmdk(); bindListClick(); }, close: closeCmdk, version: VERSION };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();