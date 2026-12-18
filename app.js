import { sma, flagSeries, onsets, pastResults, couldBuyMore, cleanSymbol, parseShare, clearTrend, parseList } from './signals.js';
import { fetchBars, fetchLatest, fetchNews, fetchEarnings } from './data.js';
import { analyze } from './analysis.js';

const view = document.getElementById('view');
const notice = document.getElementById('notice');

const read = (name, fallback) => {
  try { return JSON.parse(localStorage.getItem('sf.' + name)) ?? fallback; } catch { return fallback; }
};
const save = (name, value) => localStorage.setItem('sf.' + name, JSON.stringify(value));

let keys = read('keys', null);
let list = read('list', []);
let holdings = read('holdings', {});
let finnhub = read('finnhub', '');
let shared = []; // the list everyone sees, from watchlist.json
let data = {};  // symbol -> { bars } or { error }
let range = 252;
let extras = {}; // the market and headlines, loaded when a stock page opens
let run = 0;

const symbols = () => [...new Set([...shared, ...list, ...Object.keys(holdings)])];

async function loadShared() {
  try {
    const res = await fetch('watchlist.json', { cache: 'no-store' });
    if (res.ok) shared = parseList(await res.json());
  } catch { /* keep what we had */ }
  render();
}
const money = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

const clock = iso => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children.filter(c => c != null && c !== false));
  return node;
}

function summary(symbol) {
  const d = data[symbol];
  if (!d?.bars) return { error: d?.error };
  const closes = d.bars.map(b => b.close);
  const date = d.bars.at(-1).date;
  // A trade after the last finished day is today's price.
  const live = d.latest && d.latest.time.slice(0, 10) > date ? d.latest : null;
  const last = live ? live.price : closes.at(-1);
  const monthAgo = closes.at(-22);
  return {
    bars: d.bars, closes, price: last, close: closes.at(-1), date, live,
    change: monthAgo ? (last / monthAgo - 1) * 100 : null,
    enough: closes.length >= 60,
    flagged: flagSeries(closes).at(-1),
    trend: clearTrend(closes),
  };
}

function buyMore() {
  const prices = {}, flagged = {};
  for (const s of Object.keys(holdings)) {
    const info = summary(s);
    prices[s] = info.price;
    flagged[s] = info.flagged;
  }
  return couldBuyMore(holdings, prices, flagged);
}

async function load(force = false) {
  if (!keys) return render();
  const mine = ++run;
  if (force) { data = {}; extras = {}; }
  for (const s of symbols()) {
    if (data[s]?.bars) continue;
    let result;
    try {
      result = { bars: await fetchBars(s, keys) };
      result.latest = await fetchLatest(s, keys);
    }
    catch (e) { result = { error: e instanceof TypeError ? 'Could not reach Alpaca. Check your connection.' : e.message }; }
    if (mine !== run) return; // a newer load took over
    data[s] = result;
    render();
  }
  render();
}

function row(symbol, extra, onRemove) {
  const info = summary(symbol);
  const right = info.bars
    ? el('span', { className: 'right' },
        el('b', { textContent: money(info.price) }),
        el('small', { textContent: info.live ? 'now' : 'at close' }),
        el('small', {
          className: info.change >= 0 ? 'up' : 'down',
          textContent: info.change === null ? '' : `${info.change >= 0 ? '+' : ''}${info.change.toFixed(1)}% in a month`,
        }))
    : el('span', { className: 'right' }, el('small', { textContent: info.error ? 'Not loaded' : keys ? 'Loading…' : '' }));
  const badges = [
    info.trend
      ? el('span', { className: 'flag look', textContent: 'Look into this' })
      : info.flagged && el('span', { className: 'flag', textContent: 'Starting to rise' }),
    info.bars && !info.enough && el('span', { className: 'muted', textContent: 'Not enough history' }),
    info.bars && buyMore().includes(symbol) && el('span', { className: 'flag more', textContent: 'Could buy more' }),
  ];
  return el('li', {},
    el('a', { href: '#stock/' + symbol },
      el('span', {}, el('b', { textContent: symbol }), extra, ...badges), right),
    info.error && el('p', { className: 'error', textContent: info.error }),
    onRemove && el('button', { className: 'remove', textContent: 'Remove', onclick: onRemove }));
}

function addForm(fields, label, submit) {
  const form = el('form', {}, ...fields, el('button', { textContent: label }));
  form.onsubmit = e => { e.preventDefault(); submit(); };
  return form;
}

const input = props => el('input', { autocomplete: 'off', autocapitalize: 'off', spellcheck: false, ...props });

function addSymbols(found) {
  list = [...new Set([...list, ...found])];
  save('list', list);
}

function suggestions() {
  const found = symbols().filter(s => summary(s).trend);
  if (!found.length) return null;
  return el('section', { className: 'card suggest' },
    el('h2', { textContent: 'Look into these' }),
    ...found.map(s => el('p', {},
      el('a', { href: '#stock/' + s, textContent: s }),
      `: above its rising 50-day average and up ${summary(s).trend.toFixed(0)}% in three months.`)));
}

function listView() {
  const box = input({ placeholder: 'Symbol (AAPL) or a shared link', ariaLabel: 'Symbol or shared link' });
  const dates = symbols().map(s => summary(s).date).filter(Boolean).sort();
  return [
    !keys && el('p', { className: 'card' }, 'To get prices, add your free Alpaca keys in ', el('a', { href: '#settings', textContent: 'Settings' }), '.'),
    addForm([box], 'Add', () => {
      const text = box.value.trim();
      const hash = text.includes('#add=') ? text.slice(text.indexOf('#add=')) : null;
      const found = hash ? parseShare(hash) : [cleanSymbol(text)].filter(Boolean);
      if (!found.length) { notice.textContent = 'That is not a stock symbol or a shared link.'; return; }
      addSymbols(found);
      notice.textContent = '';
      render();
      load();
    }),
    dates.length > 0 && el('p', { className: 'muted', textContent: `Flags use closing prices as of ${day(dates[0])}. Tap Refresh for the current price.` }),
    suggestions(),
    shared.length > 0 && el('h2', { textContent: 'Shared list' }),
    shared.length > 0 && el('ul', {}, ...shared.map(s => row(s, null, null))),
    el('h2', { textContent: 'My list' }),
    el('ul', {}, ...list.map(s => row(s, null, () => {
      list = list.filter(x => x !== s);
      save('list', list);
      render();
    }))),
    !list.length && el('p', { className: 'muted', textContent: 'Nothing of your own yet. Add a stock symbol above.' }),
    list.length > 0 && el('button', { textContent: 'Share my list', onclick: share }),
  ];
}

async function share() {
  const url = `${location.origin}${location.pathname}#add=${list.join(',')}`;
  try {
    if (navigator.share) await navigator.share({ title: 'My stock list', url });
    else { await navigator.clipboard.writeText(url); notice.textContent = 'Link copied.'; }
  } catch (e) {
    if (e.name !== 'AbortError') notice.textContent = 'Copy this link: ' + url;
  }
}

function holdingsView() {
  const sym = input({ placeholder: 'Symbol', ariaLabel: 'Symbol' });
  const qty = input({ placeholder: 'Shares', ariaLabel: 'Shares', type: 'number', min: '0', step: 'any', inputMode: 'decimal' });
  return [
    el('p', { className: 'muted', textContent: '“Could buy more” marks a flagged stock that is under 20% of what you hold. Your share counts stay on this phone.' }),
    addForm([sym, qty], 'Save', () => {
      const s = cleanSymbol(sym.value), n = Number(qty.value);
      if (!s || !(n > 0)) { notice.textContent = 'Enter a stock symbol and how many shares.'; return; }
      holdings = { ...holdings, [s]: n };
      save('holdings', holdings);
      notice.textContent = '';
      render();
      load();
    }),
    el('ul', {}, ...Object.keys(holdings).map(s => row(s, el('small', { textContent: `${holdings[s]} shares` }), () => {
      delete holdings[s];
      save('holdings', holdings);
      render();
    }))),
  ];
}

function earningsForm() {
  const key = input({ placeholder: 'Finnhub key (for earnings dates)', ariaLabel: 'Finnhub key', type: 'password', value: finnhub });
  return addForm([key], 'Save', () => {
    finnhub = key.value.trim();
    save('finnhub', finnhub);
    extras = {};
    notice.textContent = finnhub ? 'Earnings key saved.' : 'Earnings key removed.';
  });
}

function settingsView() {
  const id = input({ placeholder: 'API key ID', ariaLabel: 'API key ID', value: keys?.id ?? '' });
  const secret = input({ placeholder: 'Secret key', ariaLabel: 'Secret key', type: 'password', value: keys?.secret ?? '' });
  return [
    el('h2', { textContent: 'Your Alpaca keys' }),
    el('p', {}, 'Make a free account at alpaca.markets, switch to Paper (practice money), and create API keys. Use paper keys only. They are stored on this phone and sent only to Alpaca.'),
    addForm([id, secret], 'Save keys', () => {
      if (!id.value.trim() || !secret.value.trim()) { notice.textContent = 'Enter both keys.'; return; }
      keys = { id: id.value.trim(), secret: secret.value.trim() };
      save('keys', keys);
      extras = {};
      notice.textContent = 'Keys saved.';
      location.hash = '#list';
      load(true);
    }),
    keys && el('button', { textContent: 'Remove keys from this phone', onclick: () => {
      keys = null; data = {}; extras = {}; run++;
      localStorage.removeItem('sf.keys');
      render();
    } }),
    el('h2', { textContent: 'Earnings dates (optional)' }),
    el('p', { textContent: 'Make a free account at finnhub.io and paste your key here. It stays on this phone and is sent only to Finnhub.' }),
    earningsForm(),
    el('p', { className: 'muted', textContent: 'To put the app on your home screen: Chrome menu, “Add to Home screen” (on iPhone, Safari’s Share button). Open it from there before entering your keys.' }),
  ];
}

function chart(info) {
  const from = Math.max(0, info.closes.length - range);
  const closes = info.closes.slice(from);
  const avg = sma(info.closes, 50).slice(from);
  const all = [...closes, ...avg.filter(v => v !== null)];
  const lo = Math.min(...all), hi = Math.max(...all);
  const x = i => (i / Math.max(1, closes.length - 1)) * 340 + 5;
  const y = v => 190 - ((v - lo) / (hi - lo || 1)) * 180;
  const points = values => values.map((v, i) => v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`).filter(Boolean).join(' ');
  const svg = (tag, attrs) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };
  const root = svg('svg', { viewBox: '0 0 350 200', role: 'img', 'aria-label': `Price chart from ${money(lo)} to ${money(hi)}` });
  root.append(
    svg('polyline', { points: points(avg), class: 'avg' }),
    svg('polyline', { points: points(closes), class: 'price' }),
    ...onsets(info.closes).filter(i => i >= from).map(i => svg('circle', { cx: x(i - from), cy: y(info.closes[i]), r: 3.5 })));
  return el('figure', {},
    el('div', { className: 'scale' }, el('span', { textContent: 'High ' + money(hi) }), el('span', { textContent: 'Low ' + money(lo) })),
    root,
    el('div', { className: 'scale' }, el('span', { textContent: day(info.bars[from].date) }), el('span', { textContent: day(info.date) })),
    el('figcaption', { textContent: 'Solid: price. Dashed: 50-day average. Dots: where a flag first appeared.' }));
}

function record(info) {
  const r = pastResults(info.closes);
  if (r.signals < 10) return `Too few past cases to judge (${r.signals} so far).`;
  const pct = (a, b) => Math.round((a / b) * 100) + '%';
  return `Past flags: ${r.signalUps} of ${r.signals} (${pct(r.signalUps, r.signals)}) were higher 42 trading days later. Any day for this stock: ${pct(r.dayUps, r.days)}.`;
}

// Returns undefined while loading; redraws the page when the answer arrives.
function extra(name, get) {
  if (!(name in extras)) {
    const store = extras;
    store[name] = undefined;
    get().catch(() => null).then(value => {
      if (store !== extras) return;
      store[name] = value;
      render();
    });
  }
  return extras[name];
}

function analysisView(symbol, info) {
  const market = extra('market', () => fetchBars('SPY', keys));
  const a = analyze(info.bars, market ?? null);
  const signed = n => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
  const line = (label, value) => el('p', { className: 'line' }, el('span', { textContent: label }), el('b', { textContent: value }));
  const side = n => `${Math.abs(n).toFixed(1)}% ${n >= 0 ? 'above' : 'below'}`;
  const points = (title, items) => items.length > 0 && el('div', {}, el('h3', { textContent: title }), el('ul', { className: 'points' }, ...items.map(t => el('li', { textContent: t }))));
  return el('section', { className: 'card' },
    el('h2', { textContent: 'Analysis' }),
    points('Reasons to look closer', a.good),
    points('Reasons to be careful', a.careful),
    el('h3', { textContent: 'Price change' }),
    ...a.changes.map(c => line(c.label, signed(c.pct))),
    el('h3', { textContent: 'Numbers' }),
    a.vs50 !== null && line('50-day average', side(a.vs50)),
    a.vs200 !== null && line('200-day average', side(a.vs200)),
    line('Highest close in a year', `${a.belowHigh.toFixed(1)}% below`),
    line('Lowest close in a year', `${a.aboveLow.toFixed(1)}% above`),
    a.swing !== null && line('Typical yearly swing', `about ${a.swing.toFixed(0)}%`),
    a.volume !== null && line('Shares traded lately', `${a.volume.toFixed(1)}× usual`),
    a.market !== null && line('Against S&P 500, 3 months', `${signed(a.market).replace('%', '')} points`),
    el('p', { className: 'muted', textContent: 'Worked out from closing prices. It does not look at company earnings.' }));
}

function earningsView(symbol) {
  if (!finnhub) return el('p', { className: 'muted' }, 'Add a Finnhub key in ', el('a', { href: '#settings', textContent: 'Settings' }), ' to see the next earnings date.');
  const name = 'earnings.' + symbol;
  const date = extra(name, () => fetchEarnings(symbol, finnhub));
  return el('p', { textContent: date === undefined ? 'Next earnings: loading…'
    : date === null ? 'Earnings date is not available. Check your Finnhub key.'
    : date === '' ? 'No upcoming earnings date listed.'
    : `Next earnings: ${day(date)}` });
}

function newsView(symbol) {
  const news = extra('news.' + symbol, () => fetchNews(symbol, keys));
  const loading = !(('news.' + symbol) in extras) || extras['news.' + symbol] === undefined;
  return el('section', { className: 'card' },
    el('h2', { textContent: 'Recent news' }),
    loading && el('p', { textContent: 'Loading…' }),
    news === null && el('p', { textContent: 'News is not available right now.' }),
    news?.length === 0 && el('p', { textContent: 'No recent headlines.' }),
    ...(news || []).map(n => el('p', {},
      n.url ? el('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer', textContent: n.headline }) : n.headline,
      el('br'), el('small', { textContent: `${n.source}, ${day(n.date)}` }))));
}

function stockView(symbol) {
  const info = summary(symbol);
  const title = el('h2', { textContent: symbol });
  if (!info.bars) return [title, el('p', { textContent: info.error || (keys ? 'Loading…' : 'Add your keys in Settings.') })];
  return [
    title,
    el('p', {}, el('b', { textContent: money(info.price) }),
      info.live ? ` at ${clock(info.live.time)}. Last close ${money(info.close)} on ${day(info.date)}.` : ` at close on ${day(info.date)}`),
    info.flagged && el('p', {}, el('span', { className: 'flag', textContent: 'Starting to rise' })),
    info.trend && el('p', {}, el('span', { className: 'flag look', textContent: 'Look into this' }), ` Up ${info.trend.toFixed(0)}% in three months.`),
    el('div', { className: 'ranges' }, ...[[63, '3 months'], [252, '1 year'], [1260, '5 years']].map(([n, label]) =>
      el('button', { textContent: label, className: n === range ? 'on' : '', onclick: () => { range = n; render(); } }))),
    chart(info),
    el('p', { textContent: info.enough ? record(info) : 'Not enough history to judge this stock.' }),
    earningsView(symbol),
    analysisView(symbol, info),
    newsView(symbol),
  ];
}

function render() {
  const route = location.hash.slice(1);
  // Keep what someone is typing when prices arrive.
  if (view.dataset.route === route && view.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  view.dataset.route = route;
  const stock = route.startsWith('stock/') ? cleanSymbol(route.slice(6)) : null;
  const parts = stock ? stockView(stock)
    : route === 'holdings' ? holdingsView()
    : route === 'settings' ? settingsView()
    : listView();
  view.replaceChildren(...parts.filter(Boolean));
}

function route() {
  if (location.hash.startsWith('#add=')) {
    const found = parseShare(location.hash);
    addSymbols(found);
    notice.textContent = found.length ? `Added from a shared link: ${found.join(', ')}` : 'That link had no stock symbols.';
    history.replaceState(null, '', '#list');
    load();
  } else notice.textContent = '';
  document.activeElement?.blur();
  render();
}

window.addEventListener('hashchange', route);
document.getElementById('refresh').onclick = async () => { await loadShared(); load(true); };
route();
loadShared().then(() => load());
