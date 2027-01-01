"""在本机验证真实基金目录、净值、ETF 溢价和申购状态，并保存结果。"""
import argparse
import json
import math
import re
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

CN = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parent.parent
# 支持从任意目录直接运行脚本。
sys.path.insert(0, str(ROOT))
from fund_toolkit.response import preview, purchase_rows, fetch_purchase_response


def get(url, params=None):
    """访问公开接口，超时或 HTTP 错误直接向调用方报告。"""
    if params:
        url += "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0", "Referer": "https://fund.eastmoney.com/"})
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.read().decode("utf-8-sig")


def numeric(value):
    """拒绝缺失值及非有限数字。"""
    result = float(value)
    if not math.isfinite(result):
        raise ValueError("非有限数字")
    return result


def assigned(text, variable):
    """解析指定的 JSON 数组，不执行网页脚本。"""
    match = re.search(r"\b" + re.escape(variable) + r"\s*=\s*", text)
    if not match:
        raise ValueError("接口字段不存在：" + variable)
    return json.JSONDecoder().raw_decode(text[match.end():])[0]


def direct_catalog():
    """读取东方财富基金代码目录。"""
    rows = assigned(get("https://fund.eastmoney.com/js/fundcode_search.js"), "r")
    if not isinstance(rows, list) or not rows or any(len(r) < 4 for r in rows):
        raise ValueError("基金目录格式变化")
    return [{"code":str(r[0]).zfill(6),"name":str(r[2]),"type":str(r[3])} for r in rows]


def direct_nav(code):
    """从基金历史脚本中读取最后一个已披露单位净值。"""
    data = assigned(get(f"https://fund.eastmoney.com/pingzhongdata/{code}.js"),
                    "Data_netWorthTrend")
    if not data:
        raise ValueError("没有历史单位净值")
    last = max(data, key=lambda r: numeric(r["x"]))
    return {"code":code,"date":datetime.fromtimestamp(numeric(last["x"])/1000,CN).date().isoformat(),
            "unit_nav":numeric(last["y"])}


def direct_etf():
    """读取指定 ETF 行情，按折价率取反得到溢价率。"""
    result = json.loads(get("https://push2.eastmoney.com/api/qt/ulist.np/get", {
        "secids":"1.513290","fields":"f12,f14,f2,f402,f441,f297",
        "fltt":"2","invt":"2"}))
    if result.get("rc") != 0 or not result.get("data"):
        raise ValueError("ETF 接口返回异常")
    diff = result["data"].get("diff", [])
    rows = diff.values() if isinstance(diff,dict) else diff
    for row in rows:
        if str(row.get("f12")) == "513290":
            return {"code":"513290","name":row.get("f14"),"price":numeric(row["f2"]),
                    "iopv":numeric(row["f441"]),"premium_pct":-numeric(row["f402"]),
                    "quote_date_raw":row.get("f297")}
    raise ValueError("未返回 513290")


def direct_purchase(catalog):
    """读取申购状态，优先选择目录中明确标注 QDII 的基金。"""
    raw = fetch_purchase_response()
    preview(raw)
    rows = purchase_rows(raw)
    qdii = {r["code"]:r for r in catalog if "QDII" in r["type"].upper()}
    for row in sorted(rows, key=lambda r: "限" not in r["申购状态"]):
        symbol, status = row["基金代码"], row["申购状态"]
        if symbol in qdii and status in ("开放申购","限大额申购","暂停申购","限额申购"):
            try:
                limit = numeric(row["日累计限定金额"])
            except (ValueError, TypeError):
                if "限" in status:
                    continue
                limit = None
            return {"code":symbol,"name":qdii[symbol]["name"],
                    "status":status,"daily_limit":limit}
    raise ValueError("未找到字段可识别的 QDII 申购记录，需核对接口结构")


def ak_catalog():
    """使用 AkShare 读取目录。"""
    import akshare as ak
    df = ak.fund_name_em()
    return [{"code":str(r["基金代码"]).zfill(6),"name":str(r["基金简称"]),
             "type":str(r["基金类型"])} for _,r in df.iterrows()]


def ak_nav(code):
    """使用 AkShare 读取已披露单位净值。"""
    import akshare as ak
    df = ak.fund_open_fund_info_em(symbol=code,indicator="单位净值走势")
    row = df.sort_values("净值日期").iloc[-1]
    return {"code":code,"date":str(row["净值日期"])[:10],"unit_nav":numeric(row["单位净值"])}


def ak_etf():
    """使用 AkShare 读取指定 ETF 的折价率和估值。"""
    import akshare as ak
    df = ak.fund_etf_spot_em()
    row = df[df["代码"].astype(str).str.zfill(6) == "513290"].iloc[0]
    return {"code":"513290","name":str(row["名称"]),"price":numeric(row["最新价"]),
            "iopv":numeric(row["IOPV实时估值"]),"premium_pct":-numeric(row["基金折价率"]),
            "quote_date":str(row.get("数据日期",""))}


def ak_purchase(catalog):
    """使用 AkShare 匹配 QDII 基金的申购状态。"""
    import akshare as ak
    qdii = {r["code"] for r in catalog if "QDII" in r["type"].upper()}
    try:
        df = ak.fund_purchase_em()
    except Exception as exc:
        print("AkShare 申购接口失败：" + str(exc), flush=True)
        try:
            raw = get("https://fund.eastmoney.com/Data/Fund_JJJZ_Data.aspx",
                      {"t":"8","page":"1,50000","js":"reData","sort":"fcode,asc"})
            preview(raw)
        except Exception as probe_error:
            print("申购接口诊断请求失败：" + str(probe_error), flush=True)
        raise
    ordered = sorted((row for _, row in df.iterrows()), key=lambda r: "限" not in str(r["申购状态"]))
    for row in ordered:
        symbol = str(row["基金代码"]).zfill(6)
        if symbol in qdii and str(row["申购状态"]) in ("开放申购","限大额申购","暂停申购","限额申购"):
            try:
                limit = numeric(row["日累计限定金额"])
            except (TypeError,ValueError):
                if "限" in str(row["申购状态"]):
                    continue
                limit = None
            return {"code":symbol,"name":str(row["基金简称"]),
                    "status":str(row["申购状态"]),"daily_limit":limit}
    raise ValueError("未找到可识别的 QDII 申购记录")


def main():
    """逐项执行验收，即使单项失败也保存其余结果。"""
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", choices=["ak","direct"], default="ak")
    args = parser.parse_args()
    funcs = (ak_catalog,ak_nav,ak_etf,ak_purchase) if args.source == "ak" else (
        direct_catalog,direct_nav,direct_etf,direct_purchase)
    result = {"source":args.source,"checked_at":datetime.now(CN).isoformat(),"results":{}}
    catalog = None
    def run(label, fn):
        try:
            value = fn()
            result["results"][label] = {"ok":True,"data":value}
            return value
        except Exception as exc:
            result["results"][label] = {"ok":False,"error":f"{type(exc).__name__}: {exc}"}
            return None
    def count():
        nonlocal catalog
        catalog = funcs[0]()
        if not catalog:
            raise ValueError("基金目录为空")
        return {"count":len(catalog),"unique_codes":len({r["code"] for r in catalog})}
    run("catalog",count)
    run("nav",lambda: funcs[1]("017641"))
    run("etf",funcs[2])
    def purchase():
        if not catalog:
            raise ValueError("目录抓取失败，无法识别 QDII")
        return funcs[3](catalog)
    run("qdii_purchase",purchase)
    dest = ROOT / "data" / "verification"
    dest.mkdir(parents=True,exist_ok=True)
    stamp = datetime.now(CN).strftime("%Y%m%d-%H%M%S-%f")
    path = dest / f"{args.source}-{stamp}.json"
    output = json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False)
    path.write_text(output+"\n",encoding="utf-8")
    print(output)
    print(f"\n结果文件：{path}")
    return 0 if all(r["ok"] for r in result["results"].values()) else 1


if __name__ == "__main__":
    sys.exit(main())
