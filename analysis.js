import { sma } from './signals.js';

const PERIODS = [[21, '1 month'], [63, '3 months'], [126, '6 months'], [252, '1 year']];
const YEAR = 252, QUARTER = 63, WEEK = 5;

const pct = (now, then) => (now / then - 1) * 100;
const mean = values => values.reduce((a, b) => a + b, 0) / values.length;
const changeOver = (closes, days) => (closes.length > days ? pct(closes.at(-1), closes.at(-1 - days)) : null);

export function analyze(bars, marketBars) {
  const closes = bars.map(b => b.close);
  const last = closes.at(-1);
  const year = closes.slice(-YEAR);
  const average = n => (closes.length >= n ? sma(closes, n).at(-1) : null);
  const vsAverage = n => (average(n) === null ? null : pct(last, average(n)));

  const changes = PERIODS.map(([days, label]) => ({ label, pct: changeOver(closes, days) })).filter(c => c.pct !== null);

  // How much the price typically moves, scaled to a year.
  let swing = null;
  if (closes.length > QUARTER) {
    const recent = closes.slice(-QUARTER - 1);
    const moves = recent.slice(1).map((c, i) => c / recent[i] - 1);
    const middle = mean(moves);
    swing = Math.sqrt(mean(moves.map(m => (m - middle) ** 2)) * YEAR) * 100;
  }

  const volumes = bars.map(b => b.volume);
  const usual = volumes.length > QUARTER ? mean(volumes.slice(-QUARTER - WEEK, -WEEK)) : 0;
  const volume = usual ? mean(volumes.slice(-WEEK)) / usual : null;

  const mine = changeOver(closes, QUARTER);
  const theirs = marketBars ? changeOver(marketBars.map(b => b.close), QUARTER) : null;
  const market = mine === null || theirs === null ? null : mine - theirs;

  const result = {
    changes, swing, volume, market,
    vs50: vsAverage(50), vs200: vsAverage(200),
    belowHigh: -pct(last, Math.max(...year)) || 0,
    aboveLow: pct(last, Math.min(...year)),
    good: [], careful: [],
  };
  const say = (test, list, text) => { if (test) result[list].push(text); };
  const { vs50, vs200, belowHigh } = result;
  say(vs50 > 0, 'good', 'Above its 50-day average.');
  say(vs50 !== null && vs50 < 0, 'careful', 'Below its 50-day average.');
  say(vs200 > 0, 'good', 'Above its 200-day average, the longer trend.');
  say(vs200 !== null && vs200 < 0, 'careful', 'Below its 200-day average, the longer trend.');
  say(market > 0, 'good', 'Ahead of the S&P 500 over three months.');
  say(market !== null && market < 0, 'careful', 'Behind the S&P 500 over three months.');
  say(vs50 > 15, 'careful', 'Far above its 50-day average; fast rises can pull back.');
  say(swing > 50, 'careful', 'The price swings a lot.');
  say(belowHigh > 30, 'careful', 'Far below its highest close of the past year.');
  return result;
}
