import {summarize} from './t1-replay.mjs';
import {stockCash} from './stock-cash.mjs';
import {quoteAt,eventNames} from './price-conventions.mjs';

const sum = values => values.reduce((total, value) => total + value, 0);

export const factors = {
 momentum: {label:'12−1 动量', start:12, skip:1},
 classic: {label:'12 月动量', start:12, skip:0},
 six: {label:'6−1 动量', start:6, skip:1},
 three: {label:'3−1 动量', start:3, skip:1},
 risk: {label:'12−1 风险调整动量', start:12, skip:1, risk:true},
 quality: {label:'趋势质量', start:12, skip:1, quality:true},
 multifactor: {label:'动量／趋势／下行风险', start:12, skip:1, blend:true},
 efficiency: {label:'12−1 路径效率', start:12, skip:1, efficiency:true},
 trimFive: {label:'12−1 动量 · 剔除五个最大上涨日',start:12,skip:1,trimFive:true},
 balancedTrim: {label:'12−1 动量 · 双尾去极值',start:12,skip:1,trimFive:true,trimLosses:true,researchOnly:true},
 highProximity: {label:'接近 52 周收盘高点',start:12,skip:0,highLookback:252,researchOnly:true},
 highMomentumTie: {label:'接近 52 周高点 · 同分按 12−1 排序',start:12,skip:0,highLookback:252,tieMomentum:true,researchOnly:true},
 acceleration: {label:'12−1 动量加速度',start:12,skip:1,acceleration:true,researchOnly:true},
 returnContinuity: {label:'12−1 日收益方向连续性',start:12,skip:1,returnContinuity:true,researchOnly:true},
 downsideScaled: {label:'12−1 动量／下行均方根',start:12,skip:1,downsideScaled:true,researchOnly:true},
 intermediate: {label:'12−7 中期动量',start:12,skip:6,researchOnly:true},
 drawdownPenalty: {label:'12−1 动量扣除形成期最大回撤',start:12,skip:1,drawdownPenalty:true,researchOnly:true},
 marketAdjusted: {label:'12−1 动量 · 扣除市场 beta',start:12,skip:1,marketAdjusted:true},
 ma225gap: {label:'价格偏离 MA225',start:12,skip:0,slow:225,fast:1},
 ma5to30: {label:'MA5／MA30 强度',start:3,skip:0,slow:30,fast:5},
};

function qualityFields(prices,end) {
 const first=end-125;
 if(first<0||prices.slice(first,end+1).some(price=>!price)) return null;
 const logs=Array.from(prices.slice(first,end+1),Math.log);
 const avg=sum(logs)/logs.length;
 let numerator=0, xx=0, yy=0, downside=0;
 for(let i=0;i<logs.length;i++){
  const x=i-62.5, y=logs[i]-avg;
  numerator+=x*y; xx+=x*x; yy+=y*y;
  if(i)downside+=Math.min(0,logs[i]-logs[i-1])**2;
 }
 const rSquared=yy?numerator**2/(xx*yy):0;
 return {quality:Math.expm1(252*numerator/xx)*rSquared, downside:-Math.sqrt(downside/125)};
}

export function percentiles(values, tieBreaks=[]) {
 const order=values.map((value,index)=>({value,index,tieBreak:tieBreaks[index]??-Infinity}))
  .sort((a,b)=>a.value-b.value||a.tieBreak-b.tieBreak);
 const ranks=new Array(values.length);
 for(let i=0;i<order.length;){
  let end=i+1;
  while(end<order.length&&order[end].value===order[i].value&&order[end].tieBreak===order[i].tieBreak)end++;
  const rank=order.length>1?(i+end-1)/(2*(order.length-1)):.5;
  for(;i<end;i++)ranks[order[i].index]=rank;
 }
 return ranks;
}

function marketAdjustedScore(prices,benchmark,start,end){
 const first=start-126;
 if(first<0||![benchmark[start],benchmark[end]].every(p=>p>0))return null;
 let x=0,y=0,xx=0,xy=0;
 for(let day=first+1;day<=start;day++){
  if(![benchmark[day],benchmark[day-1],prices[day],prices[day-1]].every(p=>p>0))return null;
  const market=Math.log(benchmark[day]/benchmark[day-1]);
  const stock=Math.log(prices[day]/prices[day-1]);
  x+=market;y+=stock;xx+=market*market;xy+=market*stock;
 }
 const variance=xx-x*x/126;
 if(variance<=0)return null;
 const beta=(xy-x*y/126)/variance;
 return Math.log(prices[end]/prices[start])-beta*Math.log(benchmark[end]/benchmark[start]);
}

export function rank(data, signal, start, end, breadth, writtenOff, rule, previousMonthEnd) {
 const candidates = [];
 const members = data.membership[signal];
 const momentumStart=start;
 if(rule.highLookback)start=end-rule.highLookback+1;
 for (const ticker of members) {
  const prices = data.prices.get(ticker);
  if (!prices || writtenOff.has(ticker) || !prices[start] || !prices[end] || !prices[signal]) continue;
  let observed = 0;
  for (let day = start; day <= signal; day++) if (prices[day]) observed++;
  if (observed < .95 * (signal-start+1)) continue;
  const formationReturn=prices[end]/prices[start]-1;
  let score = formationReturn;
  if(rule.downsideScaled){
   let squared=0;
   for(let day=start+1;day<=end;day++){
    if(!(prices[day]>0&&prices[day-1]>0)){squared=NaN;break;}
    squared+=Math.min(0,Math.log(prices[day]/prices[day-1]))**2;
   }
   if(!(squared>0))continue;
   score/=Math.sqrt(squared/(end-start));
  }
  if(rule.drawdownPenalty){
   let peak=prices[start],loss=0;
   for(let day=start+1;day<=end;day++){
    const p=prices[day];
    if(!(p>0)){loss=NaN;break;}
    peak=Math.max(peak,p);
    loss=Math.max(loss,1-p/peak);
   }
   if(!Number.isFinite(loss))continue;
   score-=loss;
  }
  if(rule.returnContinuity){
   if(!(formationReturn>0))continue;
   let valid=0,directions=0;
   for(let day=start+1;day<=end;day++){
    const previous=prices[day-1],current=prices[day];
    if(!(previous>0&&current>0))continue;
    valid++;
    directions+=Math.sign(current-previous);
   }
   if(!valid||valid<.95*(end-start))continue;
   score=directions/valid;
  }
  if(rule.acceleration){
   const middle=Math.floor((start+end)/2);
   if(!(score>0)||middle<=start||!(prices[middle]>0))continue;
   const earlier=Math.log(prices[middle]/prices[start])/(middle-start);
   const later=Math.log(prices[end]/prices[middle])/(end-middle);
   score=later-earlier;
  }
  if(rule.highLookback){
   const window=prices.slice(start,end+1);
   if(window.length!==rule.highLookback||window.some(price=>!(price>0)))continue;
   score=prices[end]/Math.max(...window);
  }
  if(rule.marketAdjusted){
   score=marketAdjustedScore(prices,data.qqq,start,end);
   if(!Number.isFinite(score))continue;
  }
  if(rule.trimFive){
   const window=prices.slice(start,end+1);
   if(window.some(price=>!(price>0)))continue;
   const jumps=[], drops=[];
   for(let i=1;i<window.length;i++){
    const move=Math.log(window[i]/window[i-1]);
    if(rule.trimLosses && move<0){
     drops.push(move);
     drops.sort((a,b)=>a-b);
     if(drops.length>5)drops.pop();
    }
    if(move<=0)continue;
    jumps.push(move);
    jumps.sort((a,b)=>b-a);
    if(jumps.length>5)jumps.pop();
   }
   score=Math.log(prices[end]/prices[start])-sum(jumps)-sum(drops);
  }
  if(rule.slow){
   const window=prices.slice(end-rule.slow+1,end+1);
   if(window.length!==rule.slow||window.some(p=>!(p>0)))continue;
   score=(sum(window.slice(-rule.fast))/rule.fast)/(sum(window)/rule.slow)-1;
  }
  if (rule.efficiency) {
   let distance = 0;
   for (let day = start + 1; day <= end; day++) {
    if (!(prices[day] > 0 && prices[day - 1] > 0)) { distance = NaN; break; }
    distance += Math.abs(Math.log(prices[day] / prices[day - 1]));
   }
   if (!(distance > 0)) continue;
   score = Math.log(prices[end] / prices[start]) / distance;
  }
  if (rule.risk) {
   let squared=0, changes=0;
   for(let day=start+1;day<=end;day++)if(prices[day]&&prices[day-1]){
    squared+=Math.log(prices[day]/prices[day-1])**2;
    changes++;
   }
   if (!squared) continue;
   score /= Math.sqrt(squared/changes);
  }
  const fields=rule.quality||rule.blend?qualityFields(prices,end):{};
  if(!fields)continue;
  const candidate={ticker,score:rule.quality?fields.quality:score,...fields};
  if(rule.returnContinuity)candidate.tieBreak=formationReturn;
  if(rule.tieMomentum&&prices[momentumStart]>0&&prices[previousMonthEnd]>0)
   candidate.tieBreak=prices[previousMonthEnd]/prices[momentumStart]-1;
  candidates.push(candidate);
 }
 if(rule.blend){
  const columns=['score','quality','downside'].map(key=>percentiles(candidates.map(row=>row[key])));
  candidates.forEach((row,i)=>{row.score=.5*columns[0][i]+.3*columns[1][i]+.2*columns[2][i];});
 }
 candidates.sort((a,b) => b.score-a.score||(b.tieBreak??-Infinity)-(a.tieBreak??-Infinity)||a.ticker.localeCompare(b.ticker));
 const issuers=new Set();
 const unique=data.issuers?candidates.filter(({ticker})=>{
  const issuer=data.issuers[ticker]??ticker;
  if(issuers.has(issuer))return false;
  issuers.add(issuer);return true;
 }):candidates;
 return {coverage: candidates.length, members: members.size, picks: unique.slice(0, breadth)};
}

function rebalance(data, index, signals, count, fee, account) {
 const {dates, prices} = data;
 const date = dates[index];
 const before = account.cash + sum([...account.positions.values()].map(p => p.value));
 const eligible = ticker => prices.get(ticker)?.[index] && (ticker===signals.coreTicker||data.membership[index].has(ticker));
 const picks = signals.picks.filter(({ticker}) => eligible(ticker));
 for (const {ticker} of signals.picks) {
  if (!eligible(ticker)) account.events.push({date, ticker, type: data.membership[index].has(ticker)?'未成交':'调出指数未买入', amount: 0, fee: 0});
 }
 const targets = new Set(picks.map(pick => pick.ticker));
 const ids = new Set([...account.positions.keys(), ...targets]);
 const previous = ticker => account.positions.get(ticker)?.value ?? 0;
 // A suspended holding cannot be traded. New targets share what is left.
 const locked = new Set([...account.positions.keys()].filter(t => !(prices.get(t)?.[index] > 0)));
 const lockedValue = sum([...locked].map(previous));
 const weight = ticker => signals.allocation ? signals.allocation.weights[ticker]??0 : 1/count;
 const wanted = lockedValue ? sum([...targets].map(weight)) : 0;
 const target = (ticker, nav) => locked.has(ticker) ? previous(ticker) : !targets.has(ticker) ? 0
  : lockedValue ? weight(ticker)*Math.min(nav, Math.max(0,nav-lockedValue)/(wanted||1)) : nav*weight(ticker);
 const turnover = nav => sum([...ids].map(t => Math.abs(target(t,nav) - previous(t))));
 let after = before;
 for (let i = 0; i < 10; i++) after = before - fee * turnover(after);
 const traded = turnover(after);
 const next = new Map();
 for (const ticker of ids) {
  const value = target(ticker, after);
  const change = value - previous(ticker);
  if (Math.abs(change) > 1e-12) {
   account.events.push({date, ticker, type: change > 0 ? '买入' : '卖出', amount: Math.abs(change), fee: fee*Math.abs(change)});
  }
  if (value > 0) next.set(ticker, locked.has(ticker) ? account.positions.get(ticker) : {value, mark: prices.get(ticker)[index]});
 }
 account.turnover += before ? traded / before : 0;
 account.totalCost += fee * traded;
 account.cash = Math.max(0, before - fee*traded - sum([...next.values()].map(p => p.value)));
 account.positions = next;
}

function simulate(data, decisions, from, through, config, chooseFactor) {
 const account = {cash: 1, positions: new Map(), events: [], turnover: 0, totalCost: 0};
 const {dates, prices, qqq} = data;
 const history = [], signals = [], writtenOff = new Set();
 for (let i = from; i <= through; i++) {
  const marketReturn=i===from?0:qqq[i]/qqq[i-1]-1;
  const attribution=config.attribution?{cash:-account.cash*marketReturn,fees:0,missing:[],stocks:{}}:null;
  const costBefore=account.totalCost;
  const decision = decisions.get(i);
  const exclusionsAtSignal = decision ? new Set(writtenOff) : writtenOff;
  for (const [ticker, pos] of account.positions) {
   const settlement=data.cashExits?.get(i)?.get(ticker);
   // Stress scenarios treat any missing close as final. The base case follows quoteAt.
   const quote=config.missingMark?null:quoteAt(prices.get(ticker),i);
   const ended=settlement==null&&(quote?.state==='settled'||quote?.state==='writeoff');
   const mark = settlement??(quote?quote.mark:prices.get(ticker)[i]);
   if(attribution){
    attribution.stocks[ticker]=pos.value*((mark?mark/pos.mark-1:0)-marketReturn);
   }
   if(ended){
    const loss=pos.value*(1-quote.mark/pos.mark);
    if(attribution&&loss)attribution.missing.push({ticker,loss:-loss});
    if(attribution)attribution.stocks[ticker]=pos.value*-marketReturn;
    account.cash+=pos.value-loss;
    account.events.push({date:dates[i],ticker,type:eventNames[quote.state],amount:pos.value,fee:0});
    account.positions.delete(ticker);
    writtenOff.add(ticker);
   } else if (mark) {
    pos.value *= mark / pos.mark;
    pos.mark = mark;
    if(quote?.state==='suspended'&&!settlement&&prices.get(ticker)[i-1]>0)
     account.events.push({date:dates[i],ticker,type:eventNames.suspended,amount:pos.value,fee:0});
    if(settlement){
     account.cash+=pos.value;
     account.positions.delete(ticker);
     account.events.push({date:dates[i],ticker,type:'并购现金结算',amount:pos.value,fee:0});
    }
   } else {
    const proxy=config.missingMark==='cash-at-last';
    if(attribution&&!proxy)attribution.missing.push({ticker,loss:-pos.value});
    if(proxy)account.cash+=pos.value;
    account.events.push({date: dates[i], ticker, type:proxy?'末价现金代理':'缺价减记', amount: pos.value, fee: 0});
    account.positions.delete(ticker);
    writtenOff.add(ticker);
   }
  }
  if (decision) {
   const {signal, monthEnds, riskOn} = decision;
   const factor = chooseFactor(i);
   const rule = factors[factor];
   const selection = config.researchRank
    ? config.researchRank(data,signal,monthEnds,config.count,exclusionsAtSignal,rule)
    : rank(data, signal, monthEnds.at(-1-rule.start), monthEnds.at(-1-rule.skip),
    config.count*(config.rankBuffer??1), exclusionsAtSignal, rule, monthEnds.at(-2));
   if(config.rankBuffer>1){
    const retained=selection.picks.filter(({ticker})=>account.positions.has(ticker)
     && data.membership[i].has(ticker));
    const retainedIds=new Set(retained.map(row=>row.ticker));
    selection.picks=[...retained,...selection.picks.filter(({ticker})=>!retainedIds.has(ticker))].slice(0,config.count);
   }
   if (!riskOn) selection.picks = [];
   if(config.stockCash)selection.allocation=stockCash(data,signal,selection.picks,config.count,config.stockCash==='equal');
   if(config.equityFraction!=null){
    const weight=config.equityFraction/config.count;
    selection.allocation={weights:{...Object.fromEntries(selection.picks.map(({ticker})=>[ticker,weight])),CASH:1-weight*selection.picks.length}};
   }
   if(config.coreTicker){
    const sizing=config.satelliteAllocation?.(signal);
    const weight=(sizing?.budget??.5)/config.count;
    selection.coreTicker=config.coreTicker;
    selection.allocation={...sizing,weights:{...Object.fromEntries(selection.picks.map(({ticker})=>[ticker,weight])),
     [config.coreTicker]:.5,CASH:.5-weight*selection.picks.length}};
    selection.picks.push({ticker:config.coreTicker});
   }
   rebalance(data, i, selection, config.count, config.costBps / 10000, account);
   signals.push({signalDate: dates[signal], executionDate: dates[i], factor, riskOn, ...selection});
  }
  const nav = account.cash + sum([...account.positions.values()].map(p => p.value));
  const day={date: dates[i], nav, qqq: qqq[i] / qqq[from]};
  if(attribution){
   attribution.fees=costBefore-account.totalCost;
   day.attribution=attribution;
  }
  if(config.monthlyLedger && (decision || i===through || dates[i].slice(0,7)!==dates[i+1]?.slice(0,7))){
   day.weights=Object.fromEntries([...account.positions].map(([ticker,p])=>[ticker,nav?p.value/nav:0]));
   day.weights.CASH=nav?account.cash/nav:0;
  }
  history.push(day);
 }
 const nav = history.at(-1).nav;
 const holdings = [...account.positions].map(([ticker, p]) => ({ticker, weight: nav ? p.value/nav : 0}));
 holdings.sort((a,b) => b.weight - a.weight);
 return {...account, history, signals, holdings, stats: summarize(history.map(day => day.nav))};
}

export function runResearch(data, config) {
 const {dates, qqq} = data;
 const {count, costBps, from, to, trend} = config;
 if (!Number.isInteger(count) || count < 1 || count > 30 || !Number.isFinite(costBps) ||
     costBps < 0 || costBps > 100 || !from || !to || from >= to) {
  throw Error('请检查日期范围、持股数（1–30）与单边成本（0–100 bp）');
 }
 const days = [], decisions = new Map();
 for (let i = 0; i < dates.length - 1; i++) {
  if (dates[i].slice(0,7) === dates[i+1].slice(0,7)) continue;
  days.push(i);
  if (days.length < 13 || dates[i+1] < from || dates[i+1] > to) continue;
  const riskOn = (!trend || (i >= 199 && qqq[i] >= sum(qqq.slice(i-199, i+1))/200))
   && (!config.marketStates || config.marketStates.get(dates[i])===true);
  decisions.set(i+1,{signal:i,monthEnds:days.slice(-13),riskOn});
 }
 const first = decisions.keys().next().value;
 const last = dates.findLastIndex(date => date <= to);
 if (first === undefined || last <= first) throw Error('所选区间没有足够的历史预热和回放交易日');
 const momentum = simulate(data, decisions, first, last, config, ()=> 'momentum');
 const classic = simulate(data, decisions, first, last, config, ()=> 'classic');
 const benchmark = summarize(momentum.history.map(day => day.qqq));
 const mining = config.mine ? walkForward(data, decisions, first, last, config, {momentum,classic}) : null;
 const research=config.fixedFactors?Object.fromEntries(config.fixedFactors.map(factor=>[
  factor, factor==='classic'?classic:factor==='momentum'?momentum:simulate(data,decisions,first,last,config,()=>factor),
 ])):undefined;
 const adaptive=config.factorSchedule?simulate(data,decisions,first,last,config,
  index=>config.factorSchedule.get(dates[index])):undefined;
 return {momentum, classic, benchmark, mining, research, adaptive};
}

function walkForward(data, decisions, first, last, config, candidates) {
 const trainingDays = 756;
 const start = [...decisions.keys()].find(i=>i-first>trainingDays);
 if (start===undefined || start>=last) return null;
 for (const key of ['six','three','risk']) candidates[key]=simulate(data,decisions,first,last,config,()=>key);
 if(config.researchCandidate){
  const key=config.researchCandidate;
  if(!factors[key]?.researchOnly||Object.hasOwn(candidates,key))throw Error('未登记的研究因子');
  candidates[key]=simulate(data,decisions,first,last,config,()=>key);
 }
 const picks = new Map(), audit=[];
 for (const [index,{signal}] of decisions) {
  if (index<start) continue;
  const end=signal-first;
  const begin=end-trainingDays;
  const ranks=[];
  for (const [factor,{history}] of Object.entries(candidates)) {
   const excess=[];
   for(let j=begin+1;j<=end;j++){
    const before=history[j-1], after=history[j];
    excess.push((before.nav>0?after.nav/before.nav-1:0)-(after.qqq/before.qqq-1));
   }
   const mean=sum(excess)/trainingDays;
   const variance=sum(excess.map(value=>(value-mean)**2))/(trainingDays-1);
   ranks.push({factor,score:variance>0?Math.sqrt(252)*mean/Math.sqrt(variance):null});
  }
  ranks.sort((a,b)=>(b.score??-Infinity)-(a.score??-Infinity));
  picks.set(index,ranks[0].factor);
  audit.push({date:data.dates[signal],execution:data.dates[index],trainingFrom:data.dates[first+begin],factor:ranks[0].factor,ranks});
 }
 const account=simulate(data,decisions,start,last,config,index=>picks.get(index));
 const comparisons=Object.fromEntries(['momentum','classic'].map(factor=>{
  const fixed=simulate(data,decisions,start,last,config,()=>factor);
  return [factor,fixed.stats];
 }));
 return {account,comparisons,benchmark:summarize(account.history.map(day=>day.qqq)),audit};
}
