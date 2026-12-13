"""Pack the fixed snapshot-2026-12 GitHub release into browser research data."""
import gzip
import json
from pathlib import Path

import duckdb


root = Path(__file__).resolve().parents[1]
source = root / "outputs" / "sp500-data"
target = root / "public" / "sp500-research.json.gz"
db = duckdb.connect()
db.read_parquet(str(source / "prices.parquet")).create_view("prices")
db.read_parquet(str(source / "membership_intervals.parquet")).create_view("intervals")
calendar = db.sql("""
    SELECT date, adj_close FROM prices
    WHERE ticker = 'SPY' AND date >= '2015-01-01'
      AND adj_close > 0 ORDER BY date
""").fetchall()
if not calendar or len(dict(calendar)) != len(calendar):
    raise ValueError("Missing or duplicate SPY trading days")
positions = {date: index for index, (date, _) in enumerate(calendar)}
dates = [date.date().isoformat() for date, _ in calendar]
membership = [[] for _ in calendar]
for date, ticker in db.sql("""
    SELECT DISTINCT p.date, i.ticker FROM prices p
    JOIN intervals i ON p.date >= i.start AND (i.end IS NULL OR p.date < i.end)
    WHERE p.ticker = 'SPY' AND p.date >= '2015-01-01'
    ORDER BY p.date, i.ticker
""").fetchall():
    if date in positions:
        membership[positions[date]].append(ticker)
if any(not 450 <= len(row) <= 550 for row in membership):
    raise ValueError("Missing or invalid daily membership")

columns = {}
for date, ticker, close in db.sql("""
    SELECT date, ticker, adj_close FROM prices
    WHERE date >= '2015-01-01' AND adj_close > 0 AND isfinite(adj_close)
      AND ticker IN (SELECT DISTINCT ticker FROM intervals i WHERE i.end IS NULL OR i.end >= '2015-01-01')
""").fetchall():
    if date not in positions:
        continue
    if ticker not in columns:
        columns[ticker] = [None] * len(calendar)
    index = positions[date]
    if columns[ticker][index] is not None:
        raise ValueError(f"Duplicate price for {ticker} on {date}")
    columns[ticker][index] = round(close, 8)

temporary = target.with_suffix(".tmp")
with gzip.open(temporary, "wt", encoding="utf-8") as handle:
    json.dump({"dates": dates, "prices": columns, "membership": membership,
               "benchmark": [close for _, close in calendar]}, handle,
              separators=(",", ":"), allow_nan=False)
temporary.replace(target)
print(f"{dates[0]} through {dates[-1]} · {len(columns)} tickers · {target.stat().st_size:,} bytes")

