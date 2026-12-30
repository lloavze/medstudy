/* 医学学习站 · 组卷面板（模拟考试出卷器）
   ------------------------------------------------------------------
   设计思路（借鉴成熟模考产品的做法，但不照抄）：
     · 左侧科目树，右侧章节列表带数量输入 —— 跨科目自由组合
     · 三种配额：各章均等 / 总数自动分配 / 手动逐章指定
     · 顶部实时显示「本卷共 N 题」，超量/不足即时提示
     · 一键「只考错题」「只考收藏」「只考未做过」
     · 弱项加权开关：正确率低的章节自动多抽
     · 出卷前预览：章节分布 + 预计用时
   ------------------------------------------------------------------ */
(function () {
  'use strict';

  const SL = window.SL;
  let IDX = null;               // index.json
  let CACHE = {};               // slug → { meta, questions }
  let SEL = {};                 // key → { slug, chapter, n, pool, total }
  let MODE = 'total';           // 'total' | 'equal' | 'manual'
  let COUNT = 25;
  let EACH = 10;
  let MINUTES = 30;
  let WEAK = true;
  let POOL = 'all';             // 'all' | 'wrong' | 'mark' | 'todo'
  let BANK = 'patho';
  let PREVIEW_SEED = 0;         // 预览与真正开考共用同一个 seed（保证是一套题）
  let PENDING_CFG = null;       // 预览确认后原样交给 start()，不在两次之间重算

  const $ = function (id) { return document.getElementById(id); };
  const esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  /* ---------------- 数据加载 ---------------- */

  async function loadSubject(slug) {
    if (CACHE[slug]) return CACHE[slug];
    // 组卷面板只需要"每章有多少题"，不需要题目本体 → 只拉清单（几 KB），
    // 题目在点「开始考试」时才真正下载。
    const meta = await SL.subject(slug);
    const chapters = (meta && meta.chapters) || [];
    const byCh = {};
    const counts = {};
    chapters.forEach(function (c) {
      byCh[c.name] = [];            // 占位，真正题目按需加载
      counts[c.name] = c.n || 0;
    });
    CACHE[slug] = { meta: meta, chapters: chapters, byCh: byCh,
                    counts: counts, questions: null };
    return CACHE[slug];
  }

  /** 真正需要题目时（出卷前）才下载全部章节 */
  async function ensureQuestions(slug) {
    const d = CACHE[slug];
    if (d && d.questions) return d.questions;
    const qs = await SL.subjectQuestions(slug);
    if (d) {
      d.questions = qs;
      const g = {};
      qs.forEach(function (q) {
        const c = q.chapter || '未分类';
        (g[c] = g[c] || []).push(q);
      });
      d.byCh = g;
    }
    return qs;
  }

  /** 判分题：有选项、有标准答案的才算（简答/填空/无答案题不能进模拟考试） */
  function isExamGradeable(q) {
    if (!q) return false;
    if (q.type === 'cloze' || q.type === 'short') return false;
    if (!Array.isArray(q.options) || q.options.length < 2) return false;
    if (!Array.isArray(q.answer) || !q.answer.length) return false;
    return true;
  }

  /**
   * 某章的题量（组卷面板用，不需要下载题目本体）。
   * 按题池模式返回可用数量：全部/错题/收藏/未做，需要真实题目时才算。
   */
  function chapterCount(slug, chapter) {
    const d = CACHE[slug];
    if (!d) return 0;
    const total = (d.counts && d.counts[chapter]) || 0;
    if (POOL === 'all' || !d.questions) return total;
    const pool = filterPool(d.byCh[chapter] || [], slug);
    return pool.length;
  }

  /** 按当前题池模式过滤题目（只有加载了真实题目时才有意义） */
  function filterPool(questions, slug) {
    const ans = SL.store.ansOf(slug);
    var base = questions.filter(isExamGradeable);
    if (POOL === 'all') return base;
    if (POOL === 'wrong') return base.filter(function (q) {
      const a = ans[q.id]; return a && a.picked && a.picked.length && a.ok === false;
    });
    if (POOL === 'mark') return base.filter(function (q) {
      return SL.store.has(SL.store.K.mark, slug, q.id);
    });
    if (POOL === 'todo') return base.filter(function (q) {
      const a = ans[q.id]; return !(a && a.picked && a.picked.length);
    });
    return base;
  }

  /* ---------------- 选择管理 ---------------- */

  function selKey(slug, chapter) { return slug + '::' + chapter; }

  function toggleChapter(slug, chapter, on) {
    const k = selKey(slug, chapter);
    if (on === false || SEL[k]) {
      delete SEL[k];
    } else {
      // 只记章节名，不缓存题目（题目在出卷时才下载）
      SEL[k] = { slug: slug, chapter: chapter, n: 0,
                 total: chapterCount(slug, chapter) };
    }
    render();
  }

  function setN(slug, chapter, n) {
    const k = selKey(slug, chapter);
    if (!SEL[k]) return;
    // 当前题池下的真实可抽数量（切题池后 total 会变）
    const max = chapterCount(slug, chapter) || SEL[k].total || 0;
    SEL[k].total = max;
    SEL[k].n = Math.max(0, Math.min(max, n | 0));
    render();
  }

  /**
   * 已选章节 → 桶列表。
   * 注意：这里 **不下载题目**，只用「题量」参与配额计算；
   * 真正出卷时（doStart）才 ensureQuestions 拉题目。
   * 用伪 questions 数组长度代表可用题数，避免 31 次请求。
   */
  function selectedBuckets() {
    return Object.keys(SEL).map(function (k) {
      const s = SEL[k];
      const n = chapterCount(s.slug, s.chapter);
      // 用长度为 n 的空壳表示题池容量（不占内存、不发请求）
      const shell = [];
      shell.length = n;
      return { key: k, slug: s.slug, label: s.chapter, questions: shell,
               n: s.n, total: n, _count: n };
    }).filter(function (b) { return b._count > 0; });
  }

  /** 按当前模式算每章配额 */
  function computeQuota() {
    const buckets = selectedBuckets();
    if (!buckets.length) return { buckets: buckets, quota: {}, total: 0 };
    let quota;
    if (MODE === 'manual') {
      quota = {};
      buckets.forEach(function (b) { quota[b.key] = Math.min(b.n, b.questions.length); });
    } else if (MODE === 'equal') {
      quota = {};
      buckets.forEach(function (b) { quota[b.key] = Math.min(EACH, b.questions.length); });
    } else {
      quota = SLMock.allocate(buckets, { mode: 'total', count: COUNT });
    }
    let total = 0;
    Object.keys(quota).forEach(function (k) { total += quota[k]; });
    return { buckets: buckets, quota: quota, total: total };
  }

  /** 预计用时（分钟）：医学题按 90 秒/题估，带图题多留时间 */
  function estMinutes(total) {
    return Math.max(1, Math.round(total * 1.5));
  }

  /* ---------------- 渲染 ---------------- */

  function render() {
    const tree = $('pp-tree');
    const detail = $('pp-detail');
    if (!tree || !detail) return;

    // 左侧：科目树
    if (!IDX) { tree.innerHTML = '<div class="pp-loading">加载中…</div>'; return; }
    tree.innerHTML = IDX.subjects.map(function (s) {
      // 题量优先用清单里的 count（不需要下载题目）
      const c = CACHE[s.slug];
      const n = (c && c.meta && c.meta.count) || s.count || 0;
      return '<button type="button" class="pp-subj" data-slug="' + s.slug + '">' +
        '<span class="pp-subj-t">' + esc(s.name) + '</span>' +
        '<span class="pp-subj-n">' + n + '</span></button>';
    }).join('');

    // 右侧：当前科目的章节
    const cur = CUR_SLUG;
    if (!cur || !CACHE[cur]) {
      detail.innerHTML = '<div class="pp-empty">← 从左侧选一个科目</div>';
      updateSummary();
      return;
    }
    const data = CACHE[cur];
    // 用清单里的章节顺序（已按题量降序排好），不依赖是否已下载题目
    const chapters = (data.chapters || []).map(function (c) { return c.name; });
    detail.innerHTML = '<div class="pp-detail-h">' + esc(data.meta.subject || cur) +
      ' <span class="muted small">' + chapters.length + ' 章</span></div>' +
      chapters.map(function (ch) {
        const k = selKey(cur, ch);
        const on = !!SEL[k];
        const total = chapterCount(cur, ch);   // 不下载题目，只用清单题量
        const pool = { length: total };        // 占位，下面只用 .length
        const q = computeQuota().quota[k] || 0;
        // 该章历史正确率（做过 ≥3 题才显示）
        var accHtml = '';
        try {
          var ans = SL.store.ansOf(cur);
          var done = 0, right = 0;
          (data.byCh[ch] || []).forEach(function (q2) {
            var a = ans[q2.id];
            if (a && a.picked && a.picked.length) { done++; if (a.ok === true) right++; }
          });
          if (done >= 3) {
            var acc = Math.round(right * 100 / done);
            var cls = acc >= 80 ? 'ok' : acc >= 60 ? 'mid' : 'bad';
            accHtml = '<span class="pp-ch-acc ' + cls + '" title="做过 ' + done + ' 题，正确率 ' + acc + '%">正确率 ' + acc + '%</span>';
          }
        } catch (e) { /* ignore */ }
        return '<div class="pp-ch' + (on ? ' on' : '') + '" data-ch="' + esc(ch) + '">' +
          '<label class="pp-ch-box">' +
            '<input type="checkbox" data-chk="' + esc(ch) + '"' + (on ? ' checked' : '') + '>' +
            '<span class="pp-ch-name">' + esc(ch) + '</span>' +
            '<span class="pp-ch-meta">' + pool.length + '/' + total + ' 题</span>' +
            accHtml +
          '</label>' +
          (on ? (MODE === 'manual'
            ? '<div class="pp-ch-num">' +
                '<button type="button" class="pp-nbtn" data-step="-1" data-ch="' + esc(ch) + '">−</button>' +
                '<input type="number" class="pp-nin" data-nin="' + esc(ch) + '" value="' + q + '" min="0" max="' + pool.length + '">' +
                '<button type="button" class="pp-nbtn" data-step="1" data-ch="' + esc(ch) + '">＋</button>' +
                '<span class="pp-ch-unit">题</span>' +
              '</div>'
            : '<div class="pp-ch-num"><span class="pp-ch-unit">本章 ' + q + ' 题</span></div>')
            : '') +
        '</div>';
      }).join('');

    updateSummary();
  }

  let CUR_SLUG = null;

  function updateSummary() {
    const info = computeQuota();
    const sum = $('pp-sum');
    if (!sum) return;
    const buckets = info.buckets;
    const avail = buckets.reduce(function (a, b) { return a + b.questions.length; }, 0);
    const total = info.total;
    const over = total > avail;
    sum.innerHTML =
      '<div class="pp-sum-main">' +
        '<span class="pp-sum-n">' + total + '</span>' +
        '<span class="pp-sum-l">道题</span>' +
        (total ? '<span class="pp-sum-t">预计 ' + estMinutes(total) + ' 分钟</span>' : '') +
      '</div>' +
      (buckets.length ? '<div class="pp-sum-sub">' + buckets.length + ' 个章节 · 可用 ' + avail + ' 题' +
        (over ? ' · <b style="color:var(--bad)">超出可用题量</b>' : '') + '</div>'
        : '<div class="pp-sum-sub muted">还没选章节</div>');
    const startBtn = $('pp-start');
    if (startBtn) startBtn.disabled = !total || over;
  }

  /* ---------------- 交互 ---------------- */

  function bind() {
    // 选科目
    $('pp-tree').addEventListener('click', async function (e) {
      const b = e.target.closest('.pp-subj');
      if (!b) return;
      const slug = b.dataset.slug;
      this.querySelectorAll('.pp-subj').forEach(function (x) { x.classList.toggle('on', x === b); });
      CUR_SLUG = slug;
      $('pp-loading') && ($('pp-loading').remove());
      try { await loadSubject(slug); } catch (err) { /* ignore */ }
      // 非「全部题」池要真实题目才能数出每章可用题量
      if (POOL !== 'all') { try { await ensureQuestions(slug); } catch (err) { /* ignore */ } }
      render();
    });

    // 章节勾选 / 数量
    $('pp-detail').addEventListener('click', async function (e) {
      const stepBtn = e.target.closest('[data-step]');
      if (stepBtn) {
        const ch = stepBtn.dataset.ch;
        const k = selKey(CUR_SLUG, ch);
        if (SEL[k] && MODE === 'manual') {
          const step = +stepBtn.dataset.step;
          setN(CUR_SLUG, ch, (SEL[k].n || 0) + step);
        }
        return;
      }
    });

    $('pp-detail').addEventListener('change', function (e) {
      const chk = e.target.closest('[data-chk]');
      if (chk) {
        toggleChapter(CUR_SLUG, chk.dataset.chk, chk.checked);
        return;
      }
      const nin = e.target.closest('[data-nin]');
      if (nin) {
        setN(CUR_SLUG, nin.dataset.nin, +nin.value);
      }
    });

    // 模式切换
    $('pp-mode').addEventListener('click', function (e) {
      const b = e.target.closest('button');
      if (!b) return;
      const m = b.dataset.mode;
      if (m === 'manual') {
        // 切到手动：把当前配额写进各章
        const info = computeQuota();
        Object.keys(info.quota).forEach(function (k) {
          if (SEL[k]) SEL[k].n = info.quota[k];
        });
      }
      MODE = m;
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
      // 本卷题量（按总数分配） / 每章题量（每章均等） / 手动时用每章输入框
      $('pp-mode-opt').hidden = (m !== 'total');
      $('pp-opt-manual').hidden = (m !== 'equal');
      render();
    });

    // 总题量
    $('pp-count').addEventListener('change', function () {
      COUNT = Math.max(1, Math.min(500, +this.value || 25));
      this.value = COUNT;
      render();
    });
    $('pp-each').addEventListener('change', function () {
      EACH = Math.max(1, Math.min(200, +this.value || 10));
      this.value = EACH;
      render();
    });
    $('pp-minutes').addEventListener('change', function () {
      MINUTES = Math.max(0, Math.min(360, +this.value || 0));
      this.value = MINUTES;
    });

    // 弱项开关
    $('pp-weak').addEventListener('change', function () { WEAK = this.checked; });

    // 题池
    $('pp-pool').addEventListener('click', async function (e) {
      const b = e.target.closest('button');
      if (!b) return;
      POOL = b.dataset.pool;
      this.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
      if (POOL !== 'all' && CUR_SLUG) {
        try { await ensureQuestions(CUR_SLUG); } catch (err) { /* ignore */ }
      }
      render();
    });

    // 快捷选择
    $('pp-quick').addEventListener('click', async function (e) {
      const b = e.target.closest('[data-quick]');
      if (!b) return;
      const kind = b.dataset.quick;
      if (kind === 'all-ch') {
        const data = CACHE[CUR_SLUG];
        if (!data) return;
        (data.chapters || []).forEach(function (c) { toggleChapter(CUR_SLUG, c.name, true); });
      } else if (kind === 'clear') {
        SEL = {};
        render();
      }
    });

    // 清空选择
    const clearBtn = $('btnClearSel');
    if (clearBtn) clearBtn.addEventListener('click', function () {
      SEL = {};
      render();
    });

    // 开始考试
    $('pp-start').addEventListener('click', function () {
      const info = computeQuota();
      if (!info.total) { SL.toast('请先选择章节'); return; }
      showPreview(info);
    });

    // 预览面板里的按钮
    document.addEventListener('click', function (e) {
      if (e.target.closest('[data-pp-preview-close]')) {
        PENDING_CFG = null;
        const d = $('ppPreview');
        if (d) { d.style.display = 'none'; }
        return;
      }
      if (e.target.closest('[data-pp-start]')) {
        const d = $('ppPreview');
        if (d) d.style.display = 'none';
        doStart();
      }
    });
  }

  /** 试卷预览：章节分布 + 题目清单 */
  async function showPreview(info) {
    const dlg = $('ppPreview');
    if (!dlg) { doStart(); return; }
    PENDING_CFG = null;
    const btn = $('pp-start');
    if (btn) { btn.disabled = true; btn.textContent = '正在准备预览…'; }
    let buckets = [];
    try {
      buckets = await materialize(info.buckets);
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = '预览试卷 →'; }
      SL.toast('题目加载失败，请重试');
      return;
    }
    if (btn) { btn.disabled = false; btn.textContent = '预览试卷 →'; }
    if (!buckets.length) { SL.toast('选中的章节没有可出卷的题目'); return; }
    // 预览和正式开考共用同一份组卷配置与 seed：预览看到的就是真正会考的题
    PREVIEW_SEED = Date.now() % 2147483647;
    const cfg = buildExamCfg(info, buckets, PREVIEW_SEED);
    const p = SLMock.plan(cfg);
    if (!p || !p.chosen.length) { SL.toast('这个范围内没有可用题目'); return; }
    PENDING_CFG = cfg;
    const sample = { list: p.chosen };
    const byCh = {};
    sample.list.forEach(function (q) {
      const c = q.chapter || '未分类';
      (byCh[c] = byCh[c] || []).push(q);
    });
    const chHtml = Object.keys(byCh).map(function (c) {
      const n = byCh[c].length;
      const pct = Math.round(n * 100 / sample.list.length);
      return '<div class="pv-ch"><span class="pv-ch-t">' + esc(c) + '</span>' +
        '<span class="pv-ch-bar"><i style="width:' + pct + '%"></i></span>' +
        '<span class="pv-ch-n">' + n + ' 题 · ' + pct + '%</span></div>';
    }).join('');

    const qHtml = Object.keys(byCh).map(function (c) {
      return '<div class="pv-sec"><div class="pv-sec-t">' + esc(c) + '（' + byCh[c].length + ' 题）</div>' +
        byCh[c].map(function (q, i) {
          return '<div class="pv-q">' +
            '<span class="pv-q-n">' + (i + 1) + '</span>' +
            '<span class="pv-q-s">' + esc(String(q.stem || '').slice(0, 90)) + '</span>' +
            (SL.picMode(q) !== 'none' ? '<span class="pv-q-img">图</span>' : '') +
            '</div>';
        }).join('') + '</div>';
    }).join('');

    dlg.innerHTML =
      '<div class="pv-h"><span>试卷预览</span>' +
        '<button class="btn sm" data-pp-preview-close>返回修改</button></div>' +
      '<div class="pv-b">' +
        '<div class="pv-summary">' +
          '<div class="pv-sum"><b>' + sample.list.length + '</b> 题</div>' +
          '<div class="pv-sum"><b>' + buckets.length + '</b> 个章节</div>' +
          '<div class="pv-sum"><b>' + (MINUTES || '不限') + '</b> 分钟</div>' +
          '<div class="pv-sum"><b>' + sample.list.filter(function (q) { return SL.picMode(q) !== 'none'; }).length + '</b> 道带图</div>' +
        '</div>' +
        '<h4 class="pv-t">章节分布</h4><div class="pv-chs">' + chHtml + '</div>' +
        '<h4 class="pv-t">题目清单</h4>' + qHtml +
      '</div>' +
      '<div class="pv-act">' +
        '<button class="btn" data-pp-preview-close>返回修改</button>' +
        '<button class="btn primary" data-pp-start>确认，开始考试 →</button>' +
      '</div>';
    dlg.style.display = 'flex';
  }

  /** 真正开始考试 */
  /** 把空壳桶换成真实题目（出卷前调用） */
  async function materialize(buckets) {
    const out = [];
    for (const b of buckets) {
    // 只下载被选中的科目（不是全部科目）
      const qs = await ensureQuestions(b.slug);
      const pool = filterPool(qs.filter(function (q) {
        return (q.chapter || '未分类') === b.label;
      }), b.slug);
      if (pool.length) {
        out.push({ key: b.key, slug: b.slug, label: b.label,
                   questions: pool, n: b.n, total: pool.length, _count: pool.length });
      }
    }
    return out;
  }

  /** 由 info + 已物化的 buckets 构造组卷配置（预览 / 开考共用，只差 seed 来源） */
  function buildExamCfg(info, buckets, seed) {
    const quota = {};
    buckets.forEach(function (b) {
      const want = info.quota[b.key];
      quota[b.key] = Math.max(0, Math.min(want == null ? b.questions.length : want, b.questions.length));
    });
    const title = buckets.length === 1 ? buckets[0].label : (buckets.length + ' 个章节组合');
    // 跨科目组卷时不能只记一个 bank，否则卷里的题会全被算到同一个科目名下。
    // bankOf 记录每题真正所属的科目，bank 只作为兜底。
    const slugsInPaper = Object.keys(buckets.reduce(function (m, b) {
      if (b.slug) m[b.slug] = 1; return m;
    }, {}));
    const bank = slugsInPaper.length === 1 ? slugsInPaper[0] : (CUR_SLUG || BANK);
    const bankOf = {};
    buckets.forEach(function (b) {
      (b.questions || []).forEach(function (q) { if (q && q.id) bankOf[q.id] = b.slug || bank; });
    });
    return {
      buckets: buckets, quota: quota, mode: MODE, count: info.total,
      minutes: MINUTES, title: title, bank: bank, bankOf: bankOf,
      weakBoost: WEAK, preferImg: true, seed: seed
    };
  }

  async function doStart() {
    const info = computeQuota();
    if (!info.total) { SL.toast('请先选择章节'); return; }
    const btn = $('pp-start');
    if (btn) { btn.disabled = true; btn.textContent = '正在生成…'; }
    // 从预览确认进来的：直接沿用预览算好的那套 cfg / seed
    if (PENDING_CFG) {
      const cfg0 = PENDING_CFG;
      PENDING_CFG = null;
      BANK = cfg0.bank;
      const ok0 = SLMock.start(cfg0);
      if (!ok0) {
        if (btn) { btn.disabled = false; btn.textContent = '预览试卷 →'; }
        return;
      }
      const first0 = (cfg0.buckets.find(function (b) { return b.slug; }) || {}).slug || cfg0.bank;
      location.href = 'quiz.html?slug=' + encodeURIComponent(first0) + '&exam=1';
      return;
    }
    let buckets = [];
    try {
      buckets = await materialize(info.buckets);
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = '预览试卷 →'; }
      SL.toast('题目加载失败，请重试');
      return;
    }
    if (!buckets.length) {
      if (btn) { btn.disabled = false; btn.textContent = '预览试卷 →'; }
      SL.toast('选中的章节没有可出卷的题目');
      return;
    }
    const cfg = buildExamCfg(info, buckets, PREVIEW_SEED || undefined);
    PENDING_CFG = null;
    BANK = cfg.bank;
    const ok = SLMock.start(cfg);
    if (!ok) {
      if (btn) { btn.disabled = false; btn.textContent = '预览试卷 →'; }
      return;
    }
    const firstSlug = (buckets.find(function (b) { return b.slug; }) || {}).slug || cfg.bank;
    location.href = 'quiz.html?slug=' + encodeURIComponent(firstSlug) + '&exam=1';
  }

  /** total/equal 模式下用 +/- 调整某章题量：改成手动配额 */
  function applyManualFromN() {
    const info = computeQuota();
    Object.keys(SEL).forEach(function (k) {
      if (info.quota[k] !== undefined) SEL[k].n = info.quota[k];
    });
  }

  /* ---------------- 打开面板 ---------------- */

  async function open() {
    const dlg = $('paperDlg');
    if (!dlg) return;
    if (!IDX) {
      IDX = await SL.index();
    }
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    render();
  }
  function close() {
    const dlg = $('paperDlg');
    if (!dlg) return;
    if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
  }

  /* ---------------- 初始化 ---------------- */

  async function init() {
    if (!$('pp-tree')) return;
    // 从 URL 带入科目（quiz.html / subject.html 跳过来时会带 ?slug=）
    try {
      const q0 = new URLSearchParams(location.search).get('slug');
      if (q0) BANK = q0 === 'pathoimg' ? 'patho' : q0;
    } catch (e) { /* ignore */ }
    try {
      bind();
    } catch (e) {
      console.error('[paper] bind 失败', e);
    }
    // index 是异步的，先加载再渲染
    try {
      IDX = await SL.index();
    } catch (e) {
      const t = $('pp-tree');
      if (t) t.innerHTML = '<div class="pp-loading">题库索引加载失败</div>';
      return;
    }
    render();
    // 默认选中当前科目（render 之后按钮才存在）；找不到就用第一个
    setTimeout(function () {
      const b = document.querySelector('.pp-subj[data-slug="' + BANK + '"]') ||
                document.querySelector('.pp-subj[data-slug="patho"]') ||
                document.querySelector('.pp-subj');
      if (b) b.click();
    }, 30);
  }

  window.SLPaper = { open: open, close: close, render: render };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else init();
})();
