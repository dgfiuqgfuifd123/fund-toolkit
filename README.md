# fund-toolkit

公开网页提供搜索、基金详情、自选、组合回测和申购监控。持仓配置仅在 Mac 本地提供。

## 网页使用方法

在首页输入基金代码或名称，点击结果查看净值走势、申购和分期表现。点击「加入自选」，在自选页勾选后可一键等权回测。回测页也可从自选加入，向非空篮子添加的基金初始权重为零。勾选 2 至 5 个已保存篮子或模板可同窗比较。删除模板只影响本浏览器，点击「恢复预置模板」可恢复全部预置项。

自选最多 100 只，回测篮子最多 15 只。勾选超限时会保留选择并提示需取消的数量。持仓分析按篮子原始配置比例展示，各成分以最后共同净值日为截止日，独立计算近 1、2、3、5 年的累计收益。默认近 3 年，历史不足显示破折号和成立日。

全市场目录支持跨类型搜索，最多 15 只。点 × 删除，新增基金初始权重为零，需设正权重或点“一键等权”。合计 100% 方可回测。输入名称后点保存，点击同名按钮可加载回测。命名篮子仅在当前浏览器的本地存储内保留。无痕窗口、清除数据、移动离线文件或更换设备可能导致无法恢复。

网页按需从东方财富请求缺失基金的代码对应历史净值，浏览器缓存 24 小时。名称、权重、自选清单和持仓金额不随请求发送。手机无需命令。以下是可选的 Mac 离线打包方式。

```zsh
cd "$HOME/交易/fund-toolkit"
# 刷新预置组合与已选基金，并生成离线网页
.venv-local/bin/python -m fund_toolkit.market
# 举例，补充指定代码，已有其他基金沿用缓存
.venv-local/bin/python -m fund_toolkit.market 270042
```

重新打开生成的 HTML，或在网页中导入 `data/market.json`。手机也可以导入此文件，不会上传。云端自动准备预置组合和 `config/watch.json` 的 `public_nav_codes`，其他本地自选不会上传。部署后访问 `compare.html`。源站对海外运行器的访问情况需上线后核验。Mac 进程只向 NO_PROXY 和 no_proxy 追加东方财富域名，保留其他代理规则，无需修改系统设置。

- A 组合以沪深 300 代表中国股票，其他方向用标普 500、纳斯达克 100、日经 225、德国 DAX、英国富时 100 对应指数产品。
- B 组合使用纳指、标普、黄金和中证红利低波四类等权。C 的主动全球、医药、银行、债券分别采用广发全球精选、天弘中证医药 100、易方达中证银行和华夏纯债。全部代码与百分比见 `site/presets.json`。产品是回测代理，基金历史可能包含改名、转型或跟踪标的变化。
- 组合曲线、结论和全共同区间只使用全部成分的共同披露日。以最晚成立日为下界，缺当日数据时使用首个共同披露日，结束于最后共同日。成立日未核实时单独标记首条净值。各自历史用各基金自己的末日。每个回溯窗口重置权重。周年日遇休市向前取最近日期，最多 15 天，单只历史不足留空。组合近 1、2、3、5、7、10 年固定以全共同末日截止，逐只剔除历史不足的成分，按剩余原权重比例归一化后取其共同披露日。显示保留只数、原始权重覆盖率和剔除代码，低于 50% 提示代表性不足。无可用成分或没有有效共同日时留空。分期可能与原组合明显不同，不用于结论排名。完整自然年用上年末至本年末的共同净值日，末年不足 12 月 31 日不计入最差单年。
- 10 万元初始资金，基准为一次投入并持有。分期情景自首日起按月投入十二等份，非共同日顺延，未投入现金零利息。年初首个共同日对已投资部分调回目标比例。不考虑限购、暂停、确认延迟和交易成本，结果不代表实际可成交收益。
- 单位净值已扣基金日常运作费用。识别东方财富历史明细中的分红或折算标记，事件日用当日披露涨幅衔接，近似再投资，源站舍入或漏标会带来误差。其余日期按单位净值比计算。页面按基金净值展示，不含场内价格变动。ETF 联接基金按场外净值处理。人民币 QDII 净值包含汇率因素，外币份额不做未经换算的人民币回测。只有每万份收益的货币基金不适用单位净值回测。
- 复合年化按 365.2425 天折算。波动率为样本标准差乘年均共同观测数平方根。夏普用共同观测期算术平均收益年化、无风险利率零。回撤由共同日高点计算，可能漏掉中间波动。历史上达到目标时的回撤只是样本观察，存在幸存者偏差。
- 用 `python3 scripts/check_basket.py` 对照三只验收基金的真实基准。用 `python3 -m fund_toolkit.market --offline` 可由已准备的本地缓存重建静态文件。可选的开发测试为 `node tests/engine.test.js`，网页运行不依赖 Node。

## 数据和隐私

- 本地数据库位于 `data/funds.sqlite`，已加入 Git 忽略列表。
- GitHub Actions 在 GitHub 服务器运行，公开数据会上传至 GitHub 仓库分支并发布到 GitHub Pages。手机访问的页面对公众可见。
- 云端只读取公开基金代码配置，不读取或上传持仓金额。当前版本没有持仓文件读取功能。以后持仓 JSON 应放在被忽略的本地目录，切勿提交。
- `public_nav_codes` 中的代码及其净值历史将公开。基金代码可能透露投资兴趣，请自行选择。
- 不连接交易接口，不执行交易。数据源为 AkShare 所调用的公开行情服务。

## Mac 本地安装

建议使用 Python 3.12。进入项目目录后执行以下命令。

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install --no-cache-dir -r requirements.txt
```

如果没有 Python 3.12，请先安装到你认可的位置。现有 Python 3.9 的依赖兼容性需以 pip 实际解析结果为准。项目环境和数据都放在项目目录。

## 本地数据命令

```bash
python -m fund_toolkit.cli catalog
python -m fund_toolkit.cli scale
python -m fund_toolkit.cli search 纳斯达克 --type QDII
python -m fund_toolkit.cli nav 000001
python -m fund_toolkit.cli nav 000001 --refresh
python -m fund_toolkit.cli check 000001
python -m fund_toolkit.cli monitor
python -m fund_toolkit.cli status
python -m fund_toolkit.cli errors
python -m unittest discover -s tests -v
```

目录来自 `fund_name_em`。规模补充来自新浪开放式基金分类表，保存的是最近总份额，单位为份，不能当作人民币资产净值。未覆盖的基金成立日期和规模留空。目录保留此前获取的代码，尚未自动识别清盘状态。不同数据源的覆盖和更新时间可能不同。

首次选择基金才请求净值，普通重复查询使用缓存。带 `--refresh` 会重新请求上游并增量写入，覆盖最近七天的数据以处理更正。上游接口返回全历史，增量发生在本地写入环节。分批提交中断后可再次执行继续写入。更早的历史更正需要人工核对。阶段一的 `cli check` 使用未经复权的单位净值。阶段二的回测按下述事件日规则单独计算。

申购监控按 config/watch.json 中的 purchase_codes 记录变化并标红。详情和自选读取全市场最近一期申购快照。日限额保留数据源原值，可能含无限额标记，未知时不推断。ETF 报价只保留本地命令行历史工具。

## GitHub Pages 部署

1. 在 GitHub 创建独立仓库，将 **fund-toolkit 目录内的文件**上传至仓库根目录，包含隐藏的 `.github` 和 `.gitignore`。不要上传 `.venv`、`.venv-local`、`data` 或任何持仓文件。
2. 在 `config/watch.json` 的 `public_nav_codes` 中填写允许公开且需要每日更新的基金代码，例如 `["000001"]`。在 `purchase_codes` 和 `etf_codes` 中维护监控代码。
3. 打开仓库 Settings → Pages，在 Build and deployment 的 Source 选择 GitHub Actions。
4. 在 Settings → Actions → General 确认允许所需的官方 Actions。确保工作流有写入仓库分支和部署 Pages 的权限。组织策略可能限制权限。
5. 打开 Actions → 更新基金数据 → Run workflow，选择默认分支并运行。首次成功后，在部署步骤或 Settings → Pages 查看站点地址，用手机打开。
6. 工作流每天 UTC 14:00（北京时间 22:00）触发。GitHub 排队可能造成延迟。公开仓库需保持工作流启用。公开历史保存在独立的 `fund-toolkit-data` 分支，禁止手动合并到代码分支。
7. 如果失败，打开运行日志检查具体接口、字段及权限。失败时不会发布不完整的新快照，页面继续显示上次成功数据。部分数据源可能拒绝境外运行节点，请先核实接口可用性，再决定是否使用有授权的自托管运行器。不要绕过限流。

本地预览公开数据可执行以下命令。此命令会联网获取公开数据，不读取本地持仓。

```bash
python -m fund_toolkit.publish
python -m http.server 8000 --bind 127.0.0.1 --directory site
```

浏览器打开 http://127.0.0.1:8000 。点击“基金对比与组合回测”进入静态回测页。

## 目录

- `fund_toolkit/source.py` 封装数据源与字段验证
- `fund_toolkit/store.py` SQLite 表与搜索
- `fund_toolkit/service.py` 更新、缓存与监控
- `fund_toolkit/publish.py` 生成公开快照
- `fund_toolkit/check.py` 简单验算
- `site/` 静态页面
- `.github/workflows/market.yml` 定时发布

数据源说明见 [AkShare 项目](https://github.com/akfamily/akshare)。实际可用性以联网测试为准。接口变化时先检查错误，暂停发布，核对字段后再更新适配。

## Mac 真实数据验收

在 Mac 的「终端」中复制以下整段。每条命令前的说明会显示在终端。需要本机已有可用的 Python 3。脚本只读取公开数据，不读取持仓。若安装失败，会尝试不依赖第三方包的公开接口模式。

```zsh
: '进入项目目录'
cd "/Users/zhangrui/交易/fund-toolkit" || return

: '创建项目内的独立 Python 环境'
python3 -m venv .venv-local

: '尝试安装 AkShare，安装缓存不写入系统缓存目录'
if .venv-local/bin/python -m pip install --no-cache-dir -r requirements.txt; then
  : '使用 AkShare 抓取目录、017641 净值、513290 溢价和一只 QDII 申购状态'
  if ! PYTHONDONTWRITEBYTECODE=1 .venv-local/bin/python scripts/verify_live.py --source ak; then
    : 'AkShare 验收未全部成功，尝试东方财富公开接口'
    PYTHONDONTWRITEBYTECODE=1 python3 scripts/verify_live.py --source direct
  fi
else
  : '依赖安装失败，使用 Python 自带网络库尝试公开接口'
  PYTHONDONTWRITEBYTECODE=1 python3 scripts/verify_live.py --source direct
fi

: '列出保存的验收结果文件'
ls -lt data/verification
```

输出会显示结果文件完整路径。将最后一次结果贴回即可。也可单独执行
`python3 scripts/verify_live.py --source direct`。结果中每项都有 `ok`，
失败保留错误详情，脚本退出码为 1。公开接口模式尚未通过真实联网验证，
接口字段变化或限流时需核对响应，不能把失败当成成功。直接接口提供目录、
已披露单位净值、ETF 折价率取反所得溢价，以及申购状态和限额。
限额为空表示数据源未提供可识别数值。

如果 `python3` 不存在，请从 https://www.python.org/downloads/macos/ 安装
Python 3.12 后重新执行。若项目不在上述路径，先将第一条 `cd` 改为实际位置。

### 申购响应解析与重新验收

直连模式会先打印申购响应前 200 个字符，再解析纯 JSON、变量赋值或 JSONP。
AkShare 申购接口出错时也会额外请求响应片段用于诊断。HTML 错误页和未知格式会明确报错。
云端发布优先调用 AkShare，申购接口失败时尝试同一公开接口。其他数据项目前仍需 AkShare。

在项目目录运行以下命令并贴回输出。若 AkShare 失败，可运行第二条命令。

```zsh
.venv-local/bin/python scripts/verify_live.py --source ak
python3 scripts/verify_live.py --source direct
```

每次运行都会将结果保存到 `data/verification/`。请同时保留申购响应前 200 字符、
四项结果及结果文件路径。限额为空时需结合原始状态判断，不能据此推断无限额。

## 阶段三本地打开

在 Mac 终端执行

```zsh
cd "$HOME/交易/fund-toolkit"
# 安装本地网页依赖
.venv-local/bin/python -m pip install --no-cache-dir -r requirements.txt
# 仅首次复制模板，已有持仓文件不会覆盖
cp -n config/holdings.example.json data/holdings.json
# 用文本编辑器填写各方向人民币金额，未持有填 0
open -e data/holdings.json
# 保存后启动本地界面
.venv-local/bin/python -m fund_toolkit.local
```

浏览器访问 http://127.0.0.1:8765 。终端按 Control+C 停止。持仓文件只在被 Git 忽略的 data 目录读取。金额按方向填写，合计自动计算。调仓假设资金总额不变，买卖金额未扣费用。修改 JSON 保存后刷新首页即可。

本地监控展示 SQLite 中已有快照。需要更新时运行
`.venv-local/bin/python -m fund_toolkit.cli monitor`，然后刷新页面。回测行情通过 `.venv-local/bin/python -m fund_toolkit.market` 更新。

最大回撤表格中的峰值日和谷值日取共同净值日内的历史高点及随后最低相对跌幅。黄金 000216 在验收窗口内的单位净值峰值为 2026-01-29 的 4.2992，谷值为 2026-11-25 的 2.6174，跌幅约 39.12%。

## 云端上线步骤

本地验收后再操作。当前没有替你创建仓库或发布。

1. 打开 GitHub，点击右上角 **+ → New repository**，名称填写 fund-toolkit。选择仓库可见性，点击 **Create repository**。公开 Pages 的数据可被访问，仓库私有时也请核对 Pages 的可见性与套餐限制。
2. 在仓库页面点击 **Add file → Upload files**，上传项目内的 fund_toolkit、site、config、scripts、tests、requirements.txt、README.md、.gitignore 和 .github 目录。保留目录结构，排除 data、local、虚拟环境以及任何持仓文件。提交到默认分支。也可通过 Git 命令提交这些文件。
3. 打开 **Settings → Pages → Build and deployment → Source**，选择 **GitHub Actions**。
4. 打开 **Settings → Actions → General**，确认允许官方 Actions。检查工作流具备 contents 写入和 Pages 部署权限，组织策略可能限制设置。
5. 点击 **Actions → 更新基金数据 → Run workflow**，选择默认分支，再点 **Run workflow**。等待 build 和 deploy 变绿。失败时点击对应步骤查看日志，网络限制和限流可能导致抓取失败。
6. 打开成功的 deploy 步骤中的页面地址。手机访问首页，点击组合回测或申购限额。云端没有持仓首页和持仓接口。公开基金代码及行情会随静态站点发布。
7. 工作流每天 UTC 14:00 即北京时间 22:00 触发，GitHub 排队可能延迟。成功后公开历史存入 fund-toolkit-data 分支。失败时保留上次成功发布的页面。定期查看 Actions 运行记录。

每日北京时间 22 点更新公开行情。页面变更复用最近成功快照，首次升级补充申购字段。未预置基金的历史在手机端直接按需加载，源站无记录或网络异常时如实报错。
