"""为静态回测生成净值、分红拆分日增长率和场内 ETF 收盘价。"""
import argparse
import json
import re
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path
from urllib.request import urlopen
from . import service, source, store

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
PRESETS = json.loads((SITE / "presets.json").read_text(encoding="utf8"))
PRESETS.pop("_说明")
CODES = sorted({c for basket in PRESETS.values() for c in basket})


def trend(text, code):
    """只解码指定变量的 JSON 值，保留原始单位净值和除息折算日的涨幅。"""
    def field(name):
        match = re.search(r"\bvar\s+" + name + r"\s*=\s*", text)
        if not match:
            raise ValueError(f"{code} 缺少 {name}")
        return json.JSONDecoder().raw_decode(text, match.end())[0]
    if field("fS_code") != code:
        raise ValueError("响应代码不一致")
    rows = []
    for r in field("Data_netWorthTrend"):
        date = datetime.fromtimestamp(r["x"]/1000, timezone(timedelta(hours=8))).date().isoformat()
        unit = source.number(r["y"])
        if unit is None or unit <= 0 or (rows and rows[-1][0] >= date):
            raise ValueError(f"{code} 净值或日期异常 {date}")
        row = [date, unit]
        if r.get("unitMoney"):
            growth = source.number(r["equityReturn"])
            if growth is None or growth <= -100:
                raise ValueError(f"{code} 事件日涨幅缺失 {date}")
            row.append(growth)
        rows.append(row)
    if len(rows) < 2:
        raise ValueError(f"{code} 缺少可用的历史单位净值")
    return rows


def cache(db, code, rows, prices):
    """将同一次成功校验的净值、事件和价格一起入库。"""
    with db:
        db.executemany("INSERT OR REPLACE INTO nav VALUES(?,?,?)",
                       [(code, r[0], r[1]) for r in rows])
        db.execute("INSERT OR IGNORE INTO prepared VALUES(?)", (code,))
        db.execute("DELETE FROM events WHERE code=?", (code,))
        db.executemany("INSERT INTO events VALUES(?,?,?)",
                       [(code, r[0], r[2]) for r in rows if len(r) == 3])
        db.executemany("INSERT OR REPLACE INTO prices VALUES(?,?,?)",
                       [(code, d, p) for d, p in prices])
        db.execute("INSERT OR REPLACE INTO jobs VALUES(?,?,?,?)",
                   (code, "complete", rows[-1][0], store.now()))


def history(db, code):
    """用 AkShare 更新净值，并从同源历史明细识别分红、折算标识。"""
    info = db.execute("SELECT name,inception FROM funds WHERE code=?", (code,)).fetchone()
    if not info:
        raise ValueError(f"{code} 不在目录内")
    if not info["inception"]:
        try:
            profile = source.ak_module().fund_overview_em(symbol=code)
            raw = profile.iloc[0]["成立日期/规模"].split("/")[0].strip()
            inception = datetime.strptime(raw, "%Y年%m月%d日").date().isoformat()
            with db:
                db.execute("UPDATE funds SET inception=? WHERE code=?", (inception, code))
        except Exception as exc:
            store.error(db, "查成立日 " + code, exc)
            print(code, "成立日未知，仅展示可验证的净值区间", exc)
    service.fetch_nav(db, code, refresh=True)
    with urlopen(f"https://fund.eastmoney.com/pingzhongdata/{code}.js", timeout=35) as response:
        rows = trend(response.read().decode("utf-8-sig"), code)
    last = db.execute("SELECT date,unit FROM nav WHERE code=? ORDER BY date DESC LIMIT 1",
                      (code,)).fetchone()
    if tuple(rows[-1][:2]) != tuple(last):
        raise ValueError(f"{code} 两次净值读取不一致，请稍后重试")
    prices = []
    if "ETF" in info[0].upper() and "联接" not in info[0]:
        frame = source.ak_module().fund_etf_hist_em(symbol=code, period="daily",
                start_date=rows[0][0].replace("-", ""), end_date=rows[-1][0].replace("-", ""), adjust="")
        for _, r in source.require(frame, ["日期", "收盘"]).iterrows():
            price = source.number(r["收盘"])
            if not price or price <= 0:
                raise ValueError(f"{code} 收盘价异常")
            prices.append([source.day(r["日期"]), price])
    cache(db, code, rows, prices)


def series(db, codes):
    """导出白名单代码的公开行情，第三列仅在分红或折算日出现。"""
    nav, prices = {}, {}
    for code in codes:
        rows = db.execute("""SELECT date,unit,growth FROM nav LEFT JOIN events USING(code,date)
                         WHERE code=? ORDER BY date""", (code,))
        nav[code] = [[d,v] if g is None else [d,v,g] for d,v,g in rows]
        prices[code] = [list(r) for r in db.execute(
            "SELECT date,close FROM prices WHERE code=? ORDER BY date", (code,))]
    return {"nav":nav, "prices":prices}


def write_local(db, codes):
    """生成可直接双击的本地文件及可在手机浏览器导入的行情 JSON。"""
    dest = ROOT / "data"
    funds = [dict(r) for r in db.execute("SELECT code,name,type,inception FROM funds ORDER BY code")]
    data = dict(funds=funds, generated=store.now(), **series(db,codes))
    encoded = json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
    (dest/"market.json").write_text(encoded, encoding="utf8")
    html = (SITE/"compare.html").read_text(encoding="utf8")
    html = re.sub(r"<nav>.*?</nav>", "", html)
    html = re.sub(r'<script src="app\.js(?:\?[^"]*)?"></script>',
                  lambda _: '<script>' + (SITE/"app.js").read_text(encoding="utf8") + '</script>', html)
    html = re.sub(r'<link rel="stylesheet" href="compare\.css(?:\?[^"]*)?">',
                  lambda _: '<style>' + (SITE/"compare.css").read_text(encoding="utf8") + '</style>', html)
    inline = '<script type="application/json" id="embedded">'+encoded.replace("<",r"\u003c")+'</script>'
    html = re.sub(r'<script src="engine\.js(?:\?[^"]*)?"></script>', lambda _:
        inline+'<script>'+(SITE/"engine.js").read_text(encoding="utf8")+'</script>', html)
    html = re.sub(r'<script src="compare\.js(?:\?[^"]*)?"></script>', lambda _:
        '<script>const localPresets='+json.dumps(PRESETS,ensure_ascii=False)+';\n'+
        (SITE/"compare.js").read_text(encoding="utf8")+'</script>', html)
    (dest/"基金回测.html").write_text(html, encoding="utf8")
    print(dest/"基金回测.html")


def main():
    """默认准备三个预置篮子，额外代码由用户明确选择。"""
    parser = argparse.ArgumentParser()
    parser.add_argument("codes", nargs="*")
    parser.add_argument("--offline", action="store_true", help="仅用已准备好的本地缓存")
    args = parser.parse_args()
    db = store.connect()
    try:
        chosen = set(map(source.code, args.codes)) | set(CODES)
        chosen.update(r[0] for r in db.execute("SELECT code FROM prepared"))
        if not args.offline:
            cached = {r[0] for r in db.execute("SELECT code FROM prepared")}
            if not args.codes or any(not db.execute("SELECT 1 FROM funds WHERE code=?", (c,)).fetchone()
                                     for c in chosen):
                service.refresh_catalog(db)
            update = chosen if not args.codes else (chosen - cached) | set(map(source.code, args.codes))
            for code in sorted(update):
                print("读取", code, flush=True)
                history(db, code)
        cached = {r[0] for r in db.execute("SELECT code FROM prepared")}
        if chosen - cached:
            raise ValueError("未准备行情 " + str(sorted(chosen - cached)))
        write_local(db, sorted(chosen))
    except Exception as exc:
        store.error(db,"准备回测",exc)
        sys.exit(str(exc))
    finally:
        db.close()


if __name__ == "__main__":
    main()
