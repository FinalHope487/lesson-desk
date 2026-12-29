// 章節示範的圖與重算的數值
const { arrow, ink, line, svg, text } = require('./plot.cjs');

const strata = (() => {
  // 侵蝕面以下是甲、乙和岩脈；以上是丁
  const surface = Array.from({ length: 37 }, (_, index) => [40 + index * 10, 98 + 7 * Math.sin(index * 0.9)]);
  const area = (points, fill) => `<polygon points="${points.map(([x, y]) => `${x},${+y.toFixed(1)}`).join(' ')}" fill="${fill}" stroke="${ink}" stroke-width="1"/>`;
  const band = (from, to, fill) => `<rect x="40" y="${from}" width="360" height="${to - from}" fill="${fill}" stroke="${ink}" stroke-width="1"/>`;
  return svg(440, 270, [
    band(170, 250, '#d9d2c3'), area([...surface, [400, 170], [40, 170]], '#efe3b8'), area([[215, 250], [250, 250], [287, surface[25][1]], [257, surface[22][1]]], '#e79a7a'),
    area([[40, 40], [400, 40], ...[...surface].reverse()], '#cfe0ea'), line(surface, { width: 4 }),
    text(110, 215, '甲', { size: 18 }), text(110, 145, '乙', { size: 18 }), text(246, 195, '丙', { size: 18 }), text(110, 74, '丁', { size: 18 }),
    text(330, 66, '侵蝕面', { size: 13 }), arrow([330, 72], [330, 92]), text(220, 26, '地表', { size: 13 }),
  ].join(''));
})();

const near = (value, want, name) => { if (Math.abs(value - want) > Math.abs(want) * 0.01) throw new Error(`${name}：${value} 不是 ${want}`); };
const photon = 6.63e-34 * 3.0e8 / 450e-9, carbon = 700 / 114 * 8 * 44;
near((10 - 5.0 * 1.5) * 1800, 4500, '無線充電浪費的電能');
near(photon / 1.6e-19, 2.76, '450 nm 的光子能量');
near(carbon, 2160, '一公升汽油的二氧化碳');
near(1e-4 * 1e7 / 2 * 74 / 1000, 37, '氫氧化鈣的質量');
near(10 ** 0.06, 1.148, 'pH 值差 0.06 的倍數');
module.exports = { figures: { strata } };
