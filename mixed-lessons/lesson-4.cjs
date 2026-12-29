// 核對示範題的數值；這一頁沒有圖
const near = (value, want, name) => { if (Math.abs(value - want) > Math.abs(want) * 0.01) throw new Error(`${name}：${value} 不是 ${want}`); };
near(0.250 * 3.0 * 20 * 60, 900, '手電筒的電能');
near(2.0e-6 / 1e-3 / 400, 5.0e-6, '藥物的莫耳濃度');
near(6.63e-34 * 3.0e8 / (3.2 * 1.6e-19), 3.88e-7, '3.2 eV 的光子波長');
module.exports = {};
