# frontend/src/ui/

前端界面、交互组件与样式目录。

## 主要模块

- `types.ts`：视图路由、预设元数据、会话状态等共享类型定义（绘本与图层类型直接复用 `../graphics/PopUpBookEngine.ts`）。
- `offlinePresets.ts`：导入 `assets/presets/` 下的预设 JSON 与分层图片，提供本地读取和基于关键词/情绪坐标的回落匹配。
- `api.ts`：封装同源 `/api/*` 请求（健康检查、预设列表与详情、云端生成及离线回落）。
- `audioEngine.ts`：基于 Web Audio API 的环境音与卡纸翻页音效合成。
- `narration.ts`：基于浏览器 SpeechSynthesis 的中文旁白朗读控制。
- `styles.css`：纸张质感浅色主题、动态背景色过渡与响应式布局样式。
- `EmotionPad.tsx` / `BookStage.tsx` / `RenderInspector.tsx` / `HomeView.tsx` / `PresetsView.tsx` / `ReaderView.tsx`：三个页面视图及对应交互组件。

## 协作说明

- 渲染内核位于 `../graphics/PopUpBookEngine.ts`，本目录只通过既定方法签名调用引擎，不直接改动渲染源码。
- 在开发态通过 Vite 代理请求本地 FastAPI；后端未启动或未配置云端密钥时会自动回落到打包的离线预设资源。
