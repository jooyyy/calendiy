# 设计底稿（上一轮 pi 的产出，已提炼）

> 这是已经想清楚的部分，**照这个做，不要重新设计**。原稿是 13 万字的推理记录，这里只留结论。

## 页面结构（一页到底，滚动式）

1. **Hero** —— 一句话说清这是什么 + 一张实时渲染的 6 寸样张（用 Canvas 真渲染，不是图片）
2. **#editor 工作区** —— 应用本体（下面的三区布局）
3. **#sizes 打印尺寸** —— 四张卡片，按比例画出纸张轮廓（A4 最高 → 6 寸最小），标毫米 + 300dpi 像素
4. **#export 导出与隐私** —— 大字标题「照片不上传，也不需要账号。」+ 三条流程说明
5. **Footer** —— 域名、Unsplash 署名

## 工作区布局

- ≥1180px：左侧 344px 面板 + 中间舞台（深色底，画布居中带纸张阴影）。
- ≤940px：单列，舞台上移，面板在下。
- 顶部：品牌 + 「导出」按钮；舞台上方：`‹ 三月 · MARCH ›` + 页码 `3 / 12`；舞台下方：12 个月缩略图条 + 缩放滑杆。

**左侧面板四个 Tab**：

| Tab | 内容 |
| --- | --- |
| 版式 | 纸张尺寸（4 选 1，带毫米副标题）、横竖方向、三种版式卡片（SVG 小示意） |
| 照片 | 12 格月历缩略图网格，空格显示「+」；「添加照片」多选按顺序填充；单格删除；全部清空 |
| 样式 | 三套主题色板（素纸 / 牛皮 / 墨夜）+ 字体（宋 / 黑） |
| 日历 | 年份步进器、周起始（周一/周日）、开关：农历、节气、节日与调休、周末着色、月名英文、顶部标题、底部落款 |

**默认年份**：当前月 ≥10 时默认**下一年**（今天 2026-12，所以默认 2027）。这是做日历的实际场景。

## 设计 token（直接抄）

```css
:root{
  --paper:#f5f1e8; --paper-2:#ece6da; --card:#fbf8f2; --white:#fffdf9;
  --ink:#1f1b16; --ink-2:#3a342c; --muted:#6f675b;
  --line:rgba(31,27,22,.14); --line-strong:rgba(31,27,22,.28);
  --accent:#b4452a; --accent-dark:#93351f; --accent-soft:#f3ddd3;
  --accent-text:#9a3a22;   /* 小字用这个，纯 accent 对比度不够 */
  --dark:#191613; --dark-2:#221e1a; --dark-ink:#f3ecdf; --dark-muted:#a79d8d;
  --serif:"Instrument Serif","Songti SC","STSong","Noto Serif CJK SC",serif;
  --sans:-apple-system,"PingFang SC","Hiragino Sans GB","Noto Sans CJK SC",sans-serif;
  --mono:ui-monospace,"SF Mono",Menlo,monospace;
  --r:14px; --shadow:0 1px 2px rgba(31,27,22,.06),0 12px 32px rgba(31,27,22,.08);
  --ease:cubic-bezier(.2,.8,.2,1);
}
```

正文 16px/1.65；h1/h2 衬线，`clamp(30px,3.2vw,46px)`；eyebrow 13px 500 字距 .04em、颜色 `--accent-text`。
按钮高 46px、圆角 10px、focus-visible 用 2px accent 外描边。
导航栏**不要毛玻璃**，用实色 `--paper` + 1px 下边线。

## 舞台（中间那块深色区）

- 底色 `radial-gradient(ellipse at 50% 35%, #2a2520, #171411)`，很轻。
- 纸张阴影：`0 2px 4px rgba(0,0,0,.35), 0 24px 60px rgba(0,0,0,.55)`。
- 拖拽照片进来时：虚线 accent 描边 + 「松开，放进这个月」。
- 照片调整模式：拖拽平移、滚轮/滑杆缩放、双击复位；光标 grab / grabbing。

## 农历 / 节气 / 调休

用 `assets/vendor/lunar.js`（6tail 的 lunar-javascript，MIT）：

- `Solar.fromYmd(y,m,d).getLunar()` → 农历日、节气、节日
- `HolidayUtil.getHoliday(y,m,d)` → 法定节假日与调休（有数据的年份才标「休 / 班」）

## 文案风格

平实、不吹。说清楚「照片在你浏览器里」「300dpi」「6 寸是 102×152mm」。
不要出现「AI 赋能」「一站式」这类词。价格、用户数、评价一律不要编。
