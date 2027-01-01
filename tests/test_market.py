"""验证行情生成、分红事件保留与预置权重，不联网。"""
import json
import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from fund_toolkit import market, store


class MarketTests(unittest.TestCase):
    """隔离临时库中的行情测试。"""
    def test_baskets(self):
        self.assertEqual(len(market.PRESETS), 3)
        for basket in market.PRESETS.values():
            self.assertEqual(sum(basket.values()), 100)
            self.assertLessEqual(len(basket), 15)

    def test_event_cache(self):
        points = [{"x": 0, "y": 1}, {"x": 86400000, "y": 0.95, "unitMoney": "分红", "equityReturn": 1}]
        raw = 'var fS_code = "000001";var Data_netWorthTrend = '+ json.dumps(points)+';'
        parsed = market.trend(raw, "000001")
        self.assertEqual(parsed[1], ["1970-01-02", 0.95, 1])
        with self.assertRaises(ValueError):
            market.trend(raw, "000002")
        with TemporaryDirectory() as folder:
            db = store.connect(Path(folder)/"test.sqlite")
            try:
                market.cache(db, "000001", parsed, [])
                self.assertEqual(market.series(db, ["000001"])["nav"]["000001"], parsed)
            finally:
                db.close()
