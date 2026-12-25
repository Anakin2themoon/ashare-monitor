import {stockTape} from './monthly-stocks.mjs';
import {loadDataset, loadSp500, revision} from './ndx-data.mjs';
import {runResearch, factors} from './ndx-research.mjs';
import {closedDay,extendCloses} from './momentum-prices.mjs';
import {additionHistory} from './index-additions.mjs';

const cache = new Map();
self.onmessage = async ({data: {config, localFiles, daily}}) => {
 try {
  const universe = config.universe ?? 'NDX100';
  if (!cache.has(universe) || localFiles) {
   if (universe==='SP500'&&localFiles&&(localFiles.length!==1||!localFiles[0].name.endsWith('.json.gz'))) throw Error('请选择一份标普 500 .json.gz 快照');
   const dataset=universe==='SP500'?await loadSp500(localFiles?.[0]):await loadDataset(localFiles);
   const source=localFiles?'本地导入':universe==='SP500'?'公开快照 2026-12':'公开快照 '+revision.slice(0,7);
   if(dataset.dates.at(-1)>closedDay())throw Error('快照包含尚未收盘的交易日');
   cache.set(universe,{dataset,source,local:!!localFiles});
  }
  const {dataset:base,source,local}=cache.get(universe);
  let dataset=base,warning='';
  if(!local&&daily){
   try{dataset=extendCloses(base,daily,Date.now(),additionHistory);}
   catch(error){warning=error.message;}
  }
  const asOf=dataset.dates.at(-1);
  if(!config.to||config.to>asOf)config.to=asOf;
  const result = runResearch(dataset, config);
  for (const account of [result.momentum, result.classic]) delete account.positions;
  if (result.mining) delete result.mining.account.positions;
  const accounts={momentum:result.momentum,classic:result.classic};
  if(result.mining)accounts.walkForward=result.mining.account;
  const tape=config.monthlyLedger?stockTape(dataset,accounts):undefined;
  self.postMessage({result,tape, source, universe, factors, asOf, warning,local,baseDate:base.dates.at(-1)});
 } catch (error) {
  self.postMessage({error: error.message});
 }
};
