"""执行目录更新、按需净值缓存和申购溢价监控。"""
import json
from pathlib import Path
from . import source
from .store import now, error

WATCH = Path(__file__).resolve().parent.parent / "config" / "watch.json"
KINDS = ("股票型基金", "混合型基金", "债券型基金", "货币型基金", "QDII基金")


def refresh_catalog(db):
    """更新名称目录，保留已有的成立日及规模信息。"""
    frame = source.catalog()
    rows = [(source.code(r["基金代码"]), str(r["基金简称"]), str(r["基金类型"]), now())
            for _, r in frame.iterrows()]
    with db:
        db.executemany("""INSERT INTO funds(code,name,type,updated) VALUES(?,?,?,?)
        ON CONFLICT(code) DO UPDATE SET name=excluded.name,type=excluded.type,
        updated=excluded.updated""", rows)
    return len(rows)


def refresh_scale(db):
    """分类型补充成立日与最近份额，保留接口原始份额单位。"""
    results = {}
    for kind in KINDS:
        try:
            frame = source.scale(kind)
            rows = []
            skipped = 0
            for _, r in frame.iterrows():
                try:
                    symbol = source.code(r["基金代码"])
                except ValueError:
                    skipped += 1
                    continue
                def optional_day(v):
                    try:
                        return source.day(v)
                    except ValueError:
                        return None
                rows.append((optional_day(r["成立日期"]), source.number(r["最近总份额"]),
                             "份", optional_day(r["更新日期"]), symbol))
            with db:
                db.executemany("""UPDATE funds SET inception=COALESCE(?,inception),
                size=COALESCE(?,size),size_unit=CASE WHEN ? IS NULL THEN size_unit ELSE '份' END,
                size_date=COALESCE(?,size_date) WHERE code=?""",
                               [(a,b,b,d,e) for a,b,c,d,e in rows])
            if skipped:
                print(kind, "跳过非六位基金代码记录", skipped, flush=True)
            results[kind] = len(rows)
        except Exception as exc:
            error(db, "规模 " + kind, exc)
            results[kind] = "失败：" + str(exc)
    return results


def fetch_nav(db, symbol, refresh=False):
    """仅抓指定基金；分批提交，失败后从已提交日期继续。"""
    symbol = source.code(symbol)
    job = db.execute("SELECT * FROM jobs WHERE code=?", (symbol,)).fetchone()
    if job and job["state"] == "complete" and not refresh:
        return {"cached": True, "rows": db.execute(
            "SELECT COUNT(*) FROM nav WHERE code=?", (symbol,)).fetchone()[0]}
    cursor = db.execute("SELECT MAX(date) FROM nav WHERE code=?", (symbol,)).fetchone()[0]
    # 更新时重取最近七天以容纳净值更正；上游接口本身返回全历史。
    if cursor and refresh:
        from datetime import date, timedelta
        cursor = (date.fromisoformat(cursor) - timedelta(days=7)).isoformat()
    with db:
        db.execute("INSERT OR REPLACE INTO jobs VALUES(?,?,?,?)",
                   (symbol, "running", cursor, now()))
    try:
        frame = source.nav(symbol)
        values = {}
        for _, r in frame.iterrows():
            d, v = source.day(r["净值日期"]), source.number(r["单位净值"])
            if v is None or v <= 0:
                raise ValueError("净值无效：" + d)
            values[d] = v
        rows = [(symbol,d,v) for d,v in sorted(values.items()) if not cursor or d > cursor]
        for offset in range(0, len(rows), 500):
            batch = rows[offset:offset+500]
            with db:
                db.executemany("INSERT OR REPLACE INTO nav VALUES(?,?,?)", batch)
                db.execute("UPDATE jobs SET cursor_date=?,updated=? WHERE code=?",
                           (batch[-1][1], now(), symbol))
        with db:
            db.execute("UPDATE jobs SET state='complete',updated=? WHERE code=?", (now(),symbol))
        return {"cached": False, "written": len(rows), "latest": max(values)}
    except Exception as exc:
        with db:
            db.execute("UPDATE jobs SET state='failed',updated=? WHERE code=?", (now(),symbol))
        error(db, "净值 " + symbol, exc)
        raise


def status_name(raw):
    """保留未知状态，不把缺失状态推断为开放。"""
    if "暂停" in raw:
        return "暂停申购"
    if "限" in raw:
        return "限额申购"
    if raw == "开放申购":
        return raw
    return "未知"


def monitor_purchase(db, codes, frame=None):
    """保存申购状态快照，比较上次状态和限额。"""
    if frame is None:
        frame = source.purchase()
    records = {source.code(r["基金代码"]): r for _,r in frame.iterrows()}
    output = []
    for symbol in map(source.code, codes):
        if symbol not in records:
            error(db, "申购 " + symbol, "接口未返回该代码")
            output.append({"code": symbol, "error": "接口未返回该代码"})
            continue
        r = records[symbol]
        raw = str(r["申购状态"])
        status = status_name(raw)
        limit = source.number(r["日累计限定金额"])
        previous = db.execute("SELECT status,daily_limit FROM purchase WHERE code=? ORDER BY id DESC LIMIT 1",
                              (symbol,)).fetchone()
        changed = bool(previous and (previous["status"], previous["daily_limit"]) != (status,limit))
        with db:
            db.execute("INSERT INTO purchase(code,observed,status,daily_limit,raw_status,changed) VALUES(?,?,?,?,?,?)",
                       (symbol,now(),status,limit,raw,int(changed))
            )
        output.append({"code":symbol,"status":status,"daily_limit":limit,"changed":changed,"raw":raw})
    return output


def monitor_etf(db, codes):
    """保存场内报价，溢价率取折价率的相反数。"""
    frame = source.selected_etfs(codes)
    records = {source.code(r["代码"]): r for _,r in frame.iterrows()}
    output = []
    for symbol in map(source.code, codes):
        if symbol not in records:
            error(db, "ETF " + symbol, "接口未返回该代码")
            output.append({"code":symbol,"error":"接口未返回该代码"})
            continue
        r = records[symbol]
        discount = source.number(r["基金折价率"])
        price, iopv = source.number(r["最新价"]), source.number(r["IOPV实时估值"])
        if discount is None or price is None or iopv is None or iopv <= 0:
            error(db, "ETF " + symbol, "报价或估值缺失")
            output.append({"code":symbol,"error":"报价或估值缺失"})
            continue
        premium = -discount
        prev = db.execute("SELECT premium_pct FROM premium WHERE code=? ORDER BY id DESC LIMIT 1",
                          (symbol,)).fetchone()
        changed = bool(prev and prev[0] != premium)
        quote_date = str(r.get("数据日期", "")) or None
        with db:
            db.execute("""INSERT INTO premium(code,observed,quote_date,price,iopv,premium_pct,changed)
                          VALUES(?,?,?,?,?,?,?)""", (symbol,now(),quote_date,price,iopv,premium,int(changed)))
        output.append({"code":symbol,"price":price,"iopv":iopv,"premium_pct":premium,"changed":changed})
    return output


def watch_config():
    """读取用户维护的监控列表。"""
    return json.loads(WATCH.read_text(encoding="utf-8"))
