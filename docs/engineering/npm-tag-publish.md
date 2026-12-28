# MetaOnticVideo 正式标签发版规范

本仓库唯一的正式发版流程从已合入 master 的版本提交推送一个新的正式标签。GitHub Actions 构建一次，同一份安装包通过 Windows、macOS 的安装和升级测试后，先发布 GitHub Release，再通过 npm Trusted Publishing 上传 npm，最后更新 master 的市场索引。项目无需保存长期 npm Token。

## 发版清单

### 版本提交前

- [ ] 确认已获发版授权。比较 npm 最新正式版、远端标签、GitHub Release 和 master。若上次发布未完成，先按[失败阶段恢复](#失败阶段恢复)处理。
- [ ] 汇总上次正式版以来的所有用户可感知变化。按[仓库约定](../../AGENTS.md)先展示 100 字以内的说明，仅列新增和优化。整版仅涉及文档、测试或发布流程时，不主动发版。用户明确要求发布时先确认措辞。
- [ ] 按[版本号规则](versioning.md)同步包版本、`releaseNotes.version`、发布时间、锁文件两处根版本和 CHANGELOG，确保 `prerelease: false`。复核安装入口与本地操作指南，指南、PDF 和配图不提交。
- [ ] 使用 Node 22 执行下列检查，再完成[只读预检](#只读预检)。任一步失败都应先处理，不能跳过检查打标签。

```bash
set -euo pipefail
npm ci
npm run check:repo
npm run build
node --test tests/*.test.mjs
npm pack --dry-run
git diff --check
git diff --cached --check
```

### 创建正式标签

- [ ] 确认版本提交已合入 master，工作区干净，目标标签尚不存在，提交不含本机发布标记。按[打标签步骤](#有明确发版授权时)执行一次。
- [ ] 若使用 GitHub 网页创建 Release，选择 master 和全新标签 `vX.Y.Z`，核对目标提交，使用相同的更新说明，保持正式版。网页可能先显示 Release，附件由流水线在双平台检查通过后补齐。不要再从命令行重复推送。
- [ ] 核对标签指向的提交和 Actions 运行，跟进[六个任务](#发版验收)。常规发布不为分支放行，不更换 OIDC 绑定。

### 发布完成后

- [ ] 执行[发布后复核](#发布后复核)，填写[验收记录](#验收记录模板)。向用户提供 GitHub Release、npm 版本和 Actions 链接，明确未验证范围。只有完成所有验收项后才报告发布成功。
- [ ] 参考[4.6.97 实测记录](release-4.6.97.md)。macOS 排队期间不重复触发。若排队取消且整次运行已失败，选择 **Re-run failed jobs**，沿用原成品和已通过的平台结果。

## 首次配置

1. 在 GitHub 仓库 Settings → Environments 创建 `npm-publish`。Deployment branches and tags 只允许正式标签，保留两条 Tag 规则 `v[0-9].[0-9].[0-9]` 和 `v[0-9].[0-9].[1-9][0-9]`，不允许普通分支。在 Rulesets 限制正式标签的创建者，禁止更新和删除。需要全自动时不要启用人工审批。
2. 以包维护者身份打开 [npm 包设置](https://www.npmjs.com/package/dsh-metaontic-video/access)，在 Trusted Publisher 中选择 GitHub Actions，填写下表并允许直接发布。为自动更新 latest 开启 `Allow npm dist-tag`。工作流文件名区分大小写，只填文件名。
3. GitHub Actions 需要能创建 Release，市场索引任务需要能正常推送 master。若分支保护要求 PR，保留保护并单独审核索引变更。npm 发布不依赖市场写入权限。

| npm 配置 | 值 |
| --- | --- |
| Organization or user | `wxsimon2022` |
| Repository | `dsh-metaontic-video` |
| Workflow filename | `publish.yml` |
| Environment name | `npm-publish` |

仅 npm-publish 与 finalize 申请 OIDC，使用 GitHub 托管的 Linux runner、Node 22（至少 22.14.0）和 npm 11.21.3。构建与安装检查同样使用 Node 22。详见 [npm 官方说明](https://docs.npmjs.com/trusted-publishers/)。

保存后核对 `Allow npm publish` 与 `Allow npm dist-tag`。若显示 Pending validation，在 npm 页面给出的期限内完成一次已授权的真实发布并回查状态。权限保存、预检及 dry-run 均不能证明 OIDC 已通过真实认证。不要为验证自行发版。

## 只读预检

在仓库根目录使用 Bash。先查看 [发布记录](https://github.com/wxsimon2022/dsh-metaontic-video/actions/workflows/publish.yml)、已有 Release 和 npm 审核状态。以下命令不推送标签或上传成品。

```bash
set -euo pipefail
VERSION=$(node -p 'require("./package.json").version')
TAG="v$VERSION"
node --version
npm --version
node --test tests/tag-npm.test.mjs
node scripts/validate-release.mjs
npm view dsh-metaontic-video dist-tags --registry=https://registry.npmjs.org/ --prefer-online
git ls-remote --tags origin "refs/tags/$TAG"
node scripts/tag-npm.mjs preflight "$TAG"
```

若已有双平台验证过的成品，将原文件置于 `dist/`，与原运行记录的 SHA-256 比对后执行以下检查。使用绝对路径，避免 npm 将包路径解析为 Git 仓库。无需重新打包。

```bash
ARCHIVE="$PWD/dist/metaontic-video-$VERSION.tgz"
node scripts/tag-npm.mjs state "$TAG"
npm publish "$ARCHIVE" --dry-run --ignore-scripts --access public --tag latest --registry=https://registry.npmjs.org/
```

| state 结果 | 含义与操作 |
| --- | --- |
| `publish` | 官方源未见目标版本。先排除待审核、上传结果不明和已有标签，不能据此直接重传。 |
| `promote` | 同版本成品已公开且摘要相同，latest 落后一版。只处理 finalize。 |
| `published` | 版本、摘要和 latest 已一致。核对市场索引。 |
| 报错 | 停止并查明注册表、版本进位、包身份或完整性问题。 |

## 有明确发版授权时

先核对 [版本进位](versioning.md) 和 npm 官方源的 latest。按项目发版约定完成发布说明、CHANGELOG、安装链接和版本核对，提交 `package.json` 的 version、releaseNotes 与 `package-lock.json` 根版本的同步变更。等合入 master 后，确认工作区干净，在仓库根目录运行以下命令。不会根据标签自动改写源码版本。

```bash
set -euo pipefail
test -z "$(git status --porcelain)"
git switch master
git pull --ff-only origin master
test -z "$(git status --porcelain)"
TAG="v$(node -p 'require("./package.json").version')"
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/master)"
REMOTE_TAG=$(git ls-remote --tags origin "refs/tags/$TAG")
test -z "$REMOTE_TAG" || { echo "远端标签已存在，检查原发布记录"; exit 1; }
node scripts/tag-npm.mjs preflight "$TAG"
node --input-type=module -e 'import {publicReleaseNotes} from "./scripts/release.mjs"; import {readFileSync} from "node:fs"; const p=JSON.parse(readFileSync("package.json")); process.stdout.write(publicReleaseNotes(p.version,p.releaseNotes.items))' | git tag -a "$TAG" -F -
git push origin "refs/tags/$TAG"
```

一次只推一个新标签。普通分支、移动或删除标签、预发布标签、手动镜像和仅验证任务不会触发 npm 上传。不要使用带 `Release-Source: local` 标记的提交，工作流会跳过自动上传。Gitee 镜像独立于正式发版，按需通过 `sync-gitee` 复用原成品。

## 发版验收

在 `docs/engineering/release-<版本>.md` 记录标签与提交、Actions 链接、成品摘要、各阶段结论和市场提交。尚未完成的项目明确记录为待处理。

| 任务 | 通过条件 |
| --- | --- |
| prepare → platform-install | 构建、测试、打包成功，记录 SHA-256。同一成品通过 Windows 和 macOS 安装及升级检查。 |
| release | GitHub 正式版说明正确，下载附件与原成品 SHA-256 相同。已有同名附件不覆盖。 |
| npm-publish | 重新下载并验证附件，使用 OIDC 上传一次。若相同版本与摘要已公开，跳过上传。 |
| finalize | 再次核对附件，等待官方源公开，核对 SHA-512。仅在目标为紧邻下一版且不存在更高正式版时，再次查询后按需更新 latest。 |
| market | 回读 GitHub master 的 `market/index.json`，确认包名、首项版本、`dist-tags.latest` 和 `source.type: npm`。 |

## 发布后复核

在目标版本的仓库根目录执行。将已核对 SHA-256 的 Release 原附件放入 `dist/`，保留原文件名。以下命令使用 npm 官方源校验 SHA-512 和 latest，再从 GitHub 回读 master 的市场索引，输出最近修改索引的提交。执行前确认 origin 指向本项目的 GitHub 仓库。

```bash
set -euo pipefail
VERSION=$(node -p 'require("./package.json").version')
TAG="v$VERSION"
test -f "dist/metaontic-video-$VERSION.tgz"
node scripts/tag-npm.mjs verify "$TAG"
git fetch origin refs/heads/master
MASTER=$(git rev-parse FETCH_HEAD)
git show "${MASTER}:market/index.json" | node -e '
  const index = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const pkg = index.plugins.find(p => p.name === "dsh-metaontic-video");
  const first = pkg?.versions?.[0];
  const version = process.argv[1];
  if (first?.version !== version || first.source?.type !== "npm" ||
      pkg["dist-tags"]?.latest !== version) {
    throw Error("远端市场版本、latest 或安装来源不一致");
  }
  console.log(pkg.name, version, "npm", "市场索引通过");
' "$VERSION"
git log -1 --format='%H %s' "$MASTER" -- market/index.json
```

验收记录至少包含标签和提交、Actions 运行链接、双平台结果、Release 附件名与 SHA-256、npm 公开版本与 SHA-512 校验结果、latest、市场提交及回读结果。只有通过全部阶段才能报告标签发布完成。国内镜像传播单独记录。

## 验收记录模板

复制到 `docs/engineering/release-<版本>.md`，按实际结果填写。不要把检查日志写进公开更新说明。

```markdown
# vX.Y.Z 发布核对

- 基线、目标标签与提交：
- 用户更新说明：
- 本地构建、测试结果与未验证范围：
- Actions 运行链接、重试原因和结果：
- Windows / macOS 安装升级结果：
- GitHub Release 链接、附件名、SHA-256：
- npm 版本链接、SHA-512 比对结果、latest：
- 市场提交、首项版本、source.type、dist-tags.latest：
- 验收结论及剩余事项：
```

## 失败阶段恢复

先区分两个状态。可信发布者显示 `Valid` 表示 OIDC 绑定已验证。若 npm Versions 中目标版本显示 `Validating`，表示该版本仍在自动审核，公开查询可能暂时返回 404。此时等待 finalize，禁止再次上传或重新打标签。

- **构建或安装检查失败**：定位原运行的失败任务。排队或服务故障恢复后重跑失败任务，两平台都通过后继续。
- **Release 已有、上传未确认**：先核对 npm Versions、审核状态及原运行日志。仅对明确未接收且原工作流可用的瞬时故障重跑失败任务。上传结果不明时不重传。
- **审核延迟或 latest 未更新**：确认权限与公开成品后只重跑 finalize。摘要不符、有更高版本或版本跳号时停止，禁止回退 latest。
- **仅市场失败**：只重跑 market。若分支保护要求 PR，运行 `npm run market:index` 并审核索引差异，合入后回读。无需再次发布。
- **原标签脚本有缺陷**：重跑使用原提交的工作流。记录原标签、附件摘要、失败点和官方源状态，另行确认恢复方案。禁止移动标签、覆盖附件、跳号、擅自放宽部署权限或改用本机上传。
