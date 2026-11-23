# 抓起姿势遮挡修正 · v10

2026-11-19 更新。v17 用深色布料补回本版本留下的两个透明三角。[v17 修复记录](walk-grab-v17.md)

2026-11-18。用户指出抓起时衣摆与腿之间多了遮挡。来源是 `motion-v1/activities.png` 第 8 格原画中的两块浅色三角片，与 v9 走路腿部图层无关。

最终修正沿两块误画衣片的轮廓清透明，复用现有素材清理流程；不改变中央黑色花纹衣片、原圆腿、头脸、长发或抓起姿势。原 PNG 与旧应用保留。`output/grab-fix-v10/baseline-walk-rig-v9.mjs` 保存修正前的清理配置。

使用内置 imagegen 试做了修图候选，保存在 `output/grab-fix-v10/dragged-generated-candidate.png`，提示词在同目录 `prompt.txt`。候选改变了无关细节，因此最终采用对原素材的局部透明清理。实际前后效果见同目录 `dragged-before.png` 与 `dragged-after.png`。

`npm run smoke -- --compare-movement --export-grab-v10` 验证两白片内部 alpha 为零、原腿和中央衣纹取样不变，并逐像素确认指定小区域外的整张抓起姿势 RGBA 不变。Node 24 下 36 项单元测试、Mac 源码窗口检查、`dist/grab-fix-v10/mac-arm64/Evan抓起修正.app` 打包窗口检查均通过。Windows 本轮未实测。

修正同时作用于 macOS 和 Windows 的共享绘图代码，不调整状态切换规则。截图中的红色虚线是键盘焦点提示，与白片无关，本次保留。
