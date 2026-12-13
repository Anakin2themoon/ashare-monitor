"""Prepare local, research-only historical price and membership snapshots."""
import csv
import gzip
import json
from bisect import bisect_left, bisect_right
from pathlib import Path

import duckdb


root = Path(__file__).resolve().parents[1]
output = root / "outputs" / "long-horizon"
source = root / "outputs" / "sp500-data"
native = root / "outputs" / "momentum-data"
db = duckdb.connect()
db.read_parquet(str(source / "prices.parquet")).create_view("prices")
db.read_parquet(str(source / "membership_intervals.parquet")).create_view("intervals")


def write_snapshot(name, calendar, membership, columns, benchmark, issuers):
    target = output / (name + ".json.gz")
    with gzip.open(target.with_suffix(".tmp"), "wt", encoding="utf-8") as handle:
        json.dump(dict(dates=calendar, membership=membership, prices=columns,
                       benchmark=benchmark, issuers=issuers), handle,
                  separators=(",", ":"), allow_nan=False)
    target.with_suffix(".tmp").replace(target)
    print(name, calendar[0], calendar[-1], len(columns), target.stat().st_size)


def read_prices(calendar, membership):
    tickers = sorted(set().union(*map(set, membership)))
    db.execute("CREATE OR REPLACE TEMP TABLE wanted AS SELECT unnest(?) AS ticker", [tickers])
    dates = {date: i for i, date in enumerate(calendar)}
    columns = {}
    cursor = db.execute("""
        SELECT p.ticker, CAST(CAST(p.date AS DATE) AS VARCHAR), p.adj_close
        FROM prices p JOIN wanted w ON p.ticker = w.ticker
        WHERE p.date >= ? AND p.date <= ? AND p.adj_close > 0 AND isfinite(p.adj_close)
    """, [calendar[0], calendar[-1]])
    while batch := cursor.fetchmany(50000):
        for ticker, date, price in batch:
            if date in dates:
                if ticker not in columns:
                    columns[ticker] = [None] * len(calendar)
                index = dates[date]
                if columns[ticker][index] is not None:
                    raise ValueError(f"Duplicate price for {ticker} on {date}")
                columns[ticker][index] = price
    return columns


def read_calendar(ticker, start):
    return db.execute("""
        SELECT CAST(CAST(date AS DATE) AS VARCHAR), adj_close FROM prices
        WHERE ticker = ? AND date >= ? AND adj_close > 0 ORDER BY date
    """, [ticker, start]).fetchall()


spy = dict(read_calendar("SPY", "1995-01-01"))
early = [date for date, _ in read_calendar("IBM", "1989-01-01") if date < min(spy)]
dates = early + list(spy)
sp_members = {date: [] for date in dates}
for ticker, entry, exit_ in db.sql("SELECT ticker, start, i.end FROM intervals i").fetchall():
    start = entry.date().isoformat()
    end = exit_.date().isoformat() if exit_ else "9999-12-31"
    for date in dates[bisect_left(dates, start):bisect_left(dates, end)]:
        sp_members[date].append(ticker)
membership = [sorted(set(sp_members[date])) for date in dates]
if any(not 450 <= len(row) <= 550 for row in membership):
    raise ValueError("Invalid historical S&P 500 membership")
issuers = {"GOOG":"Alphabet", "GOOGL":"Alphabet", "FOX":"Fox", "FOXA":"Fox",
           "FOX-201903":"21CF", "FOXA-201903":"21CF", "NWS":"News Corp", "NWSA":"News Corp",
           "BRK-A":"Berkshire", "BRK-B":"Berkshire"}
write_snapshot("sp500", dates, membership, read_prices(dates,membership),
               [spy.get(date) for date in dates], issuers)

with (output / "ndx-members.csv").open(encoding="utf-8-sig",newline="") as handle:
    rows = [(row["date"],row["tickers"].split(",")) for row in csv.DictReader(handle)]
changes = [date for date, _ in rows]
qqq = dict(read_calendar("QQQ", changes[0]))
dates = list(qqq)
membership = [sorted(set(rows[bisect_right(changes,date)-1][1])) for date in dates]
columns = read_prices(dates,membership)
date_index = {date: i for i,date in enumerate(dates)}
# Use an independent price series only for names absent from the long panel.
with (native / "nasdaq100_prices.csv").open(encoding="utf-8-sig",newline="") as handle:
    price_rows = csv.DictReader(handle)
    extra = {ticker:[None]*len(dates) for ticker in set(price_rows.fieldnames[1:])-columns.keys()}
    for row in price_rows:
        if row["date"] in date_index:
            for ticker,column in extra.items():
                if row[ticker]:
                    column[date_index[row["date"]]] = float(row[ticker])
columns.update(extra)
write_snapshot("ndx100", dates, membership, columns, list(qqq.values()), issuers)

