"""Download Coinbase BTC-USD daily bars used by the COIN timing experiment."""
import csv
import json
import subprocess
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

target=Path(__file__).resolve().parents[1]/'outputs/long-horizon/stone-btc-usd.csv'
end=date.fromisoformat(sys.argv[1])
cursor=date(2020,1,1)
bars={}
while cursor<=end:
    stop=min(cursor+timedelta(days=290),end+timedelta(days=1))
    url=f'https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=86400&start={cursor}&end={stop}'
    data=json.loads(subprocess.check_output(['curl','--fail','--silent','--show-error','--retry','2','--max-time','20',url]))
    for stamp,low,high,_,close,_ in data:
        d=datetime.fromtimestamp(stamp,timezone.utc).date()
        if cursor<=d<stop and 0<low<=close<=high: bars[d]=(close,high,low)
    cursor=stop
if len(bars)!=(end-date(2020,1,1)).days+1: raise ValueError('Incomplete Coinbase daily history')
temp=target.with_suffix('.tmp')
with temp.open('w',newline='') as f:
    w=csv.writer(f);w.writerow(['date','p','h','l'])
    for d in sorted(bars):w.writerow([d,*bars[d]])
temp.replace(target)
