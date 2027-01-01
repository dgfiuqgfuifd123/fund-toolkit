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


def purchase_info(frame):
    """只保留最近一批全市场申购信息，历史变动按配置单独记录。"""
    result = {}
    for _, row in frame.iterrows():
        code = source.code(row["基金代码"])
        raw = str(row["申购状态"]).strip()
        result[code] = [raw if raw not in ("nan", "None", "<NA>") else "未知",
                        source.number(row["日累计限定金额"])]
    if not result:
        raise ValueError("申购状态表为空")
    return result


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
            frame = source.purchase()
            purchase = service.monitor_purchase(db, config["purchase_codes"], frame)
            if any("error" in r for r in purchase):
                raise RuntimeError("申购抓取不完整：" + str(purchase))
            funds = [dict(r) for r in db.execute(
                "SELECT code,name,type,inception,size,size_unit,size_date FROM funds ORDER BY code")]
            result = {"funds":funds, **market.series(db, public_codes)}
            result["subscriptions"] = purchase_info(frame)
            result["purchase"] = [dict(r) for r in db.execute("SELECT * FROM purchase ORDER BY id")]
            from .store import now
            result["generated"] = result["subscription_time"] = now()
            dest = Path(output)
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_text(json.dumps(result,ensure_ascii=False,allow_nan=False),encoding="utf-8")
        finally:
            db.close()


def main():
    """解析快照输入输出路径。"""
    p = argparse.ArgumentParser()
    p.add_argument("--previous")
    p.add_argument("--upgrade", action="store_true")
    p.add_argument("--output",default="site/data/snapshot.json")
    args = p.parse_args()
    previous = json.loads(Path(args.previous).read_text(encoding="utf-8")) if args.previous else {}
    if args.upgrade and previous:
        from .store import now
        previous.pop("premium", None)
        if not previous.get("subscriptions") or len(previous["subscriptions"]) == 30000:
            previous["subscriptions"] = purchase_info(source.purchase())
            previous["subscription_time"] = now()
        print("申购状态覆盖", len(previous["subscriptions"]), "只基金")
        print("目录", len(previous["funds"]), "申购缺失", sum(f["code"] not in previous["subscriptions"] for f in previous["funds"]))
        print("申购核对", previous["subscriptions"].get("006373"))
        dest = Path(args.output)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(previous, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    else:
        build(previous,args.output)


if __name__ == "__main__":
    main()
