/* ==================================================================
   医学学习站 v33 共享读表组件
   ==================================================================
   为什么抽成共享组件：
     首页 index.html 和题库页 bank.html 展示的是同一批科目的同一组
     数据，只是筛选条件不同。v32 只在首页做了读表，题库页还是卡片墙，
     同一个数据出现两种形状，用户在两页之间切换会有明显的换站错觉。
     抽成组件后两处必然一致，改动也只改一处。

   设计约定（沿用 v32 的检验报告单系统）：
     - 一行一个科目，五栏：序号 / 科目 / 章节 / 进度 / 结果
     - 进度栏用绝对数 40/1264。单科上千题时百分比条等于没画
     - 没碰过的科目不渲染任何进度信息，不写待刷
     - 正确率低于 60% 加粗转注意色，避免与未做混淆
     - 有错题加向上的箭头标记（化验单的异常标记语言）
   ================================================================== */
(function () {
  'use strict';
  var SL = window.SL;
  if (!SL) return;

  function esc(s) { return SL.esc(s); }

  function arrow(sz) {
    var s = sz || 10;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" ' +
      'aria-hidden="true" style="flex:none"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
  }

  /** 取统一的 byBank 统计（store3 是唯一出口） */
  function bankStats() {
    try {
      if (SL.store3 && SL.store3.stat) return SL.store3.stat().byBank || {};
    } catch (e) {}
    return {};
  }

  /**
   * 渲染一张读表。
   * rows 每项：{ slug, name, count, chapters, wrong, due, done, right }
   * opt: { showHeader: true, emptyText: '' }
   */
  function table(rows, opt) {
    opt = opt || {};
    if (!rows || !rows.length) {
      return '<div class="p32-empty">' + esc(opt.emptyText || '没有匹配的科目') + '</div>';
    }

    var head = opt.showHeader === false ? '' :
      '<div class="p32-cols">' +
        '<span>#</span><span>科目</span><span>章节</span>' +
        '<span>进度</span><span>结果</span><span></span>' +
      '</div>';

    var body = rows.map(function (r, i) {
      var touched = (r.done || 0) > 0;

      var res;
      if (touched) {
        var acc = Math.round((r.right || 0) * 100 / Math.max(1, r.done));
        res = '<span class="p32-res' + (acc < 60 ? ' is-low' : '') + '">' + acc + '%</span>';
      } else {
        res = '<span class="p32-res is-empty">' + SL.fmt(r.count) + ' 题</span>';
      }

      var mid = '<span class="p32-count">' +
        (touched ? (r.done + '/' + r.count) : '') + '</span>';

      return '<a class="p32-line" href="subject.html?slug=' + encodeURIComponent(r.slug) + '">' +
        '<span class="p32-idx">' + String(i + 1).padStart(2, '0') + '</span>' +
        '<span class="p32-name">' + esc(r.name) +
          (r.wrong ? '<span class="p32-flag" title="有 ' + r.wrong + ' 道错题">↑</span>' : '') +
        '</span>' +
        '<span class="p32-chap">' + (r.chapters || 0) + ' 章</span>' +
        mid + res +
        '<span class="p32-to">' + arrow() + '</span>' +
        '</a>';
    }).join('');

    return head + '<ul class="p32-table">' + body + '</ul>';
  }

  /** 把 index.json 的科目 + store3 统计合成表格行 */
  function rowsFromSubjects(subjects, order) {
    var by = bankStats();
    var rows = subjects.map(function (s, i) {
      var b = by[s.slug] || {};
      return {
        slug: s.slug, name: s.name, count: s.count,
        chapters: (s.chapters || []).length,
        done: b.answered || 0,
        right: b.right || 0,
        wrong: b.wrong || 0,
        due: b.due || 0,
        _i: i
      };
    });
    if (order === 'default') {
      // 有进度的浮上来；组内按到期加错题降序；其余保持原序
      rows.sort(function (a, b) {
        var at = a.done > 0, bt = b.done > 0;
        if (at !== bt) return at ? -1 : 1;
        var ad = a.due + a.wrong, bd = b.due + b.wrong;
        if (ad !== bd) return bd - ad;
        return a._i - b._i;
      });
    }
    return rows;
  }

  /** 一个分组段：分区头加读表 */
  function section(title, meta, rows, opt) {
    opt = opt || {};
    return '<div class="p32-section">' +
      '<div class="p32-shead">' +
        '<h2>' + esc(title) + '</h2>' +
        '<span class="meta">' + meta + '</span>' +
        '<span class="sp"></span>' +
        (opt.more ? '<a href="' + opt.more + '">全部</a>' : '') +
      '</div>' +
      table(rows, opt) +
      '</div>';
  }

  SL.p32 = {
    table: table,
    rowsFromSubjects: rowsFromSubjects,
    section: section,
    bankStats: bankStats,
    arrow: arrow
  };
})();