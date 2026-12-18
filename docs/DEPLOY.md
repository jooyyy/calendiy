# 发布说明（交给 Alma）

站点是纯静态文件，没有构建、没有 Node 运行时、没有环境变量。发布 = 把仓库里需要公开的文件同步到 `/var/www/calendar/`。

## 发布命令

在项目根目录执行。先跑一次 dry run，确认文件清单和删除项：

```bash
rsync -avn --delete \
  --exclude '.git/' \
  --exclude 'work/' \
  --exclude 'shots/' \
  --exclude 'tests/' \
  --exclude 'docs/' \
  --exclude 'BRIEF.md' \
  --exclude 'README.md' \
  --exclude '.DS_Store' \
  --exclude '.well-known/' \
  ./ <alma-ssh-user>@47.108.76.203:/var/www/calendar/
```

确认无误后去掉 `-n` 再执行一次：

```bash
rsync -av --delete \
  --exclude '.git/' \
  --exclude 'work/' \
  --exclude 'shots/' \
  --exclude 'tests/' \
  --exclude 'docs/' \
  --exclude 'BRIEF.md' \
  --exclude 'README.md' \
  --exclude '.DS_Store' \
  --exclude '.well-known/' \
  ./ <alma-ssh-user>@47.108.76.203:/var/www/calendar/
```

注意：

- 两边的路径结尾都有 `/`，表示同步目录内容，而不是在目标下再建一层 `calendar/`。
- `--delete` 会删除目标目录里源端已经不存在的文件。执行前确认 `/var/www/calendar/` 是本站专用目录，没有别人手动放的文件。
- 保留 `.well-known/` 是为了避免误删证书校验文件；证书本身走通配符，不需要每次续期时改站点。
- `assets/` 必须整体发布（样张、`credits.json`、`lunar.js`、字体都在里面）。
- `docs/`、`tests/`、`shots/`、`work/` 不发布；`docs/DESIGN-NOTES.md` 和验收记录只留在仓库里。

## 目标目录约定

```text
/var/www/calendar/
├── index.html
├── css/
│   └── app.css
├── js/
│   ├── config.js
│   ├── main.js
│   ├── calendar.js
│   ├── render.js
│   ├── dates.js
│   ├── voice.js
│   ├── store.js
│   └── export.js
└── assets/
    ├── fonts/
    ├── samples/          # 12 张样张 + credits.json
    └── vendor/           # lunar.js + LICENSE
```

没有需要写权限的目录。文件权限 `644`、目录 `755` 即可，属主按服务器现有约定（通常 `www-data` 或部署用户）。

## 需要在 nginx 上确认的东西

实现过程中**没有登录服务器，也没有改 nginx**。以下是发布后建议确认的点，均针对已有的 `calendar.bianzhou.net.conf`：

1. `root /var/www/calendar;`、`index index.html;`，且 `location /` 有 `try_files $uri $uri/ =404;`。这是纯静态站，**不要**加 SPA 的 `try_files ... /index.html` 回退。
2. MIME 正常：`.js` 返回 `application/javascript`，`.woff2` 返回 `font/woff2`，`.json` 返回 `application/json`。ES modules 对 MIME 很敏感，`.js` 被当成 `text/plain` 会导致整站白屏。
3. 若启用了 gzip/brotli，包含 `text/css`、`application/javascript`、`application/json`、`image/svg+xml`。
4. 缓存策略：`index.html` 建议 `no-cache` 或短缓存；`css/`、`js/` 没有文件名哈希，不要设 `immutable` 长缓存，建议几小时到一天；`assets/fonts/`、`assets/samples/` 可以长缓存。
5. HTTPS 证书继续走 `*.bianzhou.net` 通配符；确认 HTTP 正常跳 HTTPS。
6. 不需要 `client_max_body_size`（没有上传接口），也不需要反向代理、rewrite 或额外 location。
7. 如果服务器上启用了目录列表，建议关闭；本站所有页面都由 `index.html` 和应用内路由外的锚点组成。

## 发布后检查

```bash
curl -sI https://calendar.bianzhou.net/ | head -n 5
curl -sI https://calendar.bianzhou.net/js/main.js | grep -i '^content-type'
curl -sI https://calendar.bianzhou.net/assets/fonts/InstrumentSerif-Regular.woff2 | grep -i '^content-type'
```

然后在浏览器打开站点，确认：

- 首屏 Hero 有样张照片，不是「没有照片」占位。
- 控制台无报错，Network 里 `js/*.js`、`lunar.js`、两个字体都 200。
- 选一张照片、刷新后仍在（IndexedDB 正常）。
- 导出 PNG 的 Toast 显示目标像素，下载文件尺寸与尺寸卡片一致。
- 打印预览为 12 页，纸张尺寸与所选尺寸一致。
- 页脚能看到 12 位 Unsplash 摄影师署名。

## 回滚

静态发布没有数据库迁移。保留上一次的 `/var/www/calendar/` 快照（或直接重跑上一个提交的 rsync）即可回滚。用户照片和配置都存在各自浏览器里，不在服务器上，回滚站点不会丢失用户本地数据。
