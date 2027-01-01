"""安全解析公开接口的 JSON、变量赋值及 JSONP 响应。"""
import json
import re


def preview(text):
    """输出前二百个字符，转义控制字符以便终端查看。"""
    print("申购接口响应前 200 字符：" + json.dumps(text[:200], ensure_ascii=False), flush=True)


def parse_error(text, position, message):
    """打印原始响应中出错位置两侧各二百个字符。"""
    start = max(0, position - 200)
    end = min(len(text), position + 200)
    print(f"申购响应错误位置 {position}，原文范围 [{start}:{end}]",
          flush=True)
    print("错误前：" + json.dumps(text[start:position], ensure_ascii=False), flush=True)
    print("错误后：" + json.dumps(text[position:end], ensure_ascii=False), flush=True)
    return ValueError(f"{message}，原始响应位置 {position}")


def parse_payload(text):
    """剥离已知包装并解析 JSON，不执行 JavaScript。"""
    body = text.lstrip("\ufeff \t\r\n")
    if body.startswith("<"):
        raise ValueError("接口返回 HTML，可能是错误页或访问限制")
    # 部分 JSONP 响应带有空注释前缀。
    if body.startswith("/**/"):
        body = body[4:].lstrip()
    assignment = re.match(r"(?:(?:var|let|const)\s+)?[A-Za-z_$][\w$]*\s*=\s*", body)
    callback = None
    if assignment:
        body = body[assignment.end():]
    else:
        callback = re.match(r"[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*\(\s*", body)
        if callback:
            body = body[callback.end():]
    # 记录原文偏移，修复键名后仍可定位原始响应。
    offset = len(text) - len(body)
    key = re.match(r'^([{]\s*)datas\s*:', body)
    key_end = key.end() if key else None
    # 东方财富申购接口可能返回 {datas: [...]}，仅修复对象开头的已知键名。
    body = re.sub(r'^([{]\s*)datas\s*:', r'\1"datas":', body, count=1)

    def original_position(pos):
        """将补充引号后的偏移换回原始文本位置。"""
        if key_end is not None and pos >= key_end + 2:
            pos -= 2
        return min(len(text), offset + pos)

    try:
        value, end = json.JSONDecoder().raw_decode(body)
    except json.JSONDecodeError as exc:
        raise parse_error(text, original_position(exc.pos), exc.msg) from exc
    suffix = body[end:].strip()
    if suffix not in ((")", ");") if callback else ("", ";")):
        tail_pos = end + len(body[end:]) - len(body[end:].lstrip())
        raise parse_error(text, original_position(tail_pos), "响应尾部格式异常")
    return value


def purchase_rows(text, allow_empty=False):
    """将申购接口记录转换为明确命名的字段。"""
    # 东方财富尾部的 record 等元数据是 JS 键，只解码已知赋值中的 datas 数组。
    match = re.match(r'^\s*var\s+reData\s*=\s*\{\s*datas\s*:\s*', text.lstrip("\ufeff"))
    if match:
        raw = text.lstrip("\ufeff")
        try:
            items, end = json.JSONDecoder().raw_decode(raw,match.end())
        except json.JSONDecodeError as exc:
            raise parse_error(raw,exc.pos,exc.msg) from exc
        if not raw[end:].lstrip().startswith((",", "}")):
            raise parse_error(raw,end,"申购数组尾部异常")
        data = {"datas":items}
    else:
        data = parse_payload(text)
    if not isinstance(data, dict) or not isinstance(data.get("datas"), list):
        raise ValueError("申购接口缺少 datas 数组")
    rows = []
    for row in data["datas"]:
        fields = row.split("|") if isinstance(row, str) else row
        if not isinstance(fields, list) or len(fields) < 10:
            raise ValueError("申购记录字段不足")
        symbol = str(fields[0]).strip()
        if not re.fullmatch(r"[0-9]{6}", symbol):
            raise ValueError("申购记录代码格式异常")
        rows.append({"基金代码":symbol, "基金简称":str(fields[1]),
                     "基金类型":str(fields[2]), "申购状态":str(fields[5]),
                     "日累计限定金额":fields[9]})
    if not rows and not allow_empty:
        raise ValueError("申购接口返回空记录")
    return rows


def fetch_purchase_response(descending=False):
    """读取东方财富公开申购接口，失败时保留正常的网络错误。"""
    import urllib.request
    import urllib.parse
    query = urllib.parse.urlencode(
        {"t":"8","page":"1,50000","js":"reData","sort":"fcode,desc" if descending else "fcode,asc"})
    request = urllib.request.Request(
        "https://fund.eastmoney.com/Data/Fund_JJJZ_Data.aspx?" + query,
        headers={"User-Agent":"Mozilla/5.0","Referer":"https://fund.eastmoney.com/"})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read().decode("utf-8-sig")
