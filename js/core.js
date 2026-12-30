/* 医学学习站 · 核心库
   数据加载 / 学习记录 / 题目渲染 / 刷题引擎 / 导航 / 灯箱 / Toast
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  const SL = (window.SL = window.SL || {});
  const DATA = 'assets/data/';

  /* ---------------- 工具 ---------------- */
  SL.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  SL.qs = function (k, d) {
    const v = new URLSearchParams(location.search).get(k);
    return v == null || v === '' ? (d === undefined ? '' : d) : v;
  };

  SL.fmt = function (n) {
    n = Number(n) || 0;
    return n >= 10000 ? (n / 10000).toFixed(1).replace(/\.0$/, '') + '万' : String(n);
  };

  SL.cache = new Map();
  SL.loadJSON = async function (url) {
    if (SL.cache.has(url)) return SL.cache.get(url);
    // 离线版：数据内联在 window.__INLINE_DATA__ 里（file:// 下 fetch 会被浏览器拦）
    const il = window.__INLINE_DATA__;
    if (il && il[url]) {
      SL.cache.set(url, Promise.resolve(il[url]));
      return il[url];
    }
    const p = fetch(url).then(function (r) {
      if (!r.ok) throw new Error('加载失败 ' + url + ' (' + r.status + ')');
      return r.json();
    });
    SL.cache.set(url, p);
    p.catch(function () { SL.cache.delete(url); });
    return p;
  };

  SL.toast = function (msg, ms) {
    let host = document.querySelector('.toast-host');
    if (!host) {
      host = document.createElement('div');
      host.className = 'toast-host';
      document.body.appendChild(host);
    }
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(function () { el.remove(); }, ms || 1800);
  };

  /* ---------------- 学习记录（localStorage） ----------------
     sl:ans 的存储格式 v2：{ bankKey: { qid: [ {picked,ok,t}, ... ] } }
     —— 每题保留全部作答历史，才能做「学习记录」页和错误次数统计。
     v1 格式是 { bankKey: { qid: {picked,ok,t} } }（只存最后一次），
     读取时自动兼容（见 ansOf / historyOf）。 */
  const K = {
    ans: 'sl:ans',        // v2: { bankKey: { qid: [record, ...] } }
    mark: 'sl:mark',      // { bankKey: [qid] }  收藏
    known: 'sl:known',    // { bankKey: [qid] }  已熟悉
    last: 'sl:last',      // 最近学习位置
    read: 'sl:read',      // { slug: page }
    note: 'sl:note',      // { slug: { page: text } }
    pref: 'sl:pref',
    settings: 'sl:settings',
    examLog: 'sl:examLog',
    streak: 'sl:streak'
  };

  function read(key, dflt) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : (dflt === undefined ? {} : dflt);
    } catch (e) { return dflt; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }

  /** 把 v1 的 {picked,ok,t} 或 v2 的 [record,...] 统一成 [record,...] */
  function toList(rec) {
    if (!rec) return [];
    if (Array.isArray(rec)) return rec.filter(function (r) { return r && typeof r === 'object'; });
    return [rec];
  }
  /** 取"展示用"的最后一条记录（兼容旧代码的 a[qid].picked / a[qid].ok）
   *  规则：从后往前找第一条「带 picked 或带布尔 ok」的记录 —— 那就是用户看到的那个状态
   *  （含「看答案」的 picked:['-']）。多选的 _sel 中间态没有 picked/ok，不会被当成作答。 */
  function latest(rec) {
    const list = toList(rec);
    let shown = null, sel = null;
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (!r) continue;
      if (!shown && ((Array.isArray(r.picked) && r.picked.length) ||
                     r.ok === true || r.ok === false)) shown = r;
      if (!sel && Array.isArray(r._sel)) sel = r._sel;
      if (shown && sel) break;
    }
    const out = shown ? Object.assign({}, shown) : {};
    if (sel && !(out.picked && out.picked.length)) out._sel = sel;
    return out;
  }

  /** 最后一次「真正判分」的记录（true/false）；没有返回 null。
   *  统计口径一律用它，不能直接取数组最后一条（多选勾选、看答案都会混进来）。 */
  function lastGraded(rec) {
    const list = toList(rec);
    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (r && (r.ok === true || r.ok === false)) return r;
    }
    return null;
  }

  /**
   * 旧 id → 新 id 映射（题库重建后，用户 localStorage 里的记录要迁移）。
   * 映射表由 scripts/build_shards.py 生成：assets/data/q/_idmap-<slug>.json
   */
  SL._idmap = null;

  SL.loadIdMap = async function () {
    if (SL._idmap) return SL._idmap;
    const map = {};
    // ① 历史版本的题号映射（按题干文本匹配，覆盖 PATH26/PPT26/XH 等老格式）
    try {
      const legacy = await SL.loadJSON(DATA + 'q/idmap-legacy.json');
      if (legacy && typeof legacy === 'object') {
        for (const k in legacy) map[k] = legacy[k];
      }
    } catch (e) { /* 没有就算了 */ }
    // ② 上一版题号映射（每科目一份）
    try {
      const manifest = await SL.loadShardManifest();
      const slugs = manifest ? Object.keys(manifest) : [];
      const results = await Promise.all(slugs.map(function (s) {
        return SL.loadJSON(DATA + 'q/idmap-' + s + '.json').catch(function () { return null; });
      }));
      results.forEach(function (m) {
        if (m && typeof m === 'object') {
          for (const k in m) { if (!map[k]) map[k] = m[k]; }
        }
      });
    } catch (e) { /* ignore */ }
    SL._idmap = map;
    return map;
  };

  /**
   * 新 id → 所属科目 slug。
   * 迁移时不仅要换 id，还要把记录挪到正确的科目下（老版本的科目归属可能变了）。
   */
  SL._idToBank = null;
  SL.loadIdToBank = async function () {
    if (SL._idToBank) return SL._idToBank;
    const out = {};
    try {
      const manifest = await SL.loadShardManifest();
      const slugs = manifest ? Object.keys(manifest) : [];
      // 只读各科目的章节清单 + 分片（分片里才有 id）
      const all = await Promise.all(slugs.map(function (s) {
        return SL.subjectQuestions(s).then(function (qs) { return { s: s, qs: qs }; })
          .catch(function () { return null; });
      }));
      all.forEach(function (r) {
        if (!r) return;
        r.qs.forEach(function (q) { out[q.id] = r.s; });
      });
    } catch (e) { /* ignore */ }
    SL._idToBank = out;
    return out;
  };

  /**
   * 迁移 localStorage 里的旧 id（只做一次，结果写回）。
   * 返回 { migrated, total } —— migrated 是被改写的条数。
   */
  /**
   * 数据保全：把现有记录完整备份到 sl:backup-v1（只备份，绝不修改原数据）。
   * 迁移逻辑有风险（题干相同的图片题会被误合并），所以改为手动迁移。
   */
  SL.backupData = function () {
    try {
      const snap = {
        at: Date.now(),
        ans: read(K.ans),
        mark: read(K.mark),
        known: read(K.known)
      };
      write('sl:backup-v1', snap);
      const n = Object.keys(snap.ans || {}).reduce(function (a, b) {
        return a + Object.keys(snap.ans[b] || {}).length;
      }, 0);
      console.info('[SL] 已备份 ' + n + ' 条作答记录到 sl:backup-v1');
      return { ok: true, answers: n };
    } catch (e) {
      console.error('[SL] 备份失败', e);
      return { ok: false };
    }
  };

  /** 从备份恢复（用户点「恢复备份」时调用） */
  SL.restoreBackup = function () {
    try {
      const snap = read('sl:backup-v1', null);
      if (!snap) return false;
      if (snap.ans) write(K.ans, snap.ans);
      if (snap.mark) write(K.mark, snap.mark);
      if (snap.known) write(K.known, snap.known);
      return true;
    } catch (e) { return false; }
  };

  /**
   * 迁移：**只做 id 精确映射，绝不合并记录**。
   * 每条原始记录都保留，映射不到的也原样留着（由用户决定怎么处理）。
   */
  SL.migrateIds = async function () {
    // 先备份
    SL.backupData();
    return { migrated: 0, total: 0, note: '已停用自动合并，改为备份+手动迁移' };
  };

  SL.ready = async function () {
    if (SL._ready) return SL._ready;
    SL._ready = (async function () {
      try { await SL.migrateIds(); } catch (e) { /* ignore */ }
      try { await SL.autoRehome(); } catch (e) { /* ignore */ }
      return true;
    })();
    return SL._ready;
  };

  /**
   * 自动归科：修正 v20 把记录 bank 硬编码成 'patho' 留下的历史数据。
   *
   * 只在首次执行（localStorage 里没有 sl:v3:rehome 标记）时跑；
   * 需要「题号 → 科目」索引，所以要拉一遍各科目分片（有缓存，之后再跑就快了）。
   * 拿不到索引（离线/分片缺失）就静默跳过，绝不动用户数据。
   */
  SL._rehomeBusy = null;
  SL.autoRehome = function () {
    if (SL._rehomeBusy) return SL._rehomeBusy;
    SL._rehomeBusy = (async function () {
      const S3 = window.SL && SL.store3;
      if (!S3 || !S3.rehomeBanks) return { skipped: true };
      // 已经修过就不再重复拉题库
      let flag = null;
      try { flag = JSON.parse(localStorage.getItem('sl:v3:rehome') || 'null'); } catch (e) { flag = null; }
      if (flag && flag.at) return { skipped: true };
      // 没有历史记录就没必要跑
      let hasData = false;
      try {
        hasData = !!(localStorage.getItem('sl:ans') || localStorage.getItem('sl:mark')
                     || localStorage.getItem('sl:known') || localStorage.getItem(S3.K.rec));
      } catch (e) { hasData = false; }
      if (!hasData) return { skipped: true };

      let idToBank = null;
      try { idToBank = await SL.loadIdToBank(); } catch (e) { idToBank = null; }
      if (!idToBank || !Object.keys(idToBank).length) return { skipped: true };
      return S3.rehomeBanks(idToBank);
    })();
    return SL._rehomeBusy;
  };

  /**
   * 按需加载脚本（只加载一次）。
   * 用于 mock.js / paper.js / ai-window.js 这类只在特定页面/操作才用到的模块，
   * 避免每个页面都下载。
   */
  SL._loaded = {};
  SL.loadScript = function (src) {
    if (SL._loaded[src]) return SL._loaded[src];
    SL._loaded[src] = new Promise(function (resolve, reject) {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () { resolve(true); };
      s.onerror = function () { reject(new Error('加载失败: ' + src)); };
      (document.head || document.documentElement).appendChild(s);
    });
    return SL._loaded[src];
  };

  /** 空闲时预加载（不阻塞首屏） */
  SL.prefetchScript = function (src) {
    const idle = window.requestIdleCallback || function (fn) { setTimeout(fn, 2500); };
    idle(function () { SL.loadScript(src).catch(function () {}); });
  };

  SL.store = {
    K: K,
    get(key, dflt) { return read(key, dflt); },
    set(key, val) { write(key, val); },

    /** 某题库（科目 slug）的作答表（兼容视图：每题只给最后一次） */
    ansOf(bank) {
      const all = read(K.ans);
      const src = all[bank] || {};
      const out = {};
      for (const id in src) out[id] = latest(src[id]);
      return out;
    },

    /** 某题库的完整作答历史（每题一个数组） */
    historyOf(bank) {
      const all = read(K.ans);
      const src = all[bank] || {};
      const out = {};
      for (const id in src) out[id] = toList(src[id]);
      return out;
    },

    /** 全站作答历史（原始 v2 结构） */
    allHistory() {
      const all = read(K.ans);
      const out = {};
      for (const b in all) {
        out[b] = {};
        for (const id in all[b]) out[b][id] = toList(all[b][id]);
      }
      return out;
    },

    /** 追加一次作答记录（同时写入 v3 记录表，保证统计口径统一） */
    saveAns(bank, qid, rec) {
      const all = read(K.ans);
      if (!all[bank]) all[bank] = {};
      const list = toList(all[bank][qid]);
      // 判分落库时把同题的「勾选中间态」清掉，不然历史里会一直留着 _sel 垃圾条目
      if (rec && (rec.ok === true || rec.ok === false)) {
        for (let i = list.length - 1; i >= 0; i--) {
          if (list[i] && Array.isArray(list[i]._sel)) list.splice(i, 1);
        }
      }
      list.push(rec);
      all[bank][qid] = list;
      write(K.ans, all);

      // 同步到 v3 记录表（错题/收藏/复习的唯一数据源）
      // 注意：要把完整题目传进去，才能生成 brief 快照（复习页靠它免拉题库）
      try {
        if (window.SL && SL.store3) {
          let q = null;
          // ① 从当前 Quiz 实例的题目池里找
          if (SL._quizRef && SL._quizRef.all) {
            q = SL._quizRef.all.find(function (x) { return x.id === qid; }) || null;
          }
          // ② 从全局题目索引里找
          if (!q && SL._qmap && SL._qmap[bank] && SL._qmap[bank].byId) {
            q = SL._qmap[bank].byId[qid] || null;
          }
          // ③ 兜底：只用 id（brief 之后再补）
          if (!q) q = { id: qid };
          SL.store3.recordAnswer(q, rec.ok === true ? true : (rec.ok === false ? false : null),
                                 bank, rec.t);
        }
      } catch (e) { /* ignore */ }

      touchStreak();
      return rec;
    },

    /**
     * 多选勾选中间态：只写 sl:ans 的 _sel，不进 v3、不算作答、不触发错题判定。
     * 以前 pick() 直接调 saveAns 存 _sel，等于每勾一次就记一次答错。
     */
    saveSel(bank, qid, sel) {
      const all = read(K.ans);
      if (!all[bank]) all[bank] = {};
      const list = toList(all[bank][qid]).filter(function (r) {
        return r && (r.ok === true || r.ok === false);   // 丢掉旧版残留的 _sel 条目
      });
      if (sel && sel.length) list.push({ _sel: sel });
      if (list.length) all[bank][qid] = list; else delete all[bank][qid];
      write(K.ans, all);
      return sel;
    },

    /** 某题错误次数（历史里 ok===false 的条数） */
    wrongTimes(bank, qid) {
      const h = SL.store.historyOf(bank)[qid] || [];
      return h.filter(function (r) { return r.ok === false; }).length;
    },

    /** 科目进度：{done, right, wrong, total}
     *  口径（与 store3.stat 完全一致）：
     *    done  = 有作答痕迹的题数（判过分，或填空/简答点过「看答案」）
     *    right = 最近一次判分答对
     *    wrong = 最近一次判分答错
     *  多选题的勾选中间态（只有 _sel、没有 ok）不算作答。 */
    stats(bank, total) {
      const h = SL.store.historyOf(bank);
      let done = 0, right = 0, wrong = 0;
      for (const id in h) {
        const list = h[id] || [];
        let touched = false, last = null;
        for (let i = list.length - 1; i >= 0; i--) {
          const r = list[i];
          if (!r) continue;
          if (!touched && ((Array.isArray(r.picked) && r.picked.length) ||
                           r.ok === true || r.ok === false)) touched = true;
          if (!last && (r.ok === true || r.ok === false)) last = r;
          if (touched && last) break;
        }
        if (!touched) continue;
        done++;
        if (last && last.ok === true) right++;
        else if (last && last.ok === false) wrong++;
      }
      // 「错题」统一走 store3 的口径（错过且没掌握），
      // 否则题库页的错题 chip 会和侧栏/错题本对不上。
      const S3 = window.SL && SL.store3;
      if (S3) {
        const b = S3.stat().byBank[bank];
        wrong = b ? b.wrong : 0;
      }
      return { done: done, right: right, wrong: wrong, total: total || done };
    },

    /** 全站进度（与 store3.stat 同口径） */
    global() {
      const S3 = window.SL && SL.store3;
      if (S3) {
        const st = S3.stat();
        return { done: st.done, right: st.right, wrong: st.answered - st.right,
                 acc: st.lastAccuracy };
      }
      const all = read(K.ans);
      let done = 0, right = 0;
      for (const b in all) {
        for (const id in all[b]) {
          const list = toList(all[b][id]);
          let touched = false, last = null;
          for (let i = list.length - 1; i >= 0; i--) {
            const r = list[i];
            if (!r) continue;
            if (!touched && ((Array.isArray(r.picked) && r.picked.length) ||
                             r.ok === true || r.ok === false)) touched = true;
            if (!last && (r.ok === true || r.ok === false)) last = r;
            if (touched && last) break;
          }
          if (!touched) continue;
          done++;
          if (last && last.ok === true) right++;
        }
      }
      return { done: done, right: right, wrong: done - right,
               acc: done ? Math.round(right * 100 / done) : 0 };
    },

    toggle(key, bank, qid) {
      const all = read(key);
      if (!all[bank]) all[bank] = [];
      const i = all[bank].indexOf(qid);
      const on = i < 0;
      if (on) all[bank].push(qid); else all[bank].splice(i, 1);
      write(key, all);

      // 同步到 v3 记录表
      try {
        if (window.SL && SL.store3) {
          if (key === K.mark) {
            const q = { id: qid };
            const r = SL.store3.ensure(qid, bank);
            if (!!r.mk !== on) SL.store3.toggleMark(q, bank);
          } else if (key === K.known) {
            SL.store3.setMastered(qid, on);
          }
        }
      } catch (e) { /* ignore */ }

      return on;
    },
    has(key, bank, qid) {
      const all = read(key);
      return !!(all[bank] && all[bank].indexOf(qid) >= 0);
    },
    listOf(key, bank) {
      const all = read(key);
      return all[bank] || [];
    },
    /** 收藏/熟悉的题目 id 集合（跨科目） */
    allOf(key) {
      const all = read(key);
      const out = [];
      for (const b in all) for (const id of all[b]) out.push({ bank: b, id: id });
      return out;
    },
    last(v) { if (v === undefined) return read(K.last, null); write(K.last, v); },
    reset() {
      // 清全部学习记录（含 v3 记录表），但**保留备份**
      const keys = [K.ans, K.mark, K.known, K.last, K.read, K.note, K.examLog, K.streak,
                    'sl:v3:rec', 'sl:v3:meta', 'sl:v3:alias', 'sl:ev', 'sl:imported',
                    'sl:notes', 'sl:report', K.settings, K.pref, 'sl:theme'];
      keys.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
      // 必须让 store3 丢掉内存缓存，否则下一次 save() 会把旧记录整份写回去
      try { if (window.SL && SL.store3) SL.store3.reload(); } catch (e) {}
      try { window.dispatchEvent(new CustomEvent('sl:store-change')); } catch (e) {}
    }
  };

  /* ---------------- 设置（偏好） ---------------- */
  const DEFAULT_SETTINGS = {
    order: 'shuffled',      // 练习顺序：ordered | shuffled
    compact: false,         // 紧凑模式
    autoRemoveWrong: true,  // 答对后自动移出错题本
    keepMasteredInMock: true,
    showKeyboardHint: true,
    fontScale: 1
  };
  SL.settings = function (patch) {
    const cur = Object.assign({}, DEFAULT_SETTINGS, read(K.settings, {}));
    if (patch === undefined) return cur;
    const next = Object.assign({}, cur, patch);
    write(K.settings, next);
    applySettings(next);
    return next;
  };
  function applySettings(s) {
    const root = document.documentElement;
    if (s.fontScale && s.fontScale !== 1) {
      root.style.setProperty('--font-scale', String(s.fontScale));
      root.dataset.fontScale = String(s.fontScale);
    } else {
      root.style.removeProperty('--font-scale');
      delete root.dataset.fontScale;
    }
    if (s.compact) root.dataset.compact = '1';
    else delete root.dataset.compact;
    // 主题由 v31.js 通过 sl:theme 统一管理（浅/深 + 资料页强制浅色）。
    // 这里只在显式写入 settings.theme 时覆盖，绝不清掉 v31 已经设好的 data-theme
    //（否则设置页改任何一项都会把深色主题冲回浅色）。
    if (s.theme) root.dataset.theme = s.theme;
  }
  SL.applySettings = applySettings;
  SL.DEFAULT_SETTINGS = DEFAULT_SETTINGS;

  // 每个页面进来先套一次（以前只有打开设置页才会 applySettings，
  // 所以刷新后字号/紧凑模式就丢了）
  try { applySettings(SL.settings()); } catch (e) { /* ignore */ }

  /* ---------------- 连续学习天数 ---------------- */
  /* 日期必须用本地时区。原来用 toISOString()（UTC），北京时间 0:00–8:00
     的作答会被记到"昨天"，连续天数、每日统计、热力图全都错一天。 */
  function ymd(d) {
    d = d || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + dd;
  }
  SL.ymd = ymd;
  function today() { return ymd(new Date()); }
  /** n 天前的本地日期字符串 */
  function daysAgo(n) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return ymd(d);
  }
  SL.daysAgo = daysAgo;
  function touchStreak() {
    const s = read(K.streak, { days: [], last: '', count: 0 });
    const t = today();
    if (s.last === t) return s;
    const y = daysAgo(1);
    s.count = (s.last === y) ? (s.count || 0) + 1 : 1;
    s.last = t;
    s.days = (s.days || []).slice(-59);
    s.days.push(t);
    write(K.streak, s);
    return s;
  }
  SL.streak = function () {
    const s = read(K.streak, { days: [], last: '', count: 0 });
    return { count: s.count || 0, days: s.days || [], last: s.last || '' };
  };
  /** 最近 n 天的每日答题量与正确数 */
  SL.dailyStats = function (n) {
    n = n || 14;
    const days = {};
    for (let i = n - 1; i >= 0; i--) {
      days[daysAgo(i)] = { answered: 0, correct: 0 };
    }
    const all = read(K.ans);
    for (const b in all) {
      for (const id in all[b]) {
        for (const r of toList(all[b][id])) {
          if (!r || !r.t) continue;
          const d = ymd(new Date(r.t));
          if (!days[d]) continue;
          days[d].answered++;
          if (r.ok) days[d].correct++;
        }
      }
    }
    return Object.keys(days).sort().map(function (k) {
      return { date: k, answered: days[k].answered, correct: days[k].correct };
    });
  };

  /* ---------------- 复习队列与弱项分析 ----------------
     参考 Anki 的「今日到期」队列与考公 App 的「弱项加权组卷」：
     - 今日复习 = 错题 + 收藏 + 距上次作答≥3 天的题
     - 弱项 = 按章节统计正确率，做过≥5 题且正确率最低的章节 */

  /** Fisher–Yates 洗牌（不改原数组） */
  function shuffleArr(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  SL.shuffleArr = shuffleArr;

  /** 分章节正确率 [{chapter, done, right, acc}] */
  SL.chapterStats = function (bank, questions) {
    const ans = SL.store.ansOf(bank);
    const map = {};
    (questions || []).forEach(function (q) {
      const c = q.chapter || '未分类';
      if (!map[c]) map[c] = { chapter: c, done: 0, right: 0, acc: 0 };
      const a = ans[q.id];
      if (a && a.picked && a.picked.length) {
        map[c].done++;
        if (a.ok === true) map[c].right++;
      }
    });
    return Object.keys(map).map(function (k) {
      const m = map[k];
      m.acc = m.done ? Math.round(m.right * 100 / m.done) : null;
      return m;
    }).sort(function (a, b) { return (b.done - a.done); });
  };

  /** 最薄弱的章节（做过≥5 题且正确率最低）；没有数据时返回 null */
  SL.weakestChapter = function (bank, questions) {
    const st = SL.chapterStats(bank, questions).filter(function (m) {
      return m.done >= 5 && m.acc !== null;
    });
    if (!st.length) return null;
    st.sort(function (a, b) { return a.acc - b.acc; });
    return st[0];
  };

  /**
   * 生成今日复习队列（Anki 三态队列的简化版）：
   *   ① 最近答错的题（优先级最高）
   *   ② 收藏的题
   *   ③ 距上次作答 ≥ N 天的题（间隔重复的雏形）
   * 返回 { list, reason:{wrong,marked,due}, total }
   */
  /**
   * 有学习痕迹的科目 slug 列表。
   * 必须同时看 sl:ans（作答）、sl:mark（收藏）、sl:known（熟悉）——
   * 只收藏没做过的题原来会被漏掉。
   */
  SL.store.activeBanks = function () {
    const set = {};
    [K.ans, K.mark, K.known].forEach(function (k) {
      const all = read(k) || {};
      for (const b in all) {
        const v = all[b];
        if (Array.isArray(v) ? v.length : Object.keys(v || {}).length) set[b] = 1;
      }
    });
    return Object.keys(set);
  };

  /**
   * 某科目的"完整题目"（错题本/复习/收藏统一入口）。
   * 返回 { questions, byId }，byId 供按 id 快速查找。
   */
  SL.subjectQuestionsMap = async function (slug) {
    if (!SL._qmap) SL._qmap = {};
    if (SL._qmap[slug]) return SL._qmap[slug];
    let qs = [];
    try { qs = await SL.subjectQuestions(slug); } catch (e) { qs = []; }
    const byId = {};
    qs.forEach(function (q) { byId[q.id] = q; });
    const r = { questions: qs, byId: byId };
    if (qs.length) SL._qmap[slug] = r;
    return r;
  };

  SL.store.reviewQueue = undefined;
  /** 全站错题数（最近一次判分作答为错的题；与 store3.stat().wrong 对齐） */
  SL.store.wrongCount = function () {
    const S3 = window.SL && SL.store3;
    if (S3) return S3.stat().wrong;
    const all = read(K.ans) || {};
    let n = 0;
    for (const b in all) {
      const rec = all[b] || {};
      for (const id in rec) {
        const last = lastGraded(rec[id]);
        if (last && last.ok === false) n++;
      }
    }
    return n;
  };

  SL.reviewQueue = function (bank, questions, opts) {
    opts = opts || {};
    const gapDays = opts.gapDays == null ? 3 : opts.gapDays;
    const limit = opts.limit || 50;
    const ans = SL.store.ansOf(bank);
    const hist = SL.store.historyOf(bank);
    const marked = SL.store.listOf(K.mark, bank);
    const known = SL.store.listOf(K.known, bank);
    const now = Date.now();

    const picked = [];
    const seen = {};
    const reason = { wrong: 0, marked: 0, due: 0 };
    const push = function (q, r) {
      if (!q || seen[q.id]) return;
      seen[q.id] = 1;
      picked.push({ q: q, reason: r });
      reason[r]++;
    };

    // ① 错题（按错误次数倒序）
    const wrongList = [];
    (questions || []).forEach(function (q) {
      const h = hist[q.id] || [];
      const last = lastGraded(h);          // 不能取数组最后一条（多选勾选/看答案会混进来）
      if (last && last.ok === false) {
        wrongList.push({ q: q, times: h.filter(function (r) { return r && r.ok === false; }).length });
      }
    });
    wrongList.sort(function (a, b) { return b.times - a.times; });
    wrongList.forEach(function (x) { push(x.q, 'wrong'); });

    // ② 收藏
    (questions || []).forEach(function (q) {
      if (marked.indexOf(q.id) >= 0) push(q, 'marked');
    });

    // ③ 到期（≥gapDays 没做过）
    (questions || []).forEach(function (q) {
      const h = hist[q.id] || [];
      let lastT = 0;
      h.forEach(function (r) { if (r && r.t && r.t > lastT) lastT = r.t; });
      if (!lastT) return;
      if (now - lastT >= gapDays * 864e5) push(q, 'due');
    });

    return { list: picked.slice(0, limit), reason: reason, total: picked.length };
  };

  /** 今日待复习数量（首页卡片用） */
  SL.dueCount = function (bank, questions) {
    return SL.reviewQueue(bank, questions, { limit: 999 }).total;
  };

  /**
   * 弱项加权抽题：做过且错的章节权重更高，全新题次之
   * （考公 App 的 byChapter → weak 逻辑搬到前端）
   */
  SL.pickByWeakness = function (pool, n) {
    const chapters = {};
    pool.forEach(function (q) {
      const c = q.chapter || '未分类';
      if (!chapters[c]) chapters[c] = [];
      chapters[c].push(q);
    });
    const keys = Object.keys(chapters);
    if (!keys.length) return [];
    const buckets = keys.map(function (c) { return shuffleArr(chapters[c]); });
    const out = [];
    let round = 0;
    while (out.length < n && round < 50) {
      for (var i = 0; i < buckets.length && out.length < n; i++) {
        if (buckets[i][round]) out.push(buckets[i][round]);
      }
      round++;
    }
    return out;
  };


  /* ---------------- 索引 ---------------- */
  SL.index = async function () {
    if (!SL._idx) SL._idx = SL.loadJSON(DATA + 'index.json');
    return SL._idx;
  };
  /** slug → 科目中文名（找不到时回退 slug） */
  SL.subjectName = function (slug) {
    const idx = SL._idx;
    if (!idx || !idx.subjects) return slug;
    const s = idx.subjects.find(function (x) { return x.slug === slug; });
    return s ? s.name : slug;
  };

  /* ---------------- 题库分片加载 ----------------
     题库按章节切成多个小文件（见 scripts/build_shards.py）。
     - SL.subject(slug)     → 只返回元信息（章节清单），不含题目
     - SL.subjectFull(slug) → 拉全部分片（老逻辑，兼容）
     - SL.loadChapter(slug, key) → 只拉某一个章节
     - SL.subjectQuestions(slug) → 拉全部分片并合并（给需要全量的场景）

     没有分片时（老部署）自动回退到一次性加载。 */
  SL.shards = {};          // { slug: {chapters:[{name,key,n}], bytes} }
  SL._full = {};           // 已完整加载的科目

  SL.loadShardManifest = async function () {
    if (SL._manifest) return SL._manifest;
    try {
      SL._manifest = await SL.loadJSON(DATA + 'q/manifest.json');
    } catch (e) {
      SL._manifest = null;
    }
    return SL._manifest;
  };

  /** 取某科目的完整题目（并发拉分片，避免串行等待） */
  SL.subjectQuestions = async function (slug) {
    if (SL._full[slug]) return SL._full[slug];
    const meta = await SL.subject(slug);
    if (meta && meta.questions && meta.questions.length) {
      SL._full[slug] = meta.questions;
      return meta.questions;
    }
    const chapters = (meta && meta.chapters) || [];
    if (!chapters.length) { SL._full[slug] = []; return []; }

    // 并发拉取（6 个一批），比逐个 await 快 5~10 倍
    const out = [];
    let failed = 0;
    const CONCURRENCY = 6;
    for (let i = 0; i < chapters.length; i += CONCURRENCY) {
      const batch = chapters.slice(i, i + CONCURRENCY);
      const parts = await Promise.all(batch.map(function (ch) {
        return SL.loadChapter(slug, ch.key).catch(function () { failed++; return null; });
      }));
      parts.forEach(function (p) {
        if (p && p.questions) out.push.apply(out, p.questions);
      });
    }
    // 保持章节顺序（并发返回顺序可能乱）
    const orderIdx = {};
    chapters.forEach(function (c, i) { orderIdx[c.name] = i; });
    out.sort(function (a, b) {
      const ia = orderIdx[a.chapter] == null ? 999 : orderIdx[a.chapter];
      const ib = orderIdx[b.chapter] == null ? 999 : orderIdx[b.chapter];
      return ia - ib;
    });

    if (failed) console.warn('[SL] ' + slug + ' 有 ' + failed + ' 个分片加载失败');
    if (!failed) SL._full[slug] = out;
    return out;
  };

  /** 只拉一个章节（失败不缓存，下次可重试） */
  SL.loadChapter = async function (slug, key) {
    const ck = slug + '/' + key;
    if (SL.cache.has(ck)) {
      const cached = SL.cache.get(ck);
      // 已缓存的 Promise 若失败了要能重来
      try { return await cached; } catch (e) { SL.cache.delete(ck); }
    }
    const p = SL.loadJSON(DATA + 'q/' + slug + '/' + key + '.json');
    SL.cache.set(ck, p);
    try {
      return await p;
    } catch (e) {
      SL.cache.delete(ck);
      throw e;
    }
  };

  /** 拉某科目的若干章节（合并） */
  SL.loadChapters = async function (slug, keys) {
    const out = [];
    for (const k of keys) {
      const part = await SL.loadChapter(slug, k);
      if (part && part.questions) out.push.apply(out, part.questions);
    }
    return out;
  };

  /**
   * 增量加载器：按需拉取章节分片。
   *   const lz = await SL.lazySubject('patho');
   *   await lz.loadFirst();   // 只拉一片，先把首屏做出来
   *   lz.hasMore();           // 还有没有没拉的
   *   await lz.loadMore();    // 再拉一片
   *   await lz.loadAll();      // 全部拉完（模拟考试需要）
   */
  SL.lazySubject = async function (slug) {
    const meta = await SL.subject(slug);
    const chapters = (meta && meta.chapters) || [];
    const loader = {
      slug: slug,
      chapters: chapters,
      loaded: {},
      questions: [],
      _add: function (part) {
        if (!part || !part.questions) return;
        for (const q of part.questions) {
          let dup = false;
          for (const x of loader.questions) { if (x.id === q.id) { dup = true; break; } }
          if (!dup) loader.questions.push(q);
        }
      },
      loadFirst: async function () {
        if (!chapters.length) return loader.questions;
        const c = chapters[0];
        loader.loaded[c.key] = true;
        loader._add(await SL.loadChapter(slug, c.key));
        return loader.questions;
      },
      loadMore: async function () {
        for (const c of chapters) {
          if (loader.loaded[c.key]) continue;
          loader.loaded[c.key] = true;
          loader._add(await SL.loadChapter(slug, c.key));
          return loader.questions;
        }
        return loader.questions;
      },
      loadAll: async function () {
        for (const c of chapters) {
          if (loader.loaded[c.key]) continue;
          loader.loaded[c.key] = true;
          loader._add(await SL.loadChapter(slug, c.key));
        }
        return loader.questions;
      },
      hasMore: function () {
        return chapters.some(function (c) { return !loader.loaded[c.key]; });
      },
      /** 空闲时把剩下的分片预先缓存下来（之后离线也能翻页） */
      prefetch: function () {
        const rest = chapters
          .filter(function (c) { return !loader.loaded[c.key]; })
          .map(function (c) { return 'assets/data/q/' + slug + '/' + c.key + '.json'; });
        if (!rest.length) return;

        const send = function () {
          if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            try {
              navigator.serviceWorker.controller.postMessage({ type: 'PREFETCH', urls: rest });
              return true;
            } catch (e) { /* ignore */ }
          }
          return false;
        };

        // 首次访问时 controller 可能还没就位，重试几次
        let tries = 0;
        const attempt = function () {
          if (send()) return;
          if (++tries < 6) setTimeout(attempt, 1200);
        };
        const idle = window.requestIdleCallback || function (fn) { setTimeout(fn, 400); };
        idle(attempt);
      },
      /** 把该科目涉及的图片也预取（图是识图站的核心资产） */
      prefetchImages: function (limit) {
        const max = limit || 60;
        const urls = [];
        for (const q of loader.questions) {
          const list = [];
          if (q.image) list.push(q.image);
          if (q.imageOptions) q.imageOptions.forEach(function (o) { if (o.image) list.push(o.image); });
          list.forEach(function (u) { if (urls.length < max) urls.push(u); });
        }
        if (!urls.length) return;
        const idle = window.requestIdleCallback || function (fn) { setTimeout(fn, 1200); };
        idle(function () {
          // 交给 SW 进 Cache Storage（离线可读）；没有 SW 就退到 HTTP 缓存
          if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            try {
              navigator.serviceWorker.controller.postMessage({ type: 'PREFETCH', urls: urls });
              return;
            } catch (e) { /* ignore */ }
          }
          urls.forEach(function (u) { fetch(u, { cache: 'force-cache' }).catch(function () {}); });
        });
      },
      /** 手动把整个科目缓存到本地（供用户点「离线保存本题库」） */
      saveOffline: async function (onProgress) {
        const keys = chapters.map(function (c) { return c.key; });
        let done = 0;
        for (const k of keys) {
          const part = await SL.loadChapter(slug, k);
          loader.loaded[k] = true;
          loader._add(part);
          done++;
          if (onProgress) onProgress(done, keys.length);
        }
        // 图片也存（交给 SW 进 Cache Storage）
        const urls = [];
        loader.questions.forEach(function (q) {
          if (q.image) urls.push(q.image);
          if (q.imageOptions) q.imageOptions.forEach(function (o) { if (o.image) urls.push(o.image); });
        });
        if (urls.length && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
          try {
            navigator.serviceWorker.controller.postMessage({ type: 'PREFETCH', urls: urls });
          } catch (e) { /* ignore */ }
        } else {
          for (const u of urls) {
            try { await fetch(u, { cache: 'force-cache' }); } catch (e) { /* ignore */ }
          }
        }
        return { chapters: keys.length, images: urls.length };
      }
    };
    return loader;
  };
  /** 科目元信息（含章节清单）。分片模式下不含 questions。 */
  SL.subject = async function (slug) {
    if (!SL._subj) SL._subj = {};
    if (SL._subj[slug]) return SL._subj[slug];
    const d = await SL.loadJSON(DATA + 'q/' + slug + '.json');
    SL._subj[slug] = d;
    return d;
  };
  SL.booksIndex = async function () {
    if (!SL._bidx) SL._bidx = SL.loadJSON(DATA + 'books/index.json');
    return SL._bidx;
  };
  SL.book = async function (slug) {
    return SL.loadJSON(DATA + 'books/' + slug + '.json');
  };
  SL.patho = async function () {
    if (!SL._patho) SL._patho = SL.loadJSON(DATA + 'patho.json');
    return SL._patho;
  };
  /* 本校题库统计（用于来源标注与排序） */
  SL.school = async function () {
    if (!SL._school) SL._school = SL.loadJSON(DATA + 'school/index.json');
    return SL._school;
  };

  /* ---------------- 导航 ---------------- */
  SL.mountNav = function (active) {
    const el = document.getElementById('nav');
    if (!el) return;
    // 侧栏外壳（js/shell.js）接管导航后，这里不再生成旧顶栏
    if (document.getElementById('sh-shell')) { el.innerHTML = ''; el.style.display = 'none'; return; }
    // 病理识图不再作为独立顶级导航：它已经并入「题库 → 病理学」，
    // 在病理学科目页里以「病理识图」面板呈现。
    const links = [
      { k: 'home', t: '首页', h: 'index.html' },
      { k: 'bank', t: '题库', h: 'bank.html' },
      { k: 'books', t: '教材手册', h: 'books.html' },
      { k: 'wrong', t: '错题本', h: 'wrong.html' },
      { k: 'docs', t: '讲解', h: 'docs.html' }
      // 「今日复习」「设置」「统计」「快捷键」都收进右侧可折叠工具栏（js/sidebar.js）
    ];
    el.className = 'nav';
    el.innerHTML =
      '<div class="nav-in">' +
      '<a class="brand" href="index.html"><span class="brand-mark">医</span><span>医学学习站</span></a>' +
      '<nav class="nav-links">' +
      links.map(function (l) {
        return '<a href="' + l.h + '"' + (l.k === active ? ' class="on"' : '') + '>' + l.t + '</a>';
      }).join('') +
      '</nav>' +
      '<span class="nav-spacer"></span>' +
      '<label class="nav-search"><span style="color:var(--ink-4);font-size:13px">⌕</span>' +
      '<input id="navQ" type="search" placeholder="搜题库 / 教材 / 知识点" autocomplete="off">' +
      '<kbd>/</kbd></label>' +
      '</div>';

    const inp = document.getElementById('navQ');
    if (inp) {
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          const q = inp.value.trim();
          if (q) location.href = 'search.html?q=' + encodeURIComponent(q);
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) {
          e.preventDefault(); inp.focus();
        }
      });
    }
  };

  /* ---------------- 灯箱（支持滚轮缩放 / 拖拽平移） ----------------
     缩放引擎用 @panzoom/panzoom 4.6.2（MIT，js/vendor/panzoom.js），
     不引 OpenSeadragon：它需要瓦片服务，本地图片用不上，反而重 350KB。 */
  SL.lightbox = function () {
    let box = document.getElementById('lb');
    if (!box) {
      box = document.createElement('div');
      box.id = 'lb';
      box.className = 'lightbox';
      box.innerHTML =
        '<div class="lb-stage" id="lbStage">' +
          '<img alt="" id="lbImg">' +
        '</div>' +
        '<div class="lb-cap" id="lbCap"></div>' +
        '<div class="lb-bar">' +
          '<button type="button" class="lb-btn" id="lbFit">适应屏幕</button>' +
          '<button type="button" class="lb-btn" id="lbOne">1:1</button>' +
          '<button type="button" class="lb-btn" id="lbOut">缩小 −</button>' +
          '<span class="lb-zoom-val" id="lbVal">100%</span>' +
          '<button type="button" class="lb-btn" id="lbIn">放大 +</button>' +
          '<button type="button" class="lb-btn" id="lbClose">关闭 ✕</button>' +
        '</div>';
      document.body.appendChild(box);

      const stage = box.querySelector('#lbStage');
      const img = box.querySelector('#lbImg');
      const val = box.querySelector('#lbVal');
      let pz = null, base = 1;

      function syncVal() {
        if (!pz) return;
        const k = pz.getScale();
        val.textContent = Math.round(k / base * 100) + '%';
      }
      function ensurePanzoom() {
        if (pz) return pz;
        if (typeof Panzoom === 'undefined') return null;
        pz = Panzoom(img, {
          maxScale: 8,
          minScale: 0.5,
          step: 0.3,
          animate: false,
          contain: 'outside',
          onChange: syncVal
        });
        return pz;
      }
      function fit() {
        if (!pz) return;
        pz.reset(0, false);
        const z = pz.getScale();
        // 以「适应屏幕」为 100% 基准
        base = z;
        pz.setScale(z, { animate: false });
        syncVal();
      }
      function zoomBy(factor) {
        if (!pz) return;
        const z = pz.getScale();
        pz.zoomTo(z * factor, { animate: true, step: 0.01 });
      }
      box.querySelector('#lbFit').onclick = fit;
      box.querySelector('#lbOne').onclick = function () {
        if (!pz) return;
        const rect = img.getBoundingClientRect();
        const z = pz.getScale();
        pz.zoomTo(z * (1 / (z / base)), { animate: false, step: 0.01 });
        pz.pan(pz.getPan(), { animate: false });
        pz.setScale(base * (img.naturalWidth ? 1 : 1), { animate: false });
        syncVal();
      };
      box.querySelector('#lbOut').onclick = function () { zoomBy(1 / 1.25); };
      box.querySelector('#lbIn').onclick = function () { zoomBy(1.25); };
      box.querySelector('#lbClose').onclick = function () { box.classList.remove('open'); };
      box.addEventListener('click', function (e) {
        if (e.target === box || e.target === stage) box.classList.remove('open');
      });
      document.addEventListener('keydown', function (e) {
        if (!box.classList.contains('open')) return;
        if (e.key === 'Escape') { box.classList.remove('open'); return; }
        if (!pz) return;
        if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.25); }
        else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.25); }
        else if (e.key === '0') { e.preventDefault(); fit(); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); pz.pan(pz.getPan({x: -60, y: 0}), { animate: false }); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); pz.pan(pz.getPan({x: 60, y: 0}), { animate: false }); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); pz.pan(pz.getPan({x: 0, y: -60}), { animate: false }); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); pz.pan(pz.getPan({x: 0, y: 60}), { animate: false }); }
      });
      stage.addEventListener('dblclick', function () {
        if (!pz) return;
        const cur = pz.getScale();
        if (cur > base * 1.3) fit(); else pz.zoomTo(base * 2.5, { animate: true, step: 0.01 });
      });
    }
    return {
      open: function (src, cap) {
        const box = document.getElementById('lb');
        const img = box.querySelector('#lbImg');
        box.querySelector('#lbCap').textContent = cap || '';
        img.src = src;
        img.onload = function () {
          const stage = box.querySelector('#lbStage');
          const pz = ensurePanzoom();
          if (pz) {
            pz.reset(0, false);
            // 适应屏幕：以 1 倍原始像素为上限，按可用空间缩小
            const availW = stage.clientWidth - 48, availH = stage.clientHeight - 48;
            const k = Math.min(availW / (img.naturalWidth || 1), availH / (img.naturalHeight || 1), 1);
            pz.setScale(k, { animate: false });
            pz.pan({ x: (stage.clientWidth - (img.naturalWidth || 1) * k) / 2,
                     y: (stage.clientHeight - (img.naturalHeight || 1) * k) / 2 }, { animate: false });
            base = k;
            syncVal();
          }
        };
        box.classList.add('open');
      }
    };
  };

  /** 图片加载完后判断竖图/横图，给舞台加 class（竖图收窄舞台） */
  SL.markFigRatio = function (root) {
    (root || document).querySelectorAll('.fig-stage img[data-fig-img]').forEach(function (img) {
      if (img.dataset.ratioDone) return;
      img.dataset.ratioDone = '1';
      var apply = function () {
        var fig = img.closest('.fig');
        if (!fig) return;
        var w = img.naturalWidth, h = img.naturalHeight;
        if (!w || !h) return;
        fig.classList.remove('tall', 'wide');
        if (h > w * 1.25) fig.classList.add('tall');
        else if (w > h * 1.6) fig.classList.add('wide');
      };
      if (img.complete) apply();
      else img.addEventListener('load', apply);
    });
  };

  SL.bindZoom = function (root) {
    const lb = SL.lightbox();
    (root || document).addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act="zoom"]');
      if (btn) {
        lb.open(btn.dataset.src, btn.dataset.cap || '');
        return;
      }
      // 图选项用 cover 铺满，长图会被裁；按住图右上角的放大钮只看大图、不选中。
      // 这里用「shift/alt 点击」或点中角标区域触发，避免和外层 button 的选中冲突。
      const picImg = e.target.closest('.pic-opt img');
      if (picImg && (e.shiftKey || e.altKey || e.metaKey)) {
        e.preventDefault();
        e.stopPropagation();
        lb.open(picImg.dataset.zoomSrc || picImg.src,
                picImg.closest('.pic-opt').querySelector('.pic-cap')?.textContent || '');
        return;
      }
      const img = e.target.closest('.q-imgs img, .imgcard img, .fig-stage img');
      if (img) lb.open(img.src, img.getAttribute('data-cap') || img.alt || '');
    }, true);
  };

  /* ---------------- 题目笔记 / 复制链接 ---------------- */
  /** 题目笔记弹层 */
  function openNote(q, quiz) {
    let box = document.getElementById('noteBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'noteBox';
      box.className = 'note-box';
      box.innerHTML = '<div class="note-h"><span>我的笔记</span>' +
        '<button type="button" class="btn sm" data-note-close>关闭</button></div>' +
        '<textarea class="note-ta" placeholder="记下这题的思路、易错点……"></textarea>' +
        '<div class="note-act">' +
          '<span class="small muted" id="noteTip">最多 2000 字，保存后这道题会带笔记标记</span>' +
          '<button type="button" class="btn primary sm" data-note-save>保存</button>' +
        '</div>';
      document.body.appendChild(box);
      box.addEventListener('click', function (e) {
        if (e.target.closest('[data-note-close]') || e.target === box) box.classList.remove('open');
        const sv = e.target.closest('[data-note-save]');
        if (!sv) return;
        const ta = box.querySelector('.note-ta');
        SL.setNote(box.dataset.qid, ta.value.trim());
        SL.toast('笔记已保存');
        box.classList.remove('open');
        if (quiz) quiz.render();
      });
    }
    box.dataset.qid = q.id;
    box.querySelector('.note-ta').value = SL.getNote(q.id);
    box.classList.add('open');
    setTimeout(function () { box.querySelector('.note-ta').focus(); }, 60);
  }
  SL.openNote = openNote;

  const NOTE_KEY = 'sl:notes';   // { qid: { text, t } }

  SL.getNote = function (qid) {
    const all = read(NOTE_KEY, {});
    return (all[qid] && all[qid].text) || '';
  };
  SL.setNote = function (qid, text) {
    const all = read(NOTE_KEY, {});
    if (!text) delete all[qid];
    else all[qid] = { text: text, t: Date.now() };
    write(NOTE_KEY, all);
  };

  /* ---------------- 题目报错（题目有误 / 章节放错） ---------------- */
  const REPORT_KEY = 'sl:report';   // { qid: { type:'question'|'chapter', note, bank, chapter, stem, t } }
  SL.getReportAll = function () {
    return read(REPORT_KEY, {});
  };
  SL.getReport = function (qid) {
    const all = read(REPORT_KEY, {});
    return all[qid] || null;
  };
  SL.setReport = function (q, bank, rec) {
    if (!q || !q.id) return null;
    const all = read(REPORT_KEY, {});
    all[q.id] = Object.assign({
      type: 'question', note: '', bank: bank || '',
      chapter: q.chapter || '', stem: String(q.stem || '').slice(0, 120), t: Date.now()
    }, rec || {});
    write(REPORT_KEY, all);
    return all[q.id];
  };
  SL.clearReport = function (qid) {
    const all = read(REPORT_KEY, {});
    if (all[qid]) { delete all[qid]; write(REPORT_KEY, all); }
  };

  let _reportQ = null, _reportBank = '', _reportCb = null, _reportType = 'question';
  function openReport(q, bank, cb) {
    let box = document.getElementById('reportBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'reportBox';
      box.className = 'rpt-box';
      box.innerHTML =
        '<div class="rpt-card" role="dialog" aria-modal="true" aria-label="标记题目问题">' +
          '<div class="rpt-h"><span>标记这道题</span>' +
            '<button type="button" class="btn sm" data-rpt-close>关闭</button></div>' +
          '<div class="rpt-b">' +
            '<div class="rpt-q" id="rptStem"></div>' +
            '<div class="rpt-types" id="rptTypes">' +
              '<button type="button" data-rpt-type="question"><b>题目有误</b>' +
                '<small>题干 / 选项 / 答案 / 解析有问题</small></button>' +
              '<button type="button" data-rpt-type="chapter"><b>章节放错</b>' +
                '<small>这题不属于当前章节或科目</small></button>' +
            '</div>' +
            '<textarea class="rpt-ta" id="rptNote" maxlength="500" ' +
              'placeholder="可选：具体哪里错（比如：答案应为 B；这题应属于「呼吸系统」章）"></textarea>' +
          '</div>' +
          '<div class="rpt-act">' +
            '<button type="button" class="btn sm" data-rpt-clear>取消标记</button>' +
            '<span class="sp"></span>' +
            '<button type="button" class="btn primary sm" data-rpt-save>保存标记</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(box);
      box.addEventListener('click', function (e) {
        if (e.target === box || e.target.closest('[data-rpt-close]')) { box.classList.remove('open'); return; }
        const tb = e.target.closest('[data-rpt-type]');
        if (tb) {
          _reportType = tb.dataset.rptType;
          box.querySelectorAll('[data-rpt-type]').forEach(function (b) { b.classList.toggle('on', b === tb); });
          return;
        }
        if (e.target.closest('[data-rpt-clear]')) {
          if (_reportQ) { SL.clearReport(_reportQ.id); SL.toast('已取消报错标记'); }
          box.classList.remove('open');
          if (_reportCb) _reportCb();
          return;
        }
        if (e.target.closest('[data-rpt-save]')) {
          if (!_reportQ) return;
          SL.setReport(_reportQ, _reportBank, {
            type: _reportType === 'chapter' ? 'chapter' : 'question',
            note: box.querySelector('#rptNote').value.trim()
          });
          SL.toast(_reportType === 'chapter' ? '已标记：章节放错' : '已标记：题目有误');
          box.classList.remove('open');
          if (_reportCb) _reportCb();
        }
      });
    }
    _reportQ = q; _reportBank = bank || ''; _reportCb = cb || null;
    const cur = SL.getReport(q.id);
    _reportType = (cur && cur.type) || 'question';
    box.querySelector('#rptStem').textContent = String(q.stem || '').slice(0, 140);
    box.querySelectorAll('[data-rpt-type]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.rptType === _reportType);
    });
    box.querySelector('#rptNote').value = (cur && cur.note) || '';
    box.classList.add('open');
    setTimeout(function () { const ta = box.querySelector('#rptNote'); if (ta) ta.focus(); }, 60);
  }
  SL.openReport = openReport;

  /** 复制当前题目的直达链接（含 focus 参数，quiz.html 已支持定位） */
  SL.copyLink = function (slug, qid) {
    const url = location.origin + location.pathname +
      '?slug=' + encodeURIComponent(slug) + '&focus=' + encodeURIComponent(qid);
    const done = function () { SL.toast('已复制本题链接'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(function () { fallbackCopy(url, done); });
    } else fallbackCopy(url, done);
  };
  function fallbackCopy(text, cb) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); cb(); }
    catch (e) { SL.toast('复制失败：' + text); }
    ta.remove();
  }

  /* ---------------- 题目渲染 ---------------- */
  const KIND = { mcq: '单选题', multi: '多选题', cloze: '填空题', short: '简答题',
                 'image-quiz': '识图题', judge: '判断题' };

  /* ---------------- 图片组件 ----------------
     统一用 .fig 包裹：元信息条 + 阅片台（冷白底）+ 固定高度上限。
     病理切片永远 object-fit:contain，绝不裁切。
     竖图（高>宽*1.25）自动收窄舞台，避免两侧大片留白。 */

  /** 判断题的图片形态：'single' 单图 / 'pair' 大体+候选镜下 / 'four' 四图选一 */
  SL.picMode = function (q) {
    const io = q.imageOptions || [];
    if (io.length) {
      return /四图/.test(q.section || '') ? 'four' : 'pair';
    }
    if (q.image) return 'single';
    return 'none';
  };

  /** 图片的语义标签：大体 / 镜下 / 候选 */
  SL.picLabel = function (q, kind) {
    const k = q.imageKind || kind || '';
    if (/大体→镜下/.test(k)) return '大体标本';
    if (k === '大体') return '大体标本';
    if (k === '镜下') return '镜下切片';
    if (kind === 'opt') return /大体/.test(q.imageKind || '') ? '候选大体标本' : '候选切片';
    return '课件原图';
  };

  /** 渲染一张图（图 + 元信息条） */
  SL.figHTML = function (src, opt) {
    opt = opt || {};
    const tag = opt.label ? '<b>' + SL.esc(opt.label) + '</b>' : '';
    const meta = opt.meta ? ' · ' + SL.esc(opt.meta) : '';
    const cap = opt.cap ? '<div class="fig-cap">' + SL.esc(opt.cap) + '</div>' : '';
    return '<figure class="fig' + (opt.cls ? ' ' + opt.cls : '') + '">' +
      '<div class="fig-meta">' +
        '<span class="fig-tag">' + tag + meta + '</span>' +
        '<button type="button" class="fig-zoom" data-act="zoom" data-src="' + SL.esc(src) + '"' +
          (opt.cap ? ' data-cap="' + SL.esc(opt.cap) + '"' : '') + '>查看大图 ⤢</button>' +
      '</div>' +
      '<div class="fig-stage"><img src="' + SL.esc(src) + '" alt="' + SL.esc(opt.alt || '题目图片') + '"' +
        ' loading="lazy" decoding="async" data-fig-img' +
        ' onerror="this.outerHTML=\'<div class=imgfail>图片加载失败（文件缺失或网络不可用）</div>\'"></div>' +
      cap +
      '</figure>';
  };

  /** 候选图网格（图选图题的图片选项） */
  SL.picGridHTML = function (q, state) {
    const io = q.imageOptions || [];
    if (!io.length) return '';
    const locked = !!(state && state.locked);
    const picked = (state && state.picked) || [];
    const ans = q.answer || [];
    const html = io.map(function (o, i) {
      const key = o.key || String.fromCharCode(65 + i);
      const cls = ['pic-opt'];
      if (picked.indexOf(key) >= 0) cls.push('sel');
      if (locked) {
        if (ans.indexOf(key) >= 0) cls.push('right');
        else if (picked.indexOf(key) >= 0) cls.push('wrong');
      }
      const tick = locked
        ? (ans.indexOf(key) >= 0 ? '<span class="pic-tick ok">✓</span>'
          : (picked.indexOf(key) >= 0 ? '<span class="pic-tick bad">✕</span>' : ''))
        : '';
      return '<button type="button" class="' + cls.join(' ') + '" data-act="pick-img" data-i="' + i + '"' +
        (locked ? ' disabled' : '') + '>' +
        '<span class="pic-badge">' + SL.esc(key) + '</span>' + tick +
        '<img src="' + SL.esc(o.image) + '" alt="候选图 ' + SL.esc(key) +
          '" loading="lazy" decoding="async" data-zoom-src="' + SL.esc(o.image) + '">' +
        '<span class="pic-cap">' + SL.esc(o.name || ('候选 ' + key)) + '</span>' +
        '</button>';
    }).join('');
    // 图选项用 cover 铺满，长图会被裁；每个选项角上给一个独立的放大按钮，
    // 点它只看大图、不选中（选中是点图本身）。
    return '<div class="pic-grid">' + html.replace(
      /(<button type="button" class="pic-opt[^"]*" data-act="pick-img" data-i="(\d+)")/g,
      '$1 data-piczoom="$2"'
    ) + '</div>';
  };

  /** 题目分类：大体/镜下/配对/四图/单图/纯文字（跨题库通用） */
  SL.questionKind = function (q) {
    const m = SL.picMode(q);
    if (m === 'four') return 'four';
    if (m === 'pair') return 'pair';
    if (m === 'single') {
      const k = String(q.imageKind || '');
      if (k.indexOf('大体') >= 0) return 'gross';
      if (k.indexOf('镜下') >= 0) return 'micro';
      return 'single';
    }
    if (q.type === 'mcq') return q.multiple ? 'multi' : 'mcq';
    return q.type || 'mcq';
  };

  /** 是否选择题：单选/多选/判断题/识图选择题都算；填空、简答不算 */
  SL.isChoiceQuestion = function (q) {
    if (!q) return false;
    if (q.type === 'cloze' || q.type === 'short') return false;
    if (Array.isArray(q.options) && q.options.length >= 2) return true;
    return q.type === 'mcq' || q.type === 'multi' || q.type === 'judge' || q.type === 'image-quiz';
  };

  SL.qImgs = function (q, state) {
    const mode = SL.picMode(q);
    if (mode === 'none') return '';
    if (mode === 'four') {
      // 四图选一：只有候选图，没有主图
      return SL.picGridHTML(q, state);
    }
    const label = SL.picLabel(q);
    const src = q.image;
    const meta = [];
    if (q.source) meta.push(String(q.source).split('·')[0].trim());
    const main = SL.figHTML(src, {
      label: label,
      meta: meta.join(' · '),
      alt: (q.name || label) + ' ' + label,
      cls: mode === 'pair' ? 'fig-main' : ''
    });
    if (mode === 'pair') {
      return main + SL.picGridHTML(q, state);
    }
    return main;
  };

  SL.optionHTML = function (q, idx, state) {
    const o = q.options[idx];
    const key = o.key || String.fromCharCode(65 + idx);
    const cls = ['opt'];
    if (state.locked) cls.push('locked');
    if (state.picked && state.picked.indexOf(key) >= 0) cls.push('sel');
    if (state.eliminated && state.eliminated.indexOf(key) >= 0) cls.push('elim');
    if (state.locked) {
      if (q.answer && q.answer.indexOf(key) >= 0) cls.push('right');
      else if (state.picked && state.picked.indexOf(key) >= 0) cls.push('wrong');
    }
    let tick = '';
    if (state.locked) {
      if (q.answer && q.answer.indexOf(key) >= 0) tick = '<span class="tick" style="color:var(--ok)">✓</span>';
      else if (state.picked && state.picked.indexOf(key) >= 0) tick = '<span class="tick" style="color:var(--bad)">✕</span>';
    } else if (state.eliminated && state.eliminated.indexOf(key) >= 0) {
      tick = '<span class="tick elim-x" title="已排除">✕</span>';
    }
    return '<button type="button" class="' + cls.join(' ') + '" data-act="pick" data-i="' + idx + '"' +
      (state.locked ? ' disabled' : '') + '>' +
      '<span class="opt-key">' + SL.esc(key) + '</span>' +
      '<span class="opt-text">' + SL.esc(o.text || '') + '</span>' + tick +
      (!state.locked ? '<span class="opt-elim" title="右键排除这个选项">⊘</span>' : '') +
      '</button>';
  };

  SL.expHTML = function (q, rec) {
    const parts = [];
    // 错因对照行：我选的 vs 正确答案（双行对照，比"答案：X 你选了 Y"更好归因）
    const picked = (rec && rec.picked) || [];
    const ans = (q.answer || []).slice();
    if (ans.length) {
      const rows =
        '<div class="ans-compare">' +
          '<div class="ans-row' + (rec && rec.ok === true ? ' ok' : '') + '">' +
            '<span class="ans-k">我的答案</span>' +
            '<span class="ans-v">' + (picked.length ? SL.esc(picked.join(' ')) : '<i class="kv">未作答</i>') + '</span>' +
          '</div>' +
          '<div class="ans-row right">' +
            '<span class="ans-k">正确答案</span>' +
            '<span class="ans-v">' + SL.esc(ans.join(' ')) + '</span>' +
          '</div>' +
        '</div>';
      parts.push(rows);
    } else if (q.answerText || q.answerPoints) {
      parts.push('<p><b>参考答案：</b>' + SL.esc(q.answerText || '') + '</p>');
    }
    if (q.explain) parts.push('<p>' + SL.esc(q.explain) + '</p>');
    // 逐项解析：analyses[] 与 options[] 位置对齐，逐条挂到对应选项下
    (q.analyses || []).forEach(function (a, i) {
      if (!a) return;
      const opt = (q.options || [])[i];
      const key = opt ? (opt.key || String.fromCharCode(65 + i)) : String.fromCharCode(65 + i);
      parts.push('<p class="ans-item"><span class="ans-item-k">' + SL.esc(key) + '</span>' + SL.esc(a) + '</p>');
    });
    if (q.summary) parts.push('<p class="kv ans-summary">判读思路：' + SL.esc(q.summary) + '</p>');
    if (q.extra) {
      const ex = q.extra;
      const blocks = [];
      if (ex.plain) blocks.push(['换个说法讲', ex.plain]);
      if (ex.analogy) blocks.push(['类比记忆', ex.analogy]);
      if (ex.look) blocks.push(['怎么看', ex.look]);
      if (ex.diff || ex.tip) blocks.push(['易混鉴别', ex.diff || ex.tip]);
      if (ex.clue) blocks.push(['课件线索', ex.clue]);
      if (blocks.length) {
        parts.push('<details class="q-extra">' +
          '<summary>' + blocks.length + ' 个拓展讲解</summary>' +
          '<div class="q-extra-b">' +
            blocks.map(function (b) {
              return '<div class="q-extra-i"><b>' + SL.esc(b[0]) + '</b>' + SL.esc(b[1]) + '</div>';
            }).join('') +
          '</div></details>');
      }
    }
    if (q.answerMissing) {
      parts.unshift('<p class="kv">本题原卷未收录参考答案，自行回忆或翻教材对照。</p>');
    }
    if (!parts.length) return '';
    return '<div class="q-exp"><div class="q-exp-h">' +
      (rec && rec.ok === true ? '<span class="tag-ok">✓ 回答正确</span>'
        : rec && rec.ok === false ? '<span class="tag-bad">✕ 回答错误</span>'
        : '<span>解析</span>') +
      '<span style="flex:1"></span>' +
      (q.source ? '<span class="kv" style="font-weight:400">来源：' + SL.esc(q.source) + '</span>' : '') +
      '</div><div class="q-exp-b">' + parts.join('') + '</div></div>';
  };

  /** 渲染一道题 */
  SL.questionHTML = function (q, rec, o) {
    o = o || {};
    rec = rec || {};
    const locked = !!rec.picked && rec.picked.length > 0;
    const multi = !!q.multiple;
    const kind = q.type === 'mcq' ? (multi ? 'multi' : 'mcq') : (q.type || 'mcq');
    const picMode = SL.picMode(q);
    const tags = ['<span class="q-no">' + (o.no != null ? o.no : '题') + '</span>'];
    if (KIND[kind]) tags.push('<span class="q-tag' + (kind === 'multi' ? ' multi' : '') + '">' + KIND[kind] + '</span>');
    if (picMode !== 'none') tags.push('<span class="q-tag img">' +
      (picMode === 'four' ? '四图选一' : picMode === 'pair' ? '大体↔镜下' : '含图') + '</span>');
    if (q.chapter) tags.push('<span class="q-tag">' + SL.esc(q.chapter) + '</span>');
    if (q.section) tags.push('<span class="q-tag">' + SL.esc(q.section) + '</span>');
    if (q.freq) tags.push('<span class="q-tag" style="color:var(--bad)">考过 ' + q.freq + ' 次</span>');
    if (q.star) tags.push('<span class="q-tag" style="color:var(--star)">★ 重点</span>');

    const marked = SL.store.has(K.mark, o.bank, q.id);
    const known = SL.store.has(K.known, o.bank, q.id);
    const noteText = o.bank ? SL.getNote(q.id) : '';
    const rpt = SL.getReport(q.id);
    if (rpt) tags.push('<span class="q-tag rpt-tag" title="' + SL.esc(rpt.note || '') + '">' +
      (rpt.type === 'chapter' ? '章节放错' : '题目有误') + '</span>');

    let body = '';
    const isPicQ = picMode === 'four' || picMode === 'pair';
    if (isPicQ) {
      // 图选图题：选项就是图片，不再渲染文字选项行
      body = SL.picGridHTML(q, { locked: locked, picked: rec.picked || rec._sel });
    } else if (q.type === 'mcq' || q.type === 'image-quiz') {
      const elim = (o && o.eliminated) || [];
      body = '<div class="opts">' + (q.options || []).map(function (_, i) {
        return SL.optionHTML(q, i, { locked: locked, picked: rec.picked || rec._sel,
                                     eliminated: elim });
      }).join('') + '</div>';
    } else if (q.type === 'cloze') {
      body = '<div class="q-exp"><div class="q-exp-h">填空题</div><div class="q-exp-b">' +
        (locked ? SL.esc(q.answerText || (q.blanks || []).join(' / '))
                : '<span class="kv">先自己作答，再点下面按钮看答案</span>') +
        '</div></div>' +
        (locked ? '' : '<div style="margin-top:12px"><button class="btn primary" data-act="reveal">看答案</button></div>');
    } else {
      // 简答题分三档，别再用一句"自己回想一遍"打发：
      //   ① 有参考答案（AI 补的或原题自带）→ 直接给，并标出处
      //   ② 题干残缺 → 如实说明，别让人以为站坏了
      //   ③ 有教材定位（answerAt）→ 给页码，能跳过去看
      var shortBody;
      if (q.answerText) {
        // 出处前缀按来源区分：AI 整理的不写成「依据《AI 整理》」这种怪句子
        var fromTag = '';
        if (q.answerConf === 'low') {
          fromTag = '<div class="ans-from">题干在原始资料里不完整，' +
            '此答案按可确定的知识点整理，需对照原题核对</div>';
        } else if (q.answerFrom === 'AI 整理') {
          fromTag = '<div class="ans-from">整理版参考答案，以人卫版教材为准；' +
            '发现错误可在设置页反馈</div>';
        } else if (q.answerFrom) {
          fromTag = '<div class="ans-from">依据《' + SL.esc(q.answerFrom) + '》</div>';
        }
        shortBody = SL.esc(q.answerText) + fromTag;
      } else if (q.stemBroken) {
        shortBody = '<span class="kv">这道题在原始资料里就没有完整题干（OCR 残缺），' +
          '答案无法核对。建议直接在「教材手册」里搜关键词。</span>';
      } else if (q.answerAt && q.answerAt.page) {
        shortBody = '<span class="kv">本站还没整理出这道题的参考答案。' +
          '相关内容在《' + SL.esc(q.answerAt.book || '') + '》第 ' +
          q.answerAt.page + ' 页，' +
          '<a href="book.html?slug=' + SL.esc(q.answerAt.slug || '') +
          '&page=' + q.answerAt.page + '" target="_blank">翻过去看 →</a></span>';
      } else {
        shortBody = '<span class="kv">这道题暂未整理参考答案，' +
          '可以先去「教材手册」搜题干里的关键词。</span>';
      }
      body = '<div class="q-exp"><div class="q-exp-h">简答题</div><div class="q-exp-b">' +
        (locked ? shortBody
                : '<span class="kv">先在心里（或纸上）答一遍，再点下面按钮对照参考答案。</span>') +
        '</div></div>' +
        (locked ? '' : '<div style="margin-top:12px"><button class="btn primary" data-act="reveal">看参考答案</button></div>');
    }

    // 识图题：题干在上、图片在下。
    // 原来是「图在上、题干在下」，看图前不知道该看什么；
    // 判读的正确顺序是先读题（看什么病变）再看图（找对应形态）。
    const stem = '<div class="q-stem">' + SL.esc(q.stem || '') + '</div>';
    const pics = SL.qImgs(q, { locked: locked, picked: rec.picked || rec._sel });

    return '<article class="q' + (isPicQ ? ' q-pic' : '') + '" data-id="' + SL.esc(q.id) + '">' +
      '<div class="q-head">' + tags.join('') + '<span class="q-head-sp"></span>' +
      '<button class="q-icon-btn ai" data-act="ai" title="AI 讲解本题">AI</button>' +
      '<button class="q-icon-btn' + (marked ? ' on' : '') + '" data-act="mark" title="收藏 (M)">★</button>' +
      '<button class="q-icon-btn' + (noteText ? ' on' : '') + '" data-act="note" title="我的笔记">✎</button>' +
      '<button class="q-icon-btn report' + (rpt ? ' on' : '') + '" data-act="report" title="' +
        (rpt ? ('已标记：' + (rpt.type === 'chapter' ? '章节放错' : '题目有误') + '（点击修改）') : '题目有误 / 章节放错') +
        '">⚠</button>' +
      '<button class="q-icon-btn" data-act="copy" title="复制本题链接">🔗</button>' +
      '<button class="q-icon-btn known' + (known ? ' on' : '') + '" data-act="known" title="标为熟悉 (K)">✓</button>' +
      '</div>' +
      (isPicQ ? stem + pics + body : pics + stem + body) +
      (locked ? SL.expHTML(q, rec) : '') +
      '</article>';
  };

  /* ---------------- 刷题引擎 ---------------- */
  SL.Quiz = function (cfg) {
    this.bank = cfg.bank;              // localStorage 分组键
    this.title = cfg.title || '';
    this.sub = cfg.sub || '';
    this.all = cfg.questions || [];
    this.per = cfg.pageSize || 1;      // 每页题数（刷题页 = 1）
    this.single = !!cfg.single;
    this.mount = cfg.mount;
    this.onChange = cfg.onChange;
    this.filter = { chapter: '', kind: '', state: '', kw: '', src: '', ids: [] };
    this.eliminated = {};   // { qid: [key] }  被排除的选项
    this._selMap = {};      // { qid: [key] }  多选题当前勾选（内存态，不落库）
    this.page = 0;
    this._bind();
  };

  SL.Quiz.prototype.buildFilters = function () {
    const chs = {};
    this.all.forEach(function (q) { chs[q.chapter || '未分类'] = (chs[q.chapter || '未分类'] || 0) + 1; });
    this.chapters = Object.keys(chs).map(function (k) { return { name: k, n: chs[k] }; });
    this.chapters.sort(function (a, b) { return b.n - a.n; });
  };

  SL.Quiz.prototype.apply = function () {
    const f = this.filter;
    const ans = SL.store.ansOf(this.bank);
    const self = this;
    // 题干残缺（OCR 坏题 / 答案被误当题干）默认不进练习，
    // 否则刷题时会不断撞到"题目看不懂、也没答案"的题。
    // 想看它们：URL 加 ?broken=1（设置页有入口）。
    const showBroken = this.filter.broken === true;
    this.list = this.all.filter(function (q) {
      if (!showBroken && q.stemBroken) return false;
      if (f.chapter && (q.chapter || '未分类') !== f.chapter) return false;
      if (f.kind) {
        const k = SL.questionKind(q);
        if (k !== f.kind) return false;
      }
      if (f.state) {
        const a = ans[q.id];
        const answered = !!(a && Array.isArray(a.picked) && a.picked.length);
        if (f.state === 'todo' && answered) return false;
        if (f.state === 'right' && !(a && a.ok === true)) return false;
        if (f.state === 'wrong' && !(a && a.ok === false)) return false;
        if (f.state === 'mark' && !SL.store.has(K.mark, self.bank, q.id)) return false;
        if (f.state === 'known' && !SL.store.has(K.known, self.bank, q.id)) return false;
      }
      if (f.src) {
        const s0 = q.src || 'external';
        if (s0 !== f.src) return false;
      }
      if (f.kw) {
        const t = (q.stem || '') + ' ' + (q.options || []).map(function (o) { return o.text; }).join(' ') +
                  ' ' + (q.explain || '') + ' ' + (q.chapter || '');
        if (t.toLowerCase().indexOf(f.kw.toLowerCase()) < 0) return false;
      }
      if (f.ids && f.ids.length && f.ids.indexOf(q.id) < 0) return false;
      return true;
    });
    if (this.page >= Math.ceil(this.list.length / this.per)) this.page = 0;

    // 顺序规则：
    //   1) 带 ids（今日复习 / 错题练习卷）→ 按传入的优先级顺序排
    //   2) 设置「顺序练习」→ 按章节 + 题号排
    //   3) 默认「乱序练习」→ 每道题第一次出现时分配一个随机键，之后保持稳定
    //      （翻页 / 加载更多 / 重新 apply 都不会让当前题跳走）
    const ord = (window.SL && SL.settings) ? SL.settings().order : 'shuffled';
    if (f.ids && f.ids.length) {
      const pos = {};
      f.ids.forEach(function (id, i) { pos[id] = i; });
      this.list.sort(function (a, b) { return (pos[a.id] || 0) - (pos[b.id] || 0); });
    } else if (ord === 'ordered') {
      this.list.sort(function (a, b) {
        const ca = a.chapter || '', cb = b.chapter || '';
        if (ca !== cb) return ca < cb ? -1 : 1;
        return String(a.id) < String(b.id) ? -1 : 1;
      });
    } else {
      if (!this._shuf) this._shuf = {};
      const sh = this._shuf;
      this.list.forEach(function (q) { if (sh[q.id] == null) sh[q.id] = Math.random(); });
      this.list.sort(function (a, b) {
        const x = sh[a.id], y = sh[b.id];
        return x == null || y == null ? 0 : x - y;
      });
    }
    // 固定顺序：先做选择题（单选/多选/判断/识图），再做剩下的（填空/简答等）
    // 两组内部保留上面的顺序（乱序 / 顺序 / ids 优先级）
    const choiceList = [], restList = [];
    this.list.forEach(function (q) {
      (SL.isChoiceQuestion(q) ? choiceList : restList).push(q);
    });
    if (choiceList.length && restList.length) this.list = choiceList.concat(restList);
    return this.list;
  };

  SL.Quiz.prototype.rec = function (q) {
    const r = SL.store.ansOf(this.bank)[q.id] || {};
    // 多选的勾选态优先用内存里的最新值（避免把 _sel 回写数据库）
    if (this._selMap && this._selMap[q.id]) {
      r._sel = this._selMap[q.id].slice();
    }
    return r;
  };

  SL.Quiz.prototype.pick = function (q, idx) {
    const opt = (q.options || [])[idx];
    if (!opt) return;
    const key = opt.key || String.fromCharCode(65 + idx);
    const r = this.rec(q);
    // 已作答：不重复记录，但给出明确提示（否则用户会以为点不动）
    if (r.picked && r.picked.length) {
      if (SL.toast) SL.toast('这题已经答过了 · 想重答按 U 撤销');
      return;
    }
    if (q.multiple) {
      const cur = (r._sel || []).slice();
      const i = cur.indexOf(key);
      if (i < 0) cur.push(key); else cur.splice(i, 1);
      cur.sort();
      // 只改勾选态，不写判分记录（saveSel 不会进 v3、不算答错）
      SL.store.saveSel(this.bank, q.id, cur);
      this._selMap[q.id] = cur;
      this.render();
      return;
    }
    this.submit(q, [key]);
  };

  /** 图选图题：点图片候选作答（图片下标 → 选项 key） */
  SL.Quiz.prototype.pickImg = function (q, idx) {
    const io = q.imageOptions || [];
    const o = io[idx];
    if (!o) return;
    const key = o.key || String.fromCharCode(65 + idx);
    this.submit(q, [key]);
  };

  /** 排除/取消排除某个选项（右键或长按） */
  SL.Quiz.prototype.toggleElim = function (q, idx) {
    const opt = (q.options || [])[idx];
    if (!opt) return;
    const key = opt.key || String.fromCharCode(65 + idx);
    const cur = (this.eliminated[q.id] || []).slice();
    const i = cur.indexOf(key);
    if (i < 0) cur.push(key); else cur.splice(i, 1);
    this.eliminated[q.id] = cur;
    this.render();
  };

  /** 撤销上一次作答（弹掉最后一次判分记录，回到未作答状态）
   *  必须连 v3 记录表一起回滚，否则错题本/复习页还留着这条记录。 */
  SL.Quiz.prototype.undo = function (q) {
    const hist = SL.store.historyOf(this.bank)[q.id];
    if (!hist || !hist.length) { SL.toast('这题还没有作答记录'); return false; }
    const all = SL.store.get(K.ans, {});
    let popped = null;
    if (all[this.bank] && all[this.bank][q.id]) {
      const list = all[this.bank][q.id];
      // 弹掉最后一条判分记录；残留的 _sel 一并清掉
      for (let i = list.length - 1; i >= 0; i--) {
        const r = list[i];
        if (r && (r.ok === true || r.ok === false)) { popped = list.splice(i, 1)[0]; break; }
      }
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i] && list[i]._sel) list.splice(i, 1);
      }
      if (!list.length) delete all[this.bank][q.id];
      SL.store.set(K.ans, all);
    }
    // 回滚 v3：按剩余历史重建这条记录
    try {
      if (window.SL && SL.store3) {
        const left = (SL.store.get(K.ans, {})[this.bank] || {})[q.id] || [];
        SL.store3.rebuildFromHistory(q, this.bank, left);
      }
    } catch (e) { /* ignore */ }
    this._selMap[q.id] = null;
    this.render();
    if (this.onChange) this.onChange(q, null);
    return true;
  };

  SL.Quiz.prototype.reveal = function (q) {
    // 「看答案」不是一次判分作答：ok 传 null，只记浏览，不拉低正确率、不进错题本
    const rec = { picked: ['-'], ok: null, t: Date.now() };
    SL.store.saveAns(this.bank, q.id, rec);
    this.render();
    if (this.onChange) this.onChange(q, rec);
  };

  SL.Quiz.prototype.submit = function (q, picked) {
    const r = this.rec(q);
    picked = picked || r._sel || this._selMap[q.id] || [];
    if (!picked.length) { SL.toast('请先选择选项'); return; }
    const ans = (q.answer || []).slice().sort();
    const got = picked.slice().sort();
    let ok = null;
    if (ans.length) ok = ans.join('') === got.join('');
    const rec = { picked: got, ok: ok, t: Date.now() };
    SL.store.saveAns(this.bank, q.id, rec);
    this._selMap[q.id] = null;
    this.render();
    if (this.onChange) this.onChange(q, rec);
    if (ok === true) SL.toast('✓ 正确');
    else if (ok === false) SL.toast('✕ 正确答案：' + (q.answer || []).join(''));
    else if (q.answerMissing) SL.toast('已记录你的选择（本题答案未收录）');
  };

  SL.Quiz.prototype.toggle = function (key, q) {
    const on = SL.store.toggle(key, this.bank, q.id);
    this.render();
    SL.toast(on ? (key === K.mark ? '已收藏' : '已标为熟悉') : '已取消');
    if (this.onChange) this.onChange(q, null);
  };

  SL.Quiz.prototype.render = function () {
    if (!this.mount) return;
    const total = this.list.length;
    if (!total) {
      this.mount.innerHTML = '<div class="empty"><div class="empty-ico">∅</div>' +
        '<p class="empty-t">没有符合条件的题目</p><p class="empty-s">换个筛选条件试试</p></div>';
      return;
    }
    const start = this.page * this.per;
    const slice = this.list.slice(start, start + this.per);
    this.mount.innerHTML = slice.map(function (q, i) {
      return SL.questionHTML(q, this.rec(q), { no: start + i + 1, bank: this.bank,
                                                eliminated: this.eliminated[q.id] || [] });
    }, this).join('');
    SL.markFigRatio(this.mount);
    if (this.onRender) this.onRender(start, total);
  };

  SL.Quiz.prototype._bind = function () {
    if (!this.mount) return;
    const self = this;
    // 触屏长按 500ms 排除选项（考公 App 同款做法）
    let pressTimer = null, pressTarget = null, longPressed = false;
    this.mount.addEventListener('pointerdown', function (e) {
      if (self._examMode) return;                  // 考试模式由 mock.js 接管，练习处理器不参与
      if (e.pointerType === 'mouse') return;      // 鼠标用右键
      const opt = e.target.closest('.opt');
      if (!opt) return;
      pressTarget = opt;
      longPressed = false;
      pressTimer = setTimeout(function () {
        longPressed = true;
        const card = pressTarget.closest('.q');
        if (!card) return;
        const q = self.all.find(function (x) { return x.id === card.dataset.id; });
        if (!q) return;
        const i = +(pressTarget.dataset.i);
        if (isNaN(i)) return;
        self.toggleElim(q, i);
        if (navigator.vibrate) navigator.vibrate(15);
      }, 500);
    });
    const clearPress = function () {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    };
    this.mount.addEventListener('pointerup', clearPress);
    this.mount.addEventListener('pointercancel', clearPress);
    this.mount.addEventListener('pointerleave', clearPress);
    this.mount.addEventListener('click', function (e) {
      if (self._examMode) return;
      if (longPressed) { e.preventDefault(); e.stopPropagation(); longPressed = false; }
    }, true);

    this.mount.addEventListener('contextmenu', function (e) {
      if (self._examMode) return;
      const opt = e.target.closest('.opt');
      if (!opt) return;
      e.preventDefault();
      const card = opt.closest('.q');
      if (!card) return;
      const q = self.all.find(function (x) { return x.id === card.dataset.id; });
      if (!q) return;
      const i = +(opt.dataset.i);
      if (isNaN(i)) return;
      self.toggleElim(q, i);
    });
    this.mount.addEventListener('click', function (e) {
      if (self._examMode) return;
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const card = btn.closest('.q');
      if (!card) return;
      const q = self.all.find(function (x) { return x.id === card.dataset.id; });
      if (!q) return;
      const act = btn.dataset.act;
      if (act === 'pick') self.pick(q, +btn.dataset.i);
      else if (act === 'pick-img') self.pickImg(q, +btn.dataset.i);
      else if (act === 'reveal') self.reveal(q);
      else if (act === 'submit') self.submit(q);
      else if (act === 'mark') self.toggle(K.mark, q);
      else if (act === 'note') openNote(q, self);
      else if (act === 'report') openReport(q, self.bank, function () { self.render(); });
      else if (act === 'copy') SL.copyLink(self.bank, q.id);
      else if (act === 'known') self.toggle(K.known, q);
      else if (act === 'ai') {
        if (window.SLAI && window.SLAI.open && window.SLAI.pick) {
          window.SLAI.open(true);
          window.SLAI.pick();
          var quick = document.querySelector('#aw-quick [data-q]');
          if (quick) quick.click();
        } else if (SL.toast) {
          SL.toast('AI 助手还没准备好，请稍后再试');
        }
      }
    });
  };

  /* ---------------- 页面骨架 ---------------- */
  SL.skeleton = function (n) {
    let h = '';
    for (let i = 0; i < (n || 4); i++) h += '<div class="skel" style="height:74px;margin-bottom:10px"></div>';
    return h;
  };

  SL.empty = function (t, s, ico) {
    return '<div class="empty"><div class="empty-ico">' + (ico || '∅') + '</div>' +
      '<p class="empty-t">' + SL.esc(t) + '</p><p class="empty-s">' + SL.esc(s || '') + '</p></div>';
  };

  SL.fail = function (err) {
    return '<div class="tip warn"><span class="ic">⚠</span><div>加载失败：' +
      SL.esc(err && err.message || err) + '<br>请检查网络连接后刷新页面重试。</div></div>';
  };
})();
