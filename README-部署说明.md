# 医学学习站 · 部署说明

这是纯静态站点，把整个目录传到任意静态托管即可。

## GitLab Pages（推荐，和同学那个一样）

```bash
# 1. 新建一个空仓库，例如 medstudy
# 2. 把本目录里的文件推到仓库根目录
git init && git add -A && git commit -m "deploy"
git remote add origin git@gitlab.com:<你的用户名>/medstudy.git
git push -u origin main
# 3. 仓库设置 → Pages → Deployment → 选 main 分支 / root
#    几分钟后得到 https://<用户名>.gitlab.io/medstudy/
```

注意：GitLab Pages 是按仓库路径走的，站点会挂在
`https://<用户名>.gitlab.io/<仓库名>/` 下，所有页面里的相对路径都能自适应，
无需改任何链接。

## Netlify / Vercel / Cloudflare Pages

把整个目录拖进它们的部署界面即可（build command 留空，publish directory 填 `.`）。

## 本地预览

```bash
cd deploy && python -m http.server 8080
# 打开 http://127.0.0.1:8080/
```

## 说明

- 站点是纯静态的，刷题、识图、模拟考试、错题本、复习队列全部可用
- AI 问答与教材检索需要后端（/ask、/search、/health），公网部署后这两个功能
  会自动降级为「检索模式」或不可用，不影响其他功能
- 学习记录存在访问者自己的浏览器 localStorage 里，不会上传
