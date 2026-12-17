"""Run a single Shanghai week in isolation. Only validated reports enter public/."""
import csv
from datetime import datetime, timedelta, timezone, date
from hashlib import sha1, sha256
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "outputs"
LAB = Path("public/factor-lab")
LONG = Path("outputs/long-horizon")
SP = "Johnbrick123/sp500-data"
NDX = "James1424/nasdaq100-pit-momentum-grid-vs-qqq"
EARLY = "thuningxu/sp500nq100/1cc1de2770874293597a418b41b079e5337b260c/nasdaq100_components_history.csv"
FRENCH = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/"
TODAY = datetime.now(timezone(timedelta(hours=8))).date()
WEEK = (TODAY - timedelta(days=TODAY.weekday())).isoformat()


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


def digest(path):
    with path.open("rb") as stream:
        h = sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
        return h.hexdigest()


def fetch(url, dest, expected=None, raw=False):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if expected and dest.is_file() and digest(dest) == expected:
        return
    print("GET", url, flush=True)
    temp = dest.with_suffix(".part")
    headers = ["-H", "Accept: application/vnd.github.raw+json"] if raw else []
    subprocess.run(["curl", "-fsSL", *headers, "--retry", "2", "--connect-timeout", "12", "--max-time", "300",
                    "--proto", "=https", "-o", temp, url], check=True)
    if expected and digest(temp) != expected:
        raise ValueError(f"SHA256 mismatch for {dest.name}")
    temp.replace(dest)


def refresh(stage):
    import duckdb
    out, data = stage / "outputs", stage / LONG
    data.mkdir(parents=True)
    fetch(f"https://api.github.com/repos/{SP}/releases/latest", out / "release.json")
    release = read(out / "release.json")
    assets = {item["name"]: item for item in release["assets"]}
    for name in ["membership_intervals.parquet", "prices.parquet"]:
        item = assets[name]
        checksum = item["digest"].removeprefix("sha256:")
        target = out / "sp500-data" / name
        target.parent.mkdir(exist_ok=True)
        cache = ROOT / target.relative_to(stage)
        if cache.is_file() and digest(cache) == checksum:
            shutil.copyfile(cache, target)
        else:
            fetch(item["browser_download_url"], target, checksum)
    fetch(f"https://api.github.com/repos/{NDX}/commits/HEAD", out / "head.json")
    revision = read(out / "head.json")["sha"]
    fetch(f"https://api.github.com/repos/{NDX}/git/trees/{revision}?recursive=1", out / "tree.json")
    blobs = {r["path"]: r["sha"] for r in read(out / "tree.json")["tree"]}
    for name in ["nasdaq100_prices", "qqq_prices", "nasdaq100_current_tickers", "nasdaq100_component_changes"]:
        blob = blobs[f"data/{name}.csv"]
        target = out / "momentum-data" / (name + ".csv")
        fetch(f"https://api.github.com/repos/{NDX}/git/blobs/{blob}", target, raw=True)
        if sha1(f"blob {target.stat().st_size}\0".encode() + target.read_bytes()).hexdigest() != blob:
            raise ValueError(f"Git blob mismatch: {name}")
    early = data / "ndx-members.csv"
    if (ROOT / LONG / early.name).is_file():
        shutil.copyfile(ROOT / LONG / early.name, early)
    fetch("https://raw.githubusercontent.com/" + EARLY, early,
          "c7de3905bfdd228eefbd3c7df1539a1178bee9006a04688fb319314a646e18e8")
    with (out / "momentum-data/qqq_prices.csv").open(encoding="utf-8-sig") as stream:
        end = date.fromisoformat(list(csv.reader(stream))[-1][0])
    db = duckdb.connect()
    db.read_parquet(str(out / "sp500-data/prices.parquet")).create_view("prices")
    dates = dict(db.sql("select ticker,max(cast(date as date)) from prices where ticker in ('SPY','QQQ') group by ticker").fetchall())
    last = dates["SPY"]
    if last != dates["QQQ"] or last > end or max(last, end) >= TODAY or (TODAY-last).days > 62:
        raise ValueError(f"Unconfirmed closing dates {dates}, NDX {end}")
    db.close()
    for name, dest in [("10_Portfolios_Prior_12_2", "french-momentum.zip"),
                       ("49_Industry_Portfolios", "stone-industries.zip")]:
        fetch(FRENCH + name + "_CSV.zip", data / dest)
        with zipfile.ZipFile(data / dest) as z:
            body = z.read(z.namelist()[0])
            if name.startswith("10_"):
                (data / (name + ".csv")).write_bytes(body)
    btc = data / "stone-btc-usd.csv"
    cached = ROOT / LONG / btc.name
    if cached.exists() and cached.read_text().splitlines()[-1].split(",")[0] == str(last):
        shutil.copyfile(cached, btc)
    else:
        run(stage, sys.executable, "scripts/stone-btc-bars.py", str(last))
    manifest = dict(week=WEEK, date=str(TODAY), cutoff=str(last), ndxThrough=str(end),
                    release=release["tag_name"], revision=revision, early=EARLY,
                    hashes={p.name: digest(p) for folder in [data, out/"sp500-data", out/"momentum-data"]
                            for p in sorted(folder.iterdir()) if p.is_file()})
    (out / "sources.json").write_text(json.dumps(manifest, indent=2), encoding="utf8")


def run(stage, *args):
    print(*args, flush=True)
    subprocess.run(args, cwd=stage, check=True)


def install(stage, version):
    # Keep the index last. Restore all prior live files on a failed replacement.
    paths = [p.relative_to(stage) for folder in [stage/"outputs/sp500-data", stage/"outputs/momentum-data", stage/LONG, stage/LAB]
             for p in folder.rglob("*") if p.is_file() and p.name != "index.json"]
    paths.append(LAB / "index.json")
    if (ROOT / LAB / version).exists():
        raise FileExistsError(version)
    rollback = stage / "rollback"
    changed = []
    try:
        for rel in paths:
            live, backup = ROOT / rel, rollback / rel
            live.parent.mkdir(parents=True, exist_ok=True)
            if live.exists():
                backup.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(live, backup)
            (stage / rel).replace(live)
            changed.append(rel)
    except BaseException:
        for rel in reversed(changed):
            backup = rollback / rel
            if backup.exists():
                backup.replace(ROOT / rel)
            else:
                (ROOT / rel).unlink()
        raise


def weekly(stage):
    index = ROOT / LAB / "index.json"
    entries = read(index)
    if any(item["date"] >= WEEK for item in entries):
        print("Already published this week", entries[0])
        return
    for rel in ["scripts", "public", "lib", "docs/factor-experiments"]:
        dest = stage / rel
        dest.mkdir(parents=True, exist_ok=True)
        for p in (ROOT / rel).iterdir():
            if p.suffix in (".mjs", ".py", ".json") and p.is_file():
                shutil.copyfile(p, dest / p.name)
    (stage / LAB / "monthly").mkdir(parents=True)
    (stage / "outputs").mkdir()
    shutil.copyfile(index, stage / LAB / "index.json")
    run(stage, "node", "scripts/weekly-review.mjs", "register", str(ROOT), WEEK, str(TODAY))
    refresh(stage)
    for script in ["prepare-long-horizon", "stone-market-signals"]:
        run(stage, sys.executable, "scripts/" + script + ".py")
    for script in ["run-long-horizon", "publish-monthly-targets", "run-spy-attribution", "run-stone-review"]:
        run(stage, "node", "scripts/" + script + ".mjs")
    run(stage, "node", "scripts/weekly-review.mjs", "evaluate", str(ROOT), WEEK, str(TODAY))
    run(stage, "node", "scripts/publish-factor-run.mjs", "outputs/experiment.json")
    new = read(stage / LAB / "index.json")
    version = new[0]["version"]
    snap = read(stage / LAB / version / "snapshot.json")
    if (new[1:] != entries or read(index) != entries or snap["week"] != WEEK
            or snap["version"] != version or snap["date"] != str(TODAY)):
        raise ValueError("Inconsistent version")
    review = read(stage / LAB / version / "strategies.json")
    for pool in ["sp500", "ndx100"]:
        group = review["pools"][pool][snap["candidate"]]
        if set(group) != {"momentum", "classic", "walkForward"}:
            raise ValueError("Missing weekly strategy comparison " + pool)
    run(ROOT, "node", "--test", *sorted(str(p) for p in (ROOT/"tests").glob("*.test.mjs")))
    install(stage, version)
    print(version, snap["status"])


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    lock = OUT / "weekly.lock"
    lock.touch(exist_ok=False)
    try:
        with TemporaryDirectory(dir=OUT, prefix="weekly-") as folder:
            weekly(Path(folder))
    finally:
        lock.unlink()
