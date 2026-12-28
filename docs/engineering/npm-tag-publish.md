# 推送正式标签自动发布 npm

普通发版从已合入 master 的版本提交推送一个新的正式标签。GitHub Actions 构建一次，同一份安装包通过 Windows、macOS 的安装和升级测试后，先发布 GitHub Release，再通过 npm Trusted Publishing 上传 npm，最后更新 master 的市场索引。项目无需保存长期 npm Token。

## 首次配置

1. 在 GitHub 仓库 Settings → Environments 创建 `npm-publish`。Deployment branches and tags 只允许正式标签，例如添加 Tag 规则 `v*.*.*`。在 Rulesets 限制正式标签的创建者，禁止更新和删除。需要全自动时不要启用人工审批。
2. 以包维护者身份打开 [npm 包设置](https://www.npmjs.com/package/dsh-metaontic-video/access)，在 Trusted Publisher 中选择 GitHub Actions，填写下表并允许直接发布。为自动更新 latest 开启 `Allow npm dist-tag`。工作流文件名区分大小写，只填文件名。
3. GitHub Actions 需要能创建 Release，市场索引任务需要能正常推送 master。若分支保护要求 PR，保留保护并单独审核索引变更。npm 发布不依赖市场写入权限。

| npm 配置 | 值 |
| --- | --- |
| Organization or user | `wxsimon2022` |
| Repository | `dsh-metaontic-video` |
| Workflow filename | `publish.yml` |
| Environment name | `npm-publish` |

仅 npm-publish 与 finalize 申请 OIDC，使用 GitHub 托管的 Linux runner、Node 22（至少 22.14.0）和 npm 11.21.3。构建与安装检查同样使用 Node 22。详见 [npm 官方说明](https://docs.npmjs.com/trusted-publishers/)。

## 有明确发版授权时

先核对 [版本进位](versioning.md) 和 npm 官方源的 latest。按项目发版约定完成发布说明、CHANGELOG、安装链接和版本核对，提交 `package.json` 的 version、releaseNotes 与 `package-lock.json` 根版本的同步变更。等合入 master 后，确认工作区干净，在仓库根目录运行以下命令。不会根据标签自动改写源码版本。

```bash
set -e
git switch master
git pull --ff-only origin master
test -z "$(git status --porcelain)"
TAG="v$(node -p 'require("./package.json").version')"
node scripts/tag-npm.mjs preflight "$TAG"
node --input-type=module -e 'import {publicReleaseNotes} from "./scripts/release.mjs"; import {readFileSync} from "node:fs"; const p=JSON.parse(readFileSync("package.json")); process.stdout.write(publicReleaseNotes(p.version,p.releaseNotes.items))' | git tag -a "$TAG" -F -
git push origin "refs/tags/$TAG"
```

一次推一个新标签。普通分支、移动或删除标签、预发布标签、手动镜像和仅验证任务不会触发 npm 上传。旧版本机发版命令在提交中写入 `Release-Source: local`，沿用本机草稿和原渠道逻辑。同一版本只用一种方式。直接推标签不会调度 Gitee，需要镜像时单独运行已有的 sync-gitee 工作流。

## 验收和恢复

- 在 Actions → publish 查看双平台检查、Release、npm-publish、finalize 和 market。核对 `npm view dsh-metaontic-video dist-tags.latest --registry=https://registry.npmjs.org/`，以及市场索引首项的版本和 npm 来源。
- GitHub Release 已存在而 npm 失败时，核对 OIDC 绑定和官方源后使用 Re-run failed jobs。任务重新下载已验收附件并核对 SHA-256。同版本已是 latest 且 SHA-512 相同则跳过上传。不同内容、版本跳号或 latest 已前进都会停止。不要移动标签或覆盖成品。
- npm 接收上传后，由 finalize 下载原附件并复核 SHA-256，再等待公开版本并核对 SHA-512。仅在最新正式版没有前进且目标为紧邻下一版时，通过 OIDC 提升 latest。确认 latest 和完整性后再更新市场。审核超时或 dist-tag 权限不足时，处理后只重跑失败的 finalize，不重传包。
- 重跑使用原标签中的工作流，新版脚本无法修复历史运行。不要移动原标签。
- 市场提交失败只重跑 market。若 master 禁止直接写入，运行 `npm run market:index`，检查首项后通过 PR 提交 `market/index.json`。无需重新发布 npm。
