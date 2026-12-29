// 多選題 2 分、5 個選項錯 k 個得 2(5−2k)/5，最低 0 分。再選一個：對了少錯一個，錯了多錯一個。
const score = wrong => Math.max(0, 2 * (5 - 2 * wrong) / 5);
const threshold = missing => (score(missing) - score(missing + 1)) / (score(missing - 1) - score(missing + 1));
const near = (value, expected) => Math.abs(value - expected) < 1e-9;
if (!near(score(1), 1.2) || !near(score(2), 0.4) || !near(threshold(1), 1 / 2) || !near(threshold(2), 1 / 3)) throw new Error('多選題的門檻和計分公式不符');
module.exports = { text: { 'guess-three': ((score(0) + 2 * score(2)) / 3).toFixed(2) } };
