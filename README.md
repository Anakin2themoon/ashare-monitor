# 折价雷达

[线上监控](https://ashare.date/) 提供 A/H 股与美股的正股参考价、合约盘口、跨所资金费和模拟账户。行情每分钟采集，盘口是否可用于策略还取决于源时间、证券映射、费用与深度。

| 入口 | 用途 |
| --- | --- |
| 价差监控 | 比较已核验合约与正股的溢价、折价，或比较同一证券跨所组合。展开可查看未达标原因。 |
| 资金费套利 | 查看平台原生费率与周期、历史共同窗口和扣费后简单年化。每组预算 10,000 U，多空各至多 5,000 U。 |
| 实盘操作 | 查看模拟限价委托、持仓和账本。价差账户共享三个仓位，资金费账户独立一组。 |
| 标的研究 | 查看证券映射及平台覆盖。美股动量回放使用单独的 V36 PIT 数据导入工具。 |
| 数据健康 | 查看采集、源时间、限流、持久化及未核验项目。 |

## 策略与数据口径

正股价差以正股为分母。A 股用 6.66 CNY/USDT，中际旭创合约使用港股 3308.HK 和港元换算，美股使用 USD/USDT 报价。价差模拟在允许的休市窗口做合约单腿收敛。正股是参考价。资金费模拟各时段独立评估，按实际模拟成交数量对冲，收益计入已核验的结算与成交成本。

美股动量回放按历史 SecurityID、月末当期成分和下一交易日收盘执行。浏览器导入文件后计算信号和净值。数据格式见 [V36 输入说明](public/t1-input.txt)。

## 运行与验证

在 monitor 目录使用项目的 Node 环境和已安装的依赖。开发服务用 `node scripts/run-framework.mjs dev`，生产构建用 `node scripts/run-framework.mjs build`。独立采集器和 Windows 计划任务向 Cloudflare 上传行情。Worker 绑定和域名配置见 [wrangler.cloudflare.json](wrangler.cloudflare.json)。

运行 `node --import tsx --test tests/*.test.ts` 检查核心策略，`node --test tests/*.test.mjs scripts/funding-history/*.test.mjs scripts/trading-fees.test.mjs` 检查回放、历史序列和费用。生产读取验证使用 `node scripts/check-data-load.mjs`。

[项目文档索引](docs/README.md)


## 更新发布

每次更新在 main 提交明确说明改动的 commit，运行 `pwsh -File scripts/release-cloudflare.ps1`。脚本运行测试，推送并核验 GitHub 提交，构建对应版本并发布到 ashare.date。首页页脚展示短 SHA，/version.json 提供完整 SHA 和提交链接。构建、部署和检查均使用前台一次性进程。
