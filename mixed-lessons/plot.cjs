// 混合題的圖一律由數據產生：題目的圖、參考答案的圖和驗算用同一份數據。
// 圖固定用淺底深字，深色模式由 reader.css 補紙色底。
const ink = '#222222', faint = '#d5d9e0', colors = ['#1a5fb4', '#c64600', '#26734d', '#7b3fa0'];
const n = value => +value.toFixed(2);
const escape = text => String(text).replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[char]);
const text = (x, y, value, { anchor = 'middle', size = 14, color = ink, rotate, weight } = {}) =>
  `<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${color}" text-anchor="${anchor}"${weight ? ` font-weight="${weight}"` : ''}${rotate ? ` transform="rotate(${rotate} ${n(x)} ${n(y)})"` : ''}>${escape(value)}</text>`;
const line = (points, { color = ink, width = 1.5, dash } = {}) =>
  `<polyline points="${points.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const dot = (x, y, color = ink, r = 4) => `<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${color}"/>`;
const arrow = ([x1, y1], [x2, y2], { color = ink, width = 2, dash } = {}) => {
  const angle = Math.atan2(y2 - y1, x2 - x1), head = 9;
  const wing = turn => `${n(x2 - head * Math.cos(angle + turn))},${n(y2 - head * Math.sin(angle + turn))}`;
  return `${line([[x1, y1], [x2, y2]], { color, width, dash })}<polygon points="${n(x2)},${n(y2)} ${wing(0.45)} ${wing(-0.45)}" fill="${color}"/>`;
};
const svg = (width, height, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="sans-serif">${body}</svg>`;

// axis：{ min, max, step, label, minor, format }；series：{ points, line, dots, color, dash, label, at }
// 縱軸向下增加（深度）時，min 放大的值、step 用負的
function chart({ x, y, series = [], width = 420, height = 300, right = 16, extra = () => '' }) {
  const left = 62, top = 16, bottom = 52;
  const sx = value => left + (value - x.min) / (x.max - x.min) * (width - left - right);
  const sy = value => height - bottom - (value - y.min) / (y.max - y.min) * (height - top - bottom);
  const steps = (axis, step) => Array.from({ length: Math.round((axis.max - axis.min) / step) + 1 }, (_, index) => +(axis.min + index * step).toFixed(6));
  const parts = [];
  for (const [axis, across] of [[x, true], [y, false]]) {
    for (const value of steps(axis, axis.minor ?? axis.step)) parts.push(across
      ? line([[sx(value), top], [sx(value), height - bottom]], { color: faint, width: 0.6 }) : line([[left, sy(value)], [width - right, sy(value)]], { color: faint, width: 0.6 }));
    for (const value of steps(axis, axis.step)) {
      const label = axis.format ? axis.format(value) : String(value).replace('-', '−');
      parts.push(across ? line([[sx(value), top], [sx(value), height - bottom]], { color: '#a9b0bb', width: 1 }) + text(sx(value), height - bottom + 18, label, { size: 13 })
        : line([[left, sy(value)], [width - right, sy(value)]], { color: '#a9b0bb', width: 1 }) + text(left - 7, sy(value) + 4.5, label, { anchor: 'end', size: 13 }));
    }
  }
  parts.push(line([[left, top], [left, height - bottom], [width - right, height - bottom]], { width: 1.6 }));
  parts.push(text((left + width - right) / 2, height - 10, x.label), text(17, (top + height - bottom) / 2, y.label, { rotate: -90 }));
  series.forEach(({ points, line: joined = true, dots = false, color = colors[0], dash, label, at }, index) => {
    const placed = points.map(([px, py]) => [sx(px), sy(py)]);
    if (joined) parts.push(line(placed, { color, width: 2.2, dash }));
    if (dots) parts.push(...placed.map(([px, py]) => dot(px, py, color)));
    if (label) parts.push(text(sx(at[0]), sy(at[1]), label, { color, weight: 600 }));
  });
  return svg(width, height, parts.join('') + extra({ sx, sy }));
}

// 長條圖：bars [{ label, value, color }]
function bars({ y, items, width = 420, height = 290 }) {
  const left = 62, right = 16, top = 24, bottom = 52, slot = (width - left - right) / items.length;
  const sy = value => height - bottom - (value - y.min) / (y.max - y.min) * (height - top - bottom);
  const parts = [];
  for (let value = y.min; value <= y.max + 1e-9; value += y.step) parts.push(line([[left, sy(value)], [width - right, sy(value)]], { color: '#a9b0bb', width: 1 }), text(left - 7, sy(value) + 4.5, +value.toFixed(4), { anchor: 'end', size: 13 }));
  items.forEach(({ label, value, color = colors[0] }, index) => {
    const x = left + slot * (index + 0.22);
    parts.push(`<rect x="${n(x)}" y="${n(sy(value))}" width="${n(slot * 0.56)}" height="${n(sy(y.min) - sy(value))}" fill="${color}"/>`, text(x + slot * 0.28, height - bottom + 19, label, { size: 13 }));
  });
  parts.push(line([[left, top], [left, height - bottom], [width - right, height - bottom]], { width: 1.6 }), text(17, (top + height - bottom) / 2, y.label, { rotate: -90 }));
  return svg(width, height, parts.join(''));
}

module.exports = { arrow, bars, chart, colors, dot, ink, line, svg, text };
