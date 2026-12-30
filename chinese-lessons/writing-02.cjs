// 國寫第 2 單元的圖。數據是自編的模擬數據，圖、題目和參考寫法用同一份；數值由下面核對。
const { bars } = require('../mixed-lessons/plot.cjs');

// 例題：圖書館各時段的平均人數
const visitors = [['早上', 20], ['中午', 65], ['下午', 25], ['放學後', 80]];
// 基本練習：自備餐具的比例。折扣自九月起，清洗區自十一月起
const share = [['九月', 12], ['十月', 18], ['十一月', 31], ['十二月', 33]];

const value = list => Object.fromEntries(list);
const { 九月, 十月, 十一月, 十二月 } = value(share);
if (十月 - 九月 !== 6 || 十一月 - 十月 !== 13 || 十二月 - 十一月 !== 2 || value(visitors).放學後 !== 4 * value(visitors).早上) throw new Error('國寫第 2 單元的數據和題目的答案不符');

const items = list => list.map(([label, number]) => ({ label: `${label} ${number}`, value: number }));
module.exports = { figures: {
  visitors: bars({ y: { min: 0, max: 100, step: 20, label: '平均人數（人）' }, items: items(visitors) }),
  share: bars({ y: { min: 0, max: 40, step: 10, label: '自備餐具的學生比例（％）' }, items: items(share) }),
} };
