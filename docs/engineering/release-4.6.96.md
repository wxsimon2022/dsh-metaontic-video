# v4.6.96 发布核对

基线为 v4.6.95。

MetaOnticVideo v4.6.96

优化
- 视频创作无需再选模式，按内容自动安排分镜，支持按需分阶段审核。视频生成和续拍的总时长上限统一为 180 秒。

## 验证范围

- 核对版本、锁文件、发布说明和正式标签进位，安装文档继续使用固定 npm 包名。
- 网页创建的 Release 缺少附件时，仅追加双平台验收的版本包。已有附件不覆盖。
- 全量构建测试、Windows 和 macOS 安装升级、npm 官方源与市场索引结果以本次 [发布流水线](https://github.com/wxsimon2022/dsh-metaontic-video/actions/workflows/publish.yml?query=branch%3Av4.6.96) 为准。未在本地安装或进行付费生成。
