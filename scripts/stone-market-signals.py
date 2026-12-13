"""Generate dated observations for the StoneLee workflow using local adjusted OHLC."""
import io
import json
import duckdb
import zipfile
from pathlib import Path
import numpy as np
import pandas as pd

root = Path(__file__).resolve().parents[1]
out = root / "outputs/long-horizon"
sql = """select cast(date as date) date,ticker,adj_close as p,
 high*adj_close/close as h,low*adj_close/close as l
 from 'outputs/sp500-data/prices.parquet' where ticker in
 ('SPY','QQQ','SOXX','XLP','TLT','IWM','EWH','RSP','TSLA','NVDA','COIN')
 and close>0 order by date"""
df = duckdb.sql(sql.replace("outputs/sp500-data/prices.parquet",
    (root / "outputs/sp500-data/prices.parquet").as_posix().replace("'", "''"))).df()
df["date"] = pd.to_datetime(df["date"])
assets = {k:g.set_index("date") for k,g in df.groupby("ticker")}

with zipfile.ZipFile(out/'stone-industries.zip') as archive:
    body=archive.read(archive.namelist()[0]).decode('latin1').replace('\r','')
part=body.split('Average Value Weighted Returns -- Monthly',1)[1].strip().split('\n\n',1)[0]
industry=pd.read_csv(io.StringIO(part),index_col=0)
industry.index=pd.to_datetime(industry.index.astype(str),format='%Y%m').to_period('M')
growth=(1+industry.where(industry>-99)/100).rolling(12).apply(np.prod,raw=True)-1
omega=(growth>0).sum(axis=1)/growth.notna().sum(axis=1)

def hysteresis(price, average, band):
    values = pd.Series(np.nan,index=price.index)
    values[price>average*(1+band)] = 1
    values[price<average*(1-band)] = 0
    return values.ffill()

def wilder(values,n=14):
    seed = values.dropna()
    if len(seed)<n: return values*np.nan
    tail = seed.iloc[n-1:].copy()
    tail.iloc[0] = seed.iloc[:n].mean()
    return tail.ewm(alpha=1/n,adjust=False).mean().reindex(values.index)

def directional(g, threshold, window):
    p,h,l=g.p,g.h,g.l
    up,down=h.diff(),-l.diff()
    tr=pd.concat([h-l,(h-p.shift()).abs(),(l-p.shift()).abs()],axis=1).max(axis=1)
    atr=wilder(tr.iloc[1:])
    plus=wilder(up.where((up>down)&(up>0),0).iloc[1:])/atr
    minus=wilder(down.where((down>up)&(down>0),0).iloc[1:])/atr
    adx=wilder(100*(plus-minus).abs()/(plus+minus)).reindex(p.index)
    state=pd.Series(np.nan,index=p.index)
    state[(adx>threshold)&(adx.shift()<=threshold)&(p>p.rolling(window).mean())]=1
    state[(adx<threshold)&(adx.shift()>=threshold)]=0
    return state.ffill()

def weekly(p):
    # Date each completed week's close at its last observed trading session.
    groups=p.groupby(p.index.to_period('W-FRI'))
    s=groups.tail(1)
    if len(s) and s.index[-1].weekday()<4: s=s.iloc[:-1]
    return s

def make_states(ticker):
    g=assets[ticker]
    p=g.p
    w=weekly(p)
    states={'MA225 ±1%':hysteresis(p,p.rolling(225).mean(),.01),
            'MA45周 ±1%':hysteresis(w,w.rolling(45).mean(),.01),
            'ADX18' if ticker=='SPY' else 'ADX20':directional(g,18 if ticker=='SPY' else 20,225)}
    m=p.groupby(p.index.to_period('M')).tail(1)
    states['10月均线']=hysteresis(m,m.rolling(10).mean(),0)
    # Publication dates are unavailable. Explicit two-month publication-lag scenario.
    available=omega.reindex(m.index.to_period('M')-2).set_axis(m.index)
    states['French49 宽度 ≥60%（滞后两月）']=(available>=.60).astype(float).where(available.notna()).ffill()
    eq=(assets['RSP'].p/assets['SPY'].p).dropna().groupby(lambda d:d.to_period('M')).tail(1)
    for months in [3,6]:
        states[f'RSP/SPY · {months}月']=hysteresis(eq,eq.shift(months),0)
    for a,b in [('SOXX','XLP'),('SPY','TLT'),('IWM','SPY'),('EWH','SPY'),('RSP','SPY')]:
        ratio=weekly((assets[a].p/assets[b].p).dropna())
        for n in (13,26):
            states[f'{a}/{b} · {n}周']=hysteresis(ratio,ratio.shift(n),0)
        states[f'{a}/{b} · 45周线']=hysteresis(ratio,ratio.rolling(45).mean(),0)
    return pd.DataFrame({k:v.reindex(p.index,method='ffill') for k,v in states.items()})

def single(ticker,state,start):
    p=assets[ticker].p
    # State after close t, trade at t+1 close, earn the following close-to-close return.
    position=state.reindex(p.index,method='ffill').shift(1).loc[start:].dropna()
    if position.empty: return {}
    prev=position.shift().fillna(0)
    wealth=((1+prev*p.pct_change().reindex(position.index))*(1-.001*(position-prev).abs())).cumprod()
    return dict(first=str(position.index[0].date()),last=str(position.index[-1].date()),
                cagr=wealth.iloc[-1]**(252/len(wealth))-1,
                dd=(1-wealth/wealth.cummax().clip(lower=1)).max(),changes=int((position-prev).abs().sum()))

records={}
standalone={}
for ticker in ['SPY','QQQ']:
    frame=make_states(ticker)
    for col in list(frame)[:3]:
        standalone[ticker+' '+col]=single(ticker,frame[col],'1990')
    months=frame.groupby(frame.index.to_period('M')).tail(1).copy()
    months.index=months.index.strftime('%Y-%m-%d')
    records[ticker]=json.loads(months.to_json(orient='index'))
p=assets['TSLA'].p
standalone['TSLA MA5/30']=single('TSLA',hysteresis(p.rolling(5).mean(),p.rolling(30).mean(),0),'2015')
p=assets['NVDA'].p
standalone['NVDA MA225 ±1%']=single('NVDA',hysteresis(p,p.rolling(225).mean(),.01),'2010')
btcfile=out/'stone-btc-usd.csv'
if btcfile.exists():
    btc=pd.read_csv(btcfile,parse_dates=['date']).set_index('date').sort_index()
    # UTC daily candle closes after US equities on that date. Make it available next date.
    btc.index+=pd.Timedelta(days=1)
    p=btc.p
    fast=hysteresis(p,p.rolling(30).mean(),0)
    cross=fast.diff()
    state=pd.Series(np.nan,index=p.index)
    state[(cross>0)&(p>p.rolling(120).mean())]=1
    state[cross<0]=0
    for name,rule in [('MA120 ±1%',hysteresis(p,p.rolling(120).mean(),.01)),('MA120+MA30',state.ffill()),('ADX25',directional(btc,25,120))]:
        standalone['COIN ← BTC '+name]=single('COIN',rule,'2021')
target=out/'stone-states.json'
peaks={}
for symbol in ['SPY','RSP']:
    series=assets[symbol].p.tail(252)
    peaks[symbol]=str(series[series==series.max()].index[-1].date())
target.write_text(json.dumps(dict(records=records,standalone=standalone,peaks=peaks),allow_nan=False),encoding='utf8')
