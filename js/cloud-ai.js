/* 医学学习站 · 云端问答（用户自带 Key，浏览器直连）
   ==================================================================
   为什么只能这么做 —— 这条链路前后试了五种后端，全部实测不可用：

     1. WorkBuddy 云桥接（ai-bridge.html）        上线后 502
     2. Cloudflare Worker 代理                    Workers 无部署权限（403）
     3. Cloudflare Workers AI 直连                api.cloudflare.com 无 CORS 头
     4. 本机 Ollama（http://127.0.0.1:11434）     https 页面调 http 属混合内容，
                                                  Chromium 159 静默拦截
     5. 本机 localhost / [::1] / PNA 头           同样拦截，已验证
        （见 tools/test_localhost.py：127.0.0.1 超时，localhost 直接 Failed to fetch）

   所以：默认走本地教材检索（kbsearch.js，零依赖）；
   想要 AI 讲解，就用下面这份「自带 Key」通道。

   安全性：Key 只存在使用者自己的 localStorage，不会发到我们的任何服务。
   但浏览器直连意味着 Key 出现在请求头里，公用电脑别填。

   实测有 CORS 头的服务（都要自己申请 Key）：
     SiliconFlow  ACAO: *        （有免费额度，最省事）
     DeepSeek     ACAO 回显 origin
     Moonshot     ACAO 回显 origin
     DashScope    ACAO: *
   ================================================================== */
(function (global) {
  'use strict';

  var KEY_STORE = 'sl:ai:byok';

  /* 预置服务：只放实测有 CORS 的 */
  var PROVIDERS = [
    {
      id: 'siliconflow', name: '硅基流动 SiliconFlow',
      base: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct',
      hint: 'cloud.siliconflow.cn 注册送额度，最省事',
      models: ['Qwen/Qwen2.5-7B-Instruct', 'Qwen/Qwen2.5-14B-Instruct',
               'THUDM/glm-4-9b-chat']
    },
    {
      id: 'deepseek', name: 'DeepSeek',
      base: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
      hint: 'platform.deepseek.com 申请，便宜',
      models: ['deepseek-chat', 'deepseek-reasoner']
    },
    {
      id: 'moonshot', name: 'Moonshot Kimi',
      base: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k',
      hint: 'platform.moonshot.cn',
      models: ['moonshot-v1-8k', 'moonshot-v1-32k']
    },
    {
      id: 'dashscope', name: '阿里云百炼 DashScope',
      base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen-plus',
      hint: 'bailian.console.aliyun.com，有免费额度',
      models: ['qwen-plus', 'qwen-turbo', 'qwen-max']
    },
    {
      id: 'custom', name: '自定义（OpenAI 兼容）',
      base: '', model: '', hint: '填完整 base URL，如 https://xxx/v1', models: []
    }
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

  function ready() {
    var c = readCfg();
    return !!(c && c.key && c.base);
  }

  /** 把「当前题目 / 正在读的教材页 / 检索到的原文」拼成上下文 */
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
    if (cites && cites.length) {
      L.push('【教材检索到的原文】\n' + cites.join('\n'));
    }
    return L.join('\n\n');
  }

  /**
   * 流式问答。返回完整回答字符串。
   */
  async function ask(q, ctx, onDelta, signal, cites) {
    var c = readCfg();
    if (!c || !c.key || !c.base) throw new Error('还没填 API Key');

    var msgs = [{ role: 'system', content: SYSTEM }];
    var ctext = buildContext(ctx, cites);
    if (ctext) msgs.push({ role: 'user', content: '参考资料：\n' + ctext });
    msgs.push({ role: 'user', content: q });

    var base = c.base.replace(/\/+$/, '');
    var r = await fetch(base + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + c.key
      },
      body: JSON.stringify({
        model: c.model || 'deepseek-chat',
        messages: msgs,
        stream: true,
        temperature: 0.3,
        max_tokens: 1200
      }),
      signal: signal
    });

    if (!r.ok) {
      var t = '';
      try { t = await r.text(); } catch (e) {}
      var msg = 'HTTP ' + r.status;
      if (r.status === 401) msg = 'API Key 无效或已过期';
      else if (r.status === 402) msg = '账户余额不足';
      else if (r.status === 403) msg = '这个 Key 没有该模型的权限';
      else if (r.status === 404) msg = '模型名或 base URL 不对（' + (c.model || '') + '）';
      else if (r.status === 429) msg = '调用太频繁或额度用完';
      else if (t) msg += '：' + t.slice(0, 150);
      throw new Error(msg);
    }

    var ct = (r.headers.get('content-type') || '');
    // 有些服务在 stream:true 下仍返回整包 JSON
    if (ct.indexOf('text/event-stream') < 0) {
      var j = await r.json();
      var full = (j.choices && j.choices[0] &&
                  ((j.choices[0].message || {}).content || j.choices[0].text)) || '';
      if (onDelta) onDelta(full, full);
      return full;
    }

    var reader = r.body.getReader();
    var dec = new TextDecoder();
    var buf = '';
    var acc = '';
    while (true) {
      var step = await reader.read();
      if (step.done) break;
      buf += dec.decode(step.value, { stream: true });
      var lines = buf.split('\n');
      buf = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line || line.indexOf('data:') !== 0) continue;
        var payload = line.slice(5).trim();
        if (payload === '[DONE]') continue;
        var d;
        try { d = JSON.parse(payload); } catch (e) { continue; }
        var ch = d.choices && d.choices[0];
        var piece = ch && (ch.delta ? ch.delta.content
                                    : (ch.message && ch.message.content));
        if (piece) { acc += piece; if (onDelta) onDelta(piece, acc); }
      }
    }
    return acc;
  }

  global.CloudAI = {
    PROVIDERS: PROVIDERS,
    available: ready,
    ask: ask,
    config: readCfg,
    save: writeCfg,
    clear: function () { writeCfg(null); },
    errText: function (e) {
      var m = (e && e.message) || String(e);
      if (/Failed to fetch|NetworkError|load failed/i.test(m)) {
        return '连不上这个接口：检查 base URL，或该服务是否限制了跨域（CORS）。';
      }
      return m;
    }
  };
})(window);