# 安装与双端验收

## macOS

打开 `dist/` 中的 DMG，把 Evan 拖到“应用程序”，然后启动。也可以解压 Mac ZIP 后打开 Evan.app。通用包包含 Apple Silicon 和 Intel 两种架构。

分支构建是测试包。正式分发前需核对 Developer ID 签名、时间戳和 Apple 公证状态。

### 用 Xcode 准备 Mac 公证

已配置 Developer ID Application 和 Xcode 开发者账号时，可以把签名和公证分开。以下示例用一个新的构建目录，保留之前的归档和安装包。

```sh
out=dist/companion-0.2.6
npm run release:mac -- --config.directories.output="$out" --config.mac.notarize=false
python3 scripts/prepare-mac-archive.py "$out/mac-universal/Evan.app" "$out/xcode"
```

脚本检查应用标识、版本、双架构、签名、加固运行时和时间戳。它会在新的本地目录生成 `Evan.xcarchive`、`export.plist` 和 `upload.plist`。签名信息留在本机。使用 `export.plist` 可先在本地导出，脚本本身不会上传应用。

取得上传授权后，才用 Xcode 将归档提交给 Apple 公证。

```sh
xcodebuild -exportArchive -archivePath "$out/xcode/Evan.xcarchive" \
  -exportOptionsPlist "$out/xcode/upload.plist" -exportPath "$out/xcode/upload"
```

上传完成后等待 Apple 审核。取本次归档中 `Submissions` 下对应的 `Evan.app`，用 `ditto` 复制到新的交付目录。在该副本上执行 `xcrun stapler staple` 和 `xcrun stapler validate`，再用 `codesign --verify --strict --deep` 和 `spctl --assess --type execute --verbose=4` 核验。Gatekeeper 应返回 `accepted` 和 `Notarized Developer ID`。将附票据的应用打包为 ZIP，重新解压并复查签名、票据和启动行为。构建时生成的原始 DMG 和 ZIP 需要各自核验。

## Windows x64

- 安装版：打开 `dist/` 中的 `Evan Setup 0.2.6.exe`，按向导选择安装目录。
- 免安装版：把 `Evan-0.2.6-win.zip` 完整解压到一个文件夹，再打开里面的 `Evan.exe`。不要只从 ZIP 中单独取出 EXE，旁边的资源文件需要一起保留。

分支 CI 生成未签名的 Windows 测试包。Windows 的运行结果须在 Windows 环境单独验证。

### 安装与升级检查

GitHub 托管的临时 Windows 环境会从 `6b29fab` 构建 Electron 版 0.1.0 安装包，安装到含空格的自定义目录，再运行当前版本的安装包。脚本检查升级是否保留原路径与测试偏好，并核对程序版本、应用内容、卸载注册项和快捷方式。随后测试卸载、全新安装、再次卸载和 ZIP 解压运行。旧版原生 EvanJoDesktopPet 与当前 Electron 项目是不同应用，不在此升级测试范围内。

全新安装、从旧版升级和 ZIP 解压后的程序分别以 100%、125% 和 150% 的模拟显示缩放启动。测试使用临时配置，不启用系统登录项。这里只检查静默安装，交互式向导、真实多屏和开机登录仍需实机确认。

### Windows 发行签名

在已有代码签名配置的 Windows 环境中运行 `npm run release:win`。构建成功后，在 PowerShell 7 下执行 `./scripts/verify-windows-signature.ps1`。检查要求安装包和主程序具有受信任的 Authenticode 签名、时间戳和相同的签名证书，并核对 ZIP 内的主程序和资源包 `resources/app.asar` 与已验证的文件完全一致。可用 `-Dist` 指定构建输出目录。仅对明确未签名的测试构建使用 `-Preview`，该模式不提供发行签名验收。

## 使用

点击小人会回应，按住拖动可换位置，右键可以选择动作。菜单栏／系统托盘中的两点红眉图标可找回隐藏的小人。

[陪伴设置](companion-0.2.md)与暂停状态会在重启后保留。休息、隐藏及临时动作只在本次运行生效。想结束程序时，从托盘菜单选择“退出 Evan”。

## 两端实机检查

每个系统分别记录系统版本、显示缩放及通过／未通过结果：

- 启动后透明显示，大小合适，托盘图标可操作；再次启动能找回已有的小人。
- 红眼、长发、两枚分开的红蛾眉保持一致，无嘴。只有原有两条圆短腿，翅尖轻动。
- 按住走动中的角色，先小幅移动再快速松手。检查落点和抓取点一致，没有额外触发点击回应。再次按住拖动，切到其他应用，确认角色放下并让出点击。
- 在屏幕上连续走动，到边缘减速转向；拖动后能从新位置继续走动。
- 暂停后画面和位置不变；关闭“偶尔自动散步”后停在原地。
- 退出并重新打开，位置、大小、活跃度、互动气泡、走动和暂停设置恢复。
- 在已安装的应用中检查「开机自启动」与系统登录项一致。经设备所有者同意后测试重新登录，并恢复原设置。
- 点击、拖动、17 种动作、休息及隐藏／显示均可正常使用。
- 在副屏和不同缩放下拖动后仍可操作；拔掉副屏后小人回到可见区域。

自动检查：在对应系统、Node.js 24 环境中执行 `npm ci`、`npm test`、`npm run smoke`。打包后执行 `npm run smoke:packaged`。GitHub Actions 会分别在 macOS 和 Windows 中完成这些步骤，检查通过后上传安装包。
