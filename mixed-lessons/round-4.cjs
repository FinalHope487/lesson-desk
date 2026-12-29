// 第四回的圖、重算的數值。自編題組是模擬數據；114 年第 38 題的參考答案圖用題本表 2 的數值。
const { chart, colors, dot, ink, line, svg, text } = require('./plot.cjs');
const near = (value, want, name, tolerance = 0.01) => { if (Math.abs(value - want) > Math.abs(want) * tolerance) throw new Error(`${name}：${value} 不是 ${want}`); };
const power = (value, digits, exponent) => `${(value / 10 ** exponent).toFixed(digits)}×10${[...String(exponent)].map(char => '⁰¹²³⁴⁵⁶⁷⁸⁹'[char]).join('')}`;

// 4-1 電動車：20 m/s 用 8 秒停下，回收 60%
const mass = 1600, speed = 20, slowing = speed / (12 - 4), kinetic = 0.5 * mass * speed ** 2, stored = kinetic * 0.6, units = stored / 3.6e6;
near(0.5 * (12 - 4) * speed, 80, '煞車的距離');

// 4-2 氮肥
const urea = 12 + 16 + 2 * (14 + 2), sulfate = 2 * (14 + 4) + 32 + 64, nitrogen = [28 / urea, 28 / sulfate], price = [14 / nitrogen[0], 8 / nitrogen[1]];
const ammonia = 1000 / urea * 2 * 17;
if (urea !== 60 || sulfate !== 132) throw new Error('氮肥的式量不對');

// 4-3 白化症
near(2 / 3 / 50 / 4, 1 / 300, '孩子有白化症的機率');
const transcribe = strand => [...strand].map(base => ({ A: 'U', T: 'A', C: 'G', G: 'C' })[base]).join('');

// 4-4 地震：08:00:10 發生，P 波 6.0、S 波 3.5 公里/秒
const p = 6.0, s = 3.5, start = 10;
for (const [distance, first, second] of [[42, 17, 22], [84, 24, 34]]) if (start + distance / p !== first || start + distance / s !== second) throw new Error('測站的到達時刻不對');
const far = 20 / (1 / s - 1 / p), warning = start + 140 / s - 20;
near(far, 168, '丙站的距離'); near(warning, 30, '預警的秒數'); near(s * 10, 35, '來不及的範圍');

const ammoniaFigure = svg(420, 170, [
  text(210, 82, 'N', { size: 26 }), text(130, 82, 'H', { size: 26 }), text(290, 82, 'H', { size: 26 }), text(210, 158, 'H', { size: 26 }),
  line([[145, 73], [194, 73]], { width: 2.4 }), line([[226, 73], [275, 73]], { width: 2.4 }), line([[210, 92], [210, 134]], { width: 2.4 }),
  dot(203, 47, colors[1], 4), dot(217, 47, colors[1], 4), text(210, 28, '孤對電子', { size: 13, color: colors[1] }),
].join(''));

const pedigree = (() => {
  const size = 32, man = (x, y) => `<rect x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" fill="#fff" stroke="${ink}" stroke-width="2"/>`;
  const woman = (x, y, ill) => `<circle cx="${x}" cy="${y}" r="${size / 2}" fill="${ill ? ink : '#fff'}" stroke="${ink}" stroke-width="2"/>`;
  return svg(430, 300, [
    line([[216, 40], [284, 40]]), line([[250, 40], [250, 92]]), line([[180, 92], [320, 92]]), line([[180, 92], [180, 134]]), line([[250, 92], [250, 134]]), line([[320, 92], [320, 134]]),
    line([[96, 150], [164, 150]]), line([[130, 150], [130, 224]]),
    man(200, 40), woman(300, 40), man(80, 150), woman(180, 150), woman(250, 150, true), man(320, 150),
    `<polygon points="130,224 148,242 130,260 112,242" fill="#fff" stroke="${ink}" stroke-width="2"/>`, text(130, 247, '？', { size: 15 }),
    text(150, 45, '父親', { size: 14 }), text(350, 45, '母親', { size: 14 }), text(80, 186, '先生', { size: 14 }), text(180, 186, '小雯', { size: 14 }), text(250, 186, '妹妹', { size: 14 }), text(320, 186, '弟弟', { size: 14 }), text(130, 282, '孩子', { size: 14 }),
    man(270, 235), text(294, 240, '男', { size: 13, anchor: 'start' }), woman(330, 235), text(354, 240, '女', { size: 13, anchor: 'start' }),
    `<rect x="254" y="262" width="32" height="32" fill="${ink}"/>`, woman(306, 278, true), text(330, 283, '有白化症', { size: 13, anchor: 'start' }),
  ].join(''));
})();

module.exports = {
  figures: {
    braking: chart({ height: 280, x: { min: 0, max: 14, step: 2, minor: 1, label: '時間（秒）' }, y: { min: 0, max: 24, step: 4, minor: 2, label: '速率（公尺/秒）' }, series: [{ points: [[0, speed], [4, speed], [12, 0]] }] }),
    ammonia: ammoniaFigure,
    pedigree,
    'travel-time': chart({ height: 320, x: { min: 0, max: 240, step: 40, minor: 10, label: '到震央的距離（公里）' }, y: { min: 0, max: 70, step: 10, minor: 2, label: '傳播時間（秒）' },
      series: [{ points: [[0, 0], [240, 240 / p]], label: 'P 波', at: [205, 27] }, { points: [[0, 0], [240, 240 / s]], color: colors[1], label: 'S 波', at: [170, 56] }] }),
    'rgn-answer': chart({ height: 280, x: { min: 0, max: 168, step: 24, minor: 12, label: '小時' }, y: { min: 0, max: 4, step: 1, minor: 0.5, label: 'mRNA 相對量' },
      series: [{ points: [[0, 1], [6, 3], [12, 3.5], [24, 2.5], [48, 1.3], [96, 0.9], [168, 0.8]] }],
      extra: ({ sx, sy }) => [[0, 1, 0], [6, 3, 1], [12, 3.5, 1], [24, 2.5, 1], [48, 1.3, 1], [96, 0.9, 0], [168, 0.8, 0]].map(([x, y, added]) => dot(sx(x), sy(y), added ? colors[1] : ink)).join('') + text(sx(60), sy(3.4), '橘點是要補的四個點', { anchor: 'start', size: 13, color: colors[1] }) }),
  },
  text: {},
  answers: { 4: [units / 0.15 * 1000], 14: ['ACC', 'ACT'].map(transcribe) },
  mentions: {
    2: [`${slowing} m/s²`, `${mass * slowing} N`], 3: [`${power(kinetic, 1, 5)} J`, `${power(stored, 2, 5)} J`, `${units.toFixed(3)} kWh`],
    8: [...nitrogen.map(value => `${(value * 100).toFixed(1)}%`), ...price.map(value => `${value.toFixed(0)} 元`)], 9: [`${ammonia.toFixed(0)} kg`], 12: ['2/3'], 13: ['1/300'],
    17: [`${p.toFixed(1)} 公里/秒`, '08:00:10'], 18: [`${s} 公里/秒`, `${far.toFixed(0)} 公里`], 19: ['40 秒', `${warning.toFixed(0)} 秒`],
  },
};

// 114 年：核對自己寫的數值
near(6.63e-34 * 3.0e8 / (3.2 * 1.6e-19) * 1e9, 390, '第 51 題的波長');
near((0 - 50) / -0.34, 150, '第 49 題的電阻', 0.03);
[[890 / 16, 55.6], [2874 / 58, 49.6], [3509 / 72, 48.7], [5 / 44, 0.114], [4 / 44, 0.091]].forEach(([value, want]) => near(value, want, '第 55～57 題'));
near(3509 + (3509 - 2874 + 670) / 2, 4160, '己烷的推算值');
if (!(3500 / 890 < 3500 / 2230 * 3 && 3500 / 890 < 3500 / 2874 * 4)) throw new Error('第 57 題 E');
