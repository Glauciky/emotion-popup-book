# 队友 B · 绘本服务

在含有 SPEC.md 的项目根目录使用 Python 3.10 或更新版本。

```powershell
python -m pip install -r backend/requirements.txt
python tests/test_contract.py
python tests/test_api.py
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

打开 [接口调试页](http://127.0.0.1:8000/docs)，在 GET /api/presets/{preset_id} 点 Try it out，输入 breath 后点 Execute。也可直接看[预设列表](http://127.0.0.1:8000/api/presets)或[第一张背景](http://127.0.0.1:8000/api/assets/presets/breath/layers/p1_bg.png)。开发时前端通过 Vite 代理访问 /api。前端用接口返回的图片地址即可，无需再拼路径。

## 离线演示

三套预设已经随项目提供。安装依赖后无需联网或密钥，启动后端即可使用。列表还含原来的 mock_book，供 A 测试。队长可按下表的 ID 展示三个正式选项。

| ID | 主题 | 绘本 |
| --- | --- | --- |
| breath | 焦虑舒缓 | 山谷慢慢呼吸 |
| harbor | 孤独陪伴 | 灯塔留了一盏灯 |
| sunshower | 雨后放晴 | 雨停在蘑菇伞上 |

每本 4 页，每页 1200 × 800，含背景、透明中景、透明前景和灰度深度图。脚本用几何形状和纸纹绘制插画，深度由图层遮罩和纵向渐变合成，近亮远暗。运行 `python backend/generate_presets.py` 可补建缺失的整套预设，已有目录一律跳过。若要比较修改后的画面，在新目录试生成即可。

```powershell
python -c "from pathlib import Path; from backend.generate_presets import build; build(Path('backend/preview/presets').resolve())"
```

预览目录只供本地检查，不加入版本库。tests/test_contract.py 只读磁盘文件。tests/test_api.py 会复制预设到临时目录并启动临时 HTTP 服务，模拟上游响应，结束后自动清理。

## 在线生成

仅在需要实时生成时，把 backend/.env.example 复制为同目录下的 .env，保留已有 .env。填写两组密钥、模型名和 API 根地址。使用兼容 POST /chat/completions（支持 JSON 对象响应）和 POST /images/generations 的服务。根地址应含服务商要求的版本段。图片支持 b64_json 或临时 HTTPS URL。若使用 URL，在 IMAGE_HOSTS 里填写可信图片域名，逗号分隔，不含协议、路径或通配符。不要上传 .env。

在接口调试页调用 POST /api/generate，请求示例为 `{"emotion_text":"考试前有点紧张"}`。输入将发给配置的云服务，建议用虚构示例。每次完整请求需要 1 次分镜和 4 次生图调用，可能收费。服务按页顺序生成，等待时间取决于服务商。缺密钥返回 503，输入错误返回 422，上游失败或超时返回 502 或 504。

在线图片使用亮度边缘估计两条横向分界，切出三层并延展遮挡区。深度为近似值，复杂场景可能切到主体。临时文件在完整校验后才移入 assets/generated/gen_<随机编号>/，不会出现在预设列表。接口返回站内图片地址，磁盘 JSON 保留相对路径。运行期图片会留在本机，服务仅建议本机演示使用。
