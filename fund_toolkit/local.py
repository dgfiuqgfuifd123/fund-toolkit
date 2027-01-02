"""仅在回环地址提供本地持仓页面和静态回测资源。"""
import json
import math
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent


def portfolio():
    """读取本地金额并计算目标偏差与调仓金额。"""
    targets = json.loads((ROOT/"config/targets.json").read_text())
    path = ROOT/"data/holdings.json"
    if not path.exists():
        return {"error":"请先将 config/holdings.example.json 复制为 data/holdings.json 并填写金额"}
    amounts = json.loads(path.read_text())["amounts"]
    if set(amounts) != set(targets) or any(
        isinstance(v,bool) or not isinstance(v,(float,int)) or not math.isfinite(v) or v < 0
        for v in amounts.values()
    ):
        return {"error":"请为全部方向填写非负人民币金额，未持有填写 0"}
    total = sum(amounts.values())
    if total <= 0:
        return {"error":"持仓总额须大于零"}
    return {"total":total,"rows":[
        {"name":k,"target":t,"amount":amounts[k],"current":amounts[k]/total*100,
         "difference":amounts[k]/total*100-t,"trade":total*t/100-amounts[k]}
        for k,t in targets.items()]}


class Handler(SimpleHTTPRequestHandler):
    """只公开 site 内的静态文件和本地持仓计算。"""
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(ROOT/"site"),**kwargs)

    def do_GET(self):
        """持仓接口禁止缓存，其他路径限制在静态资源白名单。"""
        path = urlsplit(self.path).path
        if path == "/api/portfolio":
            try:
                data = json.dumps(portfolio(),ensure_ascii=False).encode()
            except (ValueError,KeyError,OSError) as exc:
                data = json.dumps({"error":str(exc)}).encode()
            self.send_response(200)
            self.send_header("Content-Type","application/json; charset=utf-8")
            self.send_header("Cache-Control","no-store")
            self.end_headers()
            self.wfile.write(data)
        elif path == "/api/monitor":
            from .store import connect
            db = connect()
            try:
                data = {t:[dict(r) for r in db.execute(f"SELECT * FROM {t} ORDER BY id")]
                        for t in ("purchase","premium")}
                data["funds"] = []
                from .store import now
                data["generated"] = now()
                payload = json.dumps(data,ensure_ascii=False).encode()
            finally:
                db.close()
            self.send_response(200)
            self.send_header("Content-Type","application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(payload)
        elif path == "/api/market":
            path = ROOT/"data/market.json"
            if path.exists():
                data = json.loads(path.read_text())
                presets = json.loads((ROOT/"site/presets.json").read_text())
                data.update(purchase=[],premium=[])
                payload = json.dumps(data,ensure_ascii=False).encode()
                self.send_response(200)
                self.send_header("Content-Type","application/json; charset=utf-8")
                self.end_headers()
                self.wfile.write(payload)
            else:
                self.send_error(404)
        elif path in ("/","/index.html","/compare.html","/compare.css","/compare.js",
                      "/engine.js","/presets.json","/app.js","/style.css","/local.js","/local.css",
                      "/monitor.html","/monitor.js","/rebalance.html","/rebalance.js"):
            if path in ("/","/index.html"):
                self.send_file(ROOT/"local/index.html","text/html; charset=utf-8")
            else:
                super().do_GET()
        else:
            self.send_error(404)

    def send_file(self,path,kind):
        """发送明确指定的本地文件。"""
        if not path.is_file():
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type",kind)
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(path.read_bytes())


def create_app():
    """提供 Flask 本地服务，持仓接口仅在本地应用注册。"""
    from flask import Flask, jsonify, send_from_directory
    app = Flask(__name__, static_folder=None)

    @app.after_request
    def headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        return response

    @app.get("/")
    def home():
        return send_from_directory(ROOT/"local","index.html")

    @app.get("/api/portfolio")
    def holdings():
        try:
            return jsonify(portfolio())
        except (ValueError,KeyError,OSError) as exc:
            return jsonify(error=str(exc))

    @app.get("/api/market")
    def market():
        return send_from_directory(ROOT/"data","market.json")

    @app.get("/api/monitor")
    def monitor():
        from .store import connect, now
        db = connect()
        try:
            result = {t:[dict(r) for r in db.execute(f"SELECT * FROM {t} ORDER BY id")]
                      for t in ("purchase","premium")}
            result.update(funds=[],generated=now())
            return jsonify(result)
        finally:
            db.close()

    @app.get("/<filename>")
    def asset(filename):
        from flask import abort
        allowed = {"compare.html","compare.css","compare.js","engine.js","presets.json",
                   "app.js","style.css","local.js","local.css","monitor.html","monitor.js","rebalance.html","rebalance.js"}
        if filename not in allowed:
            abort(404)
        return send_from_directory(ROOT/"site",filename)

    return app


if __name__ == "__main__":
    print("本地界面 http://127.0.0.1:8765",flush=True)
    try:
        import flask
    except ImportError:
        ThreadingHTTPServer(("127.0.0.1",8765),Handler).serve_forever()
    else:
        create_app().run(host="127.0.0.1",port=8765,debug=False)
