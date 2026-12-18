// 测试专用：lunar.js 是浏览器 UMD 脚本（挂在 window 上），
// 在 node 里用 vm 跑一遍拿到 API，避免改动 vendor 文件。
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../../assets/vendor/lunar.js', import.meta.url), 'utf8');
const sandbox = {};
vm.runInNewContext(source, sandbox, { filename: 'lunar.js' });

export const lunarApi = {
  Solar: sandbox.Solar,
  Lunar: sandbox.Lunar,
  LunarYear: sandbox.LunarYear,
  HolidayUtil: sandbox.HolidayUtil
};
