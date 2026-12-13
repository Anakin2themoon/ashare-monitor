"use client";
import { memo, useEffect, useRef } from "react";
import { mountMomentum } from "./momentum-view.mjs";
import "./momentum-workspace.css";

export default memo(function MomentumWorkspace() {
 const root = useRef<HTMLDivElement>(null);
 useEffect(() => {
  if (root.current) return mountMomentum(root.current);
 }, []);
 return <div ref={root} className="momentum-workspace">
  <div className="momentum-layout">
    <aside className="panel momentum-settings" aria-labelledby="settings">
      <h2 id="settings">回测设置</h2>
      <a href="/factor-lab.html">每周因子看板 · 版本与研究结论</a>
      <form id="config">
        <label>指数股票池<select name="universe"><option value="NDX100">Nasdaq-100 / QQQ</option><option value="SP500">标普 500 / SPY</option></select></label>
        <label>开始日期<input type="date" name="from" defaultValue="2016-01-01" required /></label>
        <label>截止日期<input type="date" name="to" defaultValue="2026-11-27" required /></label>
        <label>持股上限<input type="number" name="count" min="1" max="30" defaultValue="10" required /></label>
        <label>单边交易成本（bp）<input type="number" name="costBps" min="0" max="100" step="0.1" defaultValue="10" required /></label>
        <label className="trend-control"><input type="checkbox" name="trend" />基准低于 200 日均线时转现金</label>
        <label className="trend-control"><input type="checkbox" name="mine" defaultChecked />自动筛选动量因子</label>
        <button className="button primary" id="run" type="submit">运行回测</button>
      </form>
      <label htmlFor="local" className="local">导入本地快照</label>
      <input id="local" type="file" multiple accept=".csv,text/csv" aria-describedby="file-note" />
      <small id="file-note">默认加载固定版本的公开数据。离线导入请选择同一快照的四个原始文件。</small>
      <a id="snapshot" href="https://github.com/James1424/nasdaq100-pit-momentum-grid-vs-qqq/tree/882297b9528f2b72297a0312fb633ceae807ee38/data">查看数据快照</a>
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
          <div className="section-head"><div><h2 id="audit">持仓与成交</h2><p id="coverage"></p></div>
          <label className="small-field">查看组合 <select id="portfolio"><option value="momentum">12−1 动量</option><option value="classic">12 月动量</option><option id="mined-option" value="walkForward" hidden>滚动选因子</option></select></label></div>
          <p id="exposure"></p>
          <p id="selection"></p>
          <div className="table-scroll"><table className="market-table"><thead><tr><th>证券</th><th>期末持仓权重</th></tr></thead><tbody id="holdings"></tbody></table></div>
          <h3>最近 15 条账本记录</h3>
          <div className="table-scroll"><table className="market-table"><thead><tr><th>日期</th><th>证券</th><th>事件</th><th>金额</th><th>费用</th></tr></thead><tbody id="trades"></tbody></table></div>
        </section>
      </div>
    </div>
  </div>
  <details className="section-details">
    <summary>数据和执行口径</summary>
    <p>公开快照用成分变更记录重建月末股票池，按代码关联复权收盘价。12−1 窗口从 12 个月前的月末到上一个月末。12 月窗口用同一起点到当月末。股票须具备端点价格和至少 95% 的窗口日线。Nasdaq-100 快照中身份有歧义的 ANSS、SNDK 排除。标普 500 使用逐日成分区间与 SPY 复权价。</p>
    <p>每只目标持股分配扣费后净值的 1/N，空余权重留现金。执行日缺价不成交、不递补。已持股缺价时全额减记并停止该代码的后续交易，作为保守情景。历史成分、复权和退市结算以公开资料为限。</p>
    <p>基准 ETF 从首次执行日收盘归一为 1。夏普以零无风险利率和每年 252 个交易日计算。累计换手按每次买卖成交额除以成交前净值加总。成本与账本金额以初始净值 1 为单位。现金收益为零。</p>
  </details>
 </div>;
});
