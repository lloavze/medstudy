/* 医学学习站 · 云端问答（用户自带 Key）
   ==================================================================
   为什么改成"自带 Key"
   --------------------
   这条链路前后试过三种后端，都不可用：
     1. WorkBuddy 云服务桥接（ai-bridge.html）—— 线上 502
     2. Cloudflare Worker 代理 —— Workers AI 的 key 没有部署权限（403），
        而且 api.cloudflare.com 不返回 CORS 头，浏览器直连会被拦
     3. 本机 Ollama —— 允许 CORS，但 GitHub Pages 是 https，
        调 http://127.0.0.1 属于混合内容，Chromium 静默拦截（实测超时）

   所以现在：默认走**本地教材检索**（不需要任何后端，见 kbsearch.js）；
   想要 AI 问答时，由使用者自己填一个 OpenAI 兼容的 Key，存在本机
   localStorage，直接浏览器直连。实测 DeepSeek / SiliconFlow / Moonshot
   都返回了正确的 CORS 头。

   安全提示（也写在设置页上）：Key 存在你自己浏览器里，只有你的浏览器会读；
   但浏览器直连意味着 Key 会出现在网络请求里，公用电脑上别填。
   ================================================================== */
(function (global) {
  'use strict';

  var KEY_STORE = 'sl:ai:byok';     // { base, key, model }

  /* 预置的几家，实测都返回 CORS 头 */
  var PROVIDERS = [
    { id: 'deepseek', name: 'DeepSeek', base: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat', hint: 'platform.deepseek.com 申请' },
    { id: 'siliconflow', name: '硅基流动', base: 'https://api.siliconflow.cn/v1',
      model: 'Qwen/Qwen2.5-7B-Instruct', hint: 'cloud.siliconflow.cn 有免费额度' },
    { id: 'moonshot', name: 'Moonshot', base: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k', hint: 'platform.moonshot.cn' },
    { id: 'custom', name: '自定义（OpenAI 兼容）', base: '', model: '', hint: '填完整 base URL，如 https://xxx/v1' }
  ];

  var SYSTEM = [
    '你是医学学习助手，服务对象是临床医学专业本科生。',
    '回答规则：',
    '1. 用中文；先给结论，再给解释；控制在 300 字以内。',
    '2. 尽量贴合人卫版教材（第 9/10 版）的表述和术语。',
    '3. 不确定的内容明确说「教材未明确」，不要编造数值或结论。',
    '4. 如果给了教材原文片段，优先依据片段回答，并指出依据是哪本书哪一页。',
    '5. 不给具体用药剂量这类高风险操作性建议，提醒以教材和临床指南为准。'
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

  /** 拼上下文：学生当前在看的那道题 / 正在读的那页教材 */
  function buildContext(ctx) {
    if (!ctx) return '';
    var L = [];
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
        (ctx.page || '?') + ' 页\n' + String(ctx.bookText).slice(0, 1800));
    }
    return L.join('\n');
  }

  /**
   * 流式问答。
   * @param {string} q 问题
   * @param {string} ctx 上下文（题目 / 教材页）
   * @param {function} onDelta (增量, 累计)
   * @param {AbortSignal} signal
   * @returns {Promise<string>}
   */
  async function ask(q, ctx, onDelta, signal) {
    var c = readCfg();
    if (!c || !c.key || !c.base) throw new Error('还没填 API Key');

    var msgs = [{ role: 'system', content: SYSTEM }];
    var ctext = buildContext(ctx);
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
        temperature: 0.3
      }),
      signal: signal
    });

    if (!r.ok) {
      var t = '';
      try { t = await r.text(); } catch (e) {}
      var msg = 'HTTP ' + r.status;
      if (r.status === 401) msg = 'API Key 无效或已过期';
      else if (r.status === 403) msg = '这个 Key 没有该模型的权限';
      else if (r.status === 429) msg = '调用太频繁或额度用完了';
      else if (t) msg += '：' + t.slice(0, 160);
      throw new Error(msg);
    }

    // 有些服务（硅基流动）在 stream:true 下也返回非 SSE，兜一下
    var ct = (r.headers.get('content-type') || '');
    if (ct.indexOf('text/event-stream') < 0) {
      var j = await r.json();
      var full = (j.choices && j.choices[0] && j.choices[0].message &&
                  j.choices[0].message.content) || '';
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
        var piece = ch && (ch.delta ? ch.delta.content : (ch.message && ch.message.content));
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
        return '连不上这个接口。检查 base URL 是否正确，或这家服务是否限制了跨域。';
      }
      return m;
    }
  };
})(window);