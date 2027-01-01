"""验证申购响应包装解析，测试数据仅用于离线测试。"""
import json
import io
from contextlib import redirect_stdout
import unittest
from fund_toolkit.response import parse_payload, purchase_rows


class ResponseTests(unittest.TestCase):
    """检查可识别格式和错误页。"""
    def test_wrappers(self):
        payload = json.dumps({"datas":[["270042","测试","QDII",1,"2026-01-01",
                                       "限大额申购","开放赎回","",10,100]]})
        for text in (payload, "var reData="+payload+";", "callback("+payload+");",
                     "\ufeff/**/jQuery123("+payload+");"):
            self.assertEqual(purchase_rows(text)[0]["日累计限定金额"],100)

    def test_unquoted_datas(self):
        text = 'var reData={datas:[["000001","华夏成长混合","混合型-灵活","0.9850","12-31","开放申购","开放赎回","","10.0","10000000000","1.0","1","0.05%"]]};'
        row = purchase_rows(text)[0]
        self.assertEqual(row["基金代码"], "000001")
        self.assertEqual(row["申购状态"], "开放申购")
        self.assertEqual(row["日累计限定金额"], "10000000000")

    def test_array_metadata(self):
        text = 'var reData={datas:[["006373","测试","QDII",1,"01-01","限大额申购","","",1,50]],record:1};'
        self.assertEqual(purchase_rows(text)[0]["日累计限定金额"], 50)
        self.assertEqual(purchase_rows("var reData={datas:[],record:0};", True), [])

    def test_error_context_uses_original_position(self):
        text = 'var reData={datas:["' + 'x'*500 + '"],record:1};'
        output = io.StringIO()
        with redirect_stdout(output):
            with self.assertRaises(ValueError):
                parse_payload(text)
        self.assertIn('record', output.getvalue())
        self.assertIn(str(text.index('record')), output.getvalue())

    def test_reject_invalid(self):
        for text in ("<html>拒绝访问</html>", "callback({bad});",
                     'var reData={"datas":[]};alert(1)'):
            with self.assertRaises(ValueError):
                parse_payload(text)


if __name__ == "__main__":
    unittest.main()
