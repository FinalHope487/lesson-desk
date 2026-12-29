// 第一回的圖、重算的數值。數據是自編的模擬數據，題目、圖和參考答案都從這裡來。
const { arrow, chart, colors, dot, ink, line, svg, text } = require('./plot.cjs');

// 1-1 LED：頻率（10¹⁴ Hz）、起始電壓（V）
const led = [[4.5, 1.9], [5.1, 2.1], [5.8, 2.4], [6.5, 2.7]];
const ledAxes = { x: { min: 4, max: 7, step: 0.5, minor: 0.1, label: '光的頻率（10¹⁴ Hz）', format: value => value.toFixed(1) },
  y: { min: 1.5, max: 3, step: 0.5, minor: 0.1, label: '起始電壓（V）', format: value => value.toFixed(1) } };
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const mx = mean(led.map(([f]) => f)), my = mean(led.map(([, v]) => v));
const slope = led.reduce((sum, [f, v]) => sum + (f - mx) * (v - my), 0) / led.reduce((sum, [f]) => sum + (f - mx) ** 2, 0);
const fit = f => my + slope * (f - mx);
// 參考答案用頭尾兩點求斜率，和最適直線的斜率差不到 2%
const [first, last] = [led[0], led.at(-1)], ends = (last[1] - first[1]) / (last[0] - first[0]), planck = ends * 1e-14 * 1.6e-19;
const infrared = 3e8 / (1.4 * 1.6e-19 / 6.6e-34) * 1e9;

// 1-2 發泡錠：每 10 秒的累積質量減少（g）
const cold = [0, 0.30, 0.50, 0.64, 0.73, 0.80, 0.84, 0.87, 0.88, 0.88], hot = [0, 0.55, 0.78, 0.86, 0.88, 0.88, 0.88, 0.88, 0.88, 0.88];
const every10 = values => values.map((value, index) => [index * 10, value]);
const co2 = cold.at(-1) / 44, soda = co2 * 84, percent = soda / 4 * 100;

// 1-4 焚風：山腳 28 ℃，雲底 1.0 km，山頂 2.5 km；未成雲每公里 10 ℃，成雲後每公里 6 ℃
const start = 28, base = 1, top = 2.5;
const cloud = start - 10 * base, summit = cloud - 6 * (top - base), lee = summit + 10 * top;
const airAxes = { x: { min: 0, max: 40, step: 10, minor: 2, label: '空氣溫度（℃）' }, y: { min: 0, max: 3, step: 0.5, minor: 0.1, label: '高度（公里）', format: value => value.toFixed(1) } };
const mountain = (() => {
  const ground = 236, peak = [230, 60], west = 50, east = 410, half = [west + (peak[0] - west) * base / top, ground - (ground - peak[1]) * base / top];
  return svg(460, 270, [
    `<polygon points="${west},${ground} ${peak.join(',')} ${east},${ground}" fill="#e9e4d8" stroke="${ink}" stroke-width="1.6"/>`,
    line([[20, ground], [440, ground]]),
    ...[[118, 116], [142, 98], [166, 84], [100, 134]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="30" ry="15" fill="#c9d2de" stroke="#7d8794" stroke-width="1"/>`),
    ...[[96, 156], [112, 150], [128, 138]].map(([x, y]) => line([[x, y], [x - 4, y + 13]], { color: colors[0], width: 1.6 })),
    arrow([18, 214], [58, 190], { color: colors[1] }), arrow([268, 84], [330, 144], { color: colors[1] }),
    line([[half[0], half[1]], [half[0] + 150, half[1]]], { dash: '5 4' }), text(half[0] + 92, half[1] + 18, '雲底 1.0 公里', { size: 13 }),
    text(peak[0], 46, '山頂 2.5 公里', { size: 13 }), text(52, 256, '西側山腳 28 ℃', { size: 13 }), text(408, 256, '東側山腳', { size: 13 }),
  ].join(''));
})();

// 111 年第 45 題：表上的四個點，兩次地震之間高程不變
const terrace = [[0, 0], [800, 6], [1600, 10], [2400, 18]];
const steps = terrace.flatMap(([year, height], index) => index ? [[year, terrace[index - 1][1]], [year, height]] : [[year, height]]);
const rate = 18000 / 2400;
// 111 年第 60 題：由表上最遠的兩組數據求斜率
const factor = (90 + 95) / (3.6 + 3.8), force = factor * 0.04;

module.exports = {
  figures: {
    'led-grid': chart({ ...ledAxes, height: 320 }),
    'led-answer': chart({ ...ledAxes, height: 320, series: [{ points: led, line: false, dots: true }, { points: [[4.1, fit(4.1)], [6.9, fit(6.9)]], color: colors[1] }] }),
    tablet: chart({ x: { min: 0, max: 90, step: 10, label: '時間（秒）' }, y: { min: 0, max: 1, step: 0.2, minor: 0.1, label: '減少的質量（g）', format: value => value.toFixed(1) },
      series: [{ points: every10(cold), dots: true, label: '20 ℃', at: [32, 0.55] }, { points: every10(hot), dots: true, color: colors[1], label: '40 ℃', at: [8, 0.72] }] }),
    foehn: mountain,
    'foehn-grid': chart({ ...airAxes, height: 320 }),
    'foehn-answer': chart({ ...airAxes, height: 320, series: [{ points: [[start, 0], [cloud, base], [summit, top], [lee, 0]], dots: true }] }),
    'terrace-answer': chart({ x: { min: 0, max: 3000, step: 500, minor: 100, label: '時間（年）' }, y: { min: 0, max: 25, step: 5, minor: 1, label: '累積高程（公尺）' }, series: [{ points: steps }, { points: terrace, line: false, dots: true }] }),
    'refraction-answer': svg(360, 230, [
      '<rect x="30" y="115" width="300" height="95" fill="#dcdcdc"/>', line([[30, 115], [330, 115]], { width: 2.4 }),
      line([[180, 25], [180, 205]], { dash: '6 5' }), arrow([265, 200], [184, 119]), line([[180, 115], [100, 35]], { dash: '3 4' }), arrow([180, 115], [72, 60], { color: colors[1] }),
      text(196, 38, '法線', { anchor: 'start' }), text(62, 82, '折射線', { color: colors[1] }), text(300, 104, '介質 B'), text(300, 138, '介質 A'), dot(180, 115, ink, 3),
    ].join('')),
  },
  text: {},
  answers: { 4: [infrared], 6: [3, 3, 3] },
  mentions: { 3: [`${(ends * 10).toFixed(1)}×10⁻¹⁵`, `${(planck * 1e34).toFixed(1)}×10⁻³⁴`], 7: [co2.toFixed(3), soda.toFixed(2), `${percent.toFixed(0)}%`], 13: [`${cloud} ℃`, `${summit} ℃`, `${lee} ℃`] },
  exam: { rate, factor, force },
};
