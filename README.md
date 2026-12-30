# Evan 桌面小人

**[食祚君 0.2.0 使用说明](docs/companion-0.2.md)**　右键打开「陪伴设置」，可调整大小、日常活跃度、互动气泡和登录时启动。默认原地陪伴，开启「偶尔自动散步」后才会自主散步。

重新设计的 Evan：红眼、深色长发、眼睛上方两枚红色蛾眉。macOS 与 Windows 使用同一套代码和角色素材。

## 开发

安装 Node.js 24 LTS，然后在项目目录运行（macOS 终端、Windows PowerShell 均可）：

```sh
npm ci
npm start
```

点击时他会看向你、听你说话或挥手。按住拖动可换位置。透明区域支持鼠标穿透。工作窗口挡住他时，他会尝试走到附近空位，无处可去时暂时隐去。菜单栏或托盘里的两点红眉可以找回他。

右键「做个动作」可以查看 17 个片段，包括敲锣和持杆。打断散步、敲锣或持杆时，他会先回应，再接着做原来的事。系统开启减弱动态效果时会保持静态。保留原版圆头短腿比例，走路直接摆动两条完整短腿。

## 检查与打包

```sh
npm test
npm run smoke
```

`smoke` 会使用独立的临时配置创建真实桌面窗口，检查动作素材、全部状态、点击回应、暂停／隐藏恢复、休息与实际走动，随后自动退出，不影响日常使用的设置或已运行的小人。截图保存在系统临时目录 `evan-motion-smoke/`。

在 Mac 上执行 `npm run build:mac`，生成支持 Apple Silicon 和 Intel 的通用 DMG、ZIP。在 Windows 上执行 `npm run build:win`，生成 x64 安装程序及免安装 ZIP。产物在 `dist/`。`npm run pack` 可以先生成当前系统的应用目录；打包后执行 `npm run smoke:packaged`，检查当前系统的实际应用。

`.github/workflows/build.yml` 在推送 main、codex 分支、PR 或手动触发时，分别使用 macOS 和 Windows runner 执行单元测试、源码启动检查、打包及打包后启动检查，再上传构建附件。检查必须收到完整通过标记并正常退出。

从 [双端构建记录](https://github.com/elizabethbrunette21/EvanJoDesktopPet/actions/workflows/build.yml) 选择对应分支和提交，下载测试附件。启动检查分别验证正常动画与减弱动态效果，日常使用会遵循系统偏好。

分支构建不使用发行证书。正式分发前须核验 Mac 签名与公证及 Windows 签名和时间戳。Windows ARM64 尚未列入构建目标。

安装方法与两端实机检查见 [安装与验收](docs/install-and-check.md)，已完成的本机检查见 [验证记录](docs/validation.md)。

## 目录

```text
src/                         两端共用的桌面壳、互动与显示逻辑
assets/characters/evan/       两端共用的透明角色素材
assets/tray.png              两点红眉托盘图标
docs/                        角色设定、生成提示词与架构决策
test/                        窗口坐标与异常数据检查
.github/workflows/build.yml  双系统构建
RESTORE.txt                  旧项目的原始恢复说明，原样保留
```

这次从本目录重新建立共享实现，新版放在原仓库的 `codex/evan-cross-platform` 分支，原主分支和备份保留。大体积原始视频保留在原位置，不提交进仓库。

原仓库的 [代码许可证](LICENSE) 与 [角色素材许可](ASSET_LICENSE.md) 原样保留；角色素材包括本分支 `assets/`、`docs/references/` 与 `output/` 中的视觉内容，独立于代码许可证。

角色说明见 [docs/character.md](docs/character.md)，技术约定见 [docs/architecture.md](docs/architecture.md)。
