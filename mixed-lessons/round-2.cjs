// 第二回的圖、重算的數值。溶解度是常用的文獻數據，其他是自編的模擬數據。
const { arrow, chart, colors, dot, line, svg, text } = require('./plot.cjs');

// 2-1 電梯：體重計讀數（N）、學生質量 60 kg、g＝10 m/s²
const mass = 60, stages = [[0, 2, 660], [2, 8, 600], [8, 10, 540], [10, 12, 600]];
const reading = stages.flatMap(([from, to, force]) => [[from, force], [to, force]]);
const speed = stages.reduce((points, [from, to, force]) => [...points, [to, points.at(-1)[1] + (force / mass - 10) * (to - from)]], [[0, 0]]);
const height = speed.slice(1).reduce((sum, [time, v], index) => sum + (v + speed[index][1]) / 2 * (time - speed[index][0]), 0);
if (Math.abs(speed.at(-1)[1]) > 1e-9) throw new Error('電梯最後沒有停下來');
const speedAxes = { x: { min: 0, max: 12, step: 2, minor: 1, label: '時間（秒）' }, y: { min: 0, max: 3, step: 1, minor: 0.5, label: '速度（m/s）' } };

// 2-2 溶解度（g/100 g 水）：0～60 ℃，每 10 ℃
const nitrate = [13.3, 20.9, 31.6, 45.8, 63.9, 85.5, 110], salt = [35.7, 35.8, 36.0, 36.3, 36.6, 37.0, 37.3];
const by10 = values => values.map((value, index) => [index * 10, value]);
const dissolved = [nitrate[6] / 2, nitrate[2] / 2], crystal = dissolved[0] - dissolved[1];
// 50 g 在 100 g 水中剛好飽和的溫度：在 30 ℃ 和 40 ℃ 之間內插
const start = 30 + (50 - nitrate[3]) / (nitrate[4] - nitrate[3]) * 10;
const solubility = (series = [], extra) => chart({ height: 330, x: { min: 0, max: 60, step: 10, minor: 2, label: '溫度（℃）' }, y: { min: 0, max: 120, step: 20, minor: 4, label: '溶解度（g/100 g 水）' },
  series: [{ points: by10(nitrate), dots: true, label: '硝酸鉀', at: [46, 92] }, { points: by10(salt), dots: true, color: colors[1], label: '氯化鈉', at: [52, 26] }, ...series], extra });

// 2-3 演化樹：甲乙差 2、和丙差 8、和丁差 14
const tree = (() => {
  const x = { 甲: 60, 乙: 130, 丙: 220, 丁: 320 }, top = 40, level = { near: 75, middle: 150, root: 225 };
  const ab = (x.甲 + x.乙) / 2, abc = (ab + x.丙) / 2, root = (abc + x.丁) / 2;
  return svg(380, 260, [
    ...Object.entries(x).map(([name, at]) => text(at, 28, name, { size: 16, weight: 600 })),
    line([[x.甲, top], [ab, level.near], [x.乙, top]]), line([[ab, level.near], [abc, level.middle], [x.丙, top]]), line([[abc, level.middle], [root, level.root], [x.丁, top]]),
    ...[[ab, level.near], [abc, level.middle], [root, level.root]].map(([cx, cy]) => dot(cx, cy)),
    text(ab - 12, level.near + 16, '差異 2', { anchor: 'end', size: 13 }), text(abc - 12, level.middle + 16, '差異 8', { anchor: 'end', size: 13 }), text(root - 12, level.root + 14, '差異 14', { anchor: 'end', size: 13 }),
  ].join(''));
})();

// 2-4 溫躍層深度（公尺），由西（160°E）到東（100°W）
const usual = [170, 150, 130, 100, 70, 40], warm = [130, 125, 120, 110, 100, 90], places = ['160°E', '180°', '160°W', '140°W', '120°W', '100°W'];
const across = values => values.map((value, index) => [index, value]);
const thermocline = series => chart({ height: 310, right: 26, x: { min: 0, max: 5, step: 1, label: '位置（西 → 東）', format: value => places[value] }, y: { min: 200, max: 0, step: -50, minor: -10, label: '深度（公尺）' }, series });
const normal = { points: across(usual), dots: true, label: '正常年', at: [1, 172] };

// 112 年第 60 題：2.0 μg/mL 換成體積莫耳濃度
const lugdunin = 2.0e-6 * 1000 / 782;

module.exports = {
  figures: {
    scale: chart({ x: { min: 0, max: 12, step: 2, minor: 1, label: '時間（秒）' }, y: { min: 500, max: 700, step: 50, minor: 10, label: '體重計讀數（N）' }, series: [{ points: reading }] }),
    'speed-grid': chart(speedAxes),
    'speed-answer': chart({ ...speedAxes, series: [{ points: speed }] }),
    solubility: solubility(),
    'solubility-answer': solubility([], ({ sx, sy }) => `${arrow([sx(40), sy(50)], [sx(start) + 2, sy(50)], { color: colors[2] })}${dot(sx(40), sy(50), colors[2], 5)}${text(sx(40) + 14, sy(50) + 5, 'P', { color: colors[2], weight: 700, anchor: 'start' })}${line([[sx(start), sy(50)], [sx(start), sy(0)]], { color: colors[2], dash: '4 4' })}`),
    'tree-answer': tree,
    thermocline: thermocline([normal]),
    'thermocline-answer': thermocline([normal, { points: across(warm), dots: true, color: colors[1], label: '聖嬰年', at: [4.2, 118] }]),
  },
  text: {},
  answers: { 16: [usual[0] - usual[5], warm[0] - warm[5]] },
  mentions: { 2: [`${((stages[0][2] - 600) / mass).toFixed(1)} m/s²`], 4: [`${height} m`], 6: [`${dissolved[0].toFixed(1)} g`, `${dissolved[1].toFixed(1)} g`, `${crystal.toFixed(1)} g`], 8: [`約 ${start.toFixed(0)} ℃`], 11: [`${200 * 8 / 2} 萬年`] },
  exam: { lugdunin },
};
