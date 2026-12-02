import { DAY, covered, normalizeEvents } from './core.mjs';

export function tickerMonth(series, now) {
  const end = Math.floor(now / DAY) * DAY;
  const start = end - 30 * DAY;
  const valid = series.mapping === 'verified' && series.unitVerified === true;
  const sums = Array(30).fill(0);
  const counts = Array(30).fill(0);
  if (valid) {
    for (const event of normalizeEvents(series.events, start, end)) {
      if (event.kind !== 'Regular') continue;
      const i = Math.floor((event.at - start) / DAY);
      sums[i] += event.rate;
      counts[i]++;
    }
  }
  const days = sums.map((sum, i) => {
    const at = start + i * DAY;
    const verified = valid && covered(series, at, at + DAY);
    return {date: new Date(at).toISOString().slice(0, 10), rate: verified ? sum : null, count: verified ? counts[i] : null};
  });
  const complete = days.filter(d => d.rate !== null).length;
  const total = complete === 30 ? sums.reduce((a,b) => a+b, 0) : null;
  return {days, complete, total, apr: total === null ? null : total * 365 / 30, start, end};
}
