// 第 26 單元的圖。數據是自編的模擬數據，圖、題目和答案用同一份；答案由下面重算核對。
const { arrow, bars, chart, ink, svg, text } = require('../mixed-lessons/plot.cjs');

// 例題：兩年的借閱冊數與小說占比
const loans = { 112: { total: 8000, novel: 0.40 }, 113: { total: 10000, novel: 0.36 } };
const novels = year => Math.round(loans[year].total * loans[year].novel);

// 基本練習：1～6 月平均每日搭乘人次
const riders = [420, 400, 450, 520, 580, 600];
const survey = { total: 200, price: 110, night: 120, other: 30 };

// 沒看過的短文：兩棟校舍的平均室溫
const rooms = { vine: 29.8, bare: 31.6 };

const near = (value, expected) => Math.abs(value - expected) < 1e-9;
const gains = riders.slice(1).map((value, index) => value - riders[index]);
if (novels(112) !== 3200 || novels(113) !== 3600 || Math.max(...gains) !== gains[2] || gains[2] !== 70
  || !near((riders[5] - riders[2]) / riders[2], 1 / 3) || !near(survey.night / survey.total, 0.6) || !near(survey.price / survey.total, 0.55)
  || survey.price + survey.night + survey.other <= survey.total || !near(+(rooms.bare - rooms.vine).toFixed(1), 1.8)) throw new Error('第 26 單元的數據和題目的答案不符');

// 流程圖：一格接一格往下
function flow(steps) {
  const width = 420, box = 300, height = 44, gap = 26, left = (width - box) / 2;
  return svg(width, steps.length * (height + gap) - gap + 20, steps.map((label, index) => {
    const y = 10 + index * (height + gap);
    return `<rect x="${left}" y="${y}" width="${box}" height="${height}" rx="6" fill="#eef2f8" stroke="${ink}" stroke-width="1.4"/>${text(width / 2, y + 28, label, { size: 15 })}`
      + (index ? arrow([width / 2, y - gap + 2], [width / 2, y - 3]) : '');
  }).join(''));
}

module.exports = { figures: {
  loans: bars({ y: { min: 0, max: 10000, step: 2000, label: '借閱冊數（冊）' }, items: [
    { label: '112 年總數', value: loans[112].total }, { label: '113 年總數', value: loans[113].total }] }),
  riders: chart({ x: { min: 1, max: 6, step: 1, label: '月份' }, y: { min: 300, max: 700, step: 100, minor: 50, label: '平均每日搭乘人次' },
    series: [{ points: riders.map((value, index) => [index + 1, value]), dots: true }],
    // 相鄰兩月的差只有 10 人次之分，目測不準，直接標出數值
    extra: ({ sx, sy }) => riders.map((value, index) => text(sx(index + 1) + (index === 0 ? 16 : index === 5 ? -4 : 0), sy(value) - 10, value, { size: 13, weight: 600 })).join('') }),
  printing: flow(['用膠泥刻字，用火燒硬', '在鐵板上鋪松脂、蠟和紙灰', '甲', '用火烘烤，使藥料稍微熔化', '乙', '印刷；用完再加熱，取下活字']),
  rooms: bars({ y: { min: 28, max: 32, step: 1, label: '下午兩點平均室溫（℃）' }, items: [
    { label: '有爬藤', value: rooms.vine }, { label: '沒有爬藤', value: rooms.bare }] }),
} };
