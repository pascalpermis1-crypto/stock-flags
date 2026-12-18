// Run by GitHub each weekday: tells the ntfy app about newly flagged stocks.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { flagSeries, parseList } from './signals.js';
import { fetchBars } from './data.js';

export function freshFlags(barsBySymbol, today) {
  return Object.keys(barsBySymbol).filter(symbol => {
    const bars = barsBySymbol[symbol];
    const flags = flagSeries(bars.map(b => b.close));
    return bars.at(-1).date === today && flags.at(-1) && !flags.at(-2);
  });
}

export const message = symbols => `Newly starting to rise: ${symbols.join(', ')}. Worth a look, not a prediction.`;

async function send(topic, text) {
  const res = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, { method: 'POST', headers: { Title: 'Stock Flags' }, body: text });
  if (!res.ok) throw new Error(`ntfy answered ${res.status}`);
}

async function main() {
  const { ALPACA_KEY_ID: id, ALPACA_SECRET_KEY: secret, NTFY_TOPIC: topic, SEND_TEST } = process.env;
  if (!id || !secret || !topic) {
    console.log('Alerts are not set up yet: add the three secrets.');
    return;
  }
  if (SEND_TEST === 'true') await send(topic, 'Test: your Stock Flags alerts are working.');

  const symbols = parseList(JSON.parse(await readFile(new URL('./watchlist.json', import.meta.url))));
  const all = {};
  const failed = [];
  for (const symbol of symbols) {
    try { all[symbol] = await fetchBars(symbol, { id, secret }); }
    catch (e) { failed.push(`${symbol}: ${e.message}`); }
  }
  // Six hours back, so a late run after midnight still counts as the same day.
  const today = new Date(Date.now() - 6 * 3600 * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const fresh = freshFlags(all, today);
  if (fresh.length) await send(topic, message(fresh));
  console.log(`Checked ${Object.keys(all).length} stocks, ${fresh.length} newly flagged.`);
  if (failed.length) throw new Error(failed.join('; '));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
