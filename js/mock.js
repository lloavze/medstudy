/* 医学学习站 · 模拟考试模块 v2（自由组卷）
   ------------------------------------------------------------------
   核心能力：
     · 跨科目自由组合出卷（科目 → 章节 → 每章题量）
     · 三种配额：各章均等 / 总数自动分配 / 手动逐章指定
     · 弱项加权（正确率低的章节自动多抽）
     · 图片题保底（识图科不做成纯文字卷）
     · 限时倒计时 / 到点自动交卷 / 交卷后按章节复盘

   数据：
     sl:exam    = 进行中的考试（刷新可续）
     sl:examLog = 已完成的考试记录
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  const SL = window.SL;
  const K = { EXAM: 'sl:exam', LOG: 'sl:examLog' };

  const EXAM = {
    id: null, startedAt: 0, deadline: 0, minutes: 0,
    ids: [], answers: {}, flags: {}, position: 0, finished: false,
    title: '', bank: '', timer: null,
    qmap: {}, weakChapter: null, seed: 0, plan: null, optOrder: {}
  };

  function read(key, dflt) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : dflt;
    } catch (e) { return dflt; }
  }
  function write(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }
  function rm(key) { try { localStorage.removeItem(key); } catch (e) {} }

  /* ================= 随机工具 ================= */

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  /** 稳定的伪随机（同一 seed 结果一致，用于可复现的组卷） */
  function seededShuffle(arr, seed) {
    const a = arr.slice();
    let state = (seed || 1) >>> 0;
    for (let i = a.length - 1; i > 0; i--) {
      state = (state + 0x6d2b79f5) | 0;
      let r = Math.imul(state ^ (state >>> 15), state | 1);
      r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
      const slot = Math.floor(((r ^ (r >>> 14)) >>> 0) / 0x100000000 * (i + 1));
      [a[i], a[slot]] = [a[slot], a[i]];
    }
    return a;
  }

  /* ================= 组卷引擎 ================= */

  /**
   * 抽题核心
   * @param buckets  [{ key, label, questions:[...] }]  各章节题池
   * @param opts    { count, weakWeight, imgRatio, seed, preferImg }
   * @returns { list, perBucket: {key: n}, weakUsed: [key] }
   *
   * 策略：
   *   1. 各桶按配额取题（配额由 allocate() 算好）
   *   2. 弱项桶（正确率最低）额外加权
   *   3. 图片题按 imgRatio 保底，避免全文字卷
   */
  function drawFromBuckets(buckets, opts) {
    const count = opts.count || 0;
    const seed = opts.seed || 1;
    const imgRatio = opts.imgRatio == null ? 0.5 : opts.imgRatio;
    const quota = opts.quota || {};          // { key: n }
    const weakKeys = opts.weakKeys || [];

    const picked = [];
    const used = {};
    const seen = {};
    const take = function (bucket, n) {
      if (n <= 0) return;
      const pool = seededShuffle(bucket.questions, seed + hashStr(bucket.key));
      let got = 0;
      for (const q of pool) {
        if (got >= n) break;
        if (seen[q.id]) continue;
        seen[q.id] = 1;
        picked.push(q);
        got++;
      }
      used[bucket.key] = (used[bucket.key] || 0) + got;
    };

    // 1) 按配额抽
    buckets.forEach(function (b) {
      take(b, quota[b.key] || 0);
    });

    // 2) 不足则按顺序补齐（哪个桶还有题就补哪个）
    if (picked.length < count) {
      for (const b of buckets) {
        if (picked.length >= count) break;
        const pool = seededShuffle(b.questions, seed + hashStr(b.key) + 7);
        for (const q of pool) {
          if (picked.length >= count) break;
          if (seen[q.id]) continue;
          seen[q.id] = 1;
          picked.push(q);
          used[b.key] = (used[b.key] || 0) + 1;
        }
      }
    }

    // 3) 图片题保底：如果图片题太少，从没被选中的题里换
    if (opts.preferImg && picked.length) {
      const imgTotal = picked.filter(function (q) { return SL.picMode(q) !== 'none'; }).length;
      const wantImg = Math.min(picked.length, Math.round(picked.length * imgRatio));
      if (imgTotal < wantImg) {
        const imgPool = [];
        buckets.forEach(function (b) {
          b.questions.forEach(function (q) {
            if (!seen[q.id] && SL.picMode(q) !== 'none') imgPool.push(q);
          });
        });
        const swapPool = seededShuffle(imgPool, seed + 31);
        let si = 0;
        for (let i = 0; i < picked.length && si < swapPool.length; i++) {
          if (SL.picMode(picked[i]) === 'none') {
            const q = swapPool[si++];
            const oldId = picked[i].id;
            seen[oldId] = 0;
            picked[i] = q;
            seen[q.id] = 1;
          }
        }
      }
    }

    return { list: seededShuffle(picked, seed + 99), perBucket: used, weakUsed: weakKeys };
  }

  /**
   * 生成选项乱序表：{ qid: [原下标顺序] }
   * 顺序敏感的题（含"以上各项""选项A"）不乱序 —— 否则答案会错。
   */
  function buildOptOrder(questions, seed, enabled) {
    const order = {};
    if (!enabled) return order;
    for (const q of questions) {
      if (!canShuffleOptions(q)) continue;
      const idxs = (q.options || []).map(function (_, i) { return i; });
      order[q.id] = seededShuffle(idxs, (seed || 1) + hashStr(q.id));
    }
    return order;
  }

  /** 顺序敏感的题不乱序选项（含"以上各项""选项A"等） */
  const ORDER_SENSITIVE = /(?:以上|上述|前述|下述)(?:各项|[全均都皆]|选项)|(?:前|后)(?:[一二三四五两]|\d)项|选项\s*[A-I]/;

  function canShuffleOptions(q) {
    const opts = q.options || [];
    if (opts.some(function (o) { return ORDER_SENSITIVE.test(o.text || ''); })) return false;
    const fields = [q.stem, q.summary].concat(opts.map(function (o) { return o.text; }));
    return !fields.some(function (f) {
      return typeof f === 'string' && ORDER_SENSITIVE.test(f);
    });
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /**
   * 配额分配
   * mode:
   *   'equal'  每章各出 n 题（总和 = 章数 × n）
   *   'total'  总共 count 题，按各章题量比例分配
   *   'manual' 每章手动指定
   */
  function allocate(buckets, opts) {
    const mode = opts.mode || 'equal';
    const quota = {};
    if (mode === 'manual') {
      Object.keys(opts.manual || {}).forEach(function (k) {
        quota[k] = Math.max(0, opts.manual[k] | 0);
      });
      return quota;
    }
    if (mode === 'total') {
      const total = opts.count || 0;
      const sum = buckets.reduce(function (a, b) { return a + b.questions.length; }, 0) || 1;
      let acc = 0;
      buckets.forEach(function (b, i) {
        if (i === buckets.length - 1) {
          quota[b.key] = Math.max(0, total - acc);
        } else {
          const n = Math.round(total * b.questions.length / sum);
          quota[b.key] = n;
          acc += n;
        }
      });
      return quota;
    }
    // equal：每章 n 题
    const n = opts.each || 10;
    buckets.forEach(function (b) { quota[b.key] = Math.min(n, b.questions.length); });
    return quota;
  }

  /** 找出最薄弱的桶（正确率最低，且做过 ≥5 题） */
  function weakBuckets(buckets, bank, limit) {
    const ans = SL.store.ansOf(bank);
    const stats = buckets.map(function (b) {
      let done = 0, right = 0;
      b.questions.forEach(function (q) {
        const a = ans[q.id];
        if (a && a.picked && a.picked.length) { done++; if (a.ok === true) right++; }
      });
      return { key: b.key, label: b.label, done: done, right: right,
               acc: done ? right / done : null };
    }).filter(function (s) { return s.done >= 5 && s.acc !== null; });
    stats.sort(function (a, b) { return a.acc - b.acc; });
    return stats.slice(0, limit || 2);
  }

  /* ================= 考试生命周期 ================= */

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'exam-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  /**
   * 开始考试
   * cfg: { buckets, mode, count, each, manual, minutes, title, bank,
   *        weakBoost, imgRatio, seed, preferImg }
   */
  /** 可判分：有选项且有标准答案（简答/填空不能进模拟考试） */
  function gradeable(q) {
    if (!q) return false;
    if (q.type === 'cloze' || q.type === 'short') return false;
    if (!Array.isArray(q.options) || q.options.length < 2) return false;
    if (!Array.isArray(q.answer) || !q.answer.length) return false;
    return true;
  }

  /**
   * 组卷计划（不改 EXAM，不落盘）：预览页和真正开考共用。
   * 同一份 cfg（同 buckets 顺序 + 同 quota + 同 seed）一定得到同一批题。
   */
  function plan(cfg) {
    /* keepMasteredInMock：设置里"模考是否抽已掌握的题"。
       以前这个开关只写不读。关掉时把已标掌握（mast=1）的题从抽题池里排掉，
       这样"模考只考还没掌握的"才真的成立。 */
    const dropMastered = (window.SL && SL.settings && SL.settings().keepMasteredInMock === false);
    let masteredDrop = 0;

    const buckets = (cfg.buckets || [])
      .map(function (b) {
        let pool = (b.questions || []).filter(gradeable);
        if (dropMastered && window.SL && SL.store3) {
          const before = pool.length;
          pool = pool.filter(function (q) {
            const r = SL.store3.get ? SL.store3.get(q.id) : null;
            return !(r && r.mast);
          });
          masteredDrop += before - pool.length;
        }
        return { key: b.key, label: b.label, questions: pool };
      })
      .filter(function (b) { return b.questions.length; });
    if (!buckets.length) return null;

    const seed = cfg.seed || (Date.now() % 2147483647);
    // 调用方（组卷页 / 只错题再考 / 练最弱那章）传了 quota 就按它来，
    // 并夹到真实题池大小；没传才按 mode 现算。
    let quota;
    if (cfg.quota && Object.keys(cfg.quota).length) {
      quota = {};
      buckets.forEach(function (b) {
        const want = (cfg.quota[b.key] != null) ? cfg.quota[b.key] : b.questions.length;
        quota[b.key] = Math.max(0, Math.min(want | 0, b.questions.length));
      });
    } else {
      quota = allocate(buckets, cfg);
    }

    // 弱项加权：最薄弱的章节额外加题（从其他章节匀过来）
    let weakKeys = [];
    if (cfg.weakBoost) {
      const weak = weakBuckets(buckets, cfg.bank || 'patho', 2);
      weakKeys = weak.map(function (w) { return w.key; });
      if (weakKeys.length) {
        const extra = weakKeys.map(function (k) {
          const b = buckets.find(function (x) { return x.key === k; });
          return b ? Math.min(b.questions.length - (quota[k] || 0), Math.ceil((cfg.count || 0) * 0.15)) : 0;
        });
        extra.forEach(function (n, i) {
          if (n > 0) quota[weakKeys[i]] = (quota[weakKeys[i]] || 0) + n;
        });
      }
    }

    const total = Object.keys(quota).reduce(function (a, k) { return a + quota[k]; }, 0);
    const r = drawFromBuckets(buckets, {
      count: total,
      quota: quota, seed: seed,
      imgRatio: cfg.imgRatio, preferImg: cfg.preferImg !== false,
      weakKeys: weakKeys
    });
    return {
      buckets: buckets, quota: quota, weakKeys: weakKeys, seed: seed,
      total: total, chosen: r.list, perBucket: r.perBucket,
      masteredDrop: masteredDrop
    };
  }

  function start(cfg) {
    const p = plan(cfg);
    if (!p) { SL.toast('选中的章节没有可出卷的题目（简答/填空题不参与模考）'); return false; }
    if (p.masteredDrop) SL.toast('已跳过 ' + p.masteredDrop + ' 道你标为「已掌握」的题');
    const chosen = p.chosen;
    if (!chosen.length) { SL.toast('这个范围内没有可用题目'); return false; }
    const quota = p.quota;
    const weakKeys = p.weakKeys;
    const seed = p.seed;

    EXAM.id = uid();
    EXAM.startedAt = Date.now();
    EXAM.minutes = cfg.minutes || 0;
    EXAM.deadline = EXAM.minutes ? EXAM.startedAt + EXAM.minutes * 60000 : 0;
    EXAM.ids = chosen.map(function (q) { return q.id; });
    EXAM.answers = {};
    EXAM.flags = {};
    EXAM.position = 0;
    EXAM.finished = false;
    EXAM.title = cfg.title || '模拟考试';
    EXAM.bank = cfg.bank || 'patho';
    // 跨科目组卷：每题真正所属的科目（结算时按这个写记录，不能全塞一个 bank）
    EXAM.bankOf = cfg.bankOf || null;
    EXAM.seed = seed;
    EXAM.weakChapter = weakKeys.length ? weakKeys[0] : null;
    EXAM.plan = { quota: quota, perBucket: p.perBucket, mode: cfg.mode };
    EXAM.qmap = {};
    chosen.forEach(function (q) { EXAM.qmap[q.id] = q; });
    EXAM.optOrder = buildOptOrder(chosen, seed, cfg.shuffleOptions !== false);

    save();
    startClock();
    return true;
  }

  function save() {
    write(K.EXAM, {
      id: EXAM.id, startedAt: EXAM.startedAt, deadline: EXAM.deadline,
      minutes: EXAM.minutes, ids: EXAM.ids, answers: EXAM.answers,
      position: EXAM.position, finished: EXAM.finished,
      flags: EXAM.flags || {},
      optOrder: EXAM.optOrder || {},
      title: EXAM.title, bank: EXAM.bank, seed: EXAM.seed, plan: EXAM.plan,
      bankOf: EXAM.bankOf || null,
      // 题目本体一起存：跳转后不依赖分片也能渲染（考试题可能不在当前分片里）
      questions: EXAM.ids.map(function (id) {
        const q = EXAM.qmap && EXAM.qmap[id];
        if (!q) return null;
        // 只留渲染与判分需要的字段，省空间
        return {
          id: q.id, stem: q.stem, options: q.options, answer: q.answer,
          multiple: q.multiple, chapter: q.chapter, section: q.section,
          type: q.type, analyses: q.analyses, summary: q.summary, explain: q.explain,
          image: q.image, imageOptions: q.imageOptions, imageKind: q.imageKind,
          imageRef: q.imageRef, source: q.source, extra: q.extra
        };
      }).filter(Boolean)
    });
  }

  function resume() {
    const d = read(K.EXAM, null);
    if (!d || !d.ids || !d.ids.length) return false;
    // 已交卷的残留状态不再恢复（否则进考场界面后点不动也交不了卷）
    if (d.finished) { clear(); return false; }
    EXAM.id = d.id; EXAM.startedAt = d.startedAt; EXAM.deadline = d.deadline;
    EXAM.minutes = d.minutes; EXAM.ids = d.ids; EXAM.answers = d.answers || {};
    EXAM.position = d.position || 0; EXAM.finished = !!d.finished;
    EXAM.flags = d.flags || {};
    EXAM.optOrder = d.optOrder || {};
    EXAM.title = d.title; EXAM.bank = d.bank; EXAM.seed = d.seed; EXAM.plan = d.plan;
    EXAM.bankOf = d.bankOf || null;
    // 读回题目本体（考试题可能不在当前分片里）
    EXAM.qmap = {};
    (d.questions || []).forEach(function (q) { EXAM.qmap[q.id] = q; });
    // 超时判定必须在状态恢复之后：否则 finish(true) 拿着空 EXAM 交卷
    if (EXAM.deadline && Date.now() >= EXAM.deadline) { finish(true); return false; }
    // 恢复后重新启动倒计时
    if (EXAM.deadline && !EXAM.finished) startClock();
    return true;
  }

  function clear() { rm(K.EXAM); }

  /* ================= 倒计时 ================= */

  function startClock() {
    stopClock();
    if (!EXAM.deadline) return;
    EXAM.timer = setInterval(tick, 500);
    tick();
  }
  function stopClock() {
    if (EXAM.timer) { clearInterval(EXAM.timer); EXAM.timer = null; }
  }
  function tick() {
    const els = document.querySelectorAll('[data-exam-clock]');
    if (!els.length) return;
    const left = Math.max(0, Math.ceil((EXAM.deadline - Date.now()) / 1000));
    // 分级：正常 / 最后 5 分钟（橙）/ 最后 1 分钟（红）
    const level = left <= 60 ? 'true' : left <= 300 ? 'warn' : 'false';
    els.forEach(function (el) {
      el.textContent = fmtTime(left);
      el.dataset.low = level;
      var box = el.closest('.exam-clock');
      if (box) box.dataset.low = level;
    });
    if (left <= 0) { stopClock(); finish(true); }
  }
  function fmtTime(sec) {
    const h = Math.floor(sec / 3600);
    const m = Math.floor(sec % 3600 / 60), s = sec % 60;
    if (h > 0) return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    return m + ':' + String(s).padStart(2, '0');
  }
  function usedTime() {
    if (!EXAM.startedAt) return '0:00';
    return fmtTime(Math.max(0, Math.floor((Date.now() - EXAM.startedAt) / 1000)));
  }

  /* ================= 作答与统计 ================= */

  function qAt(pos) { return EXAM.qmap ? EXAM.qmap[EXAM.ids[pos]] : null; }
  /** 取某题（考试题可能不在当前分片里，需要额外加载） */
  function qAtId(id) {
    if (!EXAM.qmap) EXAM.qmap = {};
    return EXAM.qmap[id] || null;
  }

  function select(idx) {
    const q = qAt(EXAM.position);
    if (!q || EXAM.finished) return;
    EXAM.answers[q.id] = idx;
    save();
  }

  /** 标记「稍后再做」（旗标） */
  function toggleFlag(qid) {
    if (EXAM.finished) return false;
    if (!EXAM.flags) EXAM.flags = {};
    if (EXAM.flags[qid]) { delete EXAM.flags[qid]; save(); return false; }
    EXAM.flags[qid] = 1;
    save();
    return true;
  }
  function isFlagged(qid) { return !!(EXAM.flags && EXAM.flags[qid]); }
  function flagCount() {
    return EXAM.flags ? Object.keys(EXAM.flags).length : 0;
  }

  /** 按章节统计得分（交卷复盘用） */
  function statsByChapter() {
    const map = {};
    EXAM.ids.forEach(function (id) {
      const q = qAtId(id);
      if (!q) return;
      const ch = q.chapter || '未分类';
      if (!map[ch]) map[ch] = { chapter: ch, total: 0, answered: 0, correct: 0 };
      map[ch].total++;
      const picked = EXAM.answers[id];
      if (picked === undefined) return;
      map[ch].answered++;
      const ans = (q.answer || []).map(function (k) { return keyOf(q, k); });
      if (ans.indexOf(keyOf(q, picked)) >= 0) map[ch].correct++;
    });
    return Object.keys(map).map(function (k) {
      const m = map[k];
      m.acc = m.answered ? Math.round(m.correct * 100 / m.answered) : 0;
      return m;
    }).sort(function (a, b) { return a.acc - b.acc; });
  }

  function stats() {
    let correct = 0, answered = 0;
    EXAM.ids.forEach(function (id) {
      if (EXAM.answers[id] === undefined) return;
      answered++;
      const q = qAtId(id);
      if (!q) return;
      const ans = (q.answer || []).map(function (k) { return keyOf(q, k); });
      if (ans.indexOf(keyOf(q, EXAM.answers[id])) >= 0) correct++;
    });
    return { total: EXAM.ids.length, answered: answered, correct: correct, wrong: answered - correct };
  }

  function keyOf(q, key) {
    const opts = q.options || [];
    if (typeof key === 'number') return key;
    const i = opts.findIndex(function (o) { return o.key === key; });
    if (i >= 0) return i;
    const s = String(key || '');
    if (/^[A-Za-z]$/.test(s)) return s.toUpperCase().charCodeAt(0) - 65;
    return -1;
  }
  function idxToKey(q, idx) {
    const o = (q.options || [])[idx];
    if (o) return o.key || String.fromCharCode(65 + idx);
    return String.fromCharCode(65 + (idx || 0));
  }

  /* ================= 交卷 ================= */

  function finish(timedOut) {
    if (EXAM.finished) return;
    const v = stats();
    const unanswered = v.total - v.answered;
    // 到点自动交卷不打断（规则在组卷页已写明）；手动交卷才确认
    if (!timedOut && unanswered > 0) {
      if (!confirmLeave(unanswered)) return;
    }
    stopClock();
    EXAM.finished = true;

    const items = EXAM.ids.map(function (id) {
      const q = qAtId(id);
      const picked = EXAM.answers[id];
      const ok = picked !== undefined && q
        ? (q.answer || []).map(function (k) { return keyOf(q, k); }).indexOf(keyOf(q, picked)) >= 0
        : false;
      return { qid: id, picked: picked, ok: ok, chapter: q ? (q.chapter || '未分类') : '' };
    });

    // 写入 sl:ans（带 mode:'exam'），学习记录页统一可见
    // 同时写 store3：模考的错题以前不进错题本、也不进今日复习，
    // 因为这里只碰了 sl:ans，v3 记录表要等用户去开错题本/复习页才被动补。
    try {
      const all = read('sl:ans', {});
      const bankOf = function (qid) {
        return (EXAM.bankOf && EXAM.bankOf[qid]) || EXAM.bank;
      };
      items.forEach(function (it) {
        const q = qAtId(it.qid);
        if (!q) return;
        // 未作答的题不写记录：否则会变成一条"答错"拉低正确率、塞满错题本
        if (it.picked === undefined) return;
        const b = bankOf(it.qid);
        if (!all[b]) all[b] = {};
        const key = [idxToKey(q, it.picked)];
        const list = Array.isArray(all[b][it.qid]) ? all[b][it.qid] : [];
        list.push({ picked: key, ok: it.ok, t: Date.now(), mode: 'exam' });
        all[b][it.qid] = list;
      });
      write('sl:ans', all);

      if (window.SL && SL.store3) {
        items.forEach(function (it) {
          const q = qAtId(it.qid);
          if (!q || it.picked === undefined) return;
          SL.store3.recordAnswer(q, it.ok === true, bankOf(it.qid), Date.now());
        });
      }
    } catch (e) { /* 存储失败不影响交卷 */ }

    const log = read(K.LOG, []);
    log.unshift({
      id: EXAM.id, at: Date.now(), total: v.total, correct: v.correct,
      duration: Math.floor((Date.now() - EXAM.startedAt) / 1000),
      timedOut: !!timedOut, title: EXAM.title, items: items,
      byChapter: statsByChapter()
    });
    write(K.LOG, log.slice(0, 50));
    clear();

    if (window.SLMock && SLMock.onFinish) SLMock.onFinish(v, timedOut, items);
  }

  function confirmLeave(unanswered) {
    if (window.__mockConfirmResult !== undefined) {
      const r = window.__mockConfirmResult;
      window.__mockConfirmResult = undefined;
      return r;
    }
    return window.confirm('还有 ' + unanswered + ' 道题未作答。现在交卷？未答题计 0 分。');
  }

  function history() { return read(K.LOG, []); }
  function clearHistory() { rm(K.LOG); }

  /* ================= 导出 ================= */

  window.SLMock = {
    EXAM: EXAM,
    start: start, plan: plan, resume: resume, clear: clear,
    select: select, finish: finish,
    toggleFlag: toggleFlag, isFlagged: isFlagged, flagCount: flagCount,
    stats: stats, statsByChapter: statsByChapter,
    history: history, clearHistory: clearHistory,
    shuffle: shuffle, seededShuffle: seededShuffle,
    buildOptOrder: buildOptOrder, canShuffleOptions: canShuffleOptions,
    drawFromBuckets: drawFromBuckets, allocate: allocate,
    weakBuckets: weakBuckets,
    idxToKey: idxToKey, keyOf: keyOf,
    qAt: qAt, qAtId: qAtId,
    fmtTime: fmtTime, usedTime: usedTime,
    onFinish: null
  };
})();
