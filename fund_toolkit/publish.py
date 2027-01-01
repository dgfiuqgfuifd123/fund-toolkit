"""生成仅含公开市场数据的静态快照，供 GitHub Pages 使用。"""
import argparse
import json
import tempfile
from pathlib import Path
from .store import connect
from . import service, source, market


def restore(db, snapshot):
    """恢复上次公开快照中的净值和监控历史。"""
    if not snapshot:
        return
    with db:
        for symbol, points in snapshot.get("nav", {}).items():
            symbol = source.code(symbol)
            db.executemany("INSERT OR REPLACE INTO nav VALUES(?,?,?)",
                           [(symbol,d,v) for d,v,*_ in points])
        for table, fields in (
            ("purchase", "code,observed,status,daily_limit,raw_status,changed"),
            ("premium", "code,observed,quote_date,price,iopv,premium_pct,changed"),
        ):
            rows = snapshot.get(table, [])
            keys = fields.split(",")
            marks = ",".join("?" for _ in keys)
            db.executemany(f"INSERT INTO {table}({fields}) VALUES({marks})",
                           [tuple(row.get(k) for k in keys) for row in rows])


def build(previous, output):
    """抓取公开数据，全部成功后才写出供发布的快照。"""
    config = service.watch_config()
    public_codes = sorted(set(market.CODES) | {source.code(c) for c in config.get("public_nav_codes", [])})
    with tempfile.TemporaryDirectory() as temp:
        db = connect(Path(temp)/"market.sqlite")
        try:
            restore(db, previous)
            service.refresh_catalog(db)
            scales = service.refresh_scale(db)
            if any(isinstance(v,str) for v in scales.values()):
                raise RuntimeError("规模抓取失败：" + str(scales))
            for symbol in public_codes:
                market.history(db,symbol)
            purchase = service.monitor_purchase(db,config["purchase_codes"])
            premium = service.monitor_etf(db,config["etf_codes"])
            if any("error" in r for r in purchase + premium):
                raise RuntimeError("监控抓取不完整：" + str(purchase + premium))
            funds = [dict(r) for r in db.execute(
                "SELECT code,name,type,inception,size,size_unit,size_date FROM funds ORDER BY code")]
            result = {"funds":funds, **market.series(db, public_codes)}
            for table, fields in (
                ("purchase","code,observed,status,daily_limit,raw_status,changed"),
                ("premium","code,observed,quote_date,price,iopv,premium_pct,changed"),
            ):
                result[table] = [dict(r) for r in db.execute(
                    f"SELECT {fields} FROM {table} ORDER BY id")]
            from .store import now
            result["generated"] = now()
            dest = Path(output)
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding="utf-8")
        finally:
            db.close()


def main():
    """解析快照输入输出路径。"""
    p = argparse.ArgumentParser()
    p.add_argument("--previous")
    p.add_argument("--output",default="site/data/snapshot.json")
    args = p.parse_args()
    previous = json.loads(Path(args.previous).read_text(encoding="utf-8")) if args.previous else {}
    build(previous,args.output)


if __name__ == "__main__":
    main()
