<div align="center">
  <img src="assets/logo.svg" width="72" alt="calendiy logo">
  <h1>calendiy</h1>
  <p>把自己的照片做成一份可以打印的日历。</p>
  <p>
    <a href="https://calendar.bianzhou.net"><strong>在线体验 →</strong></a> ·
    <a href="https://github.com/jooyyy/calendiy/releases/tag/v1.0">Release v1.0</a> ·
    <a href="docs/DEPLOY.md">部署说明</a>
  </p>
  <p>
    <img alt="纯静态，无构建" src="https://img.shields.io/badge/pure%20static-no%20build-6f7a4b">
    <img alt="照片不上传" src="https://img.shields.io/badge/photos-local--only-b4452a">
    <img alt="简体中文" src="https://img.shields.io/badge/UI-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-3a342c">
    <img alt="tests 36 passing" src="https://img.shields.io/badge/tests-36%20passing-4f7a3a">
  </p>
</div>

<p align="center">
  <img src="docs/screenshots/home.jpg" alt="calendiy 首页：十种日历版式排开预览" width="100%">
</p>

calendiy 是一个纯前端日历 DIY 工具：挑照片、选版式、填上重要日子，就能得到一份 12 页、可直接打印的日历。没有账号、没有后端、没有 npm 和构建步骤，照片与设置只保存在你自己的浏览器里。

## 功能特性

- **10 种版式**：4 个模板家族——插画日历、备忘日历、打卡日历、全年日历，每个模板提供 2–4 种派生样式；模板可按月独立选择，也可以一键应用到全部月份。
- **照片编排**：按月上传 / 替换 / 移除照片，支持一次多选、拖拽放入、粘贴图片、手机相册，以及 HEIC 和从视频中选一帧；照片可拖动平移和 100%–400% 缩放。
- **日期标注**：自动显示农历、节气、节日与调休、周末着色；可以把周起始设为周一或周日，年份范围 1900–2200。
- **关键日期**：用一句话添加生日、纪念日、节日等重要日子，支持公历、农历、闰月、相对日期和每年重复；可以打字，也可以用浏览器语音输入。
- **字体与字重**：年份 / 月份、日期、星期、日期标注四类文字可分别设置字体（慵懒 / 黑体 / 宋体）和字重（细 / 常规 / 粗），另有 10 款手写英文字体。
- **纸张与导出**：支持 A4、A5、7 寸 5R、6 寸 4R 的竖版 / 横版；单月 PNG 按 300dpi 输出，打印 / PDF 一次生成完整 12 页，并在导出前提供确认清单。
- **移动端可用**：编辑页在窄屏下变为左右抽屉，顶部悬浮纯图标按钮，支持触屏操作和 iPhone Safari 相册选择。
- **本地优先**：照片存 IndexedDB，配置存 localStorage；不上传、不联网请求照片，关掉页面再回来还在（清除站点数据会一并清空）。
- **只保留简体中文**：界面文案、地区预设与法定节假日数据均只维护 `zh-CN`，旧设置会自动回退到简体中文。

<p align="center">
  <img src="docs/screenshots/editor.jpg" alt="calendiy 编辑器：左侧版式设置、中间实时预览、右侧十二个月缩略图" width="100%">
</p>

## 模板与派生样式

<table>
  <tr>
    <td align="center" width="20%"><img src="assets/home/01-illustration-standard.jpg" alt="插画日历 · 经典全幅" width="150"><br><sub>插画日历 · 经典全幅</sub></td>
    <td align="center" width="20%"><img src="assets/home/02-illustration-half.jpg" alt="插画日历 · 半幅" width="150"><br><sub>插画日历 · 半幅</sub></td>
    <td align="center" width="20%"><img src="assets/home/03-illustration-frame.jpg" alt="插画日历 · 画框留白" width="150"><br><sub>插画日历 · 画框留白</sub></td>
    <td align="center" width="20%"><img src="assets/home/04-illustration-split.jpg" alt="插画日历 · 左右分栏" width="150"><br><sub>插画日历 · 左右分栏</sub></td>
    <td align="center" width="20%"><img src="assets/home/05-memo-journal.jpg" alt="备忘日历 · 杂志图文" width="150"><br><sub>备忘日历 · 杂志图文</sub></td>
  </tr>
  <tr>
    <td align="center" width="20%"><img src="assets/home/06-memo-monthly.jpg" alt="备忘日历 · 手账月计划" width="150"><br><sub>备忘日历 · 手账月计划</sub></td>
    <td align="center" width="20%"><img src="assets/home/07-tracker-matrix.jpg" alt="打卡日历 · 经典矩阵" width="150"><br><sub>打卡日历 · 经典矩阵</sub></td>
    <td align="center" width="20%"><img src="assets/home/08-tracker-grid.jpg" alt="打卡日历 · 习惯方阵" width="150"><br><sub>打卡日历 · 习惯方阵</sub></td>
    <td align="center" width="20%"><img src="assets/home/09-yearly-poster.jpg" alt="全年日历 · 艺术海报" width="150"><br><sub>全年日历 · 艺术海报</sub></td>
    <td align="center" width="20%"><img src="assets/home/10-yearly-sidebar.jpg" alt="全年日历 · 侧栏总览" width="150"><br><sub>全年日历 · 侧栏总览</sub></td>
  </tr>
</table>

## 快速开始

### 在线使用

打开 [calendar.bianzhou.net](https://calendar.bianzhou.net)，选择照片后即可开始排版。所有处理都在浏览器本地完成。

### 本地运行

项目没有依赖安装和编译步骤。在项目根目录启动任意静态文件服务器即可：

```bash
python3 -m http.server 4020
```

然后打开 <http://localhost:4020/>。需要 Node 22.7+ 才能运行测试（在 Node 26 上验证过），但页面本身不依赖 Node。

> 必须通过 HTTP 访问。直接双击打开 `index.html`（`file://`）时，浏览器会限制 ES modules 和 IndexedDB，页面无法正常工作。

### 运行测试

```bash
node --test tests/
```

共 36 项测试，覆盖中文日期解析、农历与节假日换算、Canvas 裁切数学、模板 / 地区预设 / 简体中文回退，不需要 `package.json`。

## 日期解析支持的说法

关键日期输入框和语音输入共用同一个解析器（`js/dates.js`）。日期是必须的，时间是可选项；时间会保存到关键日期数据中。

**公历**

- `3月8日`、`三月八号`、`三月八`
- `2026年3月8号`（写明年份就只在那一年显示）
- `3/8`

**相对今天**

- `明天`、`后天`、`大后天`、`今天`、`昨天`
- `下周三`、`下下周五`、`这个星期天`、`下个礼拜一`
- `这个月十五号`
- `月底`、`下个月底`

**农历**

- 出现 `农历` / `阴历`，或 `正月` / `冬月` / `腊月` / `闰月` / `廿三` 等词时按农历解析
- 例：`腊月二十三，小年`、`农历八月十五`、`农历正月初一`
- `闰二月初一` 这类在目标年份不存在的日期会明确报错，不会落到邻近日期

**年份与重复**

- `明年` / `今年` / `后年`（相对今天）
- 含 `每年` / `每年都要` / `生日` 时勾选「每年重复」
- 写死年份且不重复的日期，只在指定年份显示

**标题与时间**

- 扣掉日期、时间、重复词之后剩下的文字作为标题，例如「三月八号，妈妈生日」→ 标题「妈妈生日」
- 剩不下文字时按类型给默认名（生日 / 纪念日 / 节日 / 其他）
- 时间支持 `下午三点`、`晚上八点半`、`15:30` 等

**听不懂时不猜**：会提示「没听懂日期，再说一次」，保留原始文本，方便手改或重说。语音识别不可用时，文字解析仍然完全可用。

## 目录结构

| 路径 | 作用 |
| --- | --- |
| `index.html` | 首页：卡片展示、自动滚动与拖拽滑动、进入编辑器的入口 |
| `editor.html` | 编辑器页面：版式 / 内容设置、实时预览、十二个月缩略图、日期与视频对话框 |
| `css/app.css` | 设计 token、首页与编辑器布局、抽屉式移动端布局、打印样式 |
| `css/bounce-cards.css` | 首页卡片堆叠 / 排开动画的基础样式 |
| `js/main.js` | 编辑器启动、状态与事件绑定、照片 / 关键日期 / 导出总装 |
| `js/home.js` | 首页卡片初始化参数与断点配置 |
| `js/bounce-cards.js` | 首页卡片排布、循环滚动、hover 暂停放大、拖拽惯性 |
| `js/render.js` | Canvas 整页渲染（屏幕 / PNG / 打印共用） |
| `js/calendar.js` | 月网格、农历 / 节气 / 节日、关键日期落格 |
| `js/dates.js` | 中文日期表达解析，纯函数 |
| `js/regions.js` | 简体中文地区预设、法定节假日与月网格数据 |
| `js/templates.js` | 模板与派生样式元数据 |
| `js/i18n.js` | 简体中文界面文案与插值 |
| `js/voice.js` | Web Speech API 封装 |
| `js/store.js` | IndexedDB（照片）+ localStorage（配置） |
| `js/export.js` | 12 页打印页生成、PNG 下载 |
| `js/config.js` | 纸张尺寸表、存储键、默认常量 |
| `assets/home/` | 首页 10 种版式预览图 |
| `assets/samples/` | 12 张 Unsplash 样张与 `credits.json` 署名 |
| `assets/vendor/` | `lunar.js`、`heic-to.js` 及许可证文件 |
| `tests/` | `node --test` 单元测试 |
| `docs/` | 部署说明、设计记录、验收记录 |

## 技术说明与取舍

- **Canvas 而不是 DOM 排版**：屏幕预览、PNG、打印页共用同一份绘制代码，所见即所得；代价是文字不能选中、无 CSS 自动换行，所有换行和省略都在绘制层完成。
- **打印走浏览器打印，不引 PDF 库**：通过动态 `@page` 尺寸生成 12 个隐藏页面，再交给 `window.print()`；桌面按 200dpi、窄屏按 150dpi 生成（上限 2400px），避免 12 张大画布把移动端内存打爆；单月 PNG 则严格按配置的 300dpi 像素输出。
- **照片与配置都在本地**：照片存在 IndexedDB，配置存在 localStorage，没有账号和云同步。清浏览器站点数据会一起清掉；IndexedDB 写入失败时会降级为仅当前会话保留，不打断使用。
- **照片识别与 HEIC**：选择文件时容忍手机相册返回空 MIME 类型或 `application/octet-stream`；HEIC 优先交给浏览器原生解码，失败时再用内置转换器。
- **样张只用于占位预览**：未放照片的月份会用内置的 12 张 Unsplash 样张填充，画面上标有「样张」，方便直接看排版效果；用户照片不会上传到任何地方。样张署名保存在 `assets/samples/credits.json`。
- **语音识别依赖浏览器服务**：音频由 Chrome / Safari 背后的语音服务处理，照片不会参与；不支持 Web Speech 的浏览器会禁用麦克风，但文字解析完全可用。
- **年份范围 1900–2200**：与 `lunar.js` 的可用范围保持一致。
- **单语言与静态部署**：界面只保留简体中文，JavaScript 使用原生 ES modules，没有框架、打包器或运行时依赖；任意静态托管都能部署。

## 扩展与二次开发

- **加减模板或派生样式**：在 `js/templates.js` 维护模板 / 变体键，在 `js/render.js` 实现对应绘制。
- **调整纸张尺寸**：修改 `js/config.js` 的 `SIZES`（同时提供毫米与 300dpi 像素）。
- **修改界面文案**：修改 `js/i18n.js` 的 `MESSAGES['zh-CN']`；页面上的 `data-i18n` 属性会自动套用。
- **调整配色与圆角**：修改 `css/app.css` 顶部的 `:root` 设计 token。

部署到自己的服务器时，可参考 [docs/DEPLOY.md](docs/DEPLOY.md)：站点是纯静态文件，没有构建产物，也没有需要写权限的目录。
