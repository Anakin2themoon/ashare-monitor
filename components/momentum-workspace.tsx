"use client";
import { memo, useEffect, useRef, useState } from "react";
import { MomentumReport, type Backtest } from "./momentum-report";
import { mountMomentum } from "./momentum-view.mjs";
import "./momentum-workspace.css";
import "./momentum-report.css";

export default memo(function MomentumWorkspace() {
 const [run, setRun] = useState<Backtest>({pool:"NDX100"});
 const root = useRef<HTMLDivElement>(null);
 useEffect(() => {
  if (root.current) return mountMomentum(root.current, setRun);
 }, []);
 return <div ref={root} className="momentum-workspace">
  <section className="momentum-tape" aria-label="美股基准行情">
   {["QQQ","SPY"].map(symbol=><div className="panel" key={symbol}>
    <div><strong>{symbol}</strong> <span>{symbol==="QQQ"?"Nasdaq-100":"标普 500"}</span></div>
    <div id={"close-"+symbol}>读取收盘价…</div>
    <div id={"live-"+symbol}>核对最新成交…</div>
   </div>)}
  </section>
  <MomentumReport run={run}>
    <label><select aria-label="指数股票池" form="config" name="universe"><option value="NDX100">Nasdaq-100 / QQQ</option><option value="SP500">标普 500 / SPY</option></select></label>
  </MomentumReport>
  <div className="momentum-layout">
    <aside className="panel momentum-settings" aria-labelledby="settings">
      <h2 id="settings">回测设置</h2>
      <a href="/factor-lab.html">因子研究与月报 ↗</a>
      <form id="config">
        <label>开始日期<input type="date" name="from" defaultValue="2016-01-01" required /></label>
        <label>截止日期（美东）<input type="date" name="to" required /></label>
        <button className="button" type="button" id="latest">跟随最新收盘</button>
        <label>持股上限<input type="number" name="count" min="1" max="30" defaultValue="10" required /></label>
        <label>单边交易成本（bp）<input type="number" name="costBps" min="0" max="100" step="0.1" defaultValue="10" required /></label>
        <label className="trend-control"><input type="checkbox" name="trend" />跌破基准 200 日线转现金</label>
        <label className="trend-control"><input type="checkbox" name="mine" defaultChecked />自动筛选动量因子</label>
        <button className="button primary" id="run" type="submit">运行回测</button>
      </form>
      <label htmlFor="local" className="local">导入本地快照</label>
      <input id="local" type="file" multiple accept=".csv,text/csv" aria-describedby="file-note" />
      <small id="file-note">公开快照接续长桥日线。离线导入仅使用所选的四个 CSV。</small>
      <a id="snapshot" href="https://github.com/James1424/nasdaq100-pit-momentum-grid-vs-qqq/tree/c5e025614018a639cdcb7fdd8c64c75242ef1189/data">查看数据快照</a>
    </aside>
    <div className="analysis">
      <p className="status" id="status" role="status">正在载入历史日线…</p>
      <div id="results" hidden>
        <section className="panel" aria-labelledby="curves">
          <div className="section-head"><div><h2 id="curves">扣费净值</h2><p id="period"></p></div><button id="export" type="button" className="button">导出成交 CSV</button></div>
          <div className="momentum-legend"><span>12−1 动量</span><span>12 月动量</span><span id="benchmark-label">QQQ</span></div>
          <svg id="chart" role="img" aria-label="两种动量组合和指数基准的累计净值"></svg>
          <label htmlFor="day">查看指定日期净值</label>
          <input id="day" type="range" min="0" defaultValue="0" />
          <p id="point"></p>
          <div className="table-scroll"><table className="market-table">
            <thead><tr><th>策略</th><th>累计收益</th><th>年化收益</th><th>最大回撤</th><th>夏普</th><th>累计换手</th><th>成本</th></tr></thead>
            <tbody id="performance"></tbody>
          </table></div>
        </section>
        <section className="panel" id="mining-panel" hidden>
          <h2>自动因子挖掘 · 样本外</h2>
          <p id="mining-status"></p>
          <div className="table-scroll"><table className="market-table">
            <thead><tr><th>策略</th><th>年化收益</th><th>最大回撤</th><th>夏普</th></tr></thead>
            <tbody id="mining-performance"></tbody>
          </table></div>
          <details className="section-details"><summary>每月因子选择与训练排名</summary>
            <div className="table-scroll"><table className="market-table"><thead><tr><th>信号日</th><th>执行日</th><th>训练起点</th><th>入选因子</th><th>训练期信息比率排名</th></tr></thead><tbody id="mining-audit"></tbody></table></div>
          </details>
        </section>
        <section className="panel" aria-labelledby="audit">
          <div className="section-head"><div><h2 id="audit">期末持仓</h2><p id="coverage"></p></div>
          <label className="small-field">查看组合 <select id="portfolio"><option value="momentum">12−1 动量</option><option value="classic">12 月动量</option><option id="mined-option" value="walkForward" hidden>滚动选因子</option></select></label></div>
          <p id="exposure"></p>
          <div id="weight-bars"></div>
          <details className="section-details"><summary>信号排名与精确权重</summary><p id="selection"></p>
          <div className="table-scroll"><table className="market-table"><thead><tr><th>证券</th><th>期末持仓权重</th></tr></thead><tbody id="holdings"></tbody></table></div>
          </details><details className="section-details"><summary>最近 15 笔成交与调整</summary>
          <div className="table-scroll"><table className="market-table"><thead><tr><th>日期</th><th>证券</th><th>事件</th><th>金额</th><th>费用</th></tr></thead><tbody id="trades"></tbody></table></div></details>
        </section>
      </div>
    </div>
  </div>
  <details className="section-details">
    <summary>数据和执行口径</summary>
    <p>行情来自长桥，页面可见时每分钟检查一次。盘前、盘中、盘后与夜盘按北京时间显示成交时刻，均不计入日线回测。收盘价与涨跌幅按美东交易日显示。日线在收盘 15 分钟后开始核对，全池完整后更新。</p>
    <p>快照之后用共同交易日的前复权价格衔接收益，沿用快照末日成分及已核实的变更。2026 年 12 月 2 日 AES、TECH 分别按每股 15、73 美元现金结算。标普 500 于 12 月 2 日以 SN 替换 AES，12 月 4 日以 RKT 替换 TECH，12 月 21 日以 LNG、ROIV 替换 ARE、MOS。Nasdaq-100 于 12 月 21 日加入 ANT、GM、HLT、KMB、MDLN，移出 ALNY、CRWV、DXCM、MCHP、ODFL。新成分附有历史复权价，上市不足一年的不参与 12 月排名。未核实的成分变化不回填。每周因子报告有独立的数据截止日。</p>
    <p>公开快照用成分变更记录重建月末股票池，按代码关联复权收盘价。12−1 窗口从 12 个月前的月末到上一个月末。12 月窗口用同一起点到当月末。股票须具备端点价格和至少 95% 的窗口日线。同一公司的多类股份只占一个持仓名额。Nasdaq-100 在 2026 年 7 月以来的成分变更与并购按周报核实的记录修正。标普 500 使用逐日成分区间与 SPY 复权价。</p>
    <p>每只目标持股分配扣费后净值的 1/N，空余权重留现金。执行日缺价不成交、不递补。已持股缺价时先沿用末价，期间不交易。10 个交易日内恢复报价即按新价重估，仍无报价则按末价转为现金。若缺价前一个月内已跌去一半以上，按归零减记。已核实的现金并购按公告对价结算。历史成分、复权和退市结算以公开资料为限。</p>
    <p>月收益按上月末至本月最后可用收盘的扣费净值计算，首月从初始净值 1 起算。月内最大回撤以上月末为起点，逐日更新峰值。因子库月报采用独立的历史股票池和单边 10 bp 成本。</p>
    <p>基准 ETF 从首次执行日收盘归一为 1。夏普以零无风险利率和每年 252 个交易日计算。累计换手按每次买卖成交额除以成交前净值加总。成本与账本金额以初始净值 1 为单位。现金收益为零。</p>
  </details>
 </div>;
});
