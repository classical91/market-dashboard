// Traditional price indicators for candle charts. Pure functions: each takes
// an array of closes and returns arrays of the same length, with null until
// the indicator has enough candles to be meaningful.
(function () {
  "use strict";

  function sma(values, length) {
    let sum = 0;
    return values.map((value, i) => {
      sum += value;
      if (i >= length) sum -= values[i - length];
      return i >= length - 1 ? sum / length : null;
    });
  }

  // Exponential smoothing seeded with the simple average of the first window.
  function smooth(values, length, alpha) {
    let sum = 0, last = null;
    return values.map((value, i) => {
      if (i < length) {
        sum += value;
        if (i === length - 1) last = sum / length;
      } else last += alpha * (value - last);
      return last;
    });
  }
  const ema = (values, length) => smooth(values, length, 2 / (length + 1));

  function bollinger(values, length = 20, width = 2) {
    const middle = sma(values, length);
    const upper = [], lower = [];
    middle.forEach((mean, i) => {
      if (mean == null) { upper.push(null); lower.push(null); return; }
      let sum = 0;
      for (let j = i - length + 1; j <= i; j++) sum += (values[j] - mean) ** 2;
      const band = width * Math.sqrt(sum / length);
      upper.push(mean + band);
      lower.push(mean - band);
    });
    return { middle, upper, lower };
  }

  // Wilder's RSI.
  function rsi(values, length = 14) {
    if (values.length <= length) return values.map(() => null);
    const changes = values.slice(1).map((value, i) => value - values[i]);
    const gains = smooth(changes.map(c => Math.max(c, 0)), length, 1 / length);
    const losses = smooth(changes.map(c => Math.max(-c, 0)), length, 1 / length);
    return [null, ...gains.map((gain, i) => {
      if (gain == null) return null;
      const total = gain + losses[i];
      return total === 0 ? 50 : 100 * gain / total;
    })];
  }

  function macd(values, fast = 12, slow = 26, length = 9) {
    const quick = ema(values, fast), slowLine = ema(values, slow);
    const line = values.map((_, i) => slowLine[i] == null ? null : quick[i] - slowLine[i]);
    const start = slow - 1;
    const signal = [...line.slice(0, start), ...ema(line.slice(start), length)];
    const histogram = line.map((value, i) => signal[i] == null ? null : value - signal[i]);
    return { line, signal, histogram };
  }

  const api = { sma, ema, bollinger, rsi, macd };
  if (typeof module !== "undefined") module.exports = api;
  else window.ChartIndicators = api;
})();
