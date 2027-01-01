"""使用隔离临时数据库验证逻辑，测试样本不会写入个人数据库。"""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fund_toolkit.store import connect, search
from fund_toolkit import service
from fund_toolkit.check import sample_check


class Frame:
    """提供测试所需的最小表格接口。"""
    def __init__(self, rows):
        self.rows = rows

    def iterrows(self):
        return enumerate(self.rows)


class DataTests(unittest.TestCase):
    """验证查询、缓存、增量与监控变化。"""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = connect(Path(self.tmp.name)/"test.sqlite")

    def tearDown(self):
        self.db.close()
        self.tmp.cleanup()

    def test_catalog_search(self):
        with patch.object(service.source,"catalog",return_value=Frame([
            {"基金代码":"000001","基金简称":"测试基金","基金类型":"混合型"}])):
            service.refresh_catalog(self.db)
        self.assertEqual(search(self.db,"测试","混合")[0]["code"],"000001")

    def test_nav_cache_and_update(self):
        rows = [{"净值日期":"2020-01-01","单位净值":1},
                {"净值日期":"2020-01-02","单位净值":0.9}]
        with patch.object(service.source,"nav",return_value=Frame(rows)) as fetch:
            service.fetch_nav(self.db,"000001")
            self.assertTrue(service.fetch_nav(self.db,"000001")["cached"])
            self.assertEqual(fetch.call_count,1)
            rows.append({"净值日期":"2020-01-03","单位净值":1.1})
            service.fetch_nav(self.db,"000001",True)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM nav").fetchone()[0],3)

    def test_failed_fetch_can_resume(self):
        with patch.object(service.source,"nav",side_effect=ValueError("字段变化")):
            with self.assertRaises(ValueError):
                service.fetch_nav(self.db,"000001")
        self.assertEqual(self.db.execute("SELECT state FROM jobs").fetchone()[0],"failed")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM errors").fetchone()[0],1)
        with patch.object(service.source,"nav",return_value=Frame([
            {"净值日期":"2020-01-01","单位净值":1}])):
            service.fetch_nav(self.db,"000001")

    def test_purchase_change(self):
        row = {"基金代码":"000001","申购状态":"开放申购","日累计限定金额":None}
        with patch.object(service.source,"purchase",return_value=Frame([row])):
            self.assertFalse(service.monitor_purchase(self.db,["000001"])[0]["changed"])
            row["申购状态"] = "暂停申购"
            self.assertTrue(service.monitor_purchase(self.db,["000001"])[0]["changed"])

    def test_small_calculation(self):
        result = sample_check([("2020-01-01",1),("2020-07-01",0.8),("2020-12-31",1.1)])
        self.assertAlmostEqual(result["区间收益"],0.1)
        self.assertAlmostEqual(result["最大回撤"],-0.2)


if __name__ == "__main__":
    unittest.main()
