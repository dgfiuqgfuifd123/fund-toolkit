"""封装 AkShare 数据读取与字段校验，不生成替代行情。"""
import math
from datetime import datetime


def ak_module():
    """延迟加载依赖，便于离线运行数据库测试。"""
    import akshare
    return akshare


def require(frame, columns):
    """接口字段缺失或返回空表时停止处理。"""
    if frame is None or frame.empty or not set(columns).issubset(frame.columns):
        raise ValueError("接口返回空表或字段变化，需要检查字段：" + str(columns))
    return frame


def number(value):
    """将有限数字转换为浮点数，缺失值保留为空。"""
    try:
        v = float(value)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def code(value):
    """校验并保留六位基金代码。"""
    s = str(value).strip()
    if s.endswith(".0"):
        s = s[:-2]
    if not s.isdigit() or len(s) > 6:
        raise ValueError("无效基金代码：" + s)
    return s.zfill(6)


def day(value):
    """规范日期，拒绝无法识别的日期。"""
    s = str(value)[:10]
    return datetime.strptime(s, "%Y-%m-%d").date().isoformat()


def catalog():
    """读取东方财富基金名称目录。"""
    return require(ak_module().fund_name_em(), ["基金代码", "基金简称", "基金类型"])


def scale(kind):
    """读取新浪规模表，份额单位按接口文档保存。"""
    return require(ak_module().fund_scale_open_sina(symbol=kind),
                   ["基金代码", "成立日期", "最近总份额", "更新日期"])


def nav(symbol):
    """读取单只基金成立以来的单位净值。"""
    return require(ak_module().fund_open_fund_info_em(symbol=symbol, indicator="单位净值走势"),
                   ["净值日期", "单位净值"])


def purchase():
    """读取全市场申购状态，仅保存配置中的基金。"""
    try:
        frame = require(ak_module().fund_purchase_em(),
                       ["基金代码", "申购状态", "日累计限定金额"])
    except Exception as exc:
        print("AkShare 申购接口失败，尝试公开接口：" + str(exc), flush=True)
        from .response import fetch_purchase_response, preview, purchase_rows
        raw = fetch_purchase_response()
        preview(raw)
        import pandas as pd
        frame = pd.DataFrame(purchase_rows(raw))
    # 第二页可能重复首页，按公开表的代码倒序补充，重复记录以 AkShare 为准。
    if len(frame) == 30000:
        import pandas as pd
        from .response import fetch_purchase_response, purchase_rows
        try:
            more = purchase_rows(fetch_purchase_response(descending=True), allow_empty=True)
        except Exception as exc:
            print("申购补充失败，未返回的基金标为未知", exc, flush=True)
            return frame
        extra = pd.DataFrame(more)
        before = len(frame)
        frame = pd.concat([frame, extra], ignore_index=True).drop_duplicates("基金代码")
        print("申购倒序返回", len(more), "新增", len(frame)-before, flush=True)
    return frame



def etfs():
    """读取场内 ETF 报价与折价率。"""
    return require(ak_module().fund_etf_spot_em(),
                   ["代码", "最新价", "IOPV实时估值", "基金折价率"])


def selected_etfs(codes):
    """优先读取 AkShare，失败时仅请求配置中的 ETF 公开报价。"""
    try:
        return etfs()
    except Exception as exc:
        print("AkShare ETF 行情失败，尝试指定代码公开接口：" + str(exc), flush=True)
    import json
    from urllib.parse import urlencode
    from urllib.request import Request, urlopen
    import pandas as pd
    symbols = list(map(code, codes))
    if not symbols:
        raise ValueError("未配置 ETF 代码")
    secids = [("1." if s.startswith(("5", "6", "9")) else "0.") + s for s in symbols]
    url = "https://push2.eastmoney.com/api/qt/ulist.np/get?" + urlencode({
        "secids": ",".join(secids), "fields": "f12,f2,f402,f441,f297",
        "fltt": "2", "invt": "2"})
    req = Request(url, headers={"User-Agent": "Mozilla/5.0", "Referer": "https://fund.eastmoney.com/"})
    with urlopen(req, timeout=30) as response:
        payload = json.loads(response.read().decode("utf-8-sig"))
    if payload.get("rc") != 0 or not payload.get("data"):
        raise ValueError("ETF 公开接口返回异常")
    diff = payload["data"].get("diff", [])
    rows = diff.values() if isinstance(diff, dict) else diff
    return require(pd.DataFrame([{"代码": str(r["f12"]), "最新价": r["f2"],
                                  "IOPV实时估值": r["f441"], "基金折价率": r["f402"],
                                  "数据日期": str(r.get("f297", ""))} for r in rows]),
                   ["代码", "最新价", "IOPV实时估值", "基金折价率"])
