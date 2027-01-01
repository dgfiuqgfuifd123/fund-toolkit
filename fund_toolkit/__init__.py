"""个人基金工具的数据层。"""

import os
import sys

# 只对本机进程补充东财域名，保留已有豁免和其他代理设置。
if sys.platform == "darwin" and not os.getenv("GITHUB_ACTIONS"):
    entries = [x.strip() for k in ("no_proxy", "NO_PROXY")
               for x in os.environ.get(k, "").split(",") if x.strip()]
    entries.extend(["eastmoney.com", ".eastmoney.com"])
    os.environ["NO_PROXY"] = os.environ["no_proxy"] = ",".join(dict.fromkeys(entries))
