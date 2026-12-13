# 折价雷达

[线上监控](https://ashare.date/) 提供 A/H 股与美股的正股参考价、合约盘口、跨所资金费和模拟账户。行情每分钟采集，盘口是否可用于策略还取决于源时间、证券映射、费用与深度。

| 入口 | 用途 |
| --- | --- |
| 价差监控 | 比较已核验合约与正股的溢价、折价，或比较同一证券跨所组合。展开可查看未达标原因。 |
| 资金费套利 | 查看平台原生费率与周期、历史共同窗口和扣费后简单年化。每组预算 10,000 U，多空各至多 5,000 U。 |
| 实盘操作 | 查看模拟限价委托、持仓和账本。价差账户共享三个仓位，资金费账户独立一组。 |
| 标的研究 | 查看证券映射及平台覆盖，打开美股动量工作台。 |
| 数据健康 | 查看采集、源时间、限流、持久化及未核验项目。 |

## 策略与数据口径

正股价差以正股为分母。A 股用 6.66 CNY/USDT，中际旭创合约使用港股 3308.HK 和港元换算，美股使用 USD/USDT 报价。价差模拟在允许的休市窗口做合约单腿收敛。正股是参考价。资金费模拟各时段独立评估，按实际模拟成交数量对冲，收益计入已核验的结算与成交成本。

美股动量工作台位于首页的「美股动量研究」栏目，可直接打开 `/#momentum`。默认读取固定 GitHub 快照，在浏览器对照 Nasdaq-100 的 12−1 动量、12 月动量和 QQQ。离线使用时可同时选择 `outputs/momentum-data` 中缓存的四个 CSV，或从页面上的数据快照链接下载。旧版 `/momentum-v36.html` 接受历史 SecurityID 数据，格式见 [V36 输入说明](public/t1-input.txt)。

## 运行与验证

在 monitor 目录使用项目的 Node 环境和已安装的依赖。开发服务用 `node scripts/run-framework.mjs dev`，生产构建用 `node scripts/run-framework.mjs build`。独立采集器和 Windows 计划任务向 Cloudflare 上传行情。Worker 绑定和域名配置见 [wrangler.cloudflare.json](wrangler.cloudflare.json)。

运行 `node --import tsx --test tests/*.test.ts` 检查核心策略，`node --test tests/*.test.mjs scripts/funding-history/*.test.mjs scripts/trading-fees.test.mjs` 检查回放、历史序列和费用。生产读取验证使用 `node scripts/check-data-load.mjs`。

[项目文档索引](docs/README.md)


## 更新发布

美股研究按[每周因子迭代](docs/每周因子迭代.md)执行。北京时间每周一 05:00 拉取数据，分别回测 SP500/SPY、NDX100/QQQ。每周研究提交到 GitHub，正式部署单独执行。

每次更新在 main 提交明确说明改动的 commit，运行 `pwsh -File scripts/release-cloudflare.ps1`。脚本运行测试，推送并核验 GitHub 提交，构建对应版本并发布到 ashare.date。首页页脚展示短 SHA，/version.json 提供完整 SHA 和提交链接。构建、部署和检查均使用前台一次性进程。

标普 500 快照使用 Johnbrick123/sp500-data 的 snapshot-2026-12。将 prices.parquet 和 membership_intervals.parquet 下载至 outputs/sp500-data，安装 Python duckdb 后运行 python scripts/prepare-sp500-research.py。脚本会生成 public/sp500-research.json.gz，浏览器可自动读取或通过工作台导入。
