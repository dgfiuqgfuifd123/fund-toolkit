"""用 Python 标准库独立复算验收篮子的共同区间，检查浏览器基准情景。"""
import json
import statistics
from datetime import date
from pathlib import Path


def audit():
    """验收三只基金若出现分红或拆分，先提示复核口径。"""
    data = json.loads((Path(__file__).resolve().parents[1]/"data/market.json").read_text())
    codes = ["017641", "161130", "000216"]
    series = {c: {r[0]: r[1] for r in data["nav"][c]} for c in codes}
    dates = sorted(set.intersection(*(set(s) for s in series.values())))
    if any(len(r)>2 and dates[0]<r[0]<=dates[-1] for c in codes for r in data["nav"][c]):
        raise ValueError("出现分红或拆分，需复核事件日收益")
    years = (date.fromisoformat(dates[-1])-date.fromisoformat(dates[0])).days/365.2425
    freq = (len(dates)-1)/years
    print(dates[0], dates[-1], len(dates))
    values = {c: [s[d]/s[dates[0]] for d in dates] for c,s in series.items()}
    values["等权"] = [statistics.mean(row) for row in zip(*values.values())]
    for name,v in values.items():
        ret = [b/a-1 for a,b in zip(v,v[1:])]
        volatility = statistics.stdev(ret)*freq**.5
        drawdown = min(x/max(v[:i+1])-1 for i,x in enumerate(v))
        sharpe = statistics.mean(ret)*freq/volatility
        print(name, f"{v[-1]**(1/years)-1:.4%} {drawdown:.4%} {volatility:.4%} {sharpe:.4f} {100000*v[-1]:.2f}")


if __name__ == "__main__":
    audit()
