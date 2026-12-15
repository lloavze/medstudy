# 医学学习站 · 维护说明

线上地址：<https://lloavze.github.io/medstudy/index.html>
仓库：`github.com/lloavze/medstudy`（main 分支，GitHub Pages 自动构建）

---

## 一、改完怎么发布

```bash
git add -A
git commit -m "fix(v22): 说明改了什么"
git push origin main
```

推送后 GitHub Pages 约 1～2 分钟重建。**改了 `sw.js` 里 `CACHE` 名才会强制刷新**，
否则老访客可能还用着缓存里的旧 JS。

---

## 二、目录结构

| 路径 | 内容 |
|---|---|
| `*.html` | 13 个页面，纯静态，页内联逻辑 |
| `css/app.css` | 全部样式（单文件，约 67KB） |
| `js/core.js` | 站点内核：store / Quiz / 题目渲染 / 教材加载 |
| `js/store3.js` | 作答记录（v3 表 + SM-2 间隔重复） |
| `js/mock.js` | 模拟考试组卷引擎 |
| `js/shell.js` | 左侧导航外壳 |
| `js/kbsearch.js` | **教材全文检索**（倒排索引客户端） |
| `js/ai-window.js` | 右下角 AI 小窗（检索 + 可选问答） |
| `js/cloud-ai.js` | 问答用的 API 客户端（用户自带 Key） |
| `assets/data/q/` | 题库，按科目分章节切片成小 JSON |
| `assets/data/books/` | **教材正文**，31 本按页聚合 |
| `assets/data/search/` | **检索索引**，256 个哈希桶 |
| `assets/img/patho/` | 病理识图 WebP |

---

## 三、两块新数据是怎么来的

线上曾经只有 `assets/data/books/index.json`，31 本书的正文一个都没有，
点进去永远是「这本教材的正文还没上传」。现在补上了：

- **教材正文**：从本地 `med-rag` 知识库（人卫版 PDF 切片，32,877 片）按书名归并，
  重建成站点需要的「页 → 段落」结构。31 本、1,334 万字、10.5 万段。
  每本书有多个来源时（比如原版 + 桌面打印版），**整本择优**，不跨源合并——
  否则同一页正文会叠两次，页数会虚假翻倍。
- **检索索引**：中文 2-gram 倒排，索引单位是「页」。postings 用
  delta + varint + base64，并按 FNV-1a 分 256 个桶，单片约 62KB。
  一次查询只取 4～6 片，实测 12～75ms。

> ⚠️ 改了索引格式，一定要同时改 `js/kbsearch.js` 里的 `VER`，
> 否则浏览器会用缓存里的旧分片，解出乱码（曾把「命中 7 处」算成 20 处）。

---

## 四、AI 小窗现在是怎么工作的

试过三种后端，都不可用，注释都留在 `js/cloud-ai.js` 顶部：

1. WorkBuddy 云桥接 → 线上 502
2. Cloudflare Worker → Workers AI 的 key 没有部署权限（403），
   且 `api.cloudflare.com` 不返回 CORS 头
3. 本机 Ollama → 允许 CORS，但 GitHub Pages 是 https，
   调 `http://127.0.0.1` 属于混合内容，Chromium **静默拦截**（实测超时）

所以现在：

- **默认 = 检索模式**，不需要任何后端，能搜 31 本教材 + 当前题库
- **问答 = 可选**，用户在「设置 → AI 问答」填自己的 OpenAI 兼容 Key，
  浏览器直连（实测 DeepSeek / 硅基流动 / Moonshot 都有正确 CORS 头）

---

## 五、数据都在用户浏览器里

所有作答记录存 `localStorage`，不上传。换浏览器/清缓存会丢，
所以「设置」页有导出备份，「数据救援」页有一键归科修复。

Key 前缀：`sl:ans`（作答历史）、`sl:v3:rec`（v3 记录表）、
`sl:mark`（收藏）、`sl:known`（已掌握）、`sl:settings`（偏好）、
`sl:ai:byok`（API Key）。

---

## 六、已知但仍未处理的

- `assets/data/books/` 里 31 本书合计 34MB，首次点开某本书要下 0.6～3MB
- 病理识图只有 816 道带图题，图片是 WebP，离线需先手动「保存本题库」
- 组卷引擎的弱项加权依赖章节统计，题目做得太少时权重不准
