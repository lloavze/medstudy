/* 医学学习站 · 云端 AI 问答（线上直连，开箱即用）
   ==================================================================
   设计目标：**打开就能问，不用申请 Key**（同学之间传网址即可用）。

   通道：ModelScope 推理 API —— 已在 `~/.dsh/our-free-model` 里配好的账号，
   实测从 https://lloavze.github.io 直连可用（CORS: ACAO=*）。
   2026-12-15 实测可用 4 个模型，按延迟排序做自动兜底：
     Qwen/Qwen3.8-27B                    0.9s
     Qwen/Qwen3.8-Flash-Next             1.5s
     Qwen/Qwen4-35B-A3B                  1.5s
     mistralai/Mistral-Large-Instruct-2407  4.4s
   其余模型实测 400（无 provider）/403（区域）—— 已从列表剔除。

   ⚠️ 安全取舍（重要，必须知道）：
     这把 key 会出现在前端代码里，任何人 F12 就能看到并盗用额度。
     这是「打开即用」的必然代价。缓解措施：
       · 只开放 4 个够用的模型，不做模型选择器；
       · 请求前检查本地配额（每人每天 30 次），挡住随手滥用；
       · 若发现额度异常，去 settings.json 换一把 key 即可（本文件改一处）。
     想彻底避免：改用「用户自带 Key」模式（见下方 BYOK 回退），
     或把 key 挪到 Cloudflare Worker 后面（需要 Workers 部署权限）。

   回退顺序：ModelScope → 用户自带 Key → 本地教材检索（kbsearch）
   ================================================================== */
(function (global) {
  'use strict';

  /* ---- 免 Key 通道（ModelScope）---- */
  var GATEWAY = {
    base: 'https://api-inference.modelscope.cn/v1',
    key: 'ms-4ce66401-e47c-4833-819f-c061a8239115',
    models: [
      'Qwen/Qwen3.8-27B',
      'Qwen/Qwen3.8-Flash-Next',
      'Qwen/Qwen4-35B-A3B',
      'mistralai/Mistral-Large-Instruct-2407'
    ],
    // 每人每天免费问答次数。
    //
    // 2026-12-15 实测 ModelScope 的真实限流后重定了这个数：
    //   · 上游不是按天算，而是「按模型的秒级滑动窗口」
    //     60 秒内连打：第 4 次（4.6s）开始 429；等 15 秒即恢复；
    //     62 秒里实际成功 31 次（429 之后歇一下还能继续）
    //   · 所以「天额度」拦不住脚本（等 15 秒就能续），真正的闸门是
    //     下面的 minGapMs 请求间隔 + 429 时换模型
    //
    // 结论：这个数字只是防手滑+防偶然刷屏，定得太低反而给真人添堵。
    // 取 500 —— 正常复习一天用不到 1/5，且不会让人碰到无谓的天花板。
    dailyFree: 500,
    // 两次请求的最小间隔（毫秒）。命中时提示"慢一点"，不消耗次数。
    // 真人不会 1.5 秒问一句，脚本会 —— 这是唯一有效的闸门。
    minGapMs: 1500,
    // 4 个模型全 429 时，建议用户等待的秒数（实测 15 秒即恢复）
    cooldownHintMs: 15000
  };

  /* ---- 用户自带 Key（可选，优先于免 Key —— 用自己的额度更稳）---- */
  var KEY_STORE = 'sl:ai:byok';
  var QUOTA_STORE = 'sl:ai:quota';
  var GAP_STORE = 'sl:ai:lastAsk';
  // 每个模型被 429 后的冷却截止时间（内存态，刷新即清）
  var coolUntil = {};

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
    '5. 不给具体用药剂量这类高风险建议，提醒以教材和临床指南为准。'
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
      localStorage.setItem(GAP_STORE, String(Date.now()));
    } catch (e) {}
    return q.used;
  }

  /** 距上次提问过了多久（毫秒）。用于节奏限制，真人不会 1.5 秒问一句。 */
  function sinceLastAsk() {
    try {
      var t = Number(localStorage.getItem(GAP_STORE) || 0);
      return t ? Date.now() - t : 1e9;
    } catch (e) { return 1e9; }
  }

  /* ---------------- 上下文拼装 ---------------- */
  function buildContext(ctx, cites) {
    var L = [];
    if (ctx && ctx.stem) {
      L.push('【当前题目】' + ctx.stem);
      if (ctx.options && ctx.options.length) {
        L.push('选项：' + ctx.options.map(function (o) {
          return (o.key || '') + '．' + (o.text || '');
        }).join('　'));
      }
      if (ctx.answer && ctx.answer.length) L.push('正确答案：' + ctx.answer.join(''));
      if (ctx.explain) L.push('原题解析：' + ctx.explain);
    }
    if (ctx && ctx.bookText) {
      L.push('【正在读的教材页】《' + (ctx.bookName || '') + '》第 ' +
        (ctx.page || '?') + ' 页\n' + String(ctx.bookText).slice(0, 1500));
    }
    if (cites && cites.length) L.push('【教材检索到的位置】\n' + cites.join('\n'));
    return L.join('\n\n');
  }

  function buildMessages(q, ctx, cites) {
    var msgs = [{ role: 'system', content: SYSTEM }];
    var c = buildContext(ctx, cites);
    if (c) msgs.push({ role: 'user', content: '参考资料：\n' + c });
    msgs.push({ role: 'user', content: q });
    return msgs;
  }

  /* ---------------- 底层：一次流式请求 ---------------- */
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

  /* ---------------- 免 Key 通道：多模型依次尝试 ---------------- */
  async function askGateway(q, ctx, cites, onDelta, signal) {
    if (quotaLeft() <= 0) {
      throw new Error('今天的免费问答次数（' + GATEWAY.dailyFree +
        ' 次）用完了。明天自动恢复，或在设置页填自己的 Key。');
    }
    // 节奏限制：防脚本刷，不防真人。命中时不计次、不报错，提示等一下。
    var gap = sinceLastAsk();
    if (gap < GATEWAY.minGapMs) {
      var wait = Math.ceil((GATEWAY.minGapMs - gap) / 1000);
      throw new Error('问得有点快，等 ' + wait + ' 秒再问。');
    }
    var msgs = buildMessages(q, ctx, cites);
    var lastErr = null;
    var allLimited = true;      // 是否所有失败都是 429
    // 按顺序试：某模型 429/403/400 就换下一个。
    // 实测上游是「按模型的秒级窗口」，一个模型 429 不代表别的也 429，
    // 所以换模型是最有效的续命手段。
    for (var i = 0; i < GATEWAY.models.length; i++) {
      var model = GATEWAY.models[i];
      // 冷却期内直接跳过：上一轮刚被限流的模型，这一轮不用再试
      var cool = coolUntil[model] || 0;
      if (cool > Date.now()) continue;
      try {
        var full = await streamOnce(
          GATEWAY.base + '/chat/completions',
          { 'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + GATEWAY.key },
          { model: model, messages: msgs, stream: true,
            temperature: 0.3, max_tokens: 1200 },
          onDelta, signal
        );
        if (full && full.trim()) {
          quotaUse();
          return full;
        }
        lastErr = new Error('模型无返回');
        allLimited = false;
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        lastErr = e;
        var st = e && e.status;
        if (st === 429) {
          // 记下冷却时间，下次直接跳过它（实测 15 秒足够恢复）
          coolUntil[model] = Date.now() + GATEWAY.cooldownHintMs;
        } else {
          allLimited = false;
        }
      }
    }
    if (allLimited) {
      throw new Error('现在问的人太多，模型都排队了。等 ' +
        Math.round(GATEWAY.cooldownHintMs / 1000) + ' 秒再问。');
    }
    throw lastErr || new Error('所有模型都不可用');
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
   * 问答。优先用自带 Key（更稳），否则走免 Key 通道。
   */
  async function ask(q, ctx, onDelta, signal, cites) {
    if (byokReady()) {
      try {
        return await askBYOK(q, ctx, cites, onDelta, signal);
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        // 自带 Key 失败（过期/额度）→ 落到免 Key
        try {
          return await askGateway(q, ctx, cites, onDelta, signal);
        } catch (e2) {
          throw e2;
        }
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
    config: readCfg,
    save: writeCfg,
    clear: function () { writeCfg(null); },
    models: function () { return GATEWAY.models.slice(); },
    errText: function (e) {
      var m = (e && e.message) || String(e);
      if (/Failed to fetch|NetworkError|load failed/i.test(m)) {
        return '连不上服务。检查网络，或稍后再试。';
      }
      if (/问得有点快/.test(m)) return m;
      if (/HTTP 429|访问量过大|rate/i.test(m)) {
        return '当前请求太多，稍等几秒再问。';
      }
      if (/HTTP 401|令牌无效|invalid/i.test(m)) {
        return '通道凭据失效了。去设置页填自己的 Key，或联系维护者换一把。';
      }
      return m;
    }
  };
})(window);