const AVG = 50, SLOPE = 10, MONTH = 21, HORIZON = 42, SHARE_LIMIT = 0.2;
export const FIRST = AVG - 1 + SLOPE; // first day the flag can be judged
const SYMBOL = /^[A-Z]{1,6}(\.[A-Z])?$/;

export function sma(values, n) {
  let sum = 0;
  return values.map((v, i) => {
    sum += v;
    if (i >= n) sum -= values[i - n];
    return i >= n - 1 ? sum / n : null;
  });
}

export function flagSeries(closes) {
  const avg = sma(closes, AVG);
  return closes.map((c, i) =>
    i >= FIRST && c > avg[i] && avg[i] > avg[i - SLOPE] && c > closes[i - MONTH]);
}

export function onsets(closes) {
  const f = flagSeries(closes);
  return f.flatMap((on, i) => (i > FIRST && on && !f[i - 1] ? [i] : []));
}

export function pastResults(closes) {
  const up = i => closes[i + HORIZON] > closes[i];
  const fresh = onsets(closes).filter(i => i + HORIZON < closes.length);
  let days = 0, dayUps = 0;
  for (let i = FIRST; i + HORIZON < closes.length; i++) {
    days++;
    if (up(i)) dayUps++;
  }
  return { signals: fresh.length, signalUps: fresh.filter(up).length, days, dayUps };
}

export function couldBuyMore(holdings, prices, flagged) {
  const symbols = Object.keys(holdings);
  if (symbols.some(s => !prices[s])) return []; // a share of an unknown total means nothing
  const total = symbols.reduce((t, s) => t + holdings[s] * prices[s], 0);
  return symbols.filter(s => flagged[s] && (holdings[s] * prices[s]) / total < SHARE_LIMIT);
}

export function cleanSymbol(text) {
  const s = String(text).trim().toUpperCase();
  return SYMBOL.test(s) ? s : null;
}

export function parseShare(hash) {
  if (!hash.startsWith('#add=')) return [];
  let text = hash.slice(5);
  try { text = decodeURIComponent(text); } catch { return []; }
  return [...new Set(text.split(',').map(cleanSymbol).filter(Boolean))].slice(0, 50);
}

export function completedBars(bars, now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map(p => [p.type, p.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const closed = parts.hour * 60 + Number(parts.minute) >= 16 * 60 + 15;
  return bars.filter(b => {
    const d = b.t.slice(0, 10);
    return d < today || (d === today && closed);
  });
}

const QUARTER = 63, CLEAR_RISE = 10;

// Percent rise over three months when a flagged trend is clear, otherwise null.
export function clearTrend(closes) {
  if (!flagSeries(closes).at(-1) || closes.length <= QUARTER) return null;
  const rise = (closes.at(-1) / closes.at(-1 - QUARTER) - 1) * 100;
  return rise >= CLEAR_RISE ? rise : null;
}

// The shared list file: { "symbols": [...] }.
export function parseList(file) {
  if (!Array.isArray(file?.symbols)) return [];
  return [...new Set(file.symbols.map(cleanSymbol).filter(Boolean))].slice(0, 50);
}
