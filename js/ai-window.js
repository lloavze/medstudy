/* 医学学习站 · AI 小窗 v2
 * 检索模式（默认，零依赖）：搜 31 本教材全文 + 当前题库，走 kbsearch.js 的倒排索引
 * 问答模式（可选）：使用者自己填一个 OpenAI 兼容的 API Key，浏览器直连，见 cloud-ai.js
 *
 * v2：悬浮球可拖动并记住位置；最小化/最大化状态机修好（永远不会把按钮弄丢）；
 *     窗口支持鼠标与触屏拖动；最大化后拖动标题栏会还原并跟着走；标题栏双击最大化/还原。
 */
(function () {
  'use strict';
  const SL = window.SL || {};
  const esc = SL.esc || function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  const POS_KEY = 'sl:aiwin:geom';
  const FAB_KEY = 'sl:aiwin:fab';
  const MODE_KEY = 'sl:aiwin:mode';
  const MODEL_KEY = 'sl:aiwin:model';

  const state = {
    open: false, minimized: false, maximized: false,
    mode: localStorage.getItem(MODE_KEY) || 'auto',   // auto | ai | search
    effective: 'search',
    health: { ollama: false, cloud: false, models: [], kb: false, kbChunks: 0 },
    model: localStorage.getItem(MODEL_KEY) || 'med-tutor:8b',
    ctx: null,            // 当前引用的题目
    busy: false, ctrl: null
  };

  let el = {};
  let fabJustDragged = false;

  const ICON = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    max: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
    restore: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 9h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-6a2 2 0 0 1-2-2z"/><path d="M5 15V7a2 2 0 0 1 2-2h6"/></svg>',
    min: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/></svg>',
    expand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 14 6-6 6 6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
  };

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(v, hi)); }

  /* ---------- 样式 ---------- */
  function injectCSS() {
    if (document.getElementById('aiwin-css')) return;
    const s = document.createElement('style');
    s.id = 'aiwin-css';
    s.textContent = `
html body .aw-fab{position:fixed;right:22px;bottom:22px;z-index:80;width:52px;height:52px;border-radius:50%;
  background:linear-gradient(145deg,#127185,#0d5a68 60%,#0b4c59);color:#fff;border:0;
  box-shadow:0 6px 18px rgba(13,90,104,.32),inset 0 1px 0 rgba(255,255,255,.22);
  display:grid;place-items:center;cursor:grab;touch-action:none;padding:0;
  user-select:none;-webkit-user-select:none;transition:transform .16s,box-shadow .16s,opacity .16s}
html body .aw-fab:hover{transform:translateY(-2px);box-shadow:0 10px 26px rgba(13,90,104,.4),inset 0 1px 0 rgba(255,255,255,.22)}
html body .aw-fab:active{cursor:grabbing}
html body .aw-fab.aw-dragging{transition:none;transform:none;cursor:grabbing;box-shadow:0 14px 30px rgba(13,90,104,.45)}
html body .aw-fab svg{width:22px;height:22px;pointer-events:none}
html body .aw-fab .dot{position:absolute;right:3px;top:3px;width:11px;height:11px;border-radius:50%;
  background:#c9d2e0;border:2px solid #fff;box-sizing:border-box}
html body .aw-fab .dot.ai{background:#3fae7e}
html body .aw-fab .dot.search{background:#e0a94a}

html body .aw{position:fixed;z-index:81;right:22px;bottom:22px;width:392px;height:540px;
  max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);box-sizing:border-box;
  background:#fff;border:1px solid var(--border,#dbe5f3);border-radius:16px;
  box-shadow:0 18px 48px rgba(12,30,56,.26),0 2px 8px rgba(12,30,56,.08);
  display:none;flex-direction:column;overflow:hidden;color:#1c2b36}
html body .aw *{box-sizing:border-box}
html body .aw.on{display:flex}
html body .aw.max{border-radius:0!important;border:0!important;left:0!important;top:0!important;
  right:auto!important;bottom:auto!important;width:100vw!important;height:100vh!important;
  max-width:none!important;max-height:none!important;box-shadow:none!important}
html body .aw.min{height:46px!important;min-height:46px!important;overflow:hidden!important}
html body .aw-h{flex:none;display:flex;align-items:center;gap:8px;padding:8px 8px 8px 12px;min-height:46px;
  background:linear-gradient(180deg,#f9fcfe,#f1f7fb);border-bottom:1px solid #e4edf5;
  cursor:move;user-select:none;-webkit-user-select:none;touch-action:none}
html body .aw.max .aw-h{cursor:grab}
html body .aw-h .ico{flex:none;width:26px;height:26px;border-radius:8px;background:var(--brand,#0d5a68);
  color:#fff;display:grid;place-items:center;box-shadow:0 2px 6px rgba(13,90,104,.28)}
html body .aw-h .ico svg{width:15px;height:15px}
html body .aw-h .t{font-weight:650;font-size:13.5px;letter-spacing:.01em;color:#12303c;white-space:nowrap}
html body .aw-h .st{font-size:11px;color:var(--sub,#5d718c);display:flex;align-items:center;gap:5px;
  min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
html body .aw-h .st i{width:7px;height:7px;border-radius:50%;background:#c9d2e0;flex:none}
html body .aw-h .st i.ai{background:#3fae7e}
html body .aw-h .st i.search{background:#e0a94a}
html body .aw-h .sp{flex:1}
html body .aw-h button{flex:none;width:28px;height:28px;display:grid;place-items:center;border:0;
  border-radius:8px;background:transparent;color:#5d718c;cursor:pointer;padding:0;line-height:0;
  transition:background .14s,color .14s}
html body .aw-h button:hover{background:#e4eef6;color:#0d5a68}
html body .aw-h button:focus-visible{outline:2px solid #9cc4d4;outline-offset:1px}
html body .aw-h button[data-aw="close"]:hover{background:#fdeceb;color:#c0392b}
html body .aw-h button svg{width:15px;height:15px;display:block;pointer-events:none}

html body .aw-mode{flex:none;display:flex;gap:6px;padding:7px 10px;border-bottom:1px solid #eef2f8;align-items:center;flex-wrap:wrap;background:#fff}
html body .aw-mode .seg{display:inline-flex;border:1px solid #d7e3ef;border-radius:9px;overflow:hidden;background:#f5f9fc}
html body .aw-mode .seg button{border:0;border-radius:0;padding:5px 12px;font-size:12px;background:transparent;color:#5d718c;cursor:pointer}
html body .aw-mode .seg button.on{background:var(--brand,#0d5a68);color:#fff}
html body .aw-mode .seg button:disabled{opacity:.5;cursor:default}
html body .aw-mode select{font-size:12px;padding:4px 8px;border-radius:8px;border:1px solid #d7e3ef;max-width:150px;background:#fff;color:#33506a}
html body .aw-mode .sp{flex:1}
html body .aw-mode .ctx{font-size:11.5px;color:var(--brand,#0d5a68);background:#f0f6ff;border:1px solid #cfe0f7;
  border-radius:20px;padding:2px 9px;display:none;max-width:180px;align-items:center;gap:3px;cursor:pointer}
html body .aw-mode .ctx.on{display:inline-flex}

html body .aw-b{flex:1;overflow-y:auto;padding:14px 13px;display:flex;flex-direction:column;gap:10px;background:#f8fafc;scrollbar-width:thin}
html body .aw-b::-webkit-scrollbar{width:8px}
html body .aw-b::-webkit-scrollbar-thumb{background:#d5e0ea;border-radius:8px;border:2px solid #f8fafc}
html body .aw-msg{max-width:92%;padding:9px 12px;border-radius:12px;font-size:13.5px;line-height:1.68;
  white-space:pre-wrap;word-break:break-word;box-shadow:0 1px 2px rgba(12,30,56,.05)}
html body .aw-msg.u{align-self:flex-end;background:linear-gradient(135deg,#0f6a7b,#0d5a68);color:#fff;border-bottom-right-radius:4px}
html body .aw-msg.a{align-self:flex-start;background:#fff;border:1px solid #e1eaf3;border-bottom-left-radius:4px}
html body .aw-msg.sys{align-self:center;background:#edf3f8;color:#5d718c;font-size:11.5px;padding:3px 10px;
  border-radius:999px;max-width:100%;text-align:center;box-shadow:none}
html body .aw-msg.err{align-self:flex-start;background:#fdf3f1;border:1px solid #f0c8c0;color:#a3401d;font-size:12.5px}
html body .aw-msg b{font-weight:600}
html body .aw-msg code{background:#eef2f9;padding:1px 4px;border-radius:4px;font-size:12.5px}
html body .aw-msg .cur{display:inline-block;width:7px;height:14px;background:var(--brand,#0d5a68);vertical-align:-2px;
  animation:awb 1s steps(2) infinite;margin-left:2px}
@keyframes awb{0%{opacity:1}100%{opacity:0}}

html body .aw-hit{border:1px solid var(--border,#dbe5f3);border-radius:10px;padding:9px 11px;background:#fff;font-size:12.5px}
html body .aw-hit .src{font-size:11px;color:var(--brand,#0d5a68);margin-bottom:3px;font-weight:600}
html body .aw-hit .tx{color:#33415c;line-height:1.62}
html body .aw-hit .tx mark{background:#fff3c4;padding:0 2px;border-radius:2px}
html body .aw-hit .aw-go{display:inline-block;margin-top:5px;font-size:11.5px;color:var(--brand,#0d5a68);
  text-decoration:none;font-weight:600}
html body .aw-hit .aw-go:hover{text-decoration:underline}
html body .aw-msg .aw-cite{margin-top:7px;padding-top:6px;border-top:1px dashed #dbe5f3;
  font-size:11px;color:#5d718c;line-height:1.6}

html body .aw-quick{flex:none;display:flex;gap:6px;padding:2px 10px 9px;flex-wrap:wrap;background:#fff}
html body .aw-quick button{font-size:11.5px;padding:4px 10px;border-radius:999px;border:1px solid #d7e3ef;
  background:#f6f9fc;color:#33506a;cursor:pointer;transition:background .14s,border-color .14s,color .14s}
html body .aw-quick button:hover{background:#e9f3f9;border-color:#b9d2e2;color:#0d5a68}
html body .aw-tip{flex:none;font-size:11px;color:var(--sub,#5d718c);padding:0 12px 8px;background:#fff;display:none}
html body .aw-tip.on{display:block}
html body .aw-q{flex:none;display:flex;gap:8px;padding:10px;border-top:1px solid #eef2f8;background:#fff}
html body .aw-q input{flex:1;min-width:0;height:36px;padding:0 12px;font-size:13.5px;border:1px solid #d7e3ef;
  border-radius:10px;outline:none;background:#fbfdff;color:#1c2b36;transition:border-color .14s,box-shadow .14s}
html body .aw-q input:focus{border-color:#9cc4d4;box-shadow:0 0 0 3px rgba(13,90,104,.12);background:#fff}
html body .aw-q button{flex:none;height:36px;padding:0 14px;border-radius:10px;border:0;
  background:var(--brand,#0d5a68);color:#fff;font-size:13px;cursor:pointer;transition:background .14s}
html body .aw-q button:hover{background:#0f6474}
html body .aw-q button:disabled{opacity:.55;cursor:default}
html body .aw-rs{position:absolute;right:0;bottom:0;width:20px;height:20px;cursor:nwse-resize;touch-action:none}
html body .aw-rs::after{content:"";position:absolute;right:5px;bottom:5px;width:9px;height:9px;
  border-right:2px solid #b9cadd;border-bottom:2px solid #b9cadd;border-radius:0 0 3px 0}
html body .aw.min .aw-rs,html body .aw.max .aw-rs{display:none}
@keyframes awIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
html body .aw.on{animation:awIn .16s ease-out}
`;
    document.head.appendChild(s);
  }

  /* ---------- DOM ---------- */
  function build() {
    // 已经建过了（例如 prefetchScript 与 <script src> 都加载了本文件）：
    // 直接接管现有节点，别 return——否则 el 还是空对象，bind() 会抛 TypeError。
    const existed = document.getElementById('aiwin');
    if (existed) {
      el = {
        fab: document.getElementById('aw-fab'),
        w: existed,
        h: existed.querySelector('.aw-h'),
        st: existed.querySelector('#aw-st'),
        body: existed.querySelector('#aw-body'),
        inp: existed.querySelector('#aw-in'),
        send: existed.querySelector('#aw-send'),
        seg: existed.querySelector('#aw-seg'),
        model: existed.querySelector('#aw-model'),
        ctx: existed.querySelector('#aw-ctx'),
        tip: existed.querySelector('#aw-tip'),
        quick: existed.querySelector('#aw-quick'),
        btnMax: existed.querySelector('[data-aw="max"]'),
        btnMin: existed.querySelector('[data-aw="min"]'),
        rs: existed.querySelector('#aw-rs')
      };
      if (!el.fab) return false;
      return true;
    }
    const fab = document.createElement('button');
    fab.className = 'aw-fab';
    fab.id = 'aw-fab';
    fab.type = 'button';
    fab.title = '打开学习助手（可拖动，双击复位）';
    fab.setAttribute('aria-label', '打开学习助手');
    fab.innerHTML = '<span class="dot"></span>' + ICON.chat;
    document.body.appendChild(fab);

    const w = document.createElement('div');
    w.className = 'aw';
    w.id = 'aiwin';
    w.setAttribute('role', 'dialog');
    w.setAttribute('aria-label', '学习助手');
    w.innerHTML = `
<div class="aw-h" id="aw-head">
  <span class="ico" aria-hidden="true">${ICON.chat}</span>
  <span class="t">学习助手</span>
  <span class="st" id="aw-st"><i></i><span>检测中…</span></span>
  <span class="sp"></span>
  <button type="button" data-aw="max" title="最大化" aria-label="最大化">${ICON.max}</button>
  <button type="button" data-aw="min" title="最小化" aria-label="最小化">${ICON.min}</button>
  <button type="button" data-aw="close" title="关闭" aria-label="关闭">${ICON.close}</button>
</div>
<div class="aw-mode">
  <span class="seg" id="aw-seg">
    <button type="button" data-mode="ai">问答</button>
    <button type="button" data-mode="search">检索</button>
  </span>
  <select id="aw-model" title="模型"></select>
  <span class="sp"></span>
  <span class="ctx" id="aw-ctx" title=""></span>
</div>
<div class="aw-b" id="aw-body"></div>
<div class="aw-tip" id="aw-tip"></div>
<div class="aw-quick" id="aw-quick">
  <button type="button" data-q="讲解这道题：为什么选这个答案，其他选项错在哪">讲解本题</button>
  <button type="button" data-q="这个考点最容易记反的地方是什么？怎么记不会错？">易错在哪</button>
  <button type="button" data-q="这道题涉及的结构怎么鉴别？列出关键鉴别点">鉴别要点</button>
  <button type="button" data-aw="pick">引用题目</button>
  <button type="button" data-aw="clearctx">清除引用</button>
</div>
<div class="aw-q">
  <input id="aw-in" placeholder="问点什么…" autocomplete="off">
  <button class="primary" id="aw-send">发送</button>
</div>
<div class="aw-rs" id="aw-rs" title="拖动调整大小"></div>`;
    document.body.appendChild(w);

    el = {
      fab, w,
      h: w.querySelector('.aw-h'),
      st: w.querySelector('#aw-st'),
      body: w.querySelector('#aw-body'),
      inp: w.querySelector('#aw-in'),
      send: w.querySelector('#aw-send'),
      seg: w.querySelector('#aw-seg'),
      model: w.querySelector('#aw-model'),
      ctx: w.querySelector('#aw-ctx'),
      tip: w.querySelector('#aw-tip'),
      quick: w.querySelector('#aw-quick'),
      btnMax: w.querySelector('[data-aw="max"]'),
      btnMin: w.querySelector('[data-aw="min"]'),
      rs: w.querySelector('#aw-rs')
    };
  }

  /* ---------- 几何 ---------- */
  function loadGeom() {
    try {
      const g = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      if (g && g.w && g.h) return g;
    } catch (e) {}
    return null;
  }
  function saveGeom() {
    if (state.maximized || state.minimized) return;
    const r = el.w.getBoundingClientRect();
    if (!r.width || !r.height) return;
    try {
      localStorage.setItem(POS_KEY, JSON.stringify({ x: r.left, y: r.top, w: r.width, h: r.height }));
    } catch (e) {}
  }
  function applyGeom() {
    const g = loadGeom();
    if (!g) return;
    const w = Math.min(Math.max(300, g.w), window.innerWidth - 16);
    const h = Math.min(Math.max(320, g.h), window.innerHeight - 16);
    const x = Math.max(8, Math.min(g.x, Math.max(8, window.innerWidth - w - 8)));
    const y = Math.max(8, Math.min(g.y, Math.max(8, window.innerHeight - 46)));
    el.w.style.left = x + 'px';
    el.w.style.top = y + 'px';
    el.w.style.right = 'auto';
    el.w.style.bottom = 'auto';
    el.w.style.width = w + 'px';
    el.w.style.height = h + 'px';
  }
  function saveFabPos() {
    const r = el.fab.getBoundingClientRect();
    if (!r.width) return;
    try { localStorage.setItem(FAB_KEY, JSON.stringify({ x: r.left, y: r.top })); } catch (e) {}
  }
  function applyFabPos() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(FAB_KEY) || 'null'); } catch (e) {}
    if (!p) return;
    const w = el.fab.offsetWidth || 52, h = el.fab.offsetHeight || 52;
    const x = clamp(p.x, 4, Math.max(4, window.innerWidth - w - 4));
    const y = clamp(p.y, 4, Math.max(4, window.innerHeight - h - 4));
    el.fab.style.left = x + 'px';
    el.fab.style.top = y + 'px';
    el.fab.style.right = 'auto';
    el.fab.style.bottom = 'auto';
  }
  function resetFabPos() {
    try { localStorage.removeItem(FAB_KEY); } catch (e) {}
    el.fab.style.left = '';
    el.fab.style.top = '';
    el.fab.style.right = '';
    el.fab.style.bottom = '';
  }

  function cloudReady() {
    return !!(window.CloudAI && CloudAI.available());
  }

  /* ---------- 健康检查 ----------
     以前这里 fetch('/health')，但站点是纯静态（GitHub Pages），这个接口
     永远 404；首页还会顺带请求 /api/laninfo，同样是 404。
     现在只看两件真实的事：本机教材索引准备好没有、有没有填 API Key。 */
  function checkHealth() {
    const cloud = cloudReady();
    const st = (window.SLKb && SLKb.ready && SLKb.ready() && SLKb.stats) ? SLKb.stats() : null;
    state.health = { ollama: false, cloud: cloud, models: [],
                     kb: !!st, kbChunks: (st && st.pages) || 0, noServe: false };
    refreshUI();
    // 教材索引（meta.json 约 250KB）不再阻塞首屏和面板打开：放到后台慢慢载入，
    // 载好后刷新一次状态；真正检索时 SLKb.search 自己也会 init。
    if (window.SLKb && !st) {
      SLKb.init().then(function (m) {
        state.health.kb = true;
        state.health.kbChunks = (m && m.nPage) || (window.SLKb.stats && SLKb.stats() ? SLKb.stats().pages : 0) || 0;
        refreshUI();
      }).catch(function () { /* 离线/加载失败就保持检索模式提示 */ });
    }
  }

  function aiReady() {
    return state.health.cloud;
  }

  function effectiveMode() {
    if (state.mode === 'ai') return aiReady() ? 'ai' : 'search';
    if (state.mode === 'search') return 'search';
    return aiReady() ? 'ai' : 'search';
  }

  function refreshUI() {
    state.effective = effectiveMode();
    const h = state.health;
    const dot = el.fab.querySelector('.dot');
    dot.className = 'dot ' + (state.effective === 'ai' ? 'ai' : 'search');

    const i = el.st.querySelector('i');
    i.className = state.effective === 'ai' ? 'ai' : 'search';
    let txt;
    if (state.effective === 'ai') {
      const byok = window.CloudAI && CloudAI.usingBYOK && CloudAI.usingBYOK();
      const left = window.CloudAI && CloudAI.quotaLeft ? CloudAI.quotaLeft() : null;
      txt = byok ? '自己的 Key · 已就绪'
                 : ('AI 助手 · 今日剩 ' + left + ' 次');
    } else {
      txt = h.kb ? ('教材 ' + h.kbChunks + ' 页 · 检索') : '检索模式';
    }
    el.st.querySelector('span').textContent = txt;

    el.seg.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === state.effective);
      b.disabled = b.dataset.mode === 'ai' && !aiReady();
    });

    // 模型下拉
    if (h.cloud && window.CloudAI && CloudAI.models) {
      const ids = CloudAI.models();
      const cur = CloudAI.model ? CloudAI.model() : ids[0];
      const label = function (m) {
        if (/llama-3.3/.test(m)) return 'Llama-3.3-70B · 快速（默认）';
        if (/qwen3\.8/.test(m)) return 'Qwen3.8-27B · 详细（较慢）';
        if (/mistral/.test(m)) return 'Mistral-Small · 快速';
        if (/sea-lion/.test(m)) return 'Gemma-Sea-Lion · 快速';
        if (/gemma-4/.test(m)) return 'Gemma-4-26B · 较慢';
        return m;
      };
      el.model.style.display = '';
      el.model.innerHTML = ids.map(function (m) {
        return '<option value="' + esc(m) + '"' + (m === cur ? ' selected' : '') + '>' + esc(label(m)) + '</option>';
      }).join('');
      el.model.title = '云端模型（切换后立即生效并记住）';
    } else if (h.models.length) {
      el.model.style.display = '';
      el.model.innerHTML = h.models.map(function (m) {
        return '<option' + (m === state.model ? ' selected' : '') + '>' + esc(m) + '</option>';
      }).join('');
    } else {
      el.model.style.display = 'none';
    }

    el.inp.placeholder = state.effective === 'ai' ? '问点什么…（回车发送）' : '输入关键词检索教材与题库…';
    el.send.textContent = state.effective === 'ai' ? '发送' : '检索';

    // 提示
    let tip = '';
    if (state.effective === 'ai') {
      const byok = window.CloudAI && CloudAI.usingBYOK && CloudAI.usingBYOK();
      const left = window.CloudAI && CloudAI.quotaLeft ? CloudAI.quotaLeft() : 0;
      if (!h.kb) tip = '教材索引还没载入，回答不会引用原文。';
      else if (!byok && left <= 0) {
        tip = '今天的免费次数用完了。想继续问，去设置页填一个自己的 API Key。';
      }
    } else {
      tip = '检索模式：直接搜 31 本教材全文 + 题库。';
    }
    el.tip.textContent = tip;
    el.tip.classList.toggle('on', !!tip);

    // 快捷按钮只在问答模式显示提问类
    el.quick.querySelectorAll('[data-q]').forEach(function (b) {
      b.style.display = state.effective === 'ai' ? '' : 'none';
    });

    el.ctx.classList.toggle('on', !!state.ctx);
    if (state.ctx) {
      el.ctx.innerHTML = '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:118px">' + esc('引用：' + (state.ctx.name || state.ctx.stem || state.ctx.id).slice(0, 14)) + '</span><b style="flex:0 0 auto;font-weight:700;font-size:13px;line-height:1">✕</b>';
      el.ctx.title = '点击清除引用 · ' + (state.ctx.stem || '');
    }
    el.quick.querySelectorAll('[data-aw="clearctx"]').forEach(function (b) {
      b.style.display = state.ctx ? '' : 'none';
    });
  }

  /* ---------- 消息 ---------- */
  function addMsg(cls, html) {
    const d = document.createElement('div');
    d.className = 'aw-msg ' + cls;
    d.innerHTML = html;
    el.body.appendChild(d);
    el.body.scrollTop = el.body.scrollHeight;
    return d;
  }
  function sysMsg(t) { return addMsg('sys', esc(t)); }

  function md(s) {
    return esc(s)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  /* ---------- 引用当前题目 ---------- */
  function clearCtx() {
    if (!state.ctx) return;
    state.ctx = null;
    refreshUI();
    sysMsg('已清除引用，现在可以直接问其他问题了。');
  }

  function pickQuestion() {
    const cands = Array.from(document.querySelectorAll('.q'));
    if (!cands.length) { sysMsg('本页没有可引用的题目'); return; }
    const vh = window.innerHeight;
    let best = null, bestD = 1e9;
    cands.forEach(function (q) {
      const r = q.getBoundingClientRect();
      const d = Math.abs(r.top - vh * 0.3);
      if (d < bestD) { bestD = d; best = q; }
    });
    const qid = best.dataset.qid || best.dataset.id;
    let q = (window.SLQuiz && window.SLQuiz.qs || []).find(function (x) { return x.id === qid; });
    if (!q && window.SLMock && SLMock.qAtId) q = SLMock.qAtId(qid);   // 考试模式
    if (!q) { sysMsg('未找到题目数据'); return; }
    state.ctx = {
      id: q.id, name: q.name || q.point_name || '', stem: q.stem || '',
      options: q.options || [], answer: q.answer || [],
      analyses: q.analyses || [], explain: q.explain || '', summary: q.summary || '',
      chapter: q.chapter || '', answerText: q.answerText || ''
    };
    sysMsg('已引用题目 ' + q.id + (q.name ? '（' + q.name + '）' : '') + ' · 点引用标签上的 ✕ 或「清除引用」可取消');
    refreshUI();
  }

  function ctxText() {
    const c = state.ctx;
    if (!c) return '';
    const L = ['【题目】' + (c.stem || c.name)];
    if (c.options && c.options.length) {
      L.push('选项：' + c.options.map(function (o) { return o.key + '．' + o.text; }).join('　'));
      L.push('正确答案：' + c.answer.join('') + (c.answerText ? '　' + c.answerText : ''));
    }
    if (c.summary) L.push('要点：' + c.summary);
    if (c.explain) L.push('原解析：' + c.explain);
    if (c.chapter) L.push('章节：' + c.chapter);
    return L.join('\n');
  }

  /* ---------- 问答（流式；免 Key 通道，失败了落回自带 Key） ---------- */
  async function ask(question) {
    if (state.busy) return;
    if (!(window.CloudAI && CloudAI.available())) {
      sysMsg('AI 通道没加载成功，可以先按回车用检索模式搜教材。');
      return;
    }
    state.busy = true;
    el.send.disabled = true;
    addMsg('u', esc(question));
    const box = addMsg('a', '<span class="cur"></span><span class="muted"> 思考中…</span>');
    let acc = '';
    const ctrl = new AbortController();
    state.ctrl = ctrl;
    const cite = [];
    try {
      // 教材检索限时：索引已就绪才查（最多等 0.6s），否则先直接回答，别让首问变慢
      if (window.SLKb && SLKb.ready && SLKb.ready()) {
        try {
          const hits = await Promise.race([
            SLKb.search(question, { k: 4 }),
            new Promise(function (res) { setTimeout(function () { res([]); }, 600); })
          ]);
          if (hits && hits.length) {
            hits.forEach(function (h) {
              cite.push('《' + h.name + '》第 ' + h.page + ' 页（命中 ' + h.hits +
                        ' 处：' + (h.grams || []).slice(0, 5).join('、') + '）');
            });
            if (!state.health.kb) {
              state.health.kb = true;
              state.health.kbChunks = (SLKb.stats && SLKb.stats() ? SLKb.stats().pages : 0) || 0;
            }
          }
        } catch (e) { /* 索引没准备好就算了 */ }
      }
      const ctx = ctxText();
      await CloudAI.ask(question, ctx, function (_d, full) {
        acc = full;
        box.innerHTML = md(full) + '<span class="cur"></span>';
        el.body.scrollTop = el.body.scrollHeight;
      }, ctrl.signal, cite);
      let html = acc ? md(acc) : '<span class="muted">（模型没有返回内容）</span>';
      if (cite.length) {
        html += '<div class="aw-cite">依据：' + cite.map(function (s) {
          return esc(s.slice(0, 60));
        }).join(' · ') + '</div>';
      }
      box.innerHTML = html;
    } catch (e) {
      if (e && e.name === 'AbortError') {
        box.innerHTML = md(acc) + '<br><span class="muted">（已中止）</span>';
      } else {
        box.className = 'aw-msg err';
        box.innerHTML = '问答失败：' + esc(CloudAI.errText ? CloudAI.errText(e) : e.message) +
          '<br><br>可以先按回车用检索模式查教材原文。';
      }
    } finally {
      state.busy = false;
      state.ctrl = null;
      el.send.disabled = false;
      try { refreshUI(); } catch (e) { /* ignore */ }
    }
  }

  /* ---------- 检索 ---------- */
  function highlight(text, kw) {
    if (!kw) return esc(text);
    const parts = kw.split(/\s+/).filter(Boolean).map(function (k) {
      return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    });
    if (!parts.length) return esc(text);
    const re = new RegExp('(' + parts.join('|') + ')', 'gi');
    return esc(text).replace(re, '<mark>$1</mark>');
  }

  async function search(kw) {
    if (!kw) return;
    addMsg('u', esc(kw));
    const h = state.health;
    let hits = [];

    // 1) 教材全文检索（纯静态倒排索引，不需要后端）
    if (window.SLKb) {
      try {
        hits = await SLKb.search(kw, { k: 8 });
      } catch (e) {
        hits = [];
        addMsg('sys', '教材索引加载失败，只能搜已加载的题库：' + (e.message || e));
      }
    }

    // 2) 当前页面的题库（已加载到内存的那些）
    const local = [];
    const bank = window.SLQuiz;
    if (bank && bank.qs) {
      const k = kw.toLowerCase();
      for (const q of bank.qs) {
        const hay = [q.stem, q.name, q.summary, q.explain,
          (q.options || []).map(function (o) { return o.text; }).join(' ')].join(' ').toLowerCase();
        if (hay.indexOf(k) >= 0) {
          local.push(q);
          if (local.length >= 8) break;
        }
      }
    }

    if (!hits.length && !local.length) {
      addMsg('sys', '没有找到「' + kw + '」相关内容。换个教材里的正式术语试试。');
      return;
    }

    if (hits.length) {
      addMsg('sys', '教材原文 ' + hits.length + ' 页');
      hits.forEach(function (x) {
        const d = document.createElement('div');
        d.className = 'aw-hit';
        d.innerHTML =
          '<div class="src">《' + esc(x.name) + '》第 ' + x.page + ' 页 · 命中 ' + x.hits + ' 处</div>' +
          '<div class="tx">' + highlight(x.lead || '', kw) + '</div>' +
          '<a class="aw-go" href="book.html?slug=' + x.slug + '&page=' + x.page +
          '&q=' + encodeURIComponent(kw) + '" target="_blank">翻到这一页 →</a>';
        el.body.appendChild(d);
      });
    }
    if (local.length) {
      addMsg('sys', '题库 ' + local.length + ' 题');
      local.forEach(function (q) {
        const d = document.createElement('div');
        d.className = 'aw-hit';
        d.innerHTML = '<div class="src">' + esc(q.id) + (q.name ? ' · ' + esc(q.name) : '') +
          '</div><div class="tx">' + highlight(q.stem || '', kw) + '</div>';
        el.body.appendChild(d);
      });
    }
    el.body.scrollTop = el.body.scrollHeight;
  }

  function submit() {
    const v = el.inp.value.trim();
    if (!v) return;
    el.inp.value = '';
    // 只有面板明确切到「检索」才走检索；默认/问答模式一律交给 AI，
    // 避免输入「贫血」这种短术语时被 auto 规则误送去检索、一个字都不答。
    if (state.mode === 'search') { search(v); return; }
    ask(v);
  }

  /* ---------- 状态同步 / 窗口控制 ---------- */
  function syncButtons() {
    if (!el.btnMax || !el.btnMin) return;
    el.btnMax.innerHTML = state.maximized ? ICON.restore : ICON.max;
    el.btnMax.title = state.maximized ? '还原窗口' : '最大化';
    el.btnMax.setAttribute('aria-label', el.btnMax.title);
    el.btnMin.innerHTML = state.minimized ? ICON.expand : ICON.min;
    el.btnMin.title = state.minimized ? '展开窗口' : '最小化';
    el.btnMin.setAttribute('aria-label', el.btnMin.title);
  }

  function syncClasses() {
    el.w.classList.toggle('on', state.open);
    el.w.classList.toggle('min', state.open && state.minimized);
    el.w.classList.toggle('max', state.open && state.maximized);
    el.fab.style.display = state.open ? 'none' : '';
    syncButtons();
  }

  function setMinimized(v) {
    state.minimized = !!v;
    if (state.minimized) state.maximized = false;
    if (!state.minimized) applyGeom();
    syncClasses();
  }

  function setMaximized(v) {
    state.maximized = !!v;
    if (state.maximized) state.minimized = false;
    if (!state.maximized) applyGeom();
    syncClasses();
  }

  function toggle(open) {
    const want = open == null ? !state.open : !!open;
    state.open = want;
    state.minimized = false;
    state.maximized = false;
    if (want) {
      applyGeom();
      checkHealth();
      syncClasses();
      setTimeout(function () { try { el.inp.focus({ preventScroll: true }); } catch (e) {} }, 60);
    } else {
      syncClasses();
    }
  }

  /* ---------- 拖动 / 缩放（pointer events：鼠标 + 触屏都能用） ---------- */
  function headerPointerDown(ev) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (ev.target.closest('button, input, select, a, textarea')) return;
    const header = ev.currentTarget;
    const startX = ev.clientX, startY = ev.clientY;
    const rect = el.w.getBoundingClientRect();
    let offX = startX - rect.left, offY = startY - rect.top;
    let moved = false;
    const pid = ev.pointerId;
    try { header.setPointerCapture(pid); } catch (e) {}

    function mv(e) {
      if (e.pointerId !== pid) return;
      if (!moved) {
        if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) < 4) return;
        moved = true;
        if (state.maximized) {
          // 最大化状态下拖动标题栏：先还原成普通窗口，再跟着鼠标走
          state.maximized = false;
          el.w.classList.remove('max');
          applyGeom();
          const nr = el.w.getBoundingClientRect();
          offX = Math.min(Math.max(60, nr.width * 0.5), Math.max(60, nr.width - 40));
          offY = 22;
          const l = clamp(e.clientX - offX, 8, Math.max(8, window.innerWidth - nr.width - 8));
          const t = clamp(e.clientY - offY, 8, Math.max(8, window.innerHeight - 46));
          el.w.style.left = l + 'px';
          el.w.style.top = t + 'px';
          el.w.style.right = 'auto';
          el.w.style.bottom = 'auto';
          offX = e.clientX - l;
          offY = e.clientY - t;
          syncButtons();
        }
      }
      const w = el.w.offsetWidth || rect.width;
      const x = clamp(e.clientX - offX, 0, Math.max(0, window.innerWidth - w));
      const y = clamp(e.clientY - offY, 0, Math.max(0, window.innerHeight - 46));
      el.w.style.left = x + 'px';
      el.w.style.top = y + 'px';
      el.w.style.right = 'auto';
      el.w.style.bottom = 'auto';
    }
    function up(e) {
      if (e.pointerId !== pid) return;
      header.removeEventListener('pointermove', mv);
      header.removeEventListener('pointerup', up);
      header.removeEventListener('pointercancel', up);
      try { header.releasePointerCapture(pid); } catch (err) {}
      if (moved) saveGeom();
    }
    header.addEventListener('pointermove', mv);
    header.addEventListener('pointerup', up);
    header.addEventListener('pointercancel', up);
  }

  function resizePointerDown(ev) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (state.maximized || state.minimized) return;
    ev.preventDefault();
    const handle = ev.currentTarget;
    const r = el.w.getBoundingClientRect();
    const sx = ev.clientX, sy = ev.clientY;
    const pid = ev.pointerId;
    try { handle.setPointerCapture(pid); } catch (e) {}
    function mv(e) {
      if (e.pointerId !== pid) return;
      const w = Math.max(300, Math.min(r.width + (e.clientX - sx), window.innerWidth - r.left - 8));
      const h = Math.max(320, Math.min(r.height + (e.clientY - sy), window.innerHeight - r.top - 8));
      el.w.style.width = w + 'px';
      el.w.style.height = h + 'px';
    }
    function up(e) {
      if (e.pointerId !== pid) return;
      handle.removeEventListener('pointermove', mv);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      try { handle.releasePointerCapture(pid); } catch (err) {}
      saveGeom();
    }
    handle.addEventListener('pointermove', mv);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  }

  function fabPointerDown(ev) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    const fab = ev.currentTarget;
    const sx = ev.clientX, sy = ev.clientY;
    const r = fab.getBoundingClientRect();
    const baseL = r.left, baseT = r.top;
    let dragged = false;
    const pid = ev.pointerId;
    try { fab.setPointerCapture(pid); } catch (e) {}
    function mv(e) {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (!dragged && Math.abs(dx) + Math.abs(dy) < 5) return;
      dragged = true;
      fab.classList.add('aw-dragging');
      const w = fab.offsetWidth, h = fab.offsetHeight;
      fab.style.left = clamp(baseL + dx, 4, Math.max(4, window.innerWidth - w - 4)) + 'px';
      fab.style.top = clamp(baseT + dy, 4, Math.max(4, window.innerHeight - h - 4)) + 'px';
      fab.style.right = 'auto';
      fab.style.bottom = 'auto';
    }
    function up(e) {
      if (e.pointerId !== pid) return;
      fab.removeEventListener('pointermove', mv);
      fab.removeEventListener('pointerup', up);
      fab.removeEventListener('pointercancel', up);
      try { fab.releasePointerCapture(pid); } catch (err) {}
      fab.classList.remove('aw-dragging');
      if (dragged) {
        fabJustDragged = true;
        saveFabPos();
        setTimeout(function () { fabJustDragged = false; }, 0);
      }
    }
    fab.addEventListener('pointermove', mv);
    fab.addEventListener('pointerup', up);
    fab.addEventListener('pointercancel', up);
  }

  /* ---------- 事件 ---------- */
  function bind() {
    el.fab.addEventListener('click', function (ev) {
      if (fabJustDragged) { fabJustDragged = false; ev.preventDefault(); ev.stopPropagation(); return; }
      welcome();
      toggle(true);
    });
    el.fab.addEventListener('pointerdown', fabPointerDown);
    el.fab.addEventListener('dblclick', function (ev) { ev.preventDefault(); resetFabPos(); });
    el.ctx.addEventListener('click', function () { clearCtx(); });

    el.w.addEventListener('click', function (e) {
      const b = e.target.closest('[data-aw]');
      if (!b) return;
      const a = b.dataset.aw;
      if (a === 'close') { toggle(false); }
      else if (a === 'min') { setMinimized(!state.minimized); }
      else if (a === 'max') { setMaximized(!state.maximized); }
      else if (a === 'pick') { pickQuestion(); }
      else if (a === 'clearctx') { clearCtx(); }
    });

    el.seg.addEventListener('click', function (e) {
      const b = e.target.closest('[data-mode]');
      if (!b || b.disabled) return;
      state.mode = b.dataset.mode;
      localStorage.setItem(MODE_KEY, state.mode);
      refreshUI();
    });

    el.model.addEventListener('change', function () {
      state.model = el.model.value;
      if (state.health.cloud && window.CloudAI && CloudAI.setModel) CloudAI.setModel(el.model.value);
      else localStorage.setItem(MODEL_KEY, state.model);
      refreshUI();
    });

    el.quick.addEventListener('click', function (e) {
      const b = e.target.closest('[data-q]');
      if (!b) return;
      if (!state.ctx) pickQuestion();
      ask(b.dataset.q);
    });

    el.send.addEventListener('click', submit);
    el.inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submit(); }
    });

    el.h.addEventListener('pointerdown', headerPointerDown);
    el.h.addEventListener('dblclick', function (e) {
      if (e.target.closest('button')) return;
      if (state.minimized) { setMinimized(false); return; }
      setMaximized(!state.maximized);
    });
    el.h.addEventListener('click', function (e) {
      if (e.target.closest('button')) return;
      if (state.minimized) setMinimized(false);
    });
    el.rs.addEventListener('pointerdown', resizePointerDown);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.open && el.w.contains(document.activeElement)) {
        toggle(false);
      }
    });

    window.addEventListener('resize', function () {
      if (state.open && !state.maximized && !state.minimized) applyGeom();
      if (!state.open) applyFabPos();
    });
  }

  function welcome() {
    if (el.body.children.length) return;
    sysMsg('把题目页上的题目「引用题目」后再问，回答会带上题干和选项。');
  }

  /* ---------- 启动 ---------- */
  function start() {
    if (window.__aiwinBooted) return;      // 防重复初始化（两个加载路径都命中时）
    window.__aiwinBooted = true;
    injectCSS();
    if (build() === false) return;
    bind();
    // 启动时只做同步的轻量判断，不再抢首屏去拉教材索引 meta.json
    state.health.cloud = cloudReady();
    state.health.kb = !!(window.SLKb && SLKb.ready && SLKb.ready());
    syncClasses();
    applyFabPos();
    refreshUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else { start(); }

  window.SLAI = { state: state, open: toggle, checkHealth: checkHealth, pick: pickQuestion };
})();
