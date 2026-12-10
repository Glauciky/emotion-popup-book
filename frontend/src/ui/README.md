# frontend/src/ui/ —— 队长（Antigravity Pro）独占目录

本目录归队长所有，其他成员不得修改。

## Gate 1 任务：疗愈 UI 开发

在总管搭好的 Gate 0 框架上，开发温暖疗愈风的主界面：

- 情绪文本输入框：用户输入此刻的心情
- 3 个离线预设绘本快捷切换卡片：对应 `assets/presets/` 下的 3 套离线预设（Gate 1 由队友 B 生成）
- 上一页 / 下一页翻页控制栏
- 情绪 VA（Valence / Arousal）实时调节滑块
- 音效开关

## 约定

- 只改本目录下的文件；引擎实现在 `../graphics/PopUpBookEngine.ts`，由队友 A 负责。
- 对接 `../graphics/PopUpBookEngine.ts` 的占位接口与 `assets/presets/mock_book/` 的 Mock 绘本数据。
- Gate 2 视觉总装：队长合并全组代码后，在 Antigravity 内置浏览器里做视觉调优（翻页顺滑、鼠标移动有 2.5D 景深感、切情绪光影粒子实时变）。
