// These capabilities are intentionally incompatible. Paper strategy never receives an exchange signer.
export const LIVE_STATUS={mode:'live',enabled:false,ordersAllowed:false,account:null,balance:null,reason:'实盘尚未接通：未配置交易密钥/账户费率/持仓对账/交易权限；不能由模拟模式切换或查询参数开启。'} as const;
export function requirePaperMode(mode:unknown){if(mode!=='paper')throw Error('Live execution is disabled; paper mode required');}
