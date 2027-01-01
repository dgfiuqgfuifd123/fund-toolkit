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
        return require(ak_module().fund_purchase_em(),
                       ["基金代码", "申购状态", "日累计限定金额"])
    except Exception as exc:
        print("AkShare 申购接口失败，尝试公开接口：" + str(exc), flush=True)
        from .response import fetch_purchase_response, preview, purchase_rows
        raw = fetch_purchase_response()
        preview(raw)
        import pandas as pd
        return pd.DataFrame(purchase_rows(raw))



def etfs():
    """读取场内 ETF 报价与折价率。"""
    return require(ak_module().fund_etf_spot_em(),
                   ["代码", "最新价", "IOPV实时估值", "基金折价率"])
