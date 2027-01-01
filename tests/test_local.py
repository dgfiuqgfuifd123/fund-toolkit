"""使用临时目录测试持仓配置，不接触个人金额。"""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fund_toolkit import local


class PortfolioTests(unittest.TestCase):
    """验证偏差与调仓金额。"""
    def test_portfolio(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(local, "ROOT", Path(tmp)):
            root = Path(tmp)
            (root/"config").mkdir()
            (root/"data").mkdir()
            (root/"config/targets.json").write_text(json.dumps({"甲":60,"乙":40}))
            self.assertIn("error",local.portfolio())
            (root/"data/holdings.json").write_text(json.dumps({"amounts":{"甲":500,"乙":500}}))
            p = local.portfolio()
            self.assertEqual(p["total"],1000)
            self.assertEqual(p["rows"][0]["trade"],100)
            self.assertEqual(p["rows"][0]["difference"],-10)
            self.assertEqual(p["rows"][1]["trade"],-100)
