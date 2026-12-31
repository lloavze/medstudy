/* 医学学习站 · AI 小窗
 * 检索模式（默认，零依赖）：搜 31 本教材全文 + 当前题库，走 kbsearch.js 的倒排索引
 * 问答模式（可选）：使用者自己填一个 OpenAI 兼容的 API Key，浏览器直连，见 cloud-ai.js
 *
 * 小窗可拖动 / 调整大小 / 最小化 / 最大化，位置大小记在 localStorage
 *
 * 历史上的三个后端都试过并放弃了（详见 cloud-ai.js 顶部注释）：
 *   WorkBuddy 云桥接 502 / Cloudflare Worker 无部署权限且无 CORS / 本机 Ollama 被混合内容拦截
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

  /* ---------- 样式 ---------- */
  function injectCSS() {
    if (document.getElementById('aiwin-css')) return;
    const s = document.createElement('style');
    s.id = 'aiwin-css';
    s.textContent = `
.aw-fab{position:fixed;right:22px;bottom:22px;z-index:80;width:54px;height:54px;border-radius:50%;
  background:var(--brand,#0d5a68);color:#fff;border:0;box-shadow:0 6px 22px rgba(23,62,130,.32);
  display:grid;place-items:center;cursor:pointer;transition:transform .14s,box-shadow .14s}
.aw-fab:hover{transform:translateY(-2px);box-shadow:0 10px 28px rgba(23,62,130,.4)}
.aw-fab svg{width:24px;height:24px}
.aw-fab .dot{position:absolute;right:4px;top:4px;width:11px;height:11px;border-radius:50%;
  background:#c9d2e0;border:2px solid #fff}
.aw-fab .dot.ai{background:#3fae7e}
.aw-fab .dot.search{background:#e0a94a}

.aw{position:fixed;z-index:81;right:22px;bottom:22px;width:390px;height:540px;max-width:calc(100vw - 24px);
  max-height:calc(100vh - 24px);background:#fff;border:1px solid var(--border,#dbe5f3);border-radius:14px;
  box-shadow:0 14px 44px rgba(16,32,64,.24);display:none;flex-direction:column;overflow:hidden}
.aw.on{display:flex}
.aw.max{border-radius:0;border:0;left:0!important;top:0!important;width:100vw!important;height:100vh!important;max-width:none;max-height:none}
.aw.min{height:44px!important;overflow:hidden}
.aw-h{flex:none;display:flex;align-items:center;gap:8px;padding:9px 12px;background:#f5f8fd;
  border-bottom:1px solid var(--border,#dbe5f3);cursor:move;user-select:none}
.aw-h .t{font-weight:600;font-size:13.5px}
.aw-h .st{font-size:11.5px;color:var(--sub,#5d718c);display:flex;align-items:center;gap:5px}
.aw-h .st i{width:7px;height:7px;border-radius:50%;background:#c9d2e0;flex:none}
.aw-h .st i.ai{background:#3fae7e}
.aw-h .st i.search{background:#e0a94a}
.aw-h .sp{flex:1}
.aw-h button{border:0;background:transparent;padding:4px 7px;border-radius:6px;color:var(--sub,#5d718c);font-size:15px;line-height:1}
.aw-h button:hover{background:#e7eefa;color:var(--brand,#0d5a68)}

.aw-mode{flex:none;display:flex;gap:6px;padding:7px 10px;border-bottom:1px solid #eef2f8;align-items:center;flex-wrap:wrap}
.aw-mode .seg{display:inline-flex;border:1px solid var(--border,#dbe5f3);border-radius:7px;overflow:hidden}
.aw-mode .seg button{border:0;border-radius:0;padding:4px 10px;font-size:12px;background:#fff;color:var(--sub,#5d718c)}
.aw-mode .seg button.on{background:var(--brand,#0d5a68);color:#fff}
.aw-mode select{font-size:12px;padding:3px 7px;border-radius:6px;border:1px solid var(--border,#dbe5f3);max-width:130px}
.aw-mode .sp{flex:1}
.aw-mode .ctx{font-size:11.5px;color:var(--brand,#0d5a68);background:#f0f6ff;border:1px solid #cfe0f7;
  border-radius:20px;padding:2px 9px;display:none;max-width:180px;align-items:center;gap:3px;cursor:pointer}
.aw-mode .ctx.on{display:inline-flex}

.aw-b{flex:1;overflow-y:auto;padding:12px 13px;display:flex;flex-direction:column;gap:10px;background:#fbfcfe}
.aw-msg{max-width:92%;padding:8px 11px;border-radius:10px;font-size:13.5px;line-height:1.68;white-space:pre-wrap;word-break:break-word}
.aw-msg.u{align-self:flex-end;background:var(--brand,#0d5a68);color:#fff;border-bottom-right-radius:3px}
.aw-msg.a{align-self:flex-start;background:#fff;border:1px solid var(--border,#dbe5f3);border-bottom-left-radius:3px}
.aw-msg.sys{align-self:center;background:transparent;color:var(--sub,#5d718c);font-size:12px;padding:2px 6px;max-width:100%;text-align:center}
.aw-msg.err{align-self:flex-start;background:#fdf6f2;border:1px solid #e6c4b4;color:#a3401d;font-size:12.5px}
.aw-msg b{font-weight:600}
.aw-msg code{background:#eef2f9;padding:1px 4px;border-radius:4px;font-size:12.5px}
.aw-msg .cur{display:inline-block;width:7px;height:14px;background:var(--brand,#0d5a68);vertical-align:-2px;
  animation:awb 1s steps(2) infinite;margin-left:2px}
@keyframes awb{0%{opacity:1}100%{opacity:0}}

.aw-hit{border:1px solid var(--border,#dbe5f3);border-radius:9px;padding:8px 10px;background:#fff;font-size:12.5px}
.aw-hit .src{font-size:11px;color:var(--brand,#0d5a68);margin-bottom:3px;font-weight:600}
.aw-hit .tx{color:#33415c;line-height:1.62}
.aw-hit .tx mark{background:#fff3c4;padding:0 2px;border-radius:2px}
.aw-hit .aw-go{display:inline-block;margin-top:5px;font-size:11.5px;color:var(--brand,#0d5a68);
  text-decoration:none;font-weight:600}
.aw-hit .aw-go:hover{text-decoration:underline}
.aw-msg .aw-cite{margin-top:7px;padding-top:6px;border-top:1px dashed #dbe5f3;
  font-size:11px;color:#5d718c;line-height:1.6}

.aw-q{flex:none;display:flex;gap:6px;padding:8px 10px;border-top:1px solid #eef2f8;background:#fff}
.aw-q input{flex:1;min-width:0;font-size:13.5px}
.aw-q button{flex:none}
.aw-quick{flex:none;display:flex;gap:5px;padding:0 10px 8px;flex-wrap:wrap;background:#fff}
.aw-quick button{font-size:11.5px;padding:3px 9px;border-radius:20px}
.aw-tip{flex:none;font-size:11px;color:var(--sub,#5d718c);padding:0 10px 8px;background:#fff;display:none}
.aw-tip.on{display:block}
.aw-rs{position:absolute;right:0;bottom:0;width:16px;height:16px;cursor:nwse-resize;
  background:linear-gradient(135deg,transparent 50%,#c4d2e6 50%)}
@media (max-width:720px){
  .aw{right:8px!important;bottom:8px!important;width:calc(100vw - 16px);height:72vh}
  .aw-fab{right:14px;bottom:14px}
}`;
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
        st: existed.querySelector('#aw-st'),
        body: existed.querySelector('#aw-body'),
        inp: existed.querySelector('#aw-in'),
        send: existed.querySelector('#aw-send'),
        seg: existed.querySelector('#aw-seg'),
        model: existed.querySelector('#aw-model'),
        ctx: existed.querySelector('#aw-ctx'),
        tip: existed.querySelector('#aw-tip'),
        quick: existed.querySelector('#aw-quick')
      };
      if (!el.fab) return false;
      return true;
    }
    const fab = document.createElement('button');
    fab.className = 'aw-fab';
    fab.id = 'aw-fab';
    fab.title = '打开学习助手';
    fab.innerHTML = '<span class="dot"></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
    document.body.appendChild(fab);

    const w = document.createElement('div');
    w.className = 'aw';
    w.id = 'aiwin';
    w.innerHTML = `
<div class="aw-h">
  <span class="t">学习助手</span>
  <span class="st" id="aw-st"><i></i><span>检测中…</span></span>
  <span class="sp"></span>
  <button data-aw="max" title="最大化">⤢</button>
  <button data-aw="min" title="最小化">–</button>
  <button data-aw="close" title="关闭">×</button>
</div>
<div class="aw-mode">
  <span class="seg" id="aw-seg">
    <button data-mode="ai">问答</button>
    <button data-mode="search">检索</button>
  </span>
  <select id="aw-model" title="模型"></select>
  <span class="sp"></span>
  <span class="ctx" id="aw-ctx" title=""></span>
</div>
<div class="aw-b" id="aw-body"></div>
<div class="aw-tip" id="aw-tip"></div>
<div class="aw-quick" id="aw-quick">
  <button data-q="讲解这道题：为什么选这个答案，其他选项错在哪">讲解本题</button>
  <button data-q="这个考点最容易记反的地方是什么？怎么记不会错？">易错在哪</button>
  <button data-q="这道题涉及的结构怎么鉴别？列出关键鉴别点">鉴别要点</button>
  <button data-aw="pick">引用题目</button>
  <button data-aw="clearctx">清除引用</button>
</div>
<div class="aw-q">
  <input id="aw-in" placeholder="问点什么…" autocomplete="off">
  <button class="primary" id="aw-send">发送</button>
</div>
<div class="aw-rs" id="aw-rs"></div>`;
    document.body.appendChild(w);

    el = {
      fab, w,
      st: w.querySelector('#aw-st'),
      body: w.querySelector('#aw-body'),
      inp: w.querySelector('#aw-in'),
      send: w.querySelector('#aw-send'),
      seg: w.querySelector('#aw-seg'),
      model: w.querySelector('#aw-model'),
      ctx: w.querySelector('#aw-ctx'),
      tip: w.querySelector('#aw-tip'),
      quick: w.querySelector('#aw-quick')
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
    if (state.maximized) return;
    const r = el.w.getBoundingClientRect();
    try {
      localStorage.setItem(POS_KEY, JSON.stringify({ x: r.left, y: r.top, w: r.width, h: r.height }));
    } catch (e) {}
  }
  function applyGeom() {
    const g = loadGeom();
    if (!g) return;
    const x = Math.max(8, Math.min(g.x, window.innerWidth - 60));
    const y = Math.max(8, Math.min(g.y, window.innerHeight - 60));
    el.w.style.left = x + 'px';
    el.w.style.top = y + 'px';
    el.w.style.right = 'auto';
    el.w.style.bottom = 'auto';
    el.w.style.width = Math.min(g.w, window.innerWidth - 16) + 'px';
    el.w.style.height = Math.min(g.h, window.innerHeight - 16) + 'px';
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

  /* ---------- 拖动 / 缩放 ---------- */
  function drag(ev) {
    if (state.maximized) return;
    if (ev.target.closest('button')) return;
    const r = el.w.getBoundingClientRect();
    const ox = ev.clientX - r.left, oy = ev.clientY - r.top;
    function mv(e) {
      const x = Math.max(0, Math.min(e.clientX - ox, window.innerWidth - 60));
      const y = Math.max(0, Math.min(e.clientY - oy, window.innerHeight - 44));
      el.w.style.left = x + 'px';
      el.w.style.top = y + 'px';
      el.w.style.right = 'auto';
      el.w.style.bottom = 'auto';
    }
    function up() {
      document.removeEventListener('mousemove', mv);
      document.removeEventListener('mouseup', up);
      saveGeom();
    }
    document.addEventListener('mousemove', mv);
    document.addEventListener('mouseup', up);
  }

  function resize(ev) {
    if (state.maximized) return;
    ev.preventDefault();
    const r = el.w.getBoundingClientRect();
    const sx = ev.clientX, sy = ev.clientY;
    function mv(e) {
      const w = Math.max(300, Math.min(r.width + (e.clientX - sx), window.innerWidth - r.left - 8));
      const h = Math.max(320, Math.min(r.height + (e.clientY - sy), window.innerHeight - r.top - 8));
      el.w.style.width = w + 'px';
      el.w.style.height = h + 'px';
    }
    function up() {
      document.removeEventListener('mousemove', mv);
      document.removeEventListener('mouseup', up);
      saveGeom();
    }
    document.addEventListener('mousemove', mv);
    document.addEventListener('mouseup', up);
  }

  function toggle(open) {
    state.open = open == null ? !state.open : open;
    el.w.classList.toggle('on', state.open);
    el.fab.style.display = state.open ? 'none' : '';
    if (state.open) {
      applyGeom();
      checkHealth();
      setTimeout(function () { el.inp.focus(); }, 60);
    }
  }

  /* ---------- 事件 ---------- */
  function bind() {
    el.fab.addEventListener('click', function () { toggle(true); });
    el.ctx.addEventListener('click', function () { clearCtx(); });

    el.w.addEventListener('click', function (e) {
      const b = e.target.closest('[data-aw]');
      if (!b) return;
      const a = b.dataset.aw;
      if (a === 'close') { toggle(false); }
      else if (a === 'min') {
        state.minimized = !state.minimized;
        el.w.classList.toggle('min', state.minimized);
      } else if (a === 'max') {
        state.maximized = !state.maximized;
        el.w.classList.toggle('max', state.maximized);
        if (!state.maximized) applyGeom();
      } else if (a === 'pick') { pickQuestion(); }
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

    el.w.querySelector('.aw-h').addEventListener('mousedown', drag);
    el.w.querySelector('#aw-rs').addEventListener('mousedown', resize);

    window.addEventListener('resize', function () {
      if (state.open && !state.maximized) applyGeom();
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
    refreshUI();
    el.fab.addEventListener('click', welcome);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else { start(); }

  window.SLAI = { state: state, open: toggle, checkHealth: checkHealth, pick: pickQuestion };
})();
