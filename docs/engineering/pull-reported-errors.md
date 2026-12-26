# 拉取插件上报的服务端报错

查最近几条报错，直接打开 [MetaOnticVideo 控制台 · 错误明细](https://ai.mybfs.cn/admin/#/plugin-errors)。按插件版本统计、跨页复查时，使用下方脚本。两种方式都需要 **MetaOnticVideoService 控制台管理员账号**。插件 API 密钥、注册握手凭据和中转站管理账号都不能替代控制台登录。

## 从控制台定位一条报错

1. 登录后打开「错误明细」，也可从「插件统计」进入。选择今天、最近 7 天、30 天或 90 天。
2. 搜索错误码（如 `STORYBOARD_PLAN_INVALID`）、工具（如 `video_project`）、阶段或摘要中的字段。先用一个关键词，必要时清空搜索并刷新。版本和平台要看对应列。
3. 记录发生时间、版本、平台、工具、阶段、操作、状态、错误码和脱敏摘要。点「查看行为」检查同一匿名安装实例前后的事件。时间相邻不能证明属于同一任务。
4. 结合[错误摘要解读](analytics.md#从上报判断原因)判断排查方向。向他人反馈时只提供必要的脱敏字段，不附完整设备标识、登录凭据或原始响应。

## 按版本批量拉取

将以下代码保存到仓库外的 `pull_errors.py`，在交互终端运行。只需 Python 3 标准库。示例查询最近 7 天的 `video_project` 报错，并在本机精确筛选版本。将示例版本换成要查的版本，省略 `--version` 可比较所有版本，省略 `--keyword` 可查询全部报错。

```sh
# macOS
python3 pull_errors.py --days 7 --version 4.6.90 --keyword video_project
# Windows PowerShell
py -3 pull_errors.py --days 7 --version 4.6.90 --keyword video_project
```

密码在终端隐藏输入，登录令牌只保留在进程内。默认只打印按版本、平台、工具和错误码分组的事件数。加 `--details` 可逐条查看脱敏摘要。不要将密码或令牌写入命令行、脚本或仓库。需要保存结果时只放在受控的本地目录。

```python
import argparse
import getpass
import json
import sys
from collections import Counter
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

BASE = "https://ai.mybfs.cn/api/v1/admin"

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

http = build_opener(NoRedirect)

def request(path, *, body=None, token=None):
    headers = {"Accept": "application/json"}
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    if token:
        headers["Authorization"] = "Bearer " + token
    req = Request(BASE + path, data=data, headers=headers)
    try:
        with http.open(req, timeout=30) as response:
            result = json.load(response)
    except HTTPError as exc:
        raise SystemExit(f"HTTP {exc.code}，查询未完成，请勿使用部分结果")
    except (URLError, TimeoutError, ValueError):
        raise SystemExit("连接失败或响应格式异常，查询未完成")
    return result.get("data", result)

def errors(token, days, keyword):
    params = {"days": days, "limit": 200}
    if keyword:
        params["keyword"] = keyword
    cursors, seen = set(), set()
    while True:
        page = request("/analytics/errors?" + urlencode(params), token=token)
        for item in page["items"]:
            if item["id"] not in seen:
                seen.add(item["id"])
                yield item
        if not page["has_more"]:
            return
        cursor = page.get("next_cursor")
        if not cursor or cursor in cursors:
            raise SystemExit("分页游标缺失或重复，查询未完成")
        cursors.add(cursor)
        params["cursor"] = cursor

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--keyword", default="")
    parser.add_argument("--version")
    parser.add_argument("--details", action="store_true")
    args = parser.parse_args()
    if not 1 <= args.days <= 90 or len(args.keyword) > 120:
        parser.error("days 为 1–90，keyword 最长 120 字符")
    if not sys.stdin.isatty():
        parser.error("请在交互终端登录")
    login = request("/login", body={
        "username": input("控制台用户名：").strip(),
        "password": getpass.getpass("控制台密码："),
    })
    counts = Counter()
    fields = ("version", "platform", "tool", "error_code")
    details = fields + ("received_at", "occurred_at", "stage", "action", "status", "error_detail")
    for row in errors(login["token"], args.days, args.keyword):
        if args.version and row.get("version") != args.version:
            continue
        counts[tuple(row.get(k) or "-" for k in fields)] += 1
        if args.details:
            print(json.dumps({k: row.get(k) for k in details}, ensure_ascii=False))
    print("事件数", *fields, sep="\t")
    for key, count in counts.most_common():
        print(count, *key, sep="\t")
    print("筛选后事件总数", sum(counts.values()))

if __name__ == "__main__":
    main()
```

## 接口和计数口径

以下路径相对于 `https://ai.mybfs.cn/api/v1`。插件向 `/analytics/events` 和 `/analytics/outcomes` 写入数据。排查报错只需登录和只读查询，无需重新触发生成、补发事件或直连数据库。

| 请求 | 用法 |
| --- | --- |
| `POST /admin/login` | JSON 请求体含 `username` 和 `password`。取响应的 `token`，后续请求使用 `Authorization: Bearer <token>`。若响应包在 `data` 中，先取出该层。 |
| `GET /admin/analytics/errors` | `days` 默认 30，范围 1–90。每页 `limit` 默认 50，范围 1–200。页码 `page` 从 1 开始。`keyword` 最长 120 字符，匹配错误码、摘要、工具或阶段，忽略大小写。 |
| `GET /admin/analytics/installations/{device_id}/activity` | 使用明细中的完整 `device_id`（64 位小写十六进制），不能用行 `id` 或展示用短标识。传 `page` 和 `size`（1–100），按发生时间倒序返回该实例的行为。此接口没有 `days` 筛选。 |

- **时间**按服务端接收时间 `received_at` 倒序。`days=1` 从北京时间当天零点算起，其他值从当前时间向前滚动对应天数。页面显示的 `occurred_at` 是客户端发生时间，延迟上报时两者可能跨天。
- **范围**只包括 `tool_finished` 和 `outcome_finished` 中状态为 `failed`、`timeout` 或错误码非空的记录。缺失错误码显示为 `other`。无错误码的 `unknown` 不计入。统计页聚合、安装失败和服务端 HTTP 日志各有不同口径。
- **分页**首请求不传游标。只要 `has_more` 为真，就把 `next_cursor` 原样作为下一次的 `cursor`，保持天数、关键词和每页条数不变。不要同时递增页码。拉取期间仍会有新事件，`total` 可能变化，且不含本机版本筛选。重复拉取时按行 `id` 去重。
- **解读**一条记录代表一次事件。一个操作可能产生多条事件，匿名安装实例也不能直接换算成用户人数。复查时写清查询时间、窗口、版本、筛选条件和样本量，可参考[历史复查记录](error-review-2026-12-14.md)。

## 查不到时

- **401** 检查控制台账号或重新登录。**422** 核对参数范围，失效或损坏的游标从第一页重新获取。**429** 等待限流解除，勿循环登录。
- **列表为空** 先去掉关键词和版本筛选，扩大时间范围。确认是开启使用统计的正式发布包。`npm run install:local` 本地包即使显示正式版本号也不上报。网络失败、插件退出和历史清理都可能导致数据缺失。
- **摘要为空** 旧协议可能缺少阶段、操作或详细字段。服务端只保留受限摘要，无法还原原始堆栈、提示词或文件内容。需要进一步定位时，另取经授权、脱敏的本机日志。

维护时对照本仓库 `src/platform/telemetry/reporter.ts` 和 MetaOnticVideoService 仓库的 `backend/app/api/v1/analytics.py`、`backend/app/services/analytics_service.py`（`recent_errors`）、`frontend/src/views/PluginErrorsView.vue`。服务端接口核对基线为 `d3ee080`。
