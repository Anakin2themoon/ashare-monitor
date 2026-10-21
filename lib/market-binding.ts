import { AsyncLocalStorage } from 'node:async_hooks';
const bindings=new AsyncLocalStorage<DurableObjectNamespace|undefined>();
type CashSettings={provider?:string;key?:string;secret?:string;dayFeed?:string;nightFeed?:string};
const cashBindings=new AsyncLocalStorage<CashSettings>();
export const runWithMarketBinding=<T>(binding:DurableObjectNamespace|undefined,run:()=>T,cash:CashSettings={}):T=>bindings.run(binding,()=>cashBindings.run(cash,run));
export const getMarketBinding=()=>bindings.getStore();
export const getCashSettings=():CashSettings=>({provider:'longbridge',...cashBindings.getStore(),...(cashBindings.getStore()?.provider?{}:{provider:'longbridge'})});
