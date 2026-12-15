# 版本更新检测规范

状态：强制。适用于普通在线更新、侧栏更新提示、最低支持版本策略，以及后续新增的任何版本检测能力。

## 唯一来源

- 所有版本更新检测只能读取中国镜像源 `registry.npmmirror.com` 的 `latest` 清单。
- 不得检查 npm 官方源、Gitee/GitHub Release、仓库 `raw` 文件、contents API、其他镜像或第三方 CDN。
- Gitee 与 GitHub 的 `.tgz` 只作为手动安装备用入口，不得触发更新提示或参与版本比较。
- 新增检测能力必须复用 `src/shared/constants/plugin.ts` 的镜像地址与现有宿主接口，不得另写版本来源。

## 访问路径

- 浏览器只能通过宿主同源接口 `/api/metaontic-video/update-version` 读取镜像结果，不能直接请求镜像，规避跨域限制。
- 宿主与主进程可直接请求镜像，但必须设置超时、`cache: no-store`、公开只读请求头，且不携带用户凭据。
- 请求失败、超时、非 2xx、JSON 无效或状态不是 `ready` 时，必须返回不可用；不得回退到其他渠道。

## 清单契约

镜像 `latest` 清单必须同时满足：

- `name` 为 `dsh-metaontic-video`。
- `version` 为合法正式版 `X.Y.Z`。
- `releaseNotes.version` 等于 `version`，且 `releaseNotes.prerelease` 为 `false`。
- `dist.integrity` 非空。
- `updatePolicy` 存在时，必须通过策略校验，且 `minimum_version` 不高于 `version`。

从本规范实施后的下一个正式版起，正式包必须携带 `updatePolicy`。任一字段无效都视为不可安装正式版。

## 最低版本策略

- 策略来源为正式包 `package.json` 的 `updatePolicy`，随包进入镜像；`config/update-policy.json` 只保留为同内容副本。
- 仓库测试必须保证 `package.json.updatePolicy` 与 `config/update-policy.json` 完全一致。
- `revision` 必须单调递增；提高或撤销门槛都使用更大的 revision，不能倒退或删除字段。
- 浏览器经宿主同源接口读取策略；主进程直接读取镜像。两端使用同一套字段校验。
- 策略变更必须随新的正式版本发布。npm 同版本不可覆盖，不得只改仓库策略文件。
- 断网时保留最后一次已验证策略；首次离线且无缓存时不凭空封禁。

## 更新安装

- 只提示严格高于当前版本的正式版；不提供版本选择、同版本重装或降级。
- 已安装 npm 包必须调用宿主的 `updateBundle(package, version, { requestId })` 安装固定版本，不得调用 `installBundle`、不得先卸载。
- 设置页或工作台完成镜像检查后，发现更高正式版须先弹窗征求用户确认；只有确认后才调用安装接口。可选更新允许暂缓当前版本，最低版本策略不提供暂缓选项。只使用镜像返回的正式版版本号；用户确认后每个目标版本最多提交一次，通信结果不明时不得自动重放，仍保留手动更新入口。
- 通信结果不明时不得自动重放；`already-installed` 竞态必须重新读取安装状态和运行构建后再判定。
- 目录链接、旧 tgz、Git 来源不得在原位置直接替换；必须提示迁移并保留原配置和文件。

## 缓存与失效

- 普通更新检测缓存键为 `metaontic-video.update-check-v5`，有效期 6 小时。
- 修改检测来源、清单语义或状态机时必须升级缓存键，避免继续使用旧渠道结果。
- 更新成功后必须清除普通更新缓存；策略缓存只在成功校验新 revision 后替换。

## 验收要求

- 更新检测测试必须断言请求只访问 `/api/metaontic-video/update-version` 和 `registry.npmmirror.com`。
- 必须覆盖非 `ready`、正式版标记错误、缺失 integrity、策略无效、策略高于 latest、断网和缓存失效。
- 必须覆盖宿主 `updateBundle` 成功、失败恢复、通信不明、目标已安装和安装来源不可迁移。
- 合并前执行类型检查、构建和更新相关回归；发版仍须遵守双平台成品安装检查。

## 变更检查清单

1. 新增或修改版本检测时，先确认没有硬编码其他 registry、Release API 或 raw 地址。
2. 在更新模块中搜索 `registry.npmjs.org`、`api.github.com`、`Gitee Release`、`releases?per_page`、`raw/master`，结果必须为空。
3. 检查浏览器是否只走宿主同源接口，主进程是否只有镜像直连。
4. 检查 `updatePolicy` 与副本一致，revision 已递增，minimum_version 不高于镜像 latest。
5. 运行 `npm run typecheck`、`npm run build` 和 `tests/update-*.test.mjs`、`tests/release-channels.test.mjs`、`tests/settings-lifecycle.test.mjs`。
