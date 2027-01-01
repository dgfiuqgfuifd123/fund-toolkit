"""管理本地 SQLite、查询基金与记录抓取错误。"""
import sqlite3
from pathlib import Path
from datetime import datetime

DB = Path(__file__).resolve().parent.parent / "data" / "funds.sqlite"


def now():
    """记录本机带时区的时间。"""
    return datetime.now().astimezone().isoformat(timespec="seconds")


def connect(path=DB):
    """初始化数据库表。"""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(str(path))
    db.row_factory = sqlite3.Row
    db.executescript("""
    CREATE TABLE IF NOT EXISTS funds (
      code TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT,
      inception TEXT, size REAL, size_unit TEXT, size_date TEXT, updated TEXT);
    CREATE TABLE IF NOT EXISTS nav (
      code TEXT NOT NULL, date TEXT NOT NULL, unit REAL NOT NULL,
      PRIMARY KEY(code,date));
    CREATE TABLE IF NOT EXISTS events (
      code TEXT, date TEXT, growth REAL NOT NULL, PRIMARY KEY(code,date));
    CREATE TABLE IF NOT EXISTS prices (
      code TEXT, date TEXT, close REAL NOT NULL, PRIMARY KEY(code,date));
    CREATE TABLE IF NOT EXISTS prepared (code TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS jobs (
      code TEXT PRIMARY KEY, state TEXT, cursor_date TEXT, updated TEXT);
    CREATE TABLE IF NOT EXISTS purchase (
      id INTEGER PRIMARY KEY, code TEXT, observed TEXT, status TEXT,
      daily_limit REAL, raw_status TEXT, changed INTEGER);
    CREATE TABLE IF NOT EXISTS premium (
      id INTEGER PRIMARY KEY, code TEXT, observed TEXT, quote_date TEXT,
      price REAL, iopv REAL, premium_pct REAL, changed INTEGER);
    CREATE TABLE IF NOT EXISTS errors (
      id INTEGER PRIMARY KEY, observed TEXT, operation TEXT, detail TEXT);
    """)
    return db


def error(db, operation, exc):
    """将异常留在本地供排查。"""
    with db:
        db.execute("INSERT INTO errors(observed,operation,detail) VALUES(?,?,?)",
                   (now(), operation, str(exc)))


def search(db, query="", kind=""):
    """按名称或代码查询，类型支持部分匹配。"""
    return db.execute(
        "SELECT * FROM funds WHERE (code LIKE ? OR name LIKE ?) AND type LIKE ? ORDER BY code LIMIT 100",
        ("%" + query + "%", "%" + query + "%", "%" + kind + "%")).fetchall()
