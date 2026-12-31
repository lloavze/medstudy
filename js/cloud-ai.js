/* 医学学习站 · 云端 AI 问答（Cloudflare Workers AI 代理）
   ==================================================================
   设计目标：**打开就能问，不用申请 Key**（同学之间传网址即可用）。

   通道：Cloudflare Pages Functions 代理（medstudy-ai-pages.pages.dev）
     · 代理跑在 Cloudflare 上，Cloudflare Workers AI 的 key 存在服务端（Pages Function 源码里），
       前端代码里没有任何 Key —— 不是明码 Key，也不怕 F12。
     · 默认模型：@cf/meta/llama-3.3-70b-instruct-fp8-fast（2026-12-31 实测：讲解题约 4 秒；qwen3.8-27b 质量好但约 8~9 秒，可在 AI 小窗的模型下拉里切回）
     · 代理返回空/失败会自动换备用模型（mistral-small / gemma-sea-lion / gemma-4）。
     · 用户仍可在「设置 → AI 问答」填自己的 OpenAI 兼容 Key（BYOK），BYOK 优先。

   回退顺序：用户自带 Key → Cloudflare 代理 → 本地教材检索（kbsearch）
   ================================================================== */
(function (global) {
  'use strict';

  /* ---- 免 Key 通道（Cloudflare Pages 代理，key 在服务端）---- */
  var GATEWAY = {
    url: 'https://medstudy-ai-pages.pages.dev',
    models: [
      '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
      '@cf/qwen/qwen3.8-27b',
      '@cf/mistralai/mistral-small-3.1-24b-instruct',
      '@cf/aisingapore/gemma-sea-lion-v4-27b-it',
      '@cf/google/gemma-4-26b-a4b-it'
    ],
    // 只在浏览器本地记一个每日次数上限，挡手滑/刷屏；真正的额度由 Cloudflare 账号控制。
    dailyFree: 500,
    // 两次提问的最小间隔（毫秒）：时间从「发出请求」算起，不够就自动等齐再发（不报错拦第二问）
    minGapMs: 500,
    // 单次请求最长等待（毫秒）
    timeoutMs: 30000,
    cooldownHintMs: 15000
  };

  /* ---- 用户自带 Key（可选，优先于免 Key —— 用自己的额度更稳）---- */
  var KEY_STORE = 'sl:ai:byok';
  var QUOTA_STORE = 'sl:ai:quota';
  var GAP_STORE = 'sl:ai:lastAsk';
  var MODEL_STORE = 'sl:ai:model';

  var BYOK = [
    { id: 'siliconflow', name: '硅基流动', base: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct',
      hint: 'cloud.siliconflow.cn 注册送额度',
      models: ['Qwen/Qwen2.5-7B-Instruct', 'Qwen/Qwen2.5-14B-Instruct'] },
    { id: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat', hint: 'platform.deepseek.com',
      models: ['deepseek-chat', 'deepseek-reasoner'] },
    { id: 'moonshot', name: 'Moonshot', base: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k', hint: 'platform.moonshot.cn',
      models: ['moonshot-v1-8k', 'moonshot-v1-32k'] },
    { id: 'dashscope', name: '阿里百炼', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen-plus', hint: 'bailian.console.aliyun.com',
      models: ['qwen-plus', 'qwen-turbo', 'qwen-max'] },
    { id: 'custom', name: '自定义（OpenAI 兼容）', base: '', model: '',
      hint: '填完整 base URL，如 https://xxx/v1', models: [] }
  ];

  var SYSTEM = [
    '你是医学学习助手，服务对象是临床医学专业本科生。',
    '回答规则：',
    '1. 用中文；先给结论，再给解释；控制在 300 字以内。',
    '2. 尽量贴合人卫版教材（第 9/10 版）的表述和术语。',
    '3. 不确定的内容明确说「教材未明确」，不要编造数值。',
    '4. 若给了教材原文片段，优先依据片段回答，并指出出自哪本书哪一页。',
    '5. 不给具体用药剂量这类高风险建议，提醒以教材和临床指南为准。',
    '6. 只回答用户当前的问题；「参考资料」只是辅助，用户问别的就按用户的问题答，不要复述资料里的题目。'
  ].join('\n');

  /* ---------------- 配置读写 ---------------- */
  function readCfg() {
    try {
      var s = localStorage.getItem(KEY_STORE);
      return s ? JSON.parse(s) : null;
    } catch (e) { return null; }
  }
  function writeCfg(c) {
    try {
      if (c) localStorage.setItem(KEY_STORE, JSON.stringify(c));
      else localStorage.removeItem(KEY_STORE);
      return true;
    } catch (e) { return false; }
  }
  function byokReady() {
    var c = readCfg();
    return !!(c && c.key && c.base);
  }

  /* ---------------- 每日配额（仅对免 Key 通道计次）---------------- */
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function quota() {
    var q = {};
    try { q = JSON.parse(localStorage.getItem(QUOTA_STORE)) || {}; } catch (e) { q = {}; }
    if (q.day !== todayKey()) return { day: todayKey(), used: 0 };
    return q;
  }
  function quotaLeft() {
    return Math.max(0, GATEWAY.dailyFree - quota().used);
  }
  function quotaUse() {
    var q = quota();
    q.used = (q.used || 0) + 1;
    try {
      localStorage.setItem(QUOTA_STORE, JSON.stringify(q));
    } catch (e) {}
    return q.used;
  }

  function pickModel() {
    try {
      var m = localStorage.getItem(MODEL_STORE);
      if (m && GATEWAY.models.indexOf(m) >= 0) return m;
    } catch (e) {}
    return GATEWAY.models[0];
  }
  function setModel(m) {
    try {
      if (m && GATEWAY.models.indexOf(m) >= 0) localStorage.setItem(MODEL_STORE, m);
    } catch (e) {}
    return pickModel();
  }

  function markAskStart() {
    try { localStorage.setItem(GAP_STORE, String(Date.now())); } catch (e) {}
  }
  function sinceLastAsk() {
    try {
      var t = Number(localStorage.getItem(GAP_STORE) || 0);
      return t ? Date.now() - t : 1e9;
    } catch (e) { return 1e9; }
  }

  /* ---------------- 上下文拼装 ---------------- */
  function buildContext(ctx, cites) {
    var L = [];
    if (typeof ctx === 'string') {
      // 学习助手传的是已经整理好的题目上下文文本（题干/选项/答案/解析）
      if (ctx.trim()) L.push('【当前题目】\n' + ctx.trim());
    } else if (ctx) {
      if (ctx.stem) {
        L.push('【当前题目】' + ctx.stem);
        if (ctx.options && ctx.options.length) {
          L.push('选项：' + ctx.options.map(function (o) {
            return (o.key || '') + '．' + (o.text || '');
          }).join('　'));
        }
        if (ctx.answer && ctx.answer.length) L.push('正确答案：' + ctx.answer.join(''));
        if (ctx.explain) L.push('原题解析：' + ctx.explain);
      }
      if (ctx.bookText) {
        L.push('【正在读的教材页】《' + (ctx.bookName || '') + '》第 ' +
          (ctx.page || '?') + ' 页\n' + String(ctx.bookText).slice(0, 1500));
      }
    }
    if (cites && cites.length) L.push('【教材检索到的位置】\n' + cites.join('\n'));
    return L.join('\n\n');
  }

  function buildMessages(q, ctx, cites) {
    var msgs = [{ role: 'system', content: SYSTEM }];
    var c = buildContext(ctx, cites);
    if (c) {
      msgs.push({ role: 'user', content: '以下是参考资料（只在和我的问题相关时参考，无关请忽略）：\n' + c });
      msgs.push({ role: 'user', content: '我的问题：' + q + '\n（请直接回答我的问题；若与上面的资料题无关，不要回答资料里的题目，也不要复述资料）' });
    } else {
      msgs.push({ role: 'user', content: q });
    }
    return msgs;
  }

  /* ---------------- 底层：一次流式请求（BYOK 用） ---------------- */
  async function streamOnce(url, headers, body, onDelta, signal) {
    var r = await fetch(url, {
      method: 'POST', headers: headers,
      body: JSON.stringify(body), signal: signal
    });
    if (!r.ok) {
      var t = '';
      try { t = await r.text(); } catch (e) {}
      var err = new Error('HTTP ' + r.status + (t ? '：' + t.slice(0, 120) : ''));
      err.status = r.status;
      throw err;
    }
    var ct = r.headers.get('content-type') || '';
    if (ct.indexOf('text/event-stream') < 0) {
      var j = await r.json();
      var full = (j.choices && j.choices[0] &&
        ((j.choices[0].message || {}).content || j.choices[0].text)) || '';
      if (onDelta) onDelta(full, full);
      return full;
    }
    var reader = r.body.getReader();
    var dec = new TextDecoder();
    var buf = '', acc = '';
    while (true) {
      var step = await reader.read();
      if (step.done) break;
      buf += dec.decode(step.value, { stream: true });
      var lines = buf.split('\n');
      buf = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.indexOf('data:') !== 0) continue;
        var p = line.slice(5).trim();
        if (p === '[DONE]') continue;
        var d;
        try { d = JSON.parse(p); } catch (e) { continue; }
        var ch = d.choices && d.choices[0];
        var piece = ch && (ch.delta ? ch.delta.content : (ch.message && ch.message.content));
        if (piece) { acc += piece; if (onDelta) onDelta(piece, acc); }
      }
    }
    return acc;
  }

  /* ---------------- 免 Key 通道：Cloudflare Pages 代理 ---------------- */
  async function askGateway(q, ctx, cites, onDelta, signal) {
    if (quotaLeft() <= 0) {
      throw new Error('今天的免费问答次数（' + GATEWAY.dailyFree +
        ' 次）用完了。明天自动恢复，或在设置页填自己的 Key。');
    }
    // 节奏限制：防脚本刷，不防真人。间隔不够自动等齐再发，不再报错拦住第二问。
    var gap = sinceLastAsk();
    if (gap < GATEWAY.minGapMs) {
      await new Promise(function (res) { setTimeout(res, GATEWAY.minGapMs - gap); });
    }
    markAskStart();

    var msgs = buildMessages(q, ctx, cites);
    var reqCtrl = new AbortController();
    var timedOut = false;
    var timer = setTimeout(function () { timedOut = true; reqCtrl.abort(); }, GATEWAY.timeoutMs);
    var onOuterAbort = function () { reqCtrl.abort(); };
    if (signal) {
      if (signal.aborted) reqCtrl.abort();
      else signal.addEventListener('abort', onOuterAbort, { once: true });
    }
    try {
      var r = await fetch(GATEWAY.url + '/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: msgs,
          model: pickModel(),
          temperature: 0.3,
          stream: true,
          max_tokens: 1200
        }),
        signal: reqCtrl.signal
      });
      var ct = (r.headers.get('content-type') || '');
      if (r.ok && ct.indexOf('text/event-stream') >= 0 && r.body && r.body.getReader) {
        var reader = r.body.getReader();
        var dec = new TextDecoder();
        var buf = '', acc = '';
        for (;;) {
          var step = await reader.read();
          if (step.done) break;
          buf += dec.decode(step.value, { stream: true });
          var parts = buf.split('\n');
          buf = parts.pop();
          for (var i = 0; i < parts.length; i++) {
            var line = parts[i].trim();
            if (!line || line.indexOf('data:') !== 0) continue;
            var pl = line.slice(5).trim();
            if (pl === '[DONE]') continue;
            var dj = null;
            try { dj = JSON.parse(pl); } catch (e) { continue; }
            var ch = dj.choices && dj.choices[0];
            var piece = ch && (ch.delta ? ch.delta.content : (ch.message && ch.message.content));
            if (piece) { acc += piece; if (onDelta) onDelta(piece, acc); }
          }
        }
        if (!acc.trim()) throw new Error('模型没有返回内容');
        quotaUse();
        return acc;
      }
      var text = await r.text();
      var data = null;
      try { data = JSON.parse(text); } catch (e) {}
      if (!r.ok) {
        var msg = (data && (data.error || (data.errors && data.errors[0] && data.errors[0].message))) ||
          ('HTTP ' + r.status + (text ? '：' + text.slice(0, 120) : ''));
        var err = new Error(msg);
        err.status = r.status;
        throw err;
      }
      var content = (data && (data.content || data.result)) || '';
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error((data && data.error) || '模型没有返回内容');
      }
      content = content.trim();
      if (onDelta) onDelta(content, content);
      quotaUse();
      return content;
    } catch (e) {
      if (timedOut) throw new Error('AI 响应超时，请稍后重试。');
      throw e;
    } finally {
      clearTimeout(timer);
      if (signal && signal.removeEventListener) signal.removeEventListener('abort', onOuterAbort);
    }
  }

  /* ---------------- 自带 Key 通道 ---------------- */
  async function askBYOK(q, ctx, cites, onDelta, signal) {
    var c = readCfg();
    if (!c || !c.key || !c.base) throw new Error('还没填 API Key');
    var base = c.base.replace(/\/+$/, '');
    return streamOnce(base + '/chat/completions',
      { 'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + c.key },
      { model: c.model || 'deepseek-chat',
        messages: buildMessages(q, ctx, cites),
        stream: true, temperature: 0.3, max_tokens: 1200 },
      onDelta, signal);
  }

  /* ---------------- 对外 ---------------- */
  /**
   * 问答。优先用自带 Key（更稳），否则走 Cloudflare 代理。
   */
  async function ask(q, ctx, onDelta, signal, cites) {
    if (byokReady()) {
      try {
        return await askBYOK(q, ctx, cites, onDelta, signal);
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        // 自带 Key 失败（过期/额度）→ 落到 Cloudflare 代理
        return await askGateway(q, ctx, cites, onDelta, signal);
      }
    }
    return askGateway(q, ctx, cites, onDelta, signal);
  }

  global.CloudAI = {
    PROVIDERS: BYOK,
    GATEWAY: GATEWAY,
    // 有任何一条通道就算可用（免 Key 就绪 = 永远可用）
    available: function () { return true; },
    usingBYOK: byokReady,
    quotaLeft: quotaLeft,
    ask: ask,
    model: pickModel,
    setModel: setModel,
    config: readCfg,
    save: writeCfg,
    clear: function () { writeCfg(null); },
    models: function () { return GATEWAY.models.slice(); },
    errText: function (e) {
      var m = (e && e.message) || String(e);
      if (/Failed to fetch|NetworkError|load failed/i.test(m)) {
        return '连不上 AI 服务。检查网络，或稍后再试。';
      }
      if (/HTTP 429|访问量过大|rate/i.test(m)) {
        return '当前请求太多，稍等几秒再问。';
      }
      if (/HTTP 401|令牌无效|invalid/i.test(m)) {
        return 'AI 代理凭据失效了，请联系站点维护者更新代理配置。';
      }
      return m;
    }
  };
})(window);
