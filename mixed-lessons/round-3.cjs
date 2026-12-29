// 第三回的圖、重算的數值。反照率是常見的概略值，其他是自編的模擬數據。
const { arrow, bars, chart, colors, dot, ink, line, svg, text } = require('./plot.cjs');

// 3-1 磁鐵 0.050 kg 在 1.0 m 銅管裡等速落下 4.0 s，g＝10 m/s²
const weight = 0.050 * 10, energy = weight * 1.0, kinetic = 0.5 * 0.050 * (1.0 / 4.0) ** 2;
if (Math.abs(Math.sqrt(2 * 1.0 / 10) - 0.45) > 0.01) throw new Error('自由落下 1.0 m 的時間應該約 0.45 s');

// 3-2 鐵鏽：增加的 0.12 g 都是氧；4Fe＋3O₂→2Fe₂O₃
const oxygen = 0.12 / 32, iron = oxygen * 4 / 3, rusted = iron * 56;

// 3-3 蚊子：第 0～6 年噴藥，之後停止
const years = [0, 2, 4, 6, 8, 10], killed = [95, 80, 55, 30, 45, 60], resistant = [2, 15, 40, 65, 50, 35];
const pair = values => values.map((value, index) => [years[index], value]);

// 3-4 反照率與吸收的太陽輻射
const ice = 0.60, sea = 0.07, extra = (ice - sea) * 200, power = extra * 100e6;

// 113 年第 46 題：等速通過，6～12 秒和 0～6 秒以（6, 0）為中心點對稱
const pulse = t => -Math.exp(-(((t - 3) / 0.75) ** 2)) + Math.exp(-(((t - 9) / 0.75) ** 2));
const induced = (() => {
  const x = t => 40 + t * 30, y = value => 120 - value * 62;
  const draw = (from, to) => Array.from({ length: Math.round((to - from) * 8) + 1 }, (_, index) => { const t = from + index / 8; return [x(t), y(pulse(t))]; });
  return svg(460, 230, [
    arrow([40, 215], [40, 18]), arrow([40, 120], [435, 120]), text(48, 26, '應電流', { anchor: 'start', size: 13 }), text(422, 108, '時間（秒）', { size: 13 }),
    ...[3, 6, 9, 12].flatMap(t => [line([[x(t), 116], [x(t), 124]]), text(x(t), 140, t, { size: 13 })]),
    line(draw(0, 6), { width: 2.2 }), line(draw(6, 12), { color: colors[1], width: 2.4 }),
    arrow([x(9), 200], [x(9), 150], { color: colors[1] }), text(x(9), 217, 'N 極恰脫離環圈甲中心', { color: colors[1], size: 13 }), dot(x(6), 120, ink, 3.5),
  ].join(''));
})();
// 113 年第 49 題：先用甲醇驗證列式，再算正丙醇
const price = (perKilogram, molar, electrons) => perKilogram / (1000 / molar * electrons);
if (Math.abs(price(16.9, 32, 6) - 0.090) > 0.001 || Math.abs(price(40.7, 28, 12) - 0.095) > 0.001) throw new Error('換算方式和表 5 不符');

module.exports = {
  figures: {
    mosquito: chart({ height: 320, x: { min: 0, max: 10, step: 2, label: '時間（年）' }, y: { min: 0, max: 100, step: 20, minor: 5, label: '百分率（%）' },
      series: [{ points: pair(killed), dots: true, label: '殺死的比例', at: [3.3, 82] }, { points: pair(resistant), dots: true, color: colors[1], label: '抗藥基因的比例', at: [4.4, 22] }],
      extra: ({ sx, sy }) => `${line([[sx(6), sy(0)], [sx(6), sy(100)]], { dash: '6 5' })}${text(sx(6) + 6, sy(93), '停止噴藥', { anchor: 'start', size: 13 })}` }),
    albedo: bars({ y: { min: 0, max: 1, step: 0.2, label: '反照率' }, items: [{ label: '新雪', value: 0.85 }, { label: '海冰', value: ice }, { label: '森林', value: 0.15 }, { label: '海水', value: sea }] }),
    'induced-answer': induced,
  },
  text: {},
  answers: {},
  mentions: { 3: [`${weight.toFixed(2)} N`, `${energy.toFixed(2)} J`, `${kinetic.toFixed(4)} J`], 7: [`${oxygen.toFixed(5)} mol`, `${iron.toFixed(4)} mol`, `${rusted.toFixed(2)} g`], 14: [`${(ice - sea).toFixed(2)}`, `${extra.toFixed(0)} W`, `${(power / 1e10).toFixed(2)}×10¹⁰ W`] },
  exam: { propanol: price(45.0, 60, 18), ratio: [(18 - 10.8) / 12, (10.8 - 6) / 12] },
};
