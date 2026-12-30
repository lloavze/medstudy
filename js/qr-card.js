/* 医学学习站 · 手机访问卡片（QR 码）
   ------------------------------------------------------------------
   局域网内手机/平板可直接访问本机服务。用 QR 码一键扫码，
   比手输 IP 方便。地址由 /api/laninfo 提供（服务端探测网卡）。

   离线版（file://）下没有该接口，自动隐藏。
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  const SL = window.SL;
  if (!SL) return;

  function injectCSS() {
    if (document.getElementById('qr-css')) return;
    const s = document.createElement('style');
    s.id = 'qr-css';
    s.textContent = `
.qr-card{
  display:flex;align-items:center;gap:18px;flex-wrap:wrap;
  background:var(--surface);border:1px solid var(--line);
  border-radius:var(--radius-lg);padding:16px 18px;margin:0 0 20px;
  box-shadow:var(--shadow-1);
}
.qr-code{
  width:104px;height:104px;flex:none;padding:6px;
  background:#fff;border:1px solid var(--line);border-radius:10px;
  display:grid;place-items:center;
}
.qr-code svg{width:100%;height:100%;display:block}
.qr-info{flex:1;min-width:200px}
.qr-title{font-size:14.5px;font-weight:700;margin-bottom:3px}
.qr-desc{font-size:12.5px;color:var(--ink-3);line-height:1.6;margin-bottom:7px}
.qr-urls{display:flex;gap:8px;flex-wrap:wrap}
.qr-url{
  font-family:var(--mono,monospace);font-size:12px;
  padding:3px 9px;border-radius:6px;background:var(--surface-2);
  border:1px solid var(--line);color:var(--ink-2);
  text-decoration:none;
}
.qr-url:hover{border-color:var(--brand-3);color:var(--brand)}
.qr-hint{font-size:11.5px;color:var(--ink-4);margin-top:7px}
@media (max-width:560px){
  .qr-card{flex-direction:column;align-items:flex-start}
  .qr-code{width:120px;height:120px}
}
`;
    document.head.appendChild(s);
  }

  function buildQR(text, size) {
    if (typeof qrcode === 'undefined') return '';
    try {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      return qr.createSvgTag({ cellSize: size || 4, margin: 0, scalable: true });
    } catch (e) {
      return '';
    }
  }

  /** 二维码库按需加载：只有局域网部署（/api/laninfo 有 IP）时才需要，省 56KB */
  function loadQRCodeLib() {
    if (typeof qrcode !== 'undefined') return Promise.resolve(true);
    return new Promise(function (resolve) {
      const s = document.createElement('script');
      s.src = 'js/vendor/qrcode.js?v=v45';
      s.async = true;
      s.onload = function () { resolve(true); };
      s.onerror = function () { resolve(false); };
      (document.head || document.documentElement).appendChild(s);
    });
  }

  async function render() {
    // 只在首页显示
    const p = location.pathname.split('/').pop() || 'index.html';
    if (p !== 'index.html' && p !== '') return;
    // 离线版（file://）没有接口
    if (location.protocol === 'file:') return;
    // GitHub Pages 等纯静态托管没有 /api/laninfo，省掉一次必然 404 的请求
    if (/\.github\.io$/i.test(location.hostname)) return;

    let info = null;
    try {
      const r = await fetch('api/laninfo', { cache: 'no-store' });
      if (r.ok) info = await r.json();
    } catch (e) { return; }
    if (!info || !info.ips || !info.ips.length) return;

    const main = document.querySelector('.sh-workspace > main') || document.querySelector('main');
    if (!main) return;
    if (document.getElementById('qrCard')) return;

    injectCSS();
    const urls = info.ips.map(function (ip) { return 'http://' + ip + ':' + info.port + '/'; });
    await loadQRCodeLib();
    const qr = buildQR(urls[0], 4);

    const card = document.createElement('div');
    card.id = 'qrCard';
    card.className = 'qr-card';
    card.innerHTML =
      (qr ? '<div class="qr-code">' + qr + '</div>' : '') +
      '<div class="qr-info">' +
        '<div class="qr-title">手机 / 平板也能用</div>' +
        '<div class="qr-desc">连同一个 WiFi，扫码或直接输入下面的地址（浏览器里打开一次后可「添加到主屏幕」离线用）。</div>' +
        '<div class="qr-urls">' +
          urls.map(function (u) {
            return '<a class="qr-url" href="' + u + '" target="_blank" rel="noopener">' + SL.esc(u) + '</a>';
          }).join('') +
        '</div>' +
        '<div class="qr-hint">' +
          (info.firewallHint ? '⚠ ' + SL.esc(info.firewallHint) : '') +
        '</div>' +
      '</div>';
    // 放在第一个 section 之前
    const anchor = main.querySelector('section');
    if (anchor) main.insertBefore(card, anchor);
    else main.insertBefore(card, main.firstChild);
  }

  SL.qrCard = { render: render };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(render, 300); });
  } else setTimeout(render, 300);
})();
