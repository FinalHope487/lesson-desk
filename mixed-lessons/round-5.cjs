// 115 年的參考答案圖與重算的數值；第 50、53 題的點用題本表 9、表 10 的數值。
const { arrow, chart, colors, line, svg, text } = require('./plot.cjs');
const near = (value, want, name, tolerance = 0.01) => { if (Math.abs(value - want) > Math.abs(want) * tolerance) throw new Error(`${name}：${value} 不是 ${want}`); };

// 時間的檢查點：110 分鐘 ÷ 128 分
[[8, 7], [20, 17], [28, 24], [36, 31], [48, 41], [56, 48]].forEach(([points, minutes]) => { if (Math.round(points * 110 / 128) !== minutes) throw new Error(`累計 ${points} 分的時間不對`); });

const moles = 88.0e-6 / 110, grams = 110 / 6.02e23 * (65.4 + 32.0);
near(6.63e-34 * 3e8 / 13.5e-9, 1.47e-17, '第 48 題的光子能量');
near(-1.6 - -5.0, 3.4, '第 47 題的能階差');
const energy = 1e3 * 2.5e6 * 10 * 4 * 0.25;
near(energy * 4 * 365 / 3.6e6, 1e7, '第 52 題的一年發電量', 0.05);

const tide = [[13, -0.75], [15, -1.5], [17, -1.0], [19, 0.25], [21, 1.75], [23, 1.0], [25, -0.25]];
const range = Math.max(...tide.map(([, y]) => y)) - Math.min(...tide.map(([, y]) => y));

// 磁鐵：z＜0 用量值較小的一列、電流為負；z＞0 用量值較大的一列、電流為正
const small = [[5, 3.40], [10, 2.10], [15, 0.95], [20, 0.43]], large = [[5, 4.30], [10, 2.70], [15, 1.20], [20, 0.54]];
const coil = [...small.map(([z, i]) => [-z, -i]), ...large];

const wave = svg(420, 230, (() => {
  const curve = (amplitude, color) => line(Array.from({ length: 121 }, (_, index) => [40 + index * 3, 110 - amplitude * Math.sin(index / 120 * 4 * Math.PI)]), { color, width: 2.6 });
  return [arrow([40, 205], [40, 14]), arrow([40, 110], [412, 110]), text(52, 24, '電場', { anchor: 'start', size: 13 }), text(394, 98, '位置', { size: 13 }),
    line([[40, 40], [400, 40]], { color: '#8a919c', dash: '6 5' }), line([[40, 180], [400, 180]], { color: '#8a919c', dash: '6 5' }),
    curve(70, colors[0]), curve(56, colors[1]), text(265, 32, 'R₂', { color: colors[0], weight: 600 }), text(265, 82, 'R₃', { color: colors[1], weight: 600 })].join('');
})());

const ray = svg(420, 270, (() => {
  const center = [210, 130], end = (angle, length, down) => [210 + length * Math.sin(angle * Math.PI / 180), 130 + (down ? 1 : -1) * length * Math.cos(angle * Math.PI / 180)];
  return [`<rect x="60" y="20" width="300" height="110" fill="${'#e3e6eb'}"/>`, line([[60, 130], [360, 130]], { width: 2 }), line([[210, 20], [210, 245]], { color: '#8a919c', dash: '6 5' }),
    arrow(end(-25, 105), center), arrow(center, end(25, 105), { color: colors[0], width: 2.6 }), arrow(center, end(42, 115, true), { color: colors[1], width: 2.6 }),
    text(158, 52, 'I', { size: 15 }), text(268, 48, '反射', { color: colors[0], weight: 600 }), text(312, 205, '折射', { color: colors[1], weight: 600 }),
    text(68, 118, '慢波速介質', { anchor: 'start', size: 13 }), text(68, 150, '快波速介質', { anchor: 'start', size: 13 }), text(204, 260, '法線', { size: 13 })].join('');
})());

module.exports = {
  figures: {
    'wave-answer': wave,
    'ray-answer': ray,
    'tide-answer': chart({ height: 320, x: { min: 13, max: 25, step: 2, minor: 1, label: '潮位記錄時間（時）', format: hour => String(hour % 24) }, y: { min: -2, max: 2, step: 0.5, minor: 0.25, label: '相對潮位高度（公尺）', format: value => value.toFixed(1).replace('-', '−') }, series: [{ points: tide, dots: true }] }),
    'coil-answer': chart({ height: 340, x: { min: -25, max: 25, step: 5, label: 'z（cm）' }, y: { min: -5, max: 5, step: 1, label: 'I（mA）' }, series: [{ points: coil, line: false, dots: true, color: colors[1] }],
      extra: ({ sx, sy }) => line([[sx(-25), sy(0)], [sx(25), sy(0)]], { width: 1.6 }) + line([[sx(0), sy(-5)], [sx(0), sy(5)]], { width: 1.6 }) }),
  },
  text: {},
  answers: {},
  mentions: { '115 年第 46-1': [`${(moles * 1e7).toFixed(1)}×10⁻⁷ mol`], '115 年第 46-2': [`${(grams * 1e20).toFixed(2)}×10⁻²⁰ g`], '115 年第 50-2': [`${range} 公尺`] },
};
