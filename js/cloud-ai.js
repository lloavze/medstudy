/* 云端 AI 问答 —— 通过 WorkBuddy 云服务免密钥调用大模型。
   纯静态站点（CDN 形式），不依赖本地 Ollama。 */
(function (global) {
  'use strict';

  var CONFIG = {
    /* ★ Cloudflare Worker 代理地址（推荐，最稳）
       部署 worker/cloudflare-ai-proxy.js 后，把地址填到这里，形如：
         https://medstudy-ai.你的子域.workers.dev
       填了就走 Worker（Key 在服务端，安全且不受 CORS 限制）；
       留空则回退到 WorkBuddy 桥接。 */
    workerUrl: 'https://medstudy-ai.lloavze.workers.dev',
    // Cloudflare Workers AI 免费模型（实测可用，最快 624ms）
    workerModel: '@cf/mistralai/mistral-small-3.1-24b-instruct',
    endpoint: 'https://medical-studylab.app.workbuddy.host',
    publishableKey: 'wbpk_9Z0JVHAwRR4gCS3rIxC3a5_xwfSWawn5pvZL9iUYw24pFLbYhWCpDgn'
  };

  // 医学生助手设定
  var SYSTEM = [
    '你是医学学习助手，服务对象是临床医学专业本科生。',
    '回答要求：',
    '1. 用中文，先给结论再给解释，条理清晰，控制在 400 字内。',
    '2. 尽量贴合人卫版教材（第10版）的表述和术语。',
    '3. 不确定的内容明确说"教材未明确"，不要编造数值或结论。',
    '4. 若用户提供了教材原文片段，优先依据该片段回答，并指出依据。',
    '5. 不给具体用药剂量等高风险操作性建议，提醒以教材和临床指南为准。'
  ].join('\n');

  var DEFAULT_MODEL = 'deepseek-v4.1-flash';
  var state = { client: null, ready: false, models: [], lastError: '' };

  /* ---- 跨域名桥接 ----
     GitHub Pages 等外部域名不在 WorkBuddy 云服务的 CORS 白名单里，
     直接 fetch 会被浏览器拦。改为把请求转给 WorkBuddy 域名下的 ai-bridge.html，
     由它在白名单内发起真实调用，再用 postMessage 把结果送回来。 */
  var BRIDGE_ORIGIN = 'https://medical-studylab.app.workbuddy.host';
  var BRIDGE_URL = BRIDGE_ORIGIN + '/ai-bridge.html?sharecode=NCP7L2VHIJ';
  var bridgeIframe = null, bridgeReady = false;
  var bridgeQueue = [], bridgePending = {}, bridgeSeq = 0;

  function ensureBridge() {
    if (bridgeIframe) return bridgeIframe;
    bridgeIframe = document.createElement('iframe');
    bridgeIframe.src = BRIDGE_URL;
    bridgeIframe.setAttribute('aria-hidden', 'true');
    bridgeIframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:1px;height:1px;border:0;opacity:0';
    (document.body || document.documentElement).appendChild(bridgeIframe);
    window.addEventListener('message', onBridgeMessage);
    // 兜底：8 秒还没 ready 就报错，不让用户干等
    setTimeout(function () {
      if (!bridgeReady) {
        for (var k in bridgePending) {
          var p = bridgePending[k];
          delete bridgePending[k];
          p.reject(new Error('桥接服务连接超时，请刷新重试'));
        }
      }
    }, 8000);
    return bridgeIframe;
  }

  function onBridgeMessage(ev) {
    if (ev.origin !== BRIDGE_ORIGIN) return;
    var d = ev.data;
    if (!d || d.__wbai !== 1) return;
    if (d.type === 'ready') {
      bridgeReady = true;
      var q = bridgeQueue.slice(); bridgeQueue = [];
      q.forEach(function (fn) { fn(); });
      return;
    }
    var p = bridgePending[d.id];
    if (!p) return;
    if (d.type === 'delta') {
      if (p.onDelta) p.onDelta(d.text || '', d.full || '');
    } else if (d.type === 'done') {
      delete bridgePending[d.id];
      p.resolve(d.full || '');
    } else if (d.type === 'error') {
      delete bridgePending[d.id];
      p.reject(new Error(d.message || '桥接调用失败'));
    }
  }

  /* ---------------- Cloudflare Worker 通道（推荐） ----------------
     优点：Key 存在 Worker 环境变量里，网页源码看不到；
           Worker 自带 CORS，不受 WorkBuddy 白名单限制；
           免费额度每天 10 万次请求。 */
  function workerReady() {
    return !!(CONFIG.workerUrl && /^https?:\/\//.test(CONFIG.workerUrl));
  }

  async function askViaWorker(question, ctx, onDelta, signal) {
    var msgs = [{ role: 'system', content: SYSTEM }];
    if (ctx) msgs.push({ role: 'system', content: '参考资料：\n' + ctx });
    msgs.push({ role: 'user', content: question });

    var url = CONFIG.workerUrl.replace(/\/+$/, '') + '/chat';
    var res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: msgs,
        model: CONFIG.workerModel || 'deepseek-chat',
        temperature: 0.3,
        max_tokens: 1200
      }),
      signal: signal
    });

    var text = await res.text();
    var data = null;
    try { data = JSON.parse(text); } catch (e) {}

    if (!res.ok) {
      var msg = (data && (data.error || (data.error && data.error.message))) || text.slice(0, 200);
      throw new Error('AI 服务返回 ' + res.status + '：' + msg);
    }
    if (!data || !data.content) {
      throw new Error('AI 没有返回内容');
    }
    // 非流式：一次性给完
    if (onDelta) onDelta(data.content);
    return data.content;
  }

  function askViaBridge(question, ctx, onDelta, signal) {
    ensureBridge();
    return new Promise(function (resolve, reject) {
      function send() {
        if (!bridgeIframe || !bridgeIframe.contentWindow) {
          reject(new Error('桥接窗口不可用'));
          return;
        }
        var id = 'q' + (++bridgeSeq);
        bridgePending[id] = { onDelta: onDelta, resolve: resolve, reject: reject };
        if (signal) {
          signal.addEventListener('abort', function () {
            try {
              bridgeIframe.contentWindow.postMessage(
                { __wbai: 1, type: 'abort', id: id }, BRIDGE_ORIGIN);
            } catch (e) {}
            delete bridgePending[id];
            reject(new DOMException('aborted', 'AbortError'));
          }, { once: true });
        }
        try {
          bridgeIframe.contentWindow.postMessage({
            __wbai: 1, type: 'ask', id: id,
            question: String(question || ''), ctx: String(ctx || '')
          }, BRIDGE_ORIGIN);
        } catch (e) {
          delete bridgePending[id];
          reject(e);
        }
      }
      if (bridgeReady) send();
      else bridgeQueue.push(send);
    });
  }

  function init() {
    if (state.client) return true;
    var NS = global.WorkBuddyCloud;
    if (!NS || typeof NS.createWorkBuddyCloud !== 'function') {
      state.lastError = 'SDK 未加载';
      return false;
    }
    try {
      state.client = NS.createWorkBuddyCloud({
        endpoint: CONFIG.endpoint,
        publishableKey: CONFIG.publishableKey
      });
      state.ready = true;
      return true;
    } catch (e) {
      state.lastError = e.message || String(e);
      return false;
    }
  }

  /** 拉取可用模型（失败不阻塞问答，用默认模型） */
  async function loadModels() {
    if (!init()) return [];
    try {
      var list = await state.client.llm.models.list();
      state.models = (list || []).filter(function (m) { return m.disabled !== true; });
      return state.models;
    } catch (e) {
      state.lastError = e && e.error ? e.error.code : String(e);
      return [];
    }
  }

  function pickModel(prefer) {
    if (prefer) {
      var hit = state.models.filter(function (m) { return m.id === prefer; })[0];
      if (hit) return hit.id;
    }
    // 优先用较强的通用模型
    var order = ['deepseek-v4.1-flash', 'deepseek-v4-flash', 'glm-5.3-flash', 'hunyuan-chat'];
    for (var i = 0; i < order.length; i++) {
      var m = state.models.filter(function (x) { return x.id === order[i]; })[0];
      if (m) return m.id;
    }
    return state.models.length ? state.models[0].id : DEFAULT_MODEL;
  }

  function errText(e) {
    var code = e && e.error ? (e.error.code || '') : '';
    var map = {
      capability_disabled: 'AI 能力未开启，请联系站点维护者。',
      login_required: '当前需要登录才能使用 AI。',
      model_not_granted: '该模型未开放，换一个模型试试。',
      quota_rate_limited: '调用太频繁了，稍等几秒再试。',
      request_stream_required: '请求参数有误。',
      gateway_stream_interrupted: '输出中断了，可以重新提问。'
    };
    if (map[code]) return map[code];
    if (code.indexOf('quota_') === 0) return '额度不足或触发限流，稍后再试。';
    if (code.indexOf('gateway_') === 0 || code.indexOf('model_') === 0) return '模型服务暂时不可用，稍后再试。';
    if (code.indexOf('auth_') === 0) return '站点授权异常，请联系维护者。';
    return (e && e.error && e.error.message) || (e && e.message) || '调用失败';
  }

  /**
   * 流式问答。
   * @param {string} question 用户问题
   * @param {string} ctx 教材片段（可选）
   * @param {function} onDelta 每收到一段文本回调
   * @param {AbortSignal} signal 中止
   * @param {string} preferModel 指定模型
   * @returns {Promise<string>} 完整回答
   */
  async function ask(question, ctx, onDelta, signal, preferModel) {
    // ① 优先 Cloudflare Worker（最稳，Key 不暴露）
    if (workerReady()) {
      try {
        return await askViaWorker(question, ctx, onDelta, signal);
      } catch (e) {
        // Worker 失败就往下走旧通道
        console.warn('[CloudAI] Worker 失败，回退桥接：', e.message);
        state.lastError = e.message;
      }
    }

    // 外部域名（如 GitHub Pages）走桥接；本站域名直接调用
    if (location.origin !== BRIDGE_ORIGIN) {
      return askViaBridge(question, ctx, onDelta, signal);
    }
    if (!init()) throw new Error('云端 SDK 未加载');
    var messages = [{ role: 'system', content: SYSTEM }];
    if (ctx) {
      messages.push({
        role: 'user',
        content: '参考资料（教材原文片段）：\n' + String(ctx).slice(0, 3000)
      });
    }
    messages.push({ role: 'user', content: question });

    var model = pickModel(preferModel);
    var acc = '';
    var stream = state.client.llm.chat.completions.create({
      model: model,
      messages: messages,
      stream: true,
      temperature: 0.3,
      signal: signal
    });
    for await (var chunk of stream) {
      var c = chunk && chunk.choices && chunk.choices[0];
      var t = c && c.delta ? c.delta.content : '';
      if (t) {
        acc += t;
        if (onDelta) onDelta(t, acc);
      }
    }
    return acc;
  }

  global.CloudAI = {
    available: function () { return init(); },
    loadModels: loadModels,
    models: function () { return state.models; },
    ask: ask,
    workerReady: workerReady,
    CONFIG: CONFIG,
    errText: errText,
    lastError: function () { return state.lastError; }
  };
})(window);
