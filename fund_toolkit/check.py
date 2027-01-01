"""阶段一验收用的最小收益与回撤计算，不包含组合回测功能。"""
from datetime import date
import math


def sample_check(points):
    """用真实净值点检查简单持有收益，未处理分红与拆分。"""
    if len(points) < 2:
        raise ValueError("至少需要两个净值点")
    first, last = points[0][1], points[-1][1]
    days = (date.fromisoformat(points[-1][0]) - date.fromisoformat(points[0][0])).days
    if days <= 0 or min(v for _,v in points) <= 0:
        raise ValueError("日期或净值无效")
    peak = first
    drawdown = 0.0
    for _, value in points:
        peak = max(peak,value)
        drawdown = min(drawdown,value / peak - 1)
    return {"点数":len(points), "区间收益":last/first-1,
            "年化收益":math.expm1(math.log(last/first)*365/days),
            "最大回撤":drawdown, "口径":"单位净值，未复权，未计分红和费用"}


def check_cached(db, symbol):
    """只使用数据库中真实抓取并缓存的净值。"""
    rows = db.execute("SELECT date,unit FROM nav WHERE code=? ORDER BY date",(symbol,)).fetchall()
    return sample_check([(r[0],r[1]) for r in rows])
