import {issuers,reviewedMembers,reviewedPrices} from './research-corrections.mjs';

// Same commit as the published weekly report V0011.
export const revision = 'c5e025614018a639cdcb7fdd8c64c75242ef1189';
export const source = 'https://github.com/James1424/nasdaq100-pit-momentum-grid-vs-qqq';
export const files = {
 prices: 'nasdaq100_prices.csv', benchmark: 'qqq_prices.csv',
 members: 'nasdaq100_current_tickers.csv', changes: 'nasdaq100_component_changes.csv',
};

function csv(text, expected) {
 const [first, ...lines] = text.trim().split(/\r?\n/);
 const header = first.replace(/^\uFEFF/, '').split(',');
 if (expected.some((name, i) => header[i] !== name) || new Set(header).size !== header.length) {
  throw Error('CSV 表头不符 · ' + expected.join(', '));
 }
 return {header, rows: lines.map(line => {
  const row = line.split(',');
  if (row.length !== header.length) throw Error('CSV 列数不符 · ' + row[0]);
  return row;
 })};
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const tickerPattern = /^[A-Z0-9][A-Z0-9.-]*$/;

function pricing(text) {
 const {header, rows} = csv(text, ['date']);
 const tickers = header.slice(1);
 if (!tickers.length || !tickers.every(t => tickerPattern.test(t))) throw Error('价格列缺少有效代码');
 const dates = rows.map(row => row[0]);
 if (!dates.length || dates.some((d, i) => !datePattern.test(d) || (i && d <= dates[i-1]))) {
  throw Error('价格日期必须按升序排列且唯一');
 }
 const values = new Map(tickers.map((ticker, col) => [ticker, Float64Array.from(rows, row => {
  const value = Number(row[col+1]);
  if (row[col+1] === '') return NaN;
  if (!(value > 0 && Number.isFinite(value))) throw Error('无效复权价格 · ' + ticker + ' ' + row[0]);
  return value;
 })]));
 return {dates, values};
}

export function parseDataset(text) {
 const {dates, values} = pricing(text.prices);
 const benchmark = pricing(text.benchmark);
 const qqq = benchmark.values.get('QQQ');
 if (!qqq || qqq.length !== dates.length || dates.some((d, i) => d !== benchmark.dates[i] || !qqq[i])) {
  throw Error('QQQ 与个股日历必须逐日对齐，且基准不得缺价');
 }
 const anchor = csv(text.members, ['ticker']).rows.map(([ticker]) => ticker);
 if (anchor.length < 2 || !anchor.every(t => tickerPattern.test(t)) || new Set(anchor).size !== anchor.length) {
  throw Error('当前成分缺失或重复');
 }
 const changes = csv(text.changes, ['date', 'added_ticker', 'removed_ticker']).rows;
 if (changes.some(([date, add, remove]) => !datePattern.test(date) || (!add && !remove) ||
   [add, remove].some(t => t && !tickerPattern.test(t)))) throw Error('成分变更记录无效');
 changes.sort((a, b) => b[0].localeCompare(a[0]));
 const membership = new Array(dates.length);
 let universe = new Set(anchor), cursor = 0;
 for (let i = dates.length - 1; i >= 0; i--) {
  while (cursor < changes.length && changes[cursor][0] > dates[i]) {
   const effectiveDate = changes[cursor][0], group = [];
   while (changes[cursor]?.[0] === effectiveDate) group.push(changes[cursor++]);
   universe = new Set(universe);
   for (const [, add] of group) if (add) universe.delete(add);
   for (const [, , remove] of group) if (remove) universe.add(remove);
  }
  membership[i] = universe;
 }
 return {dates, prices: values, qqq, membership};
}

export async function loadDataset(localFiles = []) {
 const local = new Map(localFiles.map(file => [file.name, file]));
 const entries = await Promise.all(Object.entries(files).map(async ([key, name]) => {
  if (local.size) {
   if (!local.has(name)) throw Error('请选择同一快照的四个 CSV，缺少 ' + name);
   return [key, await local.get(name).text()];
  }
  const url = 'https://raw.githubusercontent.com/James1424/nasdaq100-pit-momentum-grid-vs-qqq/' + revision + '/data/' + name;
  const response = await fetch(url, {signal: AbortSignal.timeout(30000)});
  if (!response.ok) throw Error('下载失败 · ' + name + ' · HTTP ' + response.status);
  return [key, await response.text()];
 }));
 const data = parseDataset(Object.fromEntries(entries));
 data.issuers = issuers;
 data.membership = data.membership.map((row,i) => reviewedMembers(data.dates[i],row));
 return reviewedPrices(data);
}

export async function loadSp500(file) {
 const response = file ? new Response(file) : await fetch('/sp500-research.json.gz');
 if (!response.ok) throw Error('标普 500 数据未生成，请导入 sp500-research.json.gz');
 const decoded = response.headers.get('content-encoding')==='gzip' ? response :
  new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
 const {dates, prices, membership, benchmark} = await decoded.json();
 if (!Array.isArray(dates) || dates.length < 250 || dates.some((date,i)=>!datePattern.test(date)||(i&&date<=dates[i-1]))
   || benchmark.length !== dates.length || benchmark.some(x=>!Number.isFinite(x)||x<=0)
   || membership.length !== dates.length || membership.some(row=>row.length<450||row.length>550||new Set(row).size!==row.length)
   || Object.entries(prices).some(([ticker,column])=>!tickerPattern.test(ticker)||column.length!==dates.length)) {
  throw Error('标普 500 快照格式、交易日或成分覆盖异常');
 }
 return reviewedPrices({dates, prices:new Map(Object.entries(prices).map(([ticker,column])=>
  [ticker, Float64Array.from(column,x=>Number.isFinite(x)&&x>0?x:NaN)])),
  qqq:benchmark, membership:membership.map(row=>new Set(row)), universe:'SP500', issuers});
}
