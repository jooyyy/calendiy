// 站点级配置。一期所有解析都在本地完成；未来要做大模型兜底解析时，
// 把 AI_ENDPOINT 填成自己的服务地址即可（当前为空，代码不会发起任何网络请求）。
export const AI_ENDPOINT = '';

export const SITE_URL = 'calendar.bianzhou.net';

// 本地配置键；改结构时升版本号，读旧数据时由 main.js 的 sanitize 做字段兜底。
export const STORAGE_KEY = 'calendar' + '.diy.v1';
export const DB_NAME = 'calendar-diy';
export const DB_VERSION = 1;
export const PHOTO_STORE = 'photos';

export const SIZES = {
  a4: { id: 'a4', label: 'A4', mm: [210, 297], px: [2480, 3508] },
  a5: { id: 'a5', label: 'A5', mm: [148, 210], px: [1748, 2480] },
  r7: { id: 'r7', label: '7 寸', sub: '5R', mm: [127, 178], px: [1500, 2102] },
  r6: { id: 'r6', label: '6 寸', sub: '4R', mm: [102, 152], px: [1205, 1795] }
};

export const MONTH_ZH = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
export const MONTH_EN = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
export const WEEKDAY_ZH = ['日', '一', '二', '三', '四', '五', '六'];
