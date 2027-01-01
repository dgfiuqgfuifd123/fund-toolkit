"""阶段一命令行入口，输出真实数据及变化提示。"""
import argparse
import json
import sys
from .store import connect, search, error
from . import service


def main():
    """解析命令并执行。"""
    p = argparse.ArgumentParser(description="本地基金数据工具")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("catalog", help="更新基金目录")
    sub.add_parser("scale", help="补充基金成立日期和份额规模")
    s = sub.add_parser("search", help="搜索基金")
    s.add_argument("query", nargs="?", default="")
    s.add_argument("--type", default="")
    n = sub.add_parser("nav", help="按需抓取净值")
    n.add_argument("code")
    n.add_argument("--refresh", action="store_true")
    sub.add_parser("monitor", help="抓取配置中的申购状态和 ETF 溢价")
    c = sub.add_parser("check", help="用已缓存净值进行简单验算")
    c.add_argument("code")
    sub.add_parser("status", help="查看最近监控结果")
    sub.add_parser("errors", help="查看抓取错误")
    args = p.parse_args()
    db = connect()
    try:
        if args.command == "catalog":
            result = {"基金数量":service.refresh_catalog(db)}
        elif args.command == "scale":
            result = service.refresh_scale(db)
        elif args.command == "search":
            result = [dict(r) for r in search(db,args.query,args.type)]
        elif args.command == "nav":
            result = service.fetch_nav(db,args.code,args.refresh)
        elif args.command == "monitor":
            config = service.watch_config()
            result = {}
            failed = False
            for name, fn, key in [("申购",service.monitor_purchase,"purchase_codes"),
                                  ("ETF",service.monitor_etf,"etf_codes")]:
                try:
                    result[name] = fn(db,config[key]) if config[key] else []
                    failed |= any("error" in r for r in result[name])
                except Exception as exc:
                    error(db,name,exc)
                    result[name] = {"error":str(exc)}
                    failed = True
            display(result)
            return int(failed)
        elif args.command == "check":
            from .check import check_cached
            result = check_cached(db, args.code)
        elif args.command == "status":
            result = {}
            for table in ("purchase","premium"):
                result[table] = [dict(r) for r in db.execute(
                    f"SELECT * FROM {table} WHERE id IN (SELECT MAX(id) FROM {table} GROUP BY code)")]
        else:
            result = [dict(r) for r in db.execute("SELECT * FROM errors ORDER BY id DESC LIMIT 30")]
        display(result)
        return int(args.command == "scale" and any(isinstance(v,str) for v in result.values()))
    except Exception as exc:
        error(db,args.command,exc)
        print("操作失败：" + str(exc), file=sys.stderr)
        return 1
    finally:
        db.close()


def display(value):
    """打印结果，在终端中将变化标红。"""
    text = json.dumps(value,ensure_ascii=False,indent=2,default=str)
    if sys.stdout.isatty():
        for marker in ('"changed": true','"changed": 1'):
            text = text.replace(marker,"\033[31m"+marker+"\033[0m")
    print(text)


if __name__ == "__main__":
    sys.exit(main())
