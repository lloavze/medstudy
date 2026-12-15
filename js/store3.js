/* 医学学习站 · 学习记录核心（v3 数据模型）
   ==================================================================
   设计原则（来自成熟刷题产品的实践）：
     1. **单一数据源**：所有记录存在 sl:v3:rec 一张表里，一题一条记录。
        错题、收藏、已掌握都是这条记录上的**字段**，不是三套独立存储。
        → 从根上消除「侧栏 16、页面 0」这种口径不一致。
     2. **绝不物理删除**：只能标记（mast=1 已掌握 / orphan=1 找不到题目）。
     3. **题号稳定**：id 用内容哈希，题库重建也不变；旧 id 永久留在 legacyIds。
     4. **统计只有一个出口**：SL.stat() 返回全部数字，任何页面不得自己遍历算。
     5. **迁移前必备份**，迁移失败自动回滚。

   数据模型（sl:v3:rec）：
     {
       "<id>": {
         id, legacyIds: [],      // 旧题号，用于追溯
         n, nw,                  // 作答次数 / 答错次数
         ok,                     // 最近一次是否答对
         first,                  // 首次是否答对（正确率口径）
         box,                    // Leitner 盒 0..5
         due,                    // 到期时间戳
         last,                   // 最近作答时间
         mk,                     // 收藏 1/0
         mast,                   // 已掌握 1/0
         orphan,                 // 题库里找不到此题
         bank,                   // 所属科目
         t                       // 记录更新时间
       }
     }

   派生规则：
     错题   = nw > 0 && !mast && !orphan
     收藏   = mk === 1 && !orphan
     待复习 = !mast && !orphan && due <= 今天 0 点
     已刷   = 有记录且 n > 0
     正确率 = first===1 的条数 / 已刷题数（首次作答正确率）
   ================================================================== */
(function () {
  'use strict';

  const SL = window.SL;
  if (!SL) return;

  const K = {
    rec: 'sl:v3:rec',        // 主记录表
    meta: 'sl:v3:meta',      // { schemaVersion, updatedAt }
    backup: 'sl:v3:backup'   // 最近一次迁移前的完整快照
  };
  const SCHEMA = 3;
  /**
   * SuperMemo 2 (SM-2) 标准间隔重复算法
   * 参考实现：VienDinhCom/supermemo (336⭐, MIT)
   *   https://github.com/VienDinhCom/supermemo
   *
   * 字段：interval（天）、repetition（连续答对次数）、efactor（难度因子 1.3~2.5）
   * 评分映射（0-5）：
   *   答对且快  → 5（完美）
   *   答对      → 4（犹豫）
   *   答错      → 2（没想起来）
   *
   * 规则：
   *   grade >= 3 → 答对，repetition+1
   *     rep 0 → interval=1
   *     rep 1 → interval=6
   *     rep>=2 → interval = round(interval * efactor)
   *   grade < 3  → 答错，repetition=0，interval=1（明天再来）
   *   efactor += 0.1 - (5-grade)*(0.08 + (5-grade)*0.02)，下限 1.3
   */
  function sm2(item, grade) {
    let interval, repetition, efactor;
    if (grade >= 3) {
      if (item.repetition === 0) { interval = 1; repetition = 1; }
      else if (item.repetition === 1) { interval = 6; repetition = 2; }
      else {
        interval = Math.round(item.interval * item.efactor);
        repetition = item.repetition + 1;
      }
    } else {
      interval = 1;
      repetition = 0;
    }
    efactor = item.efactor + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02));
    if (efactor < 1.3) efactor = 1.3;
    if (efactor > 2.5) efactor = 2.5;   // 上限，防止间隔爆炸
    return { interval: interval, repetition: repetition, efactor: efactor };
  }

  /** 新卡片的初始 SM-2 状态 */
  function sm2Init() {
    return { interval: 0, repetition: 0, efactor: 2.5 };
  }

  function readRaw(k, d) {
    try {
      const v = localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch (e) { return d; }
  }
  function writeRaw(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { console.warn('[SL3] 写入失败', k, e); return false; }
  }

  /** 今天 0 点（日粒度比较，避免同一天内数字抖动） */
  function startOfToday(now) {
    const d = new Date(now || Date.now());
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /* ================= 记录表读写 ================= */

  let REC = null;           // 内存缓存
  let dirty = false;

  function load() {
    if (REC) return REC;
    REC = readRaw(K.rec, null) || {};
    return REC;
  }
  function save() {
    dirty = false;
    return writeRaw(K.rec, REC || {});
  }

  /**
   * 丢弃内存缓存，下次访问重新从 localStorage 读。
   * 重置/导入/外部改库之后必须调用，否则内存里的旧记录会在下一次 save()
   * 时把刚清空的数据整份写回去（表现为「恢复出厂后又活了」）。
   */
  function reload() {
    REC = null;
    _statCache = null;
    clearAliasCache();
    return load();
  }

  /** 取一条记录（不存在返回 null，不自动创建） */
  function get(id) {
    return load()[id] || null;
  }

  /** 取或建一条记录 */
  function ensure(id, bank) {
    const R = load();
    if (!R[id]) {
      R[id] = { id: id, legacyIds: [], n: 0, nw: 0, ok: null, first: null,
                box: 0, due: 0, last: 0, mk: 0, mast: 0, orphan: 0,
                interval: 0, repetition: 0, efactor: 2.5, correctStreak: 0,
                bank: bank || '', brief: null, t: Date.now() };
      dirty = true;
    } else if (bank && !R[id].bank) {
      R[id].bank = bank;
    }
    return R[id];
  }

  /**
   * 生成题目的精简快照（存进记录里）。
   * 目的：复习页/错题本显示列表时**不用再拉题库**（原来要拉 110 个分片 6.5MB）。
   * 只存展示必需的字段，一题约 200~400 字节。
   */
  function buildBrief(q, bank) {
    if (!q || !q.id) return null;
    const opts = (q.options || []).map(function (o) {
      return { k: o.key || '', t: String(o.text || '').slice(0, 40) };
    });
    return {
      s: String(q.stem || '').slice(0, 120),   // 题干
      c: q.chapter || '',                       // 章节
      b: bank || '',                            // 科目
      o: opts,                                  // 选项（截断）
      a: (q.answer || []).slice(0, 4),          // 答案
      i: q.image || q.imageRef || '',           // 是否有图
      m: q.multiple ? 1 : 0,
      ty: q.type || 'mcq',                      // 题型（错题本据此决定渲染选项还是解析）
      ex: String(q.explain || '').slice(0, 200),// 解析（错题本省略拉题库）
      tk: q.section || ''                       // 小节（识图题的「四图/配对」靠它区分）
    };
  }

  /** 把 brief 写进记录（若还没有） */
  function attachBrief(q, bank) {
    if (!q || !q.id) return;
    const r = load()[q.id];
    if (!r) return;
    if (!r.brief) {
      r.brief = buildBrief(q, bank || r.bank);
      dirty = true;
    }
  }

  /* ================= 写入操作 ================= */

  /**
   * 记录一次作答。
   * @param q      题目对象（需要 id）
   * @param ok     本次是否答对：true / false 才算一次判分作答；
   *               null / undefined 表示「只是看了一下答案」（填空、简答的"看答案"，
   *               或题库缺参考答案），这种只加浏览计数 nr，不动 n/nw/first/间隔，
   *               否则会把看答案记成答错、拉低正确率、把题塞进错题本。
   * @param bank   科目 slug
   * @param at     时间戳（默认现在）
   */
  function recordAnswer(q, ok, bank, at) {
    if (!q || !q.id) return null;
    const now = at || Date.now();
    const r = ensure(q.id, bank);
    if (!r.brief && q.stem) r.brief = buildBrief(q, bank);
    r.last = now;
    r.bank = bank || r.bank || '';

    // ---- 未判分：只记浏览，不影响任何统计口径 ----
    if (ok !== true && ok !== false) {
      r.nr = (r.nr || 0) + 1;
      r.t = now;
      dirty = true;
      save();
      emit();
      return r;
    }

    r.n = (r.n || 0) + 1;
    if (!ok) r.nw = (r.nw || 0) + 1;
    if (r.first === null || r.first === undefined) r.first = ok ? 1 : 0;
    r.ok = ok ? 1 : 0;

    // SM-2 间隔重复：答对按 efactor 拉长间隔，答错回到 1 天
    const cur = {
      interval: r.interval || 0,
      repetition: r.repetition || 0,
      efactor: r.efactor || 2.5
    };
    const grade = ok ? 4 : 2;          // 答对=4（犹豫），答错=2（没想起来）
    const nx = sm2(cur, grade);
    r.interval = nx.interval;
    r.repetition = nx.repetition;
    r.efactor = nx.efactor;
    // box 保留兼容（老数据用），映射成 0-5 供旧代码读
    r.box = Math.min(5, Math.max(0, Math.round(Math.log2(Math.max(1, r.interval)))));
    r.due = startOfToday(now) + r.interval * 86400000;

    // 错题状态机（参考 SolitaryStarCircling/BeBetter 的 useWrongStore + margrop/wrong-notebook）
    //   correctStreak：连续答对次数
    //   nw：累计答错次数（只增不减，用于"顽固错题"排序）
    // 规则：连续答对 3 次 且 SM-2 repetition>=2 才标记掌握（移出错题本）
    //   —— 不用"答对一次就移出"，那样会丢掉 nw，做不了顽固错题排序
    if (r.correctStreak === undefined || r.correctStreak === null) r.correctStreak = 0;
    if (ok) r.correctStreak = r.correctStreak + 1;
    else r.correctStreak = 0;
    // autoRemoveWrong=true（默认）：连续答对 3 次 + 足够间隔才移出错题本
    // autoRemoveWrong=false：答错一次就一直留在错题本，直到用户手动标掌握
    const autoRemove = !(window.SL && SL.settings && SL.settings().autoRemoveWrong === false);
    if (ok && r.nw > 0 && r.correctStreak >= 3 && r.repetition >= 2) {
      if (autoRemove) r.mast = 1;
    }
    // 再次答错 → 取消掌握，回到错题本
    if (!ok && r.mast) r.mast = 0;
    r.t = now;

    dirty = true;
    save();
    emit();
    return r;
  }

  /** 收藏开关 */
  function toggleMark(q, bank) {
    if (!q || !q.id) return false;
    const r = ensure(q.id, bank);
    if (!r.brief && q.stem) r.brief = buildBrief(q, bank);
    r.mk = r.mk ? 0 : 1;
    r.t = Date.now();
    save(); emit();
    return !!r.mk;
  }
  function isMarked(id) {
    const r = get(id);
    return !!(r && r.mk);
  }

  /** 已掌握开关（手动移出错题本） */
  function setMastered(id, on) {
    const r = get(id);
    if (!r) return false;
    r.mast = on ? 1 : 0;
    r.t = Date.now();
    save(); emit();
    return !!r.mast;
  }

  /**
   * 用剩余作答历史重建一条记录（撤销 / 删掉某次作答后调用）。
   * 保留 mk / mast / brief / bank，重算 n / nw / first / ok / 间隔状态。
   */
  function rebuildFromHistory(q, bank, hist) {
    if (!q || !q.id) return null;
    const list = Array.isArray(hist) ? hist : [];
    const R = load();
    let r = R[q.id];
    if (!list.length) {
      // 全部撤销了：保留收藏/掌握，其余归零
      if (!r) return null;
      r.n = 0; r.nw = 0; r.ok = null; r.first = null;
      r.interval = 0; r.repetition = 0; r.efactor = 2.5; r.correctStreak = 0;
      r.box = 0; r.due = 0; r.last = 0; r.t = Date.now();
      save(); emit();
      return r;
    }
    if (!r) r = ensure(q.id, bank);
    if (!r.brief && q.stem) r.brief = buildBrief(q, bank);
    let n = 0, nw = 0, first = null, last = 0, lastOk = null;
    list.forEach(function (h) {
      if (!h || typeof h !== 'object') return;
      if (h.t && h.t > last) last = h.t;
      if (h.ok !== true && h.ok !== false) return;
      n++;
      if (h.ok === false) nw++;
      if (first === null) first = h.ok ? 1 : 0;
      lastOk = h.ok ? 1 : 0;
    });
    r.n = n; r.nw = nw; r.first = first; r.ok = lastOk; r.last = last;
    if (bank) r.bank = bank;
    r.repetition = nw > 0 ? 0 : Math.min(2, Math.floor(n / 2));
    r.interval = r.repetition === 0 ? 1 : (r.repetition === 1 ? 1 : 6);
    r.efactor = Math.max(1.3, 2.5 - nw * 0.15);
    r.box = Math.min(5, Math.max(0, Math.round(Math.log2(Math.max(1, r.interval)))));
    r.due = startOfToday(last || Date.now()) + r.interval * 86400000;
    // 撤销后 nw 归零了就别再算错题
    if (!nw) r.mast = r.mast ? 1 : 0;
    r.t = Date.now();
    save(); emit();
    return r;
  }

  /* ================= 派生判断 ================= */

  function isWrong(r) {
    return !!r && (r.nw || 0) > 0 && !r.mast && !r.orphan;
  }
  function isMarkedRec(r) {
    return !!r && r.mk === 1 && !r.orphan;
  }
  function isDue(r, today) {
    if (!r || r.mast || r.orphan) return false;
    if (!r.n) return false;                       // 没做过的不算复习
    const t = (today == null ? startOfToday() : today);
    // 严格日粒度：due <= 今天0点 即到期（due 为 0 = 立即可复习）
    return (r.due || 0) <= t;
  }
  function isAnswered(r) {
    return !!r && (r.n || 0) > 0;
  }

  /* ================= 统计（唯一出口） ================= */

  let _statCache = null;
  function emit() {
    _statCache = null;
    try {
      window.dispatchEvent(new CustomEvent('sl:store-change'));
    } catch (e) {}
  }

  /**
   * 全站统计。所有页面（侧栏徽标、首页、错题本、复习页）都必须用这个，
   * 不许自己遍历算 —— 这是「数字不一致」的根治办法。
   */
  function stat() {
    if (_statCache) return _statCache;
    const R = load();
    const today = startOfToday();
    let wrong = 0, marked = 0, due = 0, answered = 0, firstOk = 0, orphan = 0, mastered = 0;
    let lastOk = 0;
    const byBank = {};

    for (const id in R) {
      const r = R[id];
      if (r.orphan) { orphan++; continue; }
      if (isAnswered(r)) answered++;
      if (r.first === 1) firstOk++;
      if (r.ok === 1) lastOk++;
      if (isWrong(r)) wrong++;
      if (isMarkedRec(r)) marked++;
      if (isDue(r, today)) due++;
      if (r.mast) mastered++;
      if (isAnswered(r) || isMarkedRec(r)) {
        const b = r.bank || '';
        if (!byBank[b]) byBank[b] = { answered: 0, right: 0, wrong: 0, marked: 0, due: 0 };
        if (isAnswered(r)) byBank[b].answered++;
        if (r.ok === 1) byBank[b].right++;
        if (isWrong(r)) byBank[b].wrong++;
        if (isMarkedRec(r)) byBank[b].marked++;
        if (isDue(r, today)) byBank[b].due++;
      }
    }

    // 待复习 = 错题 ∪ 收藏 ∪ 到期（去重）——与复习页「待复习」口径一致
    let pending = 0;
    for (const id in R) {
      const r = R[id];
      if (r.orphan) continue;
      if (isWrong(r) || isMarkedRec(r) || isDue(r, today)) pending++;
    }

    _statCache = {
      total: Object.keys(R).length,
      pending: pending,
      wrong: wrong, marked: marked, due: due,
      answered: answered, mastered: mastered, orphan: orphan,
      // done / right / accuracy 三个字段是给「科目进度」用的，口径统一在这里：
      //   done      = 已判分作答过的题数（不含只勾选没提交的）
      //   right     = 最近一次答对
      //   accuracy  = 首次作答正确率（写进错题本/复习页说明里那个口径）
      done: answered,
      right: lastOk,
      accuracy: answered ? Math.round(firstOk * 100 / answered) : 0,
      lastAccuracy: answered ? Math.round(lastOk * 100 / answered) : 0,
      byBank: byBank,
      today: today
    };
    return _statCache;
  }

  /* ================= 列表查询 ================= */

  /**
   * 按条件取记录列表（已按优先级排序）。
   * opts: { type:'wrong'|'marked'|'due'|'all', bank, limit, sort }
   */
  function list(opts) {
    opts = opts || {};
    const R = load();
    const today = startOfToday();
    const type = opts.type || 'all';
    const out = [];

    for (const id in R) {
      const r = R[id];
      if (r.orphan) continue;
      if (opts.bank && r.bank !== opts.bank) continue;
      let hit = false;
      if (type === 'wrong') hit = isWrong(r);
      else if (type === 'marked') hit = isMarkedRec(r);
      else if (type === 'due') hit = isDue(r, today);
      else hit = isAnswered(r) || isMarkedRec(r);
      if (hit) out.push(r);
    }

    // 排序（参考 IELTS-practice 的 reviewQueueComparator）：
    //   ① 已到期的优先 ② 错得多的优先（顽固错题） ③ 间隔短的优先 ④ 最近做过的优先
    out.sort(function (a, b) {
      const ad = a.due || 0, bd = b.due || 0;
      if (ad !== bd) return ad - bd;
      if ((b.nw || 0) !== (a.nw || 0)) return (b.nw || 0) - (a.nw || 0);
      if ((a.interval || 0) !== (b.interval || 0)) return (a.interval || 0) - (b.interval || 0);
      return (b.last || 0) - (a.last || 0);
    });

    return opts.limit ? out.slice(0, opts.limit) : out;
  }

  /* ================= 题号别名表（抗题库 id 漂移） =================
     参考：sallowayma-git/IELTS-practice (2480⭐, GPL-3.0) 的 RETIRED_EXAM_IDS 设计
     —— 老题号永远能解析到新题号，只增不删，不参与列表枚举。

     为什么必须有：题库每次重建 id 都会变，老记录就成了孤儿。
     别名表让"老 id → 新 id"的映射永久留存，任何读取路径都先过 resolver。 */

  const ALIAS_KEY = 'sl:v3:alias';

  function loadAlias() {
    return readRaw(ALIAS_KEY, {}) || {};
  }

  /** 记录一条别名（只增不删；已有映射不覆盖） */
  function addAlias(oldId, newId) {
    if (!oldId || !newId || oldId === newId) return false;
    const a = loadAlias();
    if (a[oldId]) return false;          // 已有映射，不覆盖（防止链式污染）
    a[oldId] = newId;
    writeRaw(ALIAS_KEY, a);
    return true;
  }

  /** 批量写入别名 */
  function addAliases(map) {
    const a = loadAlias();
    let n = 0;
    for (const oldId in map) {
      const newId = map[oldId];
      if (!oldId || !newId || oldId === newId) continue;
      if (a[oldId]) continue;
      a[oldId] = newId;
      n++;
    }
    if (n) writeRaw(ALIAS_KEY, a);
    return n;
  }

  /** 解析题号：老 id → 当前 id（带缓存，防循环） */
  const _aliasCache = {};
  function resolveId(id) {
    let cur = String(id || '');
    if (!cur) return cur;
    if (_aliasCache[cur]) return _aliasCache[cur];
    const a = loadAlias();
    const seen = {};
    while (cur && !seen[cur]) {
      seen[cur] = 1;
      if (!a[cur]) break;
      cur = a[cur];
    }
    _aliasCache[id] = cur;
    return cur;
  }

  /** 清空别名缓存（题库重新加载后调用） */
  function clearAliasCache() {
    for (const k in _aliasCache) delete _aliasCache[k];
  }

  /* ================= 迁移（v1/v2 → v3） ================= */

  /**
   * 把旧格式（sl:ans / sl:mark / sl:known）迁到 v3 记录表。
   * 铁律：迁移前备份；只新增不删除；找不到题目的标记 orphan 而不是丢弃。
   */
  function migrateFromLegacy(idToBank) {
    const ans = readRaw('sl:ans', {}) || {};
    const mark = readRaw('sl:mark', {}) || {};
    const known = readRaw('sl:known', {}) || {};
    const R = load();
    let added = 0, merged = 0;
    // ⚠ 铁律：已经存在的 v3 记录**绝不重算判定字段**。
    // 以前这里对每条记录都重写 repetition/interval/due，导致每次打开
    // 错题本/复习页/首页都把 SM-2 进度打回「1 天」，答对的题天天到期。
    // 现在只为「v3 里还没有」的题目建记录，已有的最多补空 bank 字段。

    // 幂等保证：旧数据永远不删，每次调用都会补齐新表里缺的
    // （之前用 meta 做守卫，一旦某次没读到数据就永久跳过，导致丢数据）

    const toList = function (v) {
      if (Array.isArray(v)) return v;
      if (v && typeof v === 'object') return [v];
      return [];
    };

    // 作答记录
    for (const bank in ans) {
      const rec = ans[bank] || {};
      for (const id in rec) {
        const hist = toList(rec[id]);
        if (!hist.length) continue;

        // 只认「真正判过分」的条目：老数据里的 _sel（多选勾选中间态）和
        // ok=null（看答案）不算作答，否则迁移会把复习一遍记成答错。
        let n = 0, nw = 0, first = null, last = 0, lastOk = null;
        hist.forEach(function (h) {
          if (!h || typeof h !== 'object') return;
          if (h.t && h.t > last) last = h.t;
          if (h.ok !== true && h.ok !== false) return;
          n++;
          if (h.ok === false) nw++;
          if (first === null) first = h.ok ? 1 : 0;
          lastOk = h.ok ? 1 : 0;
        });
        if (!n) continue;              // 全是勾选/看答案，没有可迁移的判分记录

        const b = (idToBank && idToBank[id]) || bank;
        let r = R[id];
        if (r) {
          // 已有记录：只补空字段，判定与间隔状态一个字都不动
          if (!r.bank && b) r.bank = b;
          merged++;
          continue;
        }

        r = { id: id, legacyIds: [], n: n, nw: nw, ok: lastOk, first: first,
              box: 0, due: 0, last: last, mk: 0, mast: 0, orphan: 0,
              interval: 0, repetition: 0, efactor: 2.5, correctStreak: 0,
              bank: b, brief: null, t: Date.now() };
        // 首次建记录时按历史粗算一次间隔（之后由 recordAnswer 维护）
        r.repetition = nw > 0 ? 0 : Math.min(2, Math.floor(n / 2));
        r.interval = nw > 0 ? 1 : (r.repetition === 0 ? 1 : (r.repetition === 1 ? 1 : 6));
        r.efactor = Math.max(1.3, 2.5 - nw * 0.15);
        r.box = Math.min(5, Math.max(0, Math.round(Math.log2(Math.max(1, r.interval)))));
        r.due = startOfToday(last || Date.now()) + r.interval * 86400000;
        R[id] = r;
        added++;
      }
    }

    // 收藏
    for (const bank in mark) {
      (mark[bank] || []).forEach(function (id) {
        const r = R[id];
        if (r) { r.mk = 1; }
        else {
          R[id] = { id: id, legacyIds: [], n: 0, nw: 0, ok: null, first: null,
                    box: 0, due: 0, last: 0, mk: 1, mast: 0, orphan: 0,
                    bank: (idToBank && idToBank[id]) || bank, t: Date.now() };
          added++;
        }
      });
    }

    // 已熟悉 → mast
    for (const bank in known) {
      (known[bank] || []).forEach(function (id) {
        const r = R[id];
        if (r) r.mast = 1;
      });
    }

    if (added) { save(); _statCache = null; }
    // meta 只记录状态，不作为"跳过迁移"的依据
    writeRaw(K.meta, {
      schemaVersion: SCHEMA,
      updatedAt: Date.now(),
      lastMigrateCheck: Date.now(),
      lastMigrateAdded: added
    });
    return { added: added, merged: merged, total: Object.keys(R).length };
  }

  /**
   * 单条记录解除孤儿标记（数据救援救回来之后调用）。
   * 之前根本没有"取消孤儿"的入口，一次分片加载失败就会让一批题永久消失。
   */
  function clearOrphan(id) {
    const r = get(id);
    if (!r || !r.orphan) return false;
    r.orphan = 0;
    r.t = Date.now();
    save(); _statCache = null;
    return true;
  }

  /** 标记题库里找不到的记录（不删除） */
  function markOrphans(idSet) {
    const R = load();
    let n = 0;
    for (const id in R) {
      const missing = !idSet[id];
      if (missing && !R[id].orphan) { R[id].orphan = 1; n++; }
      else if (!missing && R[id].orphan) { R[id].orphan = 0; n++; }
    }
    if (n) save();
    return n;
  }

  /* ================= 备份 / 恢复 ================= */

  function backup(tag) {
    const snap = {
      at: Date.now(),
      tag: tag || 'manual',
      rec: readRaw(K.rec, null),
      ans: readRaw('sl:ans', null),
      mark: readRaw('sl:mark', null),
      known: readRaw('sl:known', null)
    };
    // 当前备份（会被覆盖）
    writeRaw(K.backup, snap);
    // 历史备份：保留最近 5 份，永不覆盖（防止某次坏数据把唯一备份冲掉）
    try {
      const hist = readRaw('sl:v3:backup-history', []) || [];
      // 只在有实际内容时存历史
      const hasData = (snap.rec && Object.keys(snap.rec).length) ||
                      (snap.ans && Object.keys(snap.ans).length) ||
                      (snap.mark && Object.keys(snap.mark).length);
      if (hasData) {
        hist.unshift({ at: snap.at, tag: snap.tag, rec: snap.rec, ans: snap.ans,
                       mark: snap.mark, known: snap.known });
        writeRaw('sl:v3:backup-history', hist.slice(0, 5));
      }
    } catch (e) {}
    return snap;
  }

  /** 列出历史备份 */
  function backupHistory() {
    const h = readRaw('sl:v3:backup-history', []) || [];
    return h.map(function (x) {
      const recN = x.rec ? Object.keys(x.rec).length : 0;
      const ansN = x.ans ? Object.keys(x.ans).reduce(function (a, b) {
        return a + Object.keys(x.ans[b] || {}).length;
      }, 0) : 0;
      const markN = x.mark ? Object.keys(x.mark).reduce(function (a, b) {
        return a + (x.mark[b] || []).length;
      }, 0) : 0;
      return { at: x.at, tag: x.tag, rec: recN, ans: ansN, mark: markN };
    });
  }

  /** 从历史备份恢复（index 0 = 最近） */
  function restoreHistory(index) {
    const h = readRaw('sl:v3:backup-history', []) || [];
    const snap = h[index || 0];
    if (!snap) return false;
    if (snap.rec) writeRaw(K.rec, snap.rec);
    if (snap.ans) writeRaw('sl:ans', snap.ans);
    if (snap.mark) writeRaw('sl:mark', snap.mark);
    if (snap.known) writeRaw('sl:known', snap.known);
    REC = null; _statCache = null;
    return true;
  }
  function restore() {
    const snap = readRaw(K.backup, null);
    if (!snap) return false;
    if (snap.rec) writeRaw(K.rec, snap.rec);
    if (snap.ans) writeRaw('sl:ans', snap.ans);
    if (snap.mark) writeRaw('sl:mark', snap.mark);
    if (snap.known) writeRaw('sl:known', snap.known);
    REC = null; _statCache = null;
    return true;
  }
  function lastBackup() {
    return readRaw(K.backup, null);
  }


  /**
   * 首次使用 v3 时立刻备份一次旧数据（无论后续是否迁移）。
   * 只在"从未备份过且存在旧格式数据"时执行，不会覆盖用户后来的备份。
   */
  function autoBackupOnce() {
    try {
      const cur = readRaw(K.backup, null);
      // 已有备份且里面有数据 → 不重复备份
      if (cur && ((cur.rec && Object.keys(cur.rec).length) ||
                  (cur.ans && Object.keys(cur.ans).length))) return false;
      const hasOld = localStorage.getItem('sl:ans') || localStorage.getItem('sl:mark')
                     || localStorage.getItem('sl:known');
      if (!hasOld) return false;
      backup('auto-first-run');
      return true;
    } catch (e) { return false; }
  }

  /**
   * 历史数据归科（一次性修复）。
   *
   * 背景：v20 的 quiz.html 把作答记录的 bank 硬编码成 'patho'，导致所有科目的
   * 记录都被记到病理学名下。错题本/复习页拿 bank 去对应科目的章节分片里找题号，
   * 找不到就标 orphan 永久隐藏 —— 这是"记录还在、错题本是空的"的根因。
   *
   * 这里按「题号 → 真实科目」索引把记录挪回正确的科目，并解除误标的 orphan。
   * 只在本地跑一次，跑完写一个标记位；索引拿不到就静默跳过，绝不动数据。
   *
   * @param {Object} idToBank  { 题号: 科目slug }
   * @returns {{moved:number, unorphaned:number, skipped:boolean}}
   */
  function rehomeBanks(idToBank) {
    const done = readRaw('sl:v3:rehome', null);
    if (done && done.at) return { moved: 0, unorphaned: 0, skipped: true };
    if (!idToBank || !Object.keys(idToBank).length) {
      return { moved: 0, unorphaned: 0, skipped: true };
    }
    // 先丢内存缓存：保证读到的是 localStorage 里的最新数据，
    // 而不是本页早先加载时缓存下来的旧快照。
    reload();
    const R = load();
    let moved = 0, unorphaned = 0;
    for (const id in R) {
      const r = R[id];
      const real = idToBank[id];
      if (!real) continue;                       // 当前题库里没有这个题号，交给孤儿机制
      if (r.bank !== real) { r.bank = real; moved++; }
      // 误标成孤儿的（题在库里、只是 bank 错了）解掉
      if (r.orphan) { r.orphan = 0; unorphaned++; }
      r.t = Date.now();
    }
    // sl:ans / sl:mark / sl:known 这三张老表的分组键也一并纠正
    ['sl:ans', 'sl:mark', 'sl:known'].forEach(function (key) {
      const all = readRaw(key, null);
      if (!all || typeof all !== 'object') return;
      const next = {};
      for (const oldBank in all) {
        const bag = all[oldBank];
        if (!bag) continue;
        const ids = Array.isArray(bag) ? bag : Object.keys(bag);
        ids.forEach(function (qid) {
          const real = idToBank[qid] || oldBank;
          if (Array.isArray(bag)) {
            if (!next[real]) next[real] = [];
            if (next[real].indexOf(qid) < 0) next[real].push(qid);
          } else {
            if (!next[real]) next[real] = {};
            next[real][qid] = bag[qid];
          }
        });
      }
      writeRaw(key, next);
    });
    writeRaw('sl:v3:rehome', { at: Date.now(), moved: moved, unorphaned: unorphaned });
    if (moved || unorphaned) { save(); _statCache = null; }
    return { moved: moved, unorphaned: unorphaned, skipped: false };
  }

  /* ================= 导出 ================= */

  SL.store3 = {
    SCHEMA: SCHEMA,
    K: K,
    load: load,
    reload: reload,
    get: get,
    ensure: ensure,
    save: save,
    recordAnswer: recordAnswer,
    toggleMark: toggleMark,
    isMarked: isMarked,
    setMastered: setMastered,
    rebuildFromHistory: rebuildFromHistory,
    rehomeBanks: rehomeBanks,
    isWrong: isWrong,
    isMarkedRec: isMarkedRec,
    isDue: isDue,
    isAnswered: isAnswered,
    stat: stat,
    list: list,
    migrateFromLegacy: migrateFromLegacy,
    markOrphans: markOrphans,
    clearOrphan: clearOrphan,
    backup: backup,
    restore: restore,
    loadAlias: loadAlias,
    addAlias: addAlias,
    addAliases: addAliases,
    resolveId: resolveId,
    clearAliasCache: clearAliasCache,
    backupHistory: backupHistory,
    restoreHistory: restoreHistory,
    lastBackup: lastBackup,
    autoBackupOnce: autoBackupOnce,
    buildBrief: buildBrief,
    attachBrief: attachBrief,
    startOfToday: startOfToday,
    sm2: sm2,
    sm2Init: sm2Init,
    emit: emit
  };
})();
