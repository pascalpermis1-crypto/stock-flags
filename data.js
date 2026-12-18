import { completedBars } from './signals.js';

const URL_BASE = 'https://data.alpaca.markets/v2/stocks/';
const YEARS = 5;

const auth = keys => ({ 'APCA-API-KEY-ID': keys.id, 'APCA-API-SECRET-KEY': keys.secret });

// The current price, from the one exchange (IEX) that free accounts get live.
export async function fetchLatest(symbol, keys, get = (...a) => fetch(...a)) {
  try {
    const res = await get(`${URL_BASE}${encodeURIComponent(symbol)}/trades/latest?feed=iex`, { headers: auth(keys) });
    const trade = res.ok ? (await res.json()).trade : null;
    return trade ? { price: trade.p, time: trade.t } : null;
  } catch {
    return null; // the closing price still shows
  }
}

// Recent headlines, or null when they cannot be loaded.
export async function fetchNews(symbol, keys, get = (...a) => fetch(...a)) {
  try {
    const res = await get(`https://data.alpaca.markets/v1beta1/news?symbols=${encodeURIComponent(symbol)}&limit=5`, { headers: auth(keys) });
    if (!res.ok) return null;
    return ((await res.json()).news || []).map(n => ({
      headline: n.headline,
      source: n.source,
      date: n.created_at.slice(0, 10),
      url: /^https:\/\//.test(n.url) ? n.url : null,
    }));
  } catch {
    return null;
  }
}

// Next earnings date from Finnhub: '' if none is listed, null if unavailable.
export async function fetchEarnings(symbol, key, now = new Date(), get = (...a) => fetch(...a)) {
  const day = d => d.toISOString().slice(0, 10);
  const params = new URLSearchParams({ from: day(now), to: day(new Date(+now + 180 * 86400000)), symbol, token: key });
  try {
    const res = await get(`https://finnhub.io/api/v1/calendar/earnings?${params}`);
    if (!res.ok) return null;
    const dates = ((await res.json()).earningsCalendar || []).map(e => e.date).sort();
    return dates[0] ?? '';
  } catch {
    return null;
  }
}

// Daily closes, oldest first. `get` is replaceable so tests need no network.
export async function fetchBars(symbol, keys, now = new Date(), get = (...a) => fetch(...a)) {
  const start = new Date(now);
  start.setUTCFullYear(start.getUTCFullYear() - YEARS);
  const params = new URLSearchParams({
    timeframe: '1Day', adjustment: 'split', limit: '10000',
    start: start.toISOString().slice(0, 10),
    // Free accounts may not ask for the last 15 minutes.
    end: new Date(now - 20 * 60 * 1000).toISOString(),
  });
  const bars = [];
  do {
    const res = await get(`${URL_BASE}${encodeURIComponent(symbol)}/bars?${params}`, {
      headers: auth(keys),
    });
    if (res.status === 401 || res.status === 403) throw new Error('Alpaca did not accept your keys. Check them in Settings.');
    if (res.status === 429) throw new Error('Too many requests. Wait a minute and refresh.');
    if (!res.ok) throw new Error(`Could not load prices (error ${res.status}).`);
    const body = await res.json();
    bars.push(...(body.bars || []));
    if (body.next_page_token) params.set('page_token', body.next_page_token);
    else params.delete('page_token');
  } while (params.has('page_token'));
  const done = completedBars(bars, now);
  if (!done.length) throw new Error(`No prices found for ${symbol}.`);
  return done.map(b => ({ date: b.t.slice(0, 10), close: b.c, volume: b.v ?? 0 }));
}
