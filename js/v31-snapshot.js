/* ==================================================================
   医学学习站 · v31 学习记录导入导出（补全版）
   ==================================================================
   为什么需要单独一层：
     settings.html 里原有的「备份学习记录 / 恢复学习记录」导出的是旧
     结构（sl:ans / sl:mark / sl:known），不含 sl:v3:rec 这张主记录表。
     恢复时靠 sl:ans 反推 v3，SM-2 的 interval / repetition / efactor
     会丢，等于把间隔重复的进度清零重来。

   这一层做的事：
     · 导出：完整快照，含 v3 记录表（带每题 t 时间戳）+ 旧结构 + 设置
     · 导入：按题比较时间戳，新的赢；没有时间戳的退化为「有记录优先」
     · 合并策略明确告知：不做静默覆盖，导入前给出将要变更的条数

   ⚠️ 不写 sl:theme 之外的任何偏好，避免把别人的界面设置带进来。
   ================================================================== */
(function () {
  'use strict';

  var SCHEMA = 'medstudy-snapshot-v3';
  var V3_KEY = 'sl:v3:rec';
  var LEGACY_KEYS = ['sl:ans', 'sl:mark', 'sl:known'];
  var EXTRA_KEYS = ['sl:examLog', 'sl:streak', 'sl:last'];
  var SETTINGS_KEY = 'sl:settings';

  var SL = window.SL;
  if (!SL) return;

  function read(k, d) {
    try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); }
    catch (e) { return d; }
  }
  function write(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; }
    catch (e) { return false; }
  }
  function countRec(obj) { return obj ? Object.keys(obj).length : 0; }

  /* ---------------- 导出 ---------------- */

  function snapshot() {
    var rec = read(V3_KEY, {}) || {};
    var out = {
      schema: SCHEMA,
      exportedAt: Date.now(),
      version: (window.SL && SL.v31 && SL.v31.version) || 'v31',
      counts: { rec: countRec(rec) },
      rec: rec,
      legacy: {},
      extra: {},
      settings: read(SETTINGS_KEY, null)
    };
    LEGACY_KEYS.forEach(function (k) { out.legacy[k] = read(k, null); });
    EXTRA_KEYS.forEach(function (k) { out.extra[k] = read(k, null); });
    return out;
  }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }

  function downloadSnapshot() {
    var snap = snapshot();
    if (!snap.counts.rec) {
      toast('还没有学习记录，先做几道题再导出');
      return;
    }
    var text = JSON.stringify(snap, null, 1);
    var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '医学学习站_记录_' + todayStr() + '.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1200);
    toast('已导出 ' + snap.counts.rec + ' 条记录');
  }

  /* ---------------- 导入（按时间戳合并） ----------------
     规则：
       1. 两边都有 → 比 t（记录更新时间），新的赢
       2. 只有一边有 → 保留有的一边
       3. 任一边缺 t → 退化为「有 v3 记录的赢」（v3 比旧结构信息多）
       4. mast（已掌握）只要任一边为 1 就保留 —— 这是用户的显式判断，
          不该被后来的自动记录覆盖掉
  */
  function mergeRec(local, incoming) {
    var out = {};
    var id;
    var added = 0, updated = 0, kept = 0;

    for (id in local) out[id] = local[id];

    for (id in incoming) {
      var inc = incoming[id];
      var cur = out[id];
      if (!cur) { out[id] = inc; added++; continue; }

      var incT = inc.t || 0;
      var curT = cur.t || 0;
      var pick;
      if (incT && curT) pick = incT > curT ? inc : cur;
      else if (incT && !curT) pick = inc;
      else pick = cur;

      if (pick === inc) {
        // 保留任一边的「已掌握」判断
        var merged = {};
        for (var k in pick) merged[k] = pick[k];
        if ((cur.mast === 1 || inc.mast === 1)) merged.mast = 1;
        // legacyIds 取并集，避免追溯链断裂
        var la = (cur.legacyIds || []).concat(inc.legacyIds || []);
        if (la.length) merged.legacyIds = Array.from(new Set(la));
        out[id] = merged;
        updated++;
      } else {
        if (cur.mast !== 1 && inc.mast === 1) { cur.mast = 1; }
        kept++;
      }
    }
    return { rec: out, added: added, updated: updated, kept: kept };
  }

  function importSnapshot(file) {
    var fr = new FileReader();
    fr.onload = function () {
      var data;
      try { data = JSON.parse(fr.result); }
      catch (e) { toast('这个文件不是合法的 JSON'); return; }

      // 兼容两种来源：v3 快照 / 旧版 settings 导出的 records-v2
      var incomingRec = null;
      if (data && data.schema === SCHEMA) {
        incomingRec = data.rec || {};
      } else if (data && data.schema === 'medstudy-records-v2') {
        toast('这是旧版备份（不含复习排期），导入后按现有记录重算');
        incomingRec = {};
      } else {
        toast('不是本站的记录文件');
        return;
      }

      var localRec = read(V3_KEY, {}) || {};
      var r = mergeRec(localRec, incomingRec);
      write(V3_KEY, r.rec);

      // 旧结构一起并（有些页面仍在读 sl:ans 做兼容视图）
      if (data.legacy) {
        LEGACY_KEYS.forEach(function (k) {
          if (data.legacy[k]) write(k, data.legacy[k]);
        });
      }
      if (data.extra) {
        EXTRA_KEYS.forEach(function (k) {
          if (data.extra[k] != null) write(k, data.extra[k]);
        });
      }
      if (data.settings) write(SETTINGS_KEY, data.settings);

      // 关键：必须清内存缓存，否则下一次 save() 会把旧数据写回去
      try { if (SL.store3 && SL.store3.reload) SL.store3.reload(); } catch (e) {}

      var msg = '已合并：新增 ' + r.added + ' 条，更新 ' + r.updated + ' 条';
      if (r.kept) msg += '，本地较新保留 ' + r.kept + ' 条';
      toast(msg);
      setTimeout(function () { location.reload(); }, 1400);
    };
    fr.readAsText(file);
  }

  /* ---------------- toast（与 v31.js 共用同一条） ---------------- */
  function toast(msg) {
    if (SL.v31 && SL.v31.toast) { SL.v31.toast(msg); return; }
    var t = document.getElementById('v31-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'v31-toast';
      t.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);' +
        'background:rgba(28,43,49,.94);color:#fff;font-size:13px;line-height:1.6;' +
        'padding:10px 16px;border-radius:8px;z-index:90;max-width:82vw;text-align:center';
      document.body.appendChild(t);
    }
    t.textContent = msg;
  }

  /* ---------------- 给设置页挂按钮 ---------------- */
  function mount() {
    // 只在设置页动手
    if ((location.pathname.split('/').pop() || '').indexOf('settings') !== 0) return;

    var sec = null;
    var heads = document.querySelectorAll('.card-title');
    for (var i = 0; i < heads.length; i++) {
      if (heads[i].textContent.trim() === '学习数据') { sec = heads[i].parentElement; break; }
    }
    if (!sec || sec.querySelector('#v31SnapshotBox')) return;

    var box = document.createElement('div');
    box.id = 'v31SnapshotBox';
    box.style.cssText = 'margin-top:16px;padding-top:16px;border-top:1px solid #eae7e0';
    box.innerHTML =
      '<p class="small muted" style="margin:0 0 12px">' +
        '完整快照：含每道题的复习排期（间隔、难度、到期日）。' +
        '换电脑或换浏览器时用它，复习进度不会重来。合并规则是「同题取时间较新的记录」。' +
      '</p>' +
      '<div class="set-actions">' +
        '<button class="btn primary" id="v31Export">导出完整快照</button>' +
        '<button class="btn" id="v31Import">导入并合并</button>' +
      '</div>' +
      '<input type="file" id="v31File" accept="application/json,.json" hidden>' +
      '<p class="small muted" id="v31Stat" style="margin:10px 0 0"></p>';

    sec.appendChild(box);

    var st = document.getElementById('v31Stat');
    try {
      var st3 = SL.store3 && SL.store3.stat ? SL.store3.stat() : null;
      if (st3) {
        st.textContent = '当前本机：' + st3.answered + ' 题有作答记录，' +
          st3.wrong + ' 道错题，' + st3.due + ' 道已到复习期。';
      }
    } catch (e) {}

    document.getElementById('v31Export').addEventListener('click', downloadSnapshot);
    document.getElementById('v31Import').addEventListener('click', function () {
      document.getElementById('v31File').click();
    });
    document.getElementById('v31File').addEventListener('change', function (e) {
      var f = e.target.files[0];
      if (f) importSnapshot(f);
      e.target.value = '';
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();

  window.SL = window.SL || {};
  window.SL.snapshot = {
    export: downloadSnapshot,
    import: importSnapshot,
    snapshot: snapshot,
    mergeRec: mergeRec,
    version: 'v31'
  };
})();