# Evan 桌面小人

重新设计的 Evan：红眼、深色长发、眼睛上方两枚红色蛾眉。macOS 与 Windows 使用同一套代码和角色素材。

**行为设计尚未定稿。** 当前为可运行原型；先按 [状态与切换逻辑草案](docs/pet-states.md) 确认日常节奏、触发、打断和恢复规则。文档区分用户已明确的要求与现有代码默认值，构建通过不等于设计已确认。

## 开发

安装 Node.js 24 LTS，然后在项目目录运行（macOS 终端、Windows PowerShell 均可）：

```sh
npm ci
npm start
```

默认原地陪伴，只保留眨眼、翅尖轻动和低频特殊动作。点击小人会回应，拖动可以摆放，右键打开菜单。菜单栏／系统托盘两点红眉可把 Evan 放到最近安全空位；没有空位就继续隐去，不会强制盖住工作窗口。角色透明空白按实际像素穿透鼠标，实体部分仍可点击和拖动。窗口位置、“偶尔自动散步”和“暂停动画”保存在系统应用数据目录，重启后恢复，不写入仓库。

保留 17 个动作片段，包括视频中的敲锣与骷髅头杆子。右键“做个动作”可逐个查看；手动选“走一走”只散步一次。主动勾选“偶尔自动散步”后，才会低频走约三秒，随后回到待机；不再在每次回应后插入走路。勾选“暂停动画”可冻结自动动画与计时，但手动互动仍有例外，详见状态草案。所有表情无嘴，无眯眼笑脸。

散步能力仍覆盖当前屏幕整个工作区，可上下、斜向移动，绕开工作窗口。默认不开自动散步，旧版默认开启的设置会迁移为关闭；用户重新勾选后才保存开启。点击和放下不再临时豁免窗口保护。只读取窗口位置和尺寸，不读取标题、正文、输入内容或截图。详见 [安静陪伴与输入保护](docs/quiet-companion-v13.md)。

切换窗口盖住 Evan 时，有空位就保持可见走到最近出口，到位后停下；途中鼠标穿透，不抢输入。无空位或已暂停时仍隐去。让路不会开启自动散步，详见 [窗口让路规则](docs/yield-companion-v14.md)。

v16 调整走停和卡顿，站立与移动共用原角色朝向和完整腿。眨眼只动眼部，持杆在握点轻摆，敲锣使用原版完整姿势。[动画打磨与实测记录](docs/animation-polish-v16.md)

走路时两条完整短腿沿行进方向交替迈步。按住角色会逐渐收步，开始拖动后轻轻提起，松手后回到站姿。走路、悬空和落地共用同一套分层角色。[动作与过渡](docs/motion.md)

角色保持原版圆头短腿，直接轻摆原有的两条腿，不添加脚掌、脚趾或脚底。桌面显示已整体缩小 20%。

移动外观正在做 A/B 对比：`npm run compare:movement` 打开独立实验会话，右键“移动方式对比”切换翅膀轻摆移动、新腿交替走动和旧腿部节奏回看。[v9 腿部修图](docs/generated-legs-v9.md) 只替换两条完整圆短腿；[v8 分层修正](docs/layered-movement-v8.md) 已去掉通用全身起伏／缩放，把衣纹归回固定前景。两种方案尚未定稿，[v7 对比记录](docs/movement-comparison.md) 保留。

对比会话中的“持续观察走动”默认关闭，按日常队列走走停停；仅在需要检查步态时手动开启。

## 检查与打包

```sh
npm test
npm run smoke
```

`smoke` 会使用独立的临时配置创建真实桌面窗口，检查动作素材、全部状态、点击回应、暂停／隐藏恢复、休息与实际走动，随后自动退出，不影响日常使用的设置或已运行的小人。截图保存在系统临时目录 `evan-motion-smoke/`。

在 Mac 上执行 `npm run build:mac`，生成支持 Apple Silicon 和 Intel 的通用 DMG、ZIP。在 Windows 上执行 `npm run build:win`，生成 x64 安装程序及免安装 ZIP。产物在 `dist/`。`npm run pack` 可以先生成当前系统的应用目录；打包后执行 `npm run smoke:packaged`，检查当前系统的实际应用。

`.github/workflows/build.yml` 在推送 main、codex 分支、PR 或手动触发时，分别使用 macOS 和 Windows runner 执行单元测试、源码启动检查、打包及打包后启动检查，再上传构建附件。检查必须收到完整通过标记并正常退出。

可在 [新版分支的构建记录](https://github.com/elizabethbrunette21/EvanJoDesktopPet/actions/workflows/build.yml?query=branch%3Acodex%2Fevan-cross-platform) 下载通过检查的 Mac 通用包和 Windows x64 包。启动检查分别验证正常动画与减弱动态效果。

当前为未签名开发版本；正式分发前仍需配置 macOS 签名／公证及 Windows 代码签名。Windows ARM64 尚未列入构建目标。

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

新版位于 `codex/evan-cross-platform` 分支。开发备份、原始视频及历史文档提到的部分预览保存在本地。

原仓库的 [代码许可证](LICENSE) 与 [角色素材许可](ASSET_LICENSE.md) 原样保留；角色素材包括本分支 `assets/`、`docs/references/` 与 `output/` 中的视觉内容，独立于代码许可证。

角色说明见 [docs/character.md](docs/character.md)，技术约定见 [docs/architecture.md](docs/architecture.md)。
