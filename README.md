# calendiy

当前版本：1.0（https://github.com/jooyyy/calendiy）

把自己的照片做成一份可以打印的日历。纯静态站点：没有 npm、没有构建步骤、没有框架，照片只在浏览器里处理，不上传。

## 本地运行

在项目根目录：

```bash
python3 -m http.server 4020
```

然后打开 <http://localhost:4020/>。

必须通过 HTTP 打开，直接双击 `index.html`（`file://`）会因为浏览器限制而无法加载 ES modules 和 IndexedDB。项目没有依赖安装步骤，也不需要编译。

## 测试

```bash
node --test tests/
```

建议 Node 22.7+（在 Node 26 上验证过；ES module 语法检测需要较新的 Node）。不需要 `package.json`，测试用 Node 自带的 runner。共 24 个测试，覆盖中文日期解析、农历换算、节假日和 Canvas 裁切数学。UI、语音、打印分页的验收方式见 [docs/PROGRESS.md](docs/PROGRESS.md)。

## 目录

| 路径 | 作用 |
| --- | --- |
| `index.html` | 页面结构：Hero、编辑器、尺寸、导出、页脚署名 |
| `css/app.css` | 设计 token、布局、响应式、打印样式 |
| `js/main.js` | 启动、事件绑定、状态、照片列表、对话框、总装 |
| `js/calendar.js` | 月网格、农历/节气/节日、关键日期落格 |
| `js/render.js` | Canvas 整页渲染（屏幕 / PNG / 打印共用） |
| `js/dates.js` | 中文日期表达解析，纯函数 |
| `js/voice.js` | Web Speech API 封装 |
| `js/store.js` | IndexedDB（照片）+ localStorage（配置） |
| `js/export.js` | 打印页生成、PNG 下载 |
| `js/config.js` | 尺寸表、存储键、`AI_ENDPOINT`（当前为空） |
| `tests/` | `node --test` 单测和 lunar.js 测试适配器 |
| `assets/` | 样张、Unsplash 署名、lunar.js、字体 |
| `docs/` | 设计笔记、发布说明、验收记录 |

## 日期解析支持的说法

语音和文本输入走同一个解析器（`js/dates.js`）。日期是必须的，时间是可选项；一期只把时间存进关键日期数据，不画在日历上。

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
- 剩不下文字时按类型给默认名（生日 / 纪念日 / 节日 / 重要日子）
- 时间支持 `下午三点`、`晚上八点半`、`15:30` 等，存为 `15:00` / `20:30`

**听不懂时不猜**：会提示「没听懂日期，再说一次」，保留原始文本，方便手改或重说。

## 加一套主题

1. 在 `js/render.js` 的 `THEMES` 里加一项，字段照抄现有主题：纸张底色 `paper` / `paper2`、正文 `ink` / `ink2`、次要文字 `muted`、分隔线 `line` / `lineStrong`、强调色 `accent` / `accentText` / `accentSoft`、照片占位底色 `photoBg`。
2. 在 `index.html` 的 `#themeList` 里加一个按钮：

   ```html
   <button class="theme-option theme-mine" data-theme="mine" type="button">
     <span class="theme-swatch"><i></i><b>三月</b></span><span>主题名</span>
   </button>
   ```

3. 可选：在 `css/app.css` 里给 `.theme-mine` 写色板缩略图的背景，不写也能用。
4. 刷新页面。状态校验会从 `THEMES` 的键里取合法值，不需要改 `main.js`。

纸张尺寸表在 `js/config.js` 的 `SIZES`，每个尺寸同时给毫米和 300dpi 像素。

## 取舍

- **Canvas 而不是 DOM 排版**：屏幕预览、PNG、打印页共用同一份绘制代码，所见即所得；代价是文字不能选中、无 CSS 自动换行，所有换行和省略都在绘制层做。
- **打印走浏览器打印，不引 PDF 库**：用动态 `@page` 尺寸 + 12 个隐藏页面调用 `window.print()`。桌面按 200dpi、窄屏按 150dpi 生成（上限 2400px），避免 12 张大画布把移动端内存打爆；单月 PNG 则严格按配置的 300dpi 像素输出。
- **照片存在 IndexedDB，配置存在 localStorage**：没有账号和云同步。清浏览器站点数据会一起清掉；一期也还没有「导出工程文件」。
- **样张只在没放照片时使用**：12 张 Unsplash 样张随站点发布，画面上标「样张」，页脚保留署名；用户照片不会上传到任何地方。
- **语音识别本身依赖浏览器服务**：音频由 Chrome / Safari 背后的语音服务处理，照片不会参与；不支持 Web Speech 的浏览器会禁用麦克风，但文本解析完全可用。
- **年份范围 1900–2200**：和 lunar.js 的可用范围保持一致的保守限制。

部署说明见 [docs/DEPLOY.md](docs/DEPLOY.md)，一期验收记录见 [docs/PROGRESS.md](docs/PROGRESS.md)。
