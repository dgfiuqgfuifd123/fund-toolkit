"""验证公开快照恢复及溢价变化，使用隔离测试数据库。"""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from fund_toolkit.store import connect
from fund_toolkit.publish import restore
from fund_toolkit import service
from test_data import Frame


class PublishTests(unittest.TestCase):
    """检查历史恢复与监控计算。"""
    def test_restore_and_premium(self):
        with tempfile.TemporaryDirectory() as temp:
            db = connect(Path(temp)/"test.sqlite")
            try:
                restore(db, {"nav":{"000001":[["2020-01-01",1]]},
                             "premium":[{"code":"513290","observed":"测试",
                                         "premium_pct":1,"changed":0}]})
                frame = Frame([{"代码":"513290","最新价":1.02,
                                "IOPV实时估值":1,"基金折价率":-2}])
                with patch.object(service.source,"etfs",return_value=frame):
                    result = service.monitor_etf(db,["513290"])[0]
                self.assertEqual(result["premium_pct"],2)
                self.assertTrue(result["changed"])
                self.assertEqual(db.execute("SELECT COUNT(*) FROM nav").fetchone()[0],1)
            finally:
                db.close()


if __name__ == "__main__":
    unittest.main()
