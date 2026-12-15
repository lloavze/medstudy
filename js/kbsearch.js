/* 医学学习站 · 教材全文检索（纯静态，无后端）
   ==================================================================
   为什么需要它
   -------------
   站点上有 31 本人卫教材、1334 万字。浏览器不可能把整本都下下来搜，
   而 GitHub Pages 没有后端可以跑 BM25。所以离线建好倒排索引，前端只取
   用到的那几片：

     · 索引单位是「页」，因为读者最终要翻到某一页
     · 中文按 2-gram 切词（无需分词词典，专业名词也能命中）
     · postings 用 delta + varint + base64，比逗号数组小 3~4 倍
     · 256 个哈希桶，单片 ~60KB；一次查询只取 4~6 片

   用法
   ----
     SLKb.init()                    → 载入 meta.json（1.8MB，一次）
     SLKb.search('慢性阻塞性肺疾病') → [{slug,name,page,lead,score,hits}]
   ================================================================== */
(function (global) {
  'use strict';

  var BASE = 'assets/data/search/';
  // 索引格式一变，浏览器缓存里的旧分片就会解出乱码（曾把命中数算成 20/7）。
  // 所有索引请求都带版本号；重建索引后必须同步改这里。
  var VER = '20261215c';

  var state = {
    meta: null,
    loading: null,
    buckets: {},       // { 桶号: {gram: [页号...]} }
    bucketReq: {},     // { 桶号: Promise }
    pages: null
  };

  /* ---------------- 编解码 ---------------- */

  function b64ToBytes(b64) {
    var bin = atob(b64);
    var n = bin.length;
    var out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** delta + varint 解码 → [{p: 页号, tf: 词频}]（与 Python 侧 encode_nums 对应） */
  function decodeNums(b64) {
    var bytes = b64ToBytes(b64);
    var out = [];
    var prev = 0, val = 0, shift = 0, i = 0;
    while (i < bytes.length) {
      // 读一条：v = (delta<<1)|hasTf
      val = 0; shift = 0;
      while (true) {
        var b = bytes[i++];
        val |= (b & 0x7f) << shift;
        if (b & 0x80) { shift += 7; } else { break; }
      }
      var has = val & 1;
      prev += (val >> 1);
      var tf = 1;
      if (has) {
        val = 0; shift = 0;
        while (true) {
          var b2 = bytes[i++];
          val |= (b2 & 0x7f) << shift;
          if (b2 & 0x80) { shift += 7; } else { break; }
        }
        tf = val + 2;
      }
      out.push({ p: prev, tf: tf });
    }
    return out;
  }

  /* ---------------- 分桶 ---------------- */

  /** 与 build_search_index.py 的 bucket_of 必须完全一致（FNV-1a） */
  function bucketOf(g) {
    var h = 2166136261;
    for (var i = 0; i < g.length; i++) {
      h ^= g.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h & 255;
  }

  /* ---------------- 切词 ---------------- */

  var RE_CJK = /[\u4e00-\u9fff]+/g;
  var RE_WORD = /[a-z0-9]{2,}/g;

  // 必须与 Python 侧的 STOP 表一致，否则算出的桶号和索引对不上
  var STOP = ('的一 一是 了了 我们 你们 他们 可以 这个 那个 什么 以及 或者 但是 因为 所以 如果 ' +
    '对于 关于 由于 通过 进行 具有 主要 常见 可以 需要 应该 可能 一般 往往 同时 此外 ' +
    '以上 以下 之间 之后 之前 其中 其他 这些 那些 各种 各类 以及 并且 而且 尽管').split(/\s+/);
  var STOPSET = {};
  STOP.forEach(function (s) { if (s.length === 2) STOPSET[s] = 1; });

  function norm(s) {
    return String(s || '').replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, ' ').toLowerCase();
  }

  /** 查询词 → gram 列表（去重） */
  function gramsOf(q) {
    var s = norm(q);
    var out = [], seen = {};
    var m;
    RE_CJK.lastIndex = 0;
    while ((m = RE_CJK.exec(s)) !== null) {
      var run = m[0];
      for (var i = 0; i < run.length - 1; i++) {
        var g = run.slice(i, i + 2);
        if (STOPSET[g] || seen[g]) continue;
        seen[g] = 1;
        out.push(g);
      }
      // 单字查询也要能用
      if (run.length === 1 && !seen[run]) { seen[run] = 1; out.push(run); }
    }
    RE_WORD.lastIndex = 0;
    while ((m = RE_WORD.exec(s)) !== null) {
      if (!seen[m[0]]) { seen[m[0]] = 1; out.push(m[0]); }
    }
    return out;
  }

  /* ---------------- 装载 ---------------- */

  var BOOK_DIR = 'assets/data/books/';
  var bookCache = {};     // { slug: Promise<{page: paras[]}> }

  /** 取某本书里某一页的正文摘要（只在命中后才拉，省掉 meta 里的 54 万字符） */
  function pageLead(slug, page) {
    if (!bookCache[slug]) {
      bookCache[slug] = loadJSON(BOOK_DIR + slug + '.json').then(function (d) {
        var m = {};
        (d.content || []).forEach(function (p) {
          m[p.page] = (p.paras || []).join('');
        });
        return m;
      }).catch(function () {
        delete bookCache[slug];
        return {};
      });
    }
    return bookCache[slug].then(function (m) {
      var t = m[page] || '';
      return t.slice(0, 60);
    });
  }

  function loadJSON(url) {
    var sep = url.indexOf('?') >= 0 ? '&' : '?';
    return fetch(url + sep + 'v=' + VER, { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error('索引缺失 ' + url + ' (' + r.status + ')');
      return r.json();
    });
  }

  function init() {
    if (state.pages) return Promise.resolve(state.meta);
    if (state.loading) return state.loading;
    state.loading = loadJSON(BASE + 'meta.json').then(function (m) {
      state.meta = m;
      // 页表：slug / 书名 / 页码 / 摘要 / 页字节数（BM25 长度归一化用）
      /* 页表是 [slug, 页码, 页字节数]；书名走 m.names 字典（31 条，0.9KB） */
      state.names = m.names || {};
      state.pages = m.pages.map(function (p) {
        return { slug: p[0], name: state.names[p[0]] || p[0],
                 page: p[1], len: p[2] || 800 };
      });
      var sum = 0;
      state.pages.forEach(function (p) { sum += p.len; });
      state.avgLen = state.pages.length ? sum / state.pages.length : 800;
      return m;
    }).catch(function (e) {
      state.loading = null;
      throw e;
    });
    return state.loading;
  }

  function loadBucket(b) {
    if (state.buckets[b]) return Promise.resolve(state.buckets[b]);
    if (state.bucketReq[b]) return state.bucketReq[b];
    var info = state.meta.buckets[String(b)];
    if (!info) return Promise.resolve(null);
    var p = loadJSON(BASE + info.file + '.json').then(function (d) {
      state.buckets[b] = d.postings || {};
      delete state.bucketReq[b];
      return state.buckets[b];
    }).catch(function () {
      delete state.bucketReq[b];
      return null;
    });
    state.bucketReq[b] = p;
    return p;
  }

  /* ---------------- 检索 ---------------- */

  /**
   * 检索教材页。
   * @param {string} q     查询词
   * @param {object} opt   { k: 返回条数, minHit: 至少命中几个 gram }
   * @returns {Promise<Array>} [{slug,name,page,lead,score,hits,grams}]
   */
  function search(q, opt) {
    opt = opt || {};
    var k = opt.k || 20;
    var grams = gramsOf(q);
    if (!grams.length) return Promise.resolve([]);

    return init().then(function () {
      // 覆盖率阈值：短查询要求「每个 gram 都命中」。
      // 放宽到一半会让"心肌梗死"匹配到所有只含"心肌"的页——实测前 6 条
      // 全是只命中 2/3 的无关页，等于没有排序。只有在结果太少时才逐级放宽。
      var found = null;
      var levels = [grams.length, Math.max(1, Math.ceil(grams.length * 0.75)),
                    Math.max(1, Math.ceil(grams.length * 0.5)), 1];
      // 去重并保持降序
      var tried = {};
      levels = levels.filter(function (v) { if (tried[v]) return false; tried[v] = 1; return true; });

      function attempt(idx) {
        if (idx >= levels.length) return Promise.resolve(found || []);
        return run(levels[idx]).then(function (r) {
          if (r.length >= Math.min(k, 3) || idx === levels.length - 1) return r;
          return attempt(idx + 1);
        });
      }

      function run(need) {
        var bucketIds = {};
        grams.forEach(function (g) { bucketIds[bucketOf(g)] = 1; });
        var ids = Object.keys(bucketIds);
        return Promise.all(ids.map(loadBucket)).then(function (list) {
        // 合并各桶 → 每个 gram 的页号数组
        var postings = {};
        list.forEach(function (obj) {
          if (!obj) return;
          for (var g in obj) {
            if (grams.indexOf(g) >= 0) postings[g] = obj[g];
          }
        });

        // 打分：BM25
        //   · idf：DF 越大区分度越低
        //   · tf：同页出现次数正常加权
        //   · 长度归一：同样命中全部 gram，短页通常就是讲这个词的那一页，
        //     长页只是顺带提了一句 —— 没有这一项，前六条会全是同一本书相邻页。
        var score = {}, hitGrams = {}, tfSum = {};
        var N = state.pages.length;
        var avg = state.avgLen || 800;
        var k1 = 1.2, b = 0.72;
        Object.keys(postings).forEach(function (g) {
          var arr = decodeNums(postings[g]);
          var df = arr.length;
          var idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
          for (var i = 0; i < arr.length; i++) {
            var it = arr[i];
            var tf = it.tf;
            var pgLen = (state.pages[it.p] && state.pages[it.p].len) || avg;
            var norm = 1 - b + b * (pgLen / avg);
            var w = idf * (tf * (k1 + 1)) / (tf + k1 * norm);
            score[it.p] = (score[it.p] || 0) + w;
            tfSum[it.p] = (tfSum[it.p] || 0) + tf;
            (hitGrams[it.p] = hitGrams[it.p] || []).push(g);
          }
        });

        var out = [];
        for (var p in score) {
          var cnt = (hitGrams[p] || []).length;
          if (cnt < need) continue;
          var pg2 = state.pages[+p];
          if (!pg2) continue;
          out.push({
            slug: pg2.slug, name: pg2.name, page: pg2.page,
            // 覆盖率是硬门槛：命中的 gram 越全越靠前
            score: score[p] * Math.pow(cnt / grams.length, 2),
            hits: cnt, tf: tfSum[p], grams: hitGrams[p]
          });
        }
        out.sort(function (a, b) { return b.score - a.score; });

        // 同一本书最多留 3 页，避免一本书占满结果
        var perBook = {}, final = [];
        for (var i = 0; i < out.length && final.length < k; i++) {
          var s = out[i].slug;
          perBook[s] = (perBook[s] || 0) + 1;
          if (perBook[s] > (opt.perBook || 3)) continue;
          final.push(out[i]);
        }

        // 摘要按需补：只对这 k 条结果去书里取那一页，最多拉 3 本书
        if (!opt.noLead && final.length) {
          var want = {};
          final.forEach(function (x) { want[x.slug] = 1; });
          return Promise.all(final.map(function (x) {
            return pageLead(x.slug, x.page).then(function (t) {
              x.lead = t;
              return x;
            });
          }));
        }
        return final;
      });
      }

      return attempt(0);
    });
  }

  /** 只查某本书内部（book.html 的侧栏搜索用），避免跨书噪声 */
  function searchIn(slug, q, k) {
    return search(q, { k: 200 }).then(function (list) {
      return list.filter(function (x) { return x.slug === slug; }).slice(0, k || 60);
    });
  }

  global.SLKb = {
    init: init,
    search: search,
    searchIn: searchIn,
    grams: gramsOf,
    ready: function () { return !!state.pages; },
    stats: function () {
      return state.meta
        ? { pages: state.meta.nPage, bytes: state.meta.total, buckets: 256 }
        : null;
    }
  };
})(window);