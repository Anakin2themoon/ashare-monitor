import {loadDataset, loadSp500, revision} from './ndx-data.mjs';
import {runResearch, factors} from './ndx-research.mjs';

const cache = new Map();
self.onmessage = async ({data: {config, localFiles}}) => {
 try {
  const universe = config.universe ?? 'NDX100';
  if (!cache.has(universe) || localFiles) {
   if (universe==='SP500'&&localFiles&&(localFiles.length!==1||!localFiles[0].name.endsWith('.json.gz'))) throw Error('请选择一份标普 500 .json.gz 快照');
   const dataset=universe==='SP500'?await loadSp500(localFiles?.[0]):await loadDataset(localFiles);
   const source=localFiles?'本地导入':universe==='SP500'?'公开快照 2026-12':'公开快照 '+revision.slice(0,7);
   cache.set(universe,{dataset,source});
  }
  const {dataset,source}=cache.get(universe);
  const result = runResearch(dataset, config);
  for (const account of [result.momentum, result.classic]) delete account.positions;
  if (result.mining) delete result.mining.account.positions;
  self.postMessage({result, source, universe, factors, asOf: dataset.dates.at(-1)});
 } catch (error) {
  self.postMessage({error: error.message});
 }
};
