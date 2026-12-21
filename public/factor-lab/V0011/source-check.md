# V0011 来源复核与历史修订

本轮在上海时间 2026-12-21 核验。两池共用 **2026-11-30** 收盘。纳指补充数据虽到 12 月 18 日，12 月仍不进入回放。两池最后完整的跨调仓标签为 10 月 1 日至 11 月 2 日。11 月可以核算月末净值，不能据此确认下一次调仓的标签。

## 同一批输入的核对

- [标普快照](https://github.com/Johnbrick123/sp500-data/releases/tag/snapshot-2026-12) 发布于 12 月 1 日。成分区间、复权价与 V0010 的 SHA-256 相同，SPY 和 QQQ 截止日一致。[纳指提交](https://github.com/James1424/nasdaq100-pit-momentum-grid-vs-qqq/commit/c5e025614018a639cdcb7fdd8c64c75242ef1189) 日期为 12 月 20 日。核对了四个 Git 对象。与上期相比，变化的是纳指价格和 QQQ 两份 CSV，成分文件未更新。
- 共同区间内，纳指长面板有 26 条补充序列的价格数值修订，未改变缺价位置。相邻有效交易日收益最大差异约 0.0143 bp。TER 在 11 月 30 日仍为 236.600006。French 动量、49 行业和 BTC 文件校验值均未变。详见[清单](sources.json)。
- 初次回放发现标普 SNDK 拆股后被减为零，纳指成分变更表只到 6 月 22 日。重取 GitHub release 时返回 HTTP 403，故用本周首次下载的同一批文件逐项复验 SHA-256，再按原登记、日期和假设重跑本版。只发布复核后的结果，旧版保持原样。调整记录见[研究数据校正](../../../scripts/weekly-actions.mjs)。

## 公司行动与成分

| 事项 | 本版处理 |
|---|---|
| [SNDK 拆股](https://investor.sandisk.com/news-releases/news-release-details/sandisk-reports-fiscal-first-quarter-2027-financial-results) | 每股拆为 8 股。11 月 19 日收盘 755.16 除以 8 得 94.395，与两源复权锚点一致。11 月 20 日至 30 日六个缺失收盘用[已登记的拆股后价格](../../../docs/factor-experiments/sndk-2026-11-split.json)补齐，每日与纳指 CSV 核对到美分。只对当天及以后生效。 |
| [EA 合并](https://www.nasdaqtrader.com/TraderNews.aspx?id=ECA2026-545)、[WBD 合并](https://www.nasdaqtrader.com/TraderNews.aspx?id=ECA2026-710) | EA 于 8 月 4 日收盘后完成，WBD 于 10 月 6 日盘前完成。核对最后交易日收盘与复权基准，分别从 8 月 5 日和 10 月 6 日按每股 210 和 31.01666668 美元记入应收现金一次。未模拟到账延迟或税费。没有虚构后续报价，标签仍要求真实退出价。 |
| [标普 11 月调整](https://press.spglobal.com/2026-10-30-Okta-Set-to-Join-S-P-500-Others-to-Join-S-P-MidCap-400-and-S-P-SmallCap-600) | 11 月 4 日 OKTA 接替 KVUE，与标普区间表一致。11 月 5 日 APP 与 23 日 NVDA 的单日涨幅分别约 31.04% 和 31.48%，两源一致，未作拆股处理。 |
| [纳指 6 月换股](https://www.nasdaq.com/press-release/nasdaq-100-indexr-june-2026-quarterly-changes-2026-06-12)、[SPCX 加入](https://ir.nasdaq.com/news-releases/news-release-details/space-exploration-technologies-corporation-join-nasdaq-100)、[MRNA 替换 WBD](https://ir.nasdaq.com/news-releases/news-release-details/moderna-inc-join-nasdaq-100-indexr-beginning-october-9-2026) | 6 月五组变更与原表相符。7 月 7 日纳入 SPCX，缺少历史序列，仅计成员、不计算排名。8 月 5 日起排除停牌的 EA。10 月 9 日 MRNA 替换 WBD。按生效日复制成分集合，保留此前历史。校正窗口截至 11 月 30 日，下一批数据须再核验。 |
| [标普 12 月调整](https://www.spglobal.com/spdji/en/documents/indexnews/announcements/20261204-1485929/1485929_shuffle546-december2026.pdf)、[纳指年度重构](https://www.nasdaq.com/press-release/nasdaq-announces-annual-reconstitution-nasdaq-100-indexr-2026-12-12) | 12 月 21 日盘前标普加入 LNG、ROIV，移出 ARE、MOS。纳指加入 ANT、GM、HLT、KMB、MDLN，移出 ALNY、CRWV、DXCM、MCHP、ODFL。这些变化晚于本版截止日，未提前使用。 |

## STONED 交叉核验

[全周期定位](https://stonelee-dashboard.pages.dev/st/) 生成于 12 月 6 日，日频数据截至 12 月 4 日，标记增长与紧缩并存。[工作流](https://stonelee-dashboard.pages.dev/workflow/)及[全文](https://stonelee-dashboard.pages.dev/workflow/workflow)生成于 12 月 20 日 21:15，W51 五项领先指标仅一项向上，两指数位于 45 周线下方。网页读数晚于共同截止日，仅供背景核对。宏观首次发布日期与历史修订仍不完整，不纳入候选。按[专题目录](../stone-catalog.md)复算的[本地专题](stone-results.md)使用 ETF 代理、月末采样和次月首个交易日收盘执行。SOXX 自 [11 月 5 日起按 1 拆 3 报价](https://www.ishares.com/us/literature/sai/sai-ishares-trust-3-31.pdf)，复权价已处理，不重复除权。

## 对上期结果的影响

两池没有增加交易日。按 10 bp、十股固定 12−1 对照，标普 11 月净收益从 −24.69% 修订为 −18.54%，长期年化从 5.77% 修订为 6.26%。纳指 11 月从 −18.02% 修订为 −15.90%，年化从 19.22% 修订为 19.40%。差异主要来自拆股缺价和原成分表遗漏 MRNA。两池的原版和候选均使用同一套修订数据。上期证据保留在 [V0010](../V0010/report.md)，本期基线变化不算作因子贡献。

11 月 30 日形成、12 月 1 日收盘执行的[固定动量股现目标](monthly-targets.json)也有修订。标普十股中 SNDK 替换 VLO，现金从 39.28% 变为 39.40%。纳指 MRNA 替换 FTNT，现金从 50.51% 变为 50.00%。这些是事后重建的研究目标，没有回写真实成交。专题中两只 ETF 在 11 月 30 日的 MA225 与 45 周均线信号均为现金，ADX 规则下标普为现金、纳指持有。它们独立于股现模型。
