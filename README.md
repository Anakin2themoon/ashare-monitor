# 折价雷达：A 股 / CEX / DEX 价差监控

公开只读行情 WebUI，固定默认 `1 USDT = 6.66 CNY`。不会下单或请求提币权限。

## 美股扩展（2026-10-21，仅本地运行）

顶部可切换“A股 / 美股”。美股首批20只，119个平台市场条目（含待核验和不可用条目），枚举590个同证券有向组合；不是590个可交易机会。覆盖Gate、Binance、Bitget、MEXC、trade.xyz、Lighter目录，当前网络是否可读盘口以健康页为准。

美股正股USD价不除以6.66。独立的`usdPerUsdt`估值参数默认1，明确为假设；USDC按双边USDC/USDT转换。正股采用腾讯公开快照，源墙钟按`America/New_York`解析并转换为北京时间，包含DST、2026假日及提前收盘的显示逻辑。公开正股Last可能仅是常规收盘，bid/ask字段未证实同步，因此不当作可执行正股深度。

MEXC使用目录中的真实别名（TESLA_USDT、NVIDIA_USDT等），不是把股票符号直接加USDT。MEXC/Lighter美股目前完成目录梳理，盘口/规格未闭合的条目不会进入有效组合。BABA、TSM按美国ADS对照，不与港股/台股单股混配。

详细研究表及非同步快照价差：上一级工作区`docs/美股正股与CEX_DEX合约价差梳理.md`。美股接口为`GET /api/markets?region=US`，A股为`region=CN`；切换时隔离旧请求，避免把两个市场报价混入同一表。

## 运行

Node.js 22.13+，依赖由 Sites 官方安装器安装。已经安装依赖后：

```powershell
node scripts/run-framework.mjs dev
```

打开终端输出的地址，默认 `http://127.0.0.1:5173/`。生产构建使用 Sites 的 `build-site.mjs`；便携环境需确保 npm 可用。

## 功能

- 22 个 A 股参考证券：Gate 股票合约，以及 CXMT 的 Binance、Bitget、MEXC、trade.xyz、Lighter 适配；trade.xyz 另有寒武纪和兆易创新 A 股。
- A 股人民币快照除以 6.66，显示有符号偏离、绝对偏离排序及理论多空方向。
- 枚举同一证券全部有向组合；按相同股数、数量步长及深度 VWAP，检查最小名义额和单笔数量限制。
- 当前资金费按原生周期折算，估算双边开平仓费、退出残差/冲击/缓冲，并显示净损益情景。
- 15 秒刷新、30 秒默认盘口 TTL、5 秒跨所源时间差门禁；可调整 TTL。REST 快照用于低频观察，不能当作原子成交保证。
- 标的证据、数据健康、源时间、浏览器历史与 CSV 导出；页面打开时可启用连续三轮提醒。

## 数据限制

A 股采用腾讯公开参考快照，非已验证的授权执行行情。休市或源时间老化会标为非实时参考，不能拿昨收声称是当前现股可成交价。A 股节假日、停牌、券源、库存、账户资格仍需接入生产源核查。

目录确认不代表交易权利确认。MEXC CXMT 的盘前迁移/指数规则、Lighter 的证券倍率/源快照时间尚未核验，因此不会进入有效组合。平台网络失败会保留明确错误；不使用样例报价或历史文件作为实时回填。

USDC 产品按 Gate USDC/USDT 买卖边归一；缺少及时汇率时阻断组合。固定6.66不是实际外汇报价。可在设置中填手动实际人民币/USDT参考，但不标为实时汇率。

手续费若无公开当前字段则使用可调整估计值，尚未确认个人费率等级。当前净损益是价格收敛情景，不含完整税费、资金回流、账户保证金和融券成本，不是锁定收益。每条腿未来费率和平仓价差可能变化。

数值为双精度的监控估算；下单前必须增加 Decimal/定点订单模型与交易所逐项规格校验。本应用不包含执行器。浏览器历史最多2,200条摘要，不是完整逐笔回放；浏览器关闭期间不采样。后端缓存仅当前进程内5秒，不保证跨地区实例共享。

## 验证

```powershell
node node_modules/typescript/bin/tsc --noEmit
node --experimental-strip-types --test tests/spread-engine.test.ts
```

测试包括深度不足、双向买卖边、同股数、全周期费用、稳定币换算边、资金费周期、过期/下架/错配及实际预算限制。

核心文件：`lib/market-feed.ts` 采集，`lib/registry.ts` 证券映射，`lib/spread-engine.ts` 计算，`app/api/markets/route.ts` 只读 API，`app/page.tsx` 界面。

完整研究计划位于上一级工作区的 `docs/A股跨CEX_DEX价差监控与套利研究计划.md`；原始研究证据在 `docs/research/`。


### 美股全时段参考

Binance、Bitget、MEXC已加入共享节流与冷却。生产通过 `MARKET_GOVERNOR` Durable Object按平台统一协调；本地代理复用相同规则。后续发布保留 `wrangler.cloudflare.json` 内的DO绑定和SQLite迁移。官方频率核验、实现预算及当前403状态见 `../docs/交易所调用频率与403退避调整.md`。

正式Cloudflare地址：`https://ashare.date`，Worker为 `ashare-monitor`，独立部署配置为 `wrangler.cloudflare.json`。美股页面现并行请求reference/cex/dex三个采集分组以适应Workers限额；云端部分上游403/429仍未解决，详情见 `../docs/Cloudflare部署与运维.md`。这不改变本地开发时使用系统代理的方式。

Binance、Gate、Bitget、MEXC现有公开行情读取已统一使用本地Node代理通道。Gate/Bitget盘口和MEXC目录及CXMT盘口均已恢复；MEXC美股仍只接目录，资格待核。最新验证见 `../docs/本地行情统一链路修复.md`；Binance早期根因见 `../docs/Binance行情接入排查与修复.md`。启动仍使用下述脚本。

Windows本地建议用 `.\scripts\start-local.ps1` 启动（Node 24），会在当前服务进程使用已配置的系统代理。普通 `npm run dev` 不会自动继承Windows系统代理。该脚本不修改系统设置。

美股正股已使用长桥授权采集，覆盖常规盘、盘前、盘后和夜盘；保留真实源时间，当前仍作为成交参考。见 `../docs/长桥美股数据源切换与运维.md`。

新增测试：`node --experimental-strip-types --test tests/spread-engine.test.ts tests/equity-reference.test.ts tests/us-cash-reference.test.ts`（18项）。

### 当前Binance生产接入（2026-10-21）

正式站已使用本机官方公共行情采集并上传Cloudflare，CXMT及20只美股盘口已贯通。采集无需Binance API Key；每10秒读取，目录及资金费周期60秒缓存，保留源时间。启动 `scripts/start-binance-collector.ps1`，Windows登录后已自动启动。电脑需开机联网；采集超过30秒未更新停止使用。Cloudflare直连403仍保留为独立诊断，不将采集成功说成直连恢复。完整证据与规则见 `../docs/Binance_API接入规则与故障排查.md`。

### 美股资金费套利（2026-10-21）

新增资金费套利选项：各平台原生费率、周期、结算时间、双向同股对冲、连续与离散结算情景、双腿全周期成本和回本小时。Bitget公共采集与Lighter只读WS已接入，依赖本机采集保持联网。53项测试通过；设计见 ../docs/美股资金费套利设计.md。


### 固定10,000 U、不复投口径（取代此前APY方案）
资金费套利页固定365天，多仓5,000 U＋空仓5,000 U，一次投入、不复投，按净年化APR降序，不受全局budget或holdHours影响。
两腿独立按预算与数量步长计算股数；展示实际金额、股数、未投入现金及剩余股数敞口。等金额不保证等股数，不视为完全对冲。
年资金费 = 两腿每小时资金费净收支 × 8760；年净收益 = 年资金费 - 一年一次完整开平成本；净APR = 年净收益 / 10,000 U。舍入未使用现金仍计入分母。
页面移除复投APY。成本按实际开仓/退出盘口、各腿手续费及残差/退出/缓冲计算。当前费率外推不等于历史均值或可持续收益；借款利息、追加保证金、转移费用和税费未计入。费率/报价缺失或过期继续阻止组合参与可核验筛选。

### 开平成本校验
资金费表的成本列改为“开平成本情景（含预留）”，可展开核验四笔手续费、两腿当前盘口往返点差和三项风险预留。单腿开/平手续费分别按实际VWAP名义金额×单次taker费率，公开目录与设置估计逐腿标注，账户费率尚未核实。基差/退出/缓冲按双腿实际开仓额的一半计算：默认10+20+10bps，满额10,000U时合计20U；这些是风险预留，不是平台实收费用。当前VWAP已含可见深度冲击，退出冲击参数为额外未来压力，避免解释成同一笔冲击重复扣费。60项测试通过；独立现场复算报告见 ../docs/开平成本数据校验.md。

### Binance中际旭创 ZHONGJI（2026-10-22）
A股观察项新增中际旭创300308.SZ；Binance准确合约ticker为ZHONGJIUSDT。实时exchangeInfo已核验TRADIFI_PERPETUAL、TRADING、HK_EQUITY，官方公告底层为H股3308.HK；因此映射保留pending，仅A/H跨市场参考，不提供同股套利方向，也不参与有效套利或最大有效偏离统计。采集复用原bookTicker、premiumIndex和fundingInfo全量请求，不增加Binance请求频率；共享符号白名单22项，严格按symbol验证underlyingType，保留源时间。腾讯A股参考仍按设置6.66折算；禁止以该折算冒充H股现货参考。62项测试通过。
官方来源：https://www.binance.com/en/support/announcement/detail/343eff2647754fb1bd0664bba24e9a36

### Binance美股收敛模拟账户
新增“模拟套利”页面及独立10,000U持久化账本。规则：可成交侧严格偏离正股>2%，不同合约/正股源时间连续3次且持续20秒确认；每仓2,000U、最多3仓/6,000U，1倍名义敞口。美东20:00至09:15入场，09:25开始强制退出；使用Binance官方EQUITY交易日程及USDTUSD指数。开仓即挂虚拟reduce-only收敛限价单，目标剩余偏离0.2%，每30秒用有效正股参考修正；限价需后续穿价1tick且满足可见量25%才撮合，市价5bps冲击，手续费单笔9bps估计。
Cloudflare每分钟Cron唤醒paper-engine-v1对象，持久化Alarm每10秒采样，浏览器不参与执行。GET /api/paper/status为只读状态；私有Sites读同一个ashare.date账户。POST /api/paper/control只接受Bearer PAPER_CONTROL_KEY及paper pause/resume，不能重置本金或开启实盘。GET /api/live/status始终禁用实盘，下单路径未实现、没有交易签名器。行情来自现有本机公共/长桥采集，本机需在线。完整设计与自检见 ../docs/Binance美股收敛模拟程序.md。
