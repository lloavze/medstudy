/* 医学学习站 · AI 小窗
 * 云端可用（WorkBuddy 云服务）→ 问答模式（走 CloudAI，免密钥）
 * 否则有本地 Ollama           → 兜底问答（走 /ask，先检索教材再生成）
 * 都没有                      → 检索模式（走 /search 搜教材 + 本地题库）
 * 小窗可拖动 / 调整大小 / 最小化 / 最大化，位置大小记在 localStorage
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
  background:var(--primary,#173e82);color:#fff;border:0;box-shadow:0 6px 22px rgba(23,62,130,.32);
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
.aw-h button:hover{background:#e7eefa;color:var(--primary,#173e82)}

.aw-mode{flex:none;display:flex;gap:6px;padding:7px 10px;border-bottom:1px solid #eef2f8;align-items:center;flex-wrap:wrap}
.aw-mode .seg{display:inline-flex;border:1px solid var(--border,#dbe5f3);border-radius:7px;overflow:hidden}
.aw-mode .seg button{border:0;border-radius:0;padding:4px 10px;font-size:12px;background:#fff;color:var(--sub,#5d718c)}
.aw-mode .seg button.on{background:var(--primary,#173e82);color:#fff}
.aw-mode select{font-size:12px;padding:3px 7px;border-radius:6px;border:1px solid var(--border,#dbe5f3);max-width:130px}
.aw-mode .sp{flex:1}
.aw-mode .ctx{font-size:11.5px;color:var(--primary,#173e82);background:#f0f6ff;border:1px solid #cfe0f7;
  border-radius:20px;padding:2px 9px;display:none;max-width:170px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aw-mode .ctx.on{display:block}

.aw-b{flex:1;overflow-y:auto;padding:12px 13px;display:flex;flex-direction:column;gap:10px;background:#fbfcfe}
.aw-msg{max-width:92%;padding:8px 11px;border-radius:10px;font-size:13.5px;line-height:1.68;white-space:pre-wrap;word-break:break-word}
.aw-msg.u{align-self:flex-end;background:var(--primary,#173e82);color:#fff;border-bottom-right-radius:3px}
.aw-msg.a{align-self:flex-start;background:#fff;border:1px solid var(--border,#dbe5f3);border-bottom-left-radius:3px}
.aw-msg.sys{align-self:center;background:transparent;color:var(--sub,#5d718c);font-size:12px;padding:2px 6px;max-width:100%;text-align:center}
.aw-msg.err{align-self:flex-start;background:#fdf6f2;border:1px solid #e6c4b4;color:#a3401d;font-size:12.5px}
.aw-msg b{font-weight:600}
.aw-msg code{background:#eef2f9;padding:1px 4px;border-radius:4px;font-size:12.5px}
.aw-msg .cur{display:inline-block;width:7px;height:14px;background:var(--primary,#173e82);vertical-align:-2px;
  animation:awb 1s steps(2) infinite;margin-left:2px}
@keyframes awb{0%{opacity:1}100%{opacity:0}}

.aw-hit{border:1px solid var(--border,#dbe5f3);border-radius:9px;padding:8px 10px;background:#fff;font-size:12.5px}
.aw-hit .src{font-size:11px;color:var(--primary,#173e82);margin-bottom:3px;font-weight:600}
.aw-hit .tx{color:#33415c;line-height:1.62}
.aw-hit .tx mark{background:#fff3c4;padding:0 2px;border-radius:2px}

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
    if (document.getElementById('aiwin')) return;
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

  /* ---------- 健康检查 ---------- */
  async function checkHealth() {
    try {
      const r = await fetch('/health', { cache: 'no-store' });
      if (!r.ok) throw new Error('no serve');
      const d = await r.json();
      state.health = { ollama: !!d.ollama, cloud: cloudReady(),
                       models: d.models || [], kb: !!d.kb, kbChunks: d.kbChunks || 0 };
    } catch (e) {
      state.health = { ollama: false, cloud: cloudReady(), models: [], kb: false,
                       kbChunks: 0, noServe: true };
    }
    refreshUI();
  }

  function aiReady() {
    return state.health.cloud || state.health.ollama;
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
      txt = h.cloud ? '云端模型 · 已就绪' : ((h.models.indexOf(state.model) >= 0 ? state.model : (h.models[0] || '本地模型')) + ' · 已就绪');
    } else if (h.noServe) txt = '未连接服务 · 题库检索';
    else if (!aiReady()) txt = 'AI 未就绪 · 检索模式';
    else txt = '检索模式';
    el.st.querySelector('span').textContent = txt;

    el.seg.querySelectorAll('button').forEach(function (b) {
      b.classList.toggle('on', b.dataset.mode === state.effective);
      b.disabled = b.dataset.mode === 'ai' && !aiReady();
    });

    // 模型下拉
    if (h.cloud) {
      el.model.style.display = 'none';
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
    if (state.effective === 'ai' && h.cloud) {
      tip = '';
    } else if (state.effective === 'ai' && !h.kb) {
      tip = '知识库未加载，回答不引用教材原文。';
    } else if (state.effective === 'search') {
      if (h.noServe) {
        tip = '当前是纯静态打开，只能检索已加载的题库。启动 serve.py 可检索教材原文。';
      } else if (!h.ollama) {
        tip = 'AI 暂不可用（云端未连接、本地也没有模型），当前只能检索。';
      } else if (state.mode === 'search') {
        tip = '已手动切到检索模式。本地模型可用，点上方「问答」可切回。';
      }
    }
    el.tip.textContent = tip;
    el.tip.classList.toggle('on', !!tip);

    // 快捷按钮只在问答模式显示提问类
    el.quick.querySelectorAll('[data-q]').forEach(function (b) {
      b.style.display = state.effective === 'ai' ? '' : 'none';
    });

    el.ctx.classList.toggle('on', !!state.ctx);
    if (state.ctx) {
      el.ctx.textContent = '引用：' + (state.ctx.name || state.ctx.stem || state.ctx.id).slice(0, 14);
      el.ctx.title = state.ctx.stem || '';
    }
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
    const qid = best.dataset.qid;
    const q = (window.SLQuiz && window.SLQuiz.qs || []).find(function (x) { return x.id === qid; });
    if (!q) { sysMsg('未找到题目数据'); return; }
    state.ctx = {
      id: q.id, name: q.name || q.point_name || '', stem: q.stem || '',
      options: q.options || [], answer: q.answer || [],
      analyses: q.analyses || [], explain: q.explain || '', summary: q.summary || '',
      chapter: q.chapter || ''
    };
    sysMsg('已引用题目 ' + q.id + (q.name ? '（' + q.name + '）' : ''));
    refreshUI();
  }

  function ctxText() {
    const c = state.ctx;
    if (!c) return '';
    const L = ['【题目】' + (c.stem || c.name)];
    if (c.options && c.options.length) {
      L.push('选项：' + c.options.map(function (o) { return o.key + '．' + o.text; }).join('　'));
      L.push('正确答案：' + c.answer.join('') + '　' + SL.answerText(c));
    }
    if (c.summary) L.push('要点：' + c.summary);
    if (c.explain) L.push('原解析：' + c.explain);
    if (c.chapter) L.push('章节：' + c.chapter);
    return L.join('\n');
  }

  /* ---------- 问答（流式） ---------- */
  async function ask(question) {
    if (state.busy) return;
    state.busy = true;
    el.send.disabled = true;
    addMsg('u', esc(question));
    const box = addMsg('a', '<span class="cur"></span>');
    const ctx = ctxText();
    let acc = '';
    const ctrl = new AbortController();
    state.ctrl = ctrl;

    var paint = function (full) {
      acc = full;
      box.innerHTML = md(full) + '<span class="cur"></span>';
      el.body.scrollTop = el.body.scrollHeight;
    };

    // 1) 优先走云端大模型
    if (window.CloudAI && CloudAI.available()) {
      try {
        await CloudAI.ask(question, ctx, function (_d, full) { paint(full); }, ctrl.signal);
        box.innerHTML = acc ? md(acc) : '<span class="muted">（模型没有返回内容）</span>';
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') {
          box.innerHTML = md(acc) + '<br><span class="muted">（已中止）</span>';
          return;
        }
        // 云端失败：提示并尝试本地
        var msg = CloudAI.errText(e);
        if (!state.health.ollama) {
          box.className = 'aw-msg err';
          box.innerHTML = '问答失败：' + esc(msg) +
            '<br><br>已切到检索模式，可以先用关键词查教材。';
          state.mode = 'search';
          localStorage.setItem(MODE_KEY, 'search');
          refreshUI();
          return;
        }
        acc = '';
        box.innerHTML = '<span class="muted">云端不可用（' + esc(msg) + '），改用本地模型…</span>';
      }
    }

    // 2) 本地 Ollama 兜底
    try {
      const res = await fetch('/ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({
          question: question, context: ctx,
          point: state.ctx ? (state.ctx.name || '') : '',
          model: state.model
        })
      });
      if (!res.ok) {
        const t = await res.text();
        throw new Error('服务返回 ' + res.status + '：' + t.slice(0, 100));
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const step = await reader.read();
        if (step.done) break;
        buf += dec.decode(step.value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          const t = line.trim();
          if (!t) continue;
          let d;
          try { d = JSON.parse(t); } catch (e) { continue; }
          if (d.error) throw new Error(d.error);
          if (d.message && d.message.content) {
            paint(acc + d.message.content);
          }
        }
      }
      box.innerHTML = acc ? md(acc) : '<span class="muted">（模型没有返回内容）</span>';
    } catch (e) {
      if (e.name === 'AbortError') {
        box.innerHTML = md(acc) + '<br><span class="muted">（已中止）</span>';
      } else {
        box.className = 'aw-msg err';
        box.innerHTML = '问答失败：' + esc(e.message) +
          '<br><br>已自动切到检索模式，可以先用关键词查教材。';
        state.mode = 'search';
        localStorage.setItem(MODE_KEY, 'search');
        refreshUI();
      }
    } finally {
      state.busy = false;
      state.ctrl = null;
      el.send.disabled = false;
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

    // 1) 教材检索（需要 serve.py）
    if (!h.noServe) {
      try {
        const r = await fetch('/search', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ q: kw, k: 6 })
        });
        if (r.ok) {
          const d = await r.json();
          (d.hits || []).forEach(function (x) { hits.push(x); });
        }
      } catch (e) { /* 静默 */ }
    }

    // 2) 本地题库检索（已加载的数据）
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
      addMsg('sys', '没有找到「' + kw + '」相关内容');
      return;
    }

    if (hits.length) {
      addMsg('sys', '教材原文 ' + hits.length + ' 段');
      hits.forEach(function (x) {
        const d = document.createElement('div');
        d.className = 'aw-hit';
        d.innerHTML = '<div class="src">' + esc(x.kind) + (x.book ? ' · 《' + esc(x.book) + '》' : '') +
          (x.section ? ' ' + esc(x.section) : '') + '</div><div class="tx">' + highlight(x.text, kw) + '</div>';
        el.body.appendChild(d);
      });
    }
    if (local.length) {
      addMsg('sys', '题库 ' + local.length + ' 题');
      local.forEach(function (q) {
        const d = document.createElement('div');
        d.className = 'aw-hit';
        const at = SL.answerText ? SL.answerText(q) : '';
        d.innerHTML = '<div class="src">' + esc(q.id) + (q.name ? ' · ' + esc(q.name) : '') +
          '</div><div class="tx">' + highlight(q.stem || '', kw) +
          (at ? '<br><b>答案：</b>' + esc(at) : '') + '</div>';
        el.body.appendChild(d);
      });
    }
    el.body.scrollTop = el.body.scrollHeight;
  }

  function submit() {
    const v = el.inp.value.trim();
    if (!v) return;
    el.inp.value = '';
    if (state.effective === 'ai') ask(v); else search(v);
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
      localStorage.setItem(MODEL_KEY, state.model);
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
    injectCSS();
    build();
    bind();
    refreshUI();
    checkHealth();
    const origToggle = toggle;
    el.fab.addEventListener('click', welcome);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else { start(); }

  window.SLAI = { state: state, open: toggle, checkHealth: checkHealth, pick: pickQuestion };
})();
