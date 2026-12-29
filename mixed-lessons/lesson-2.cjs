// 示範用的岩芯花粉圖：模擬數據，深度向下增加
const { chart } = require('./plot.cjs');
const pollen = [[20, 0], [22, 40], [24, 80], [40, 100], [62, 120], [65, 160], [66, 200]];
module.exports = { figures: { pollen: chart({ height: 330, x: { min: 0, max: 80, step: 20, minor: 5, label: '松樹花粉的百分率（%）' }, y: { min: 200, max: 0, step: -40, minor: -10, label: '深度（公分）' }, series: [{ points: pollen, dots: true }] }) } };
