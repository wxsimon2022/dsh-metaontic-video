# v4.6.97 发布核对

基线为 v4.6.96。本次按明确授权验证 GitHub 正式标签发布链路，无插件业务功能变化。

## 优化

- 新版安装包发布后会自动核对版本和文件完整性，再同步到插件市场。

## 发布前检查

- Node 22.24.0、npm 11.21.3。锁定依赖安装、构建与类型检查通过，1,411 项测试全部通过。
- 版本、锁文件、更新说明及官方源进位校验通过。预检包的版本和说明一致，绝对路径 npm dry-run 通过。正式附件使用 Actions 构建并通过双平台检查的成品。
- 安装入口仍使用原包名，无用户操作变化。未进行桌面实机安装或付费生成。

## 正式标签验收通过

- [v4.6.97](https://github.com/wxsimon2022/dsh-metaontic-video/releases/tag/v4.6.97) 指向 `1183c1e1c9c93a3daa1d02bb3b0b41289fb96248`。[同一条发布运行](https://github.com/wxsimon2022/dsh-metaontic-video/actions/runs/52232693888) 的 prepare、platform-install、release、npm-publish、finalize、market 全部成功。macOS 首次排队时被取消，重跑失败任务后通过，Windows 与 macOS 验证同一份成品。
- 从 GitHub Release 回下载的 `metaontic-video-4.6.97.tgz` 与 Actions 成品逐字节一致。SHA-256 为 `2c1924b5b492fe1e6f8e5bf5f8ccf5c67880d8d7e0e064d3c6c3112802d75e3a`。
- npm 通过 OIDC 接收上传。用 Release 附件再次执行 `node scripts/tag-npm.mjs verify v4.6.97`，官方源 SHA-512 匹配，latest 为 `4.6.97`。
- [市场提交 b0a975a](https://github.com/wxsimon2022/dsh-metaontic-video/commit/b0a975a468f272d9253ebf263f63a2d38642c688) 已回读。包名为 `dsh-metaontic-video`，首项与 latest 均为 `4.6.97`，来源为 `npm`。全程未放行普通分支或修改发布权限。
