import { useEffect, useRef, useState } from 'react';
import { PopUpBookEngine } from './graphics/PopUpBookEngine';
import type { BookDef } from './graphics/PopUpBookEngine';
import bookData from '@assets/presets/mock_book/book.json';

// Gate 0 用 import.meta.glob 把 Mock 绘本的分层 PNG 收进打包产物。
// key 是相对本文件的路径，value 是打包后的资源 URL。
const layerImages = import.meta.glob(
  '../../assets/presets/mock_book/layers/*.png',
  { eager: true, query: '?url', import: 'default' },
) as Record<string, string>;

const book = bookData as unknown as BookDef;

function layerUrl(imageUrl: string): string {
  const key = `../../assets/presets/mock_book/layers/${imageUrl.replace(/^layers\//, '')}`;
  return layerImages[key] ?? '';
}

export default function App() {
  const [page, setPage] = useState(1);
  const engineRef = useRef<PopUpBookEngine | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const current = book.pages[page - 1];

  // ---- 引擎接入点（Gate 0 预留，Gate 1 队友 A 替换真实实现）----
  // PopUpBookEngine 目前是空壳占位类：loadBook / goToPage 只维护页码状态，
  // 不做 Three.js 渲染。下面这段接线代码在 Gate 1 无需改动，引擎内部
  // 实现换成真实渲染后，同一套调用直接生效。
  useEffect(() => {
    if (!stageRef.current) return;
    const engine = new PopUpBookEngine(stageRef.current, book);
    engine.loadBook(book);
    const firstPage = book.pages[0];
    if (firstPage) {
      engine.setEmotionVA(firstPage.emotion_va.valence, firstPage.emotion_va.arousal);
    }
    engineRef.current = engine;
    engine.start();
    return () => {
      engine.stop();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const goTo = (n: number) => {
    const clamped = Math.min(Math.max(n, 1), book.pages.length);
    const targetPage = book.pages[clamped - 1];
    setPage(clamped);
    // 同步通知引擎（Gate 0 为空壳，占位状态更新；Gate 1 触发真实翻页动画与情绪参数插值）。
    engineRef.current?.goToPage(clamped);
    if (targetPage) {
      engineRef.current?.setEmotionVA(
        targetPage.emotion_va.valence,
        targetPage.emotion_va.arousal,
      );
    }
  };

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', margin: '0 auto', maxWidth: 720, padding: 24 }}>
      <h1>{book.title}</h1>
      <p>主题：{book.theme} · 共 {book.pages.length} 页 · Gate 0 占位渲染</p>

      {/* 绘本舞台：Gate 0 以 2D 叠加方式展示各页分层图（背景/中景/前景错开少量位移
          模拟视差）；Gate 1 由 PopUpBookEngine 接管此容器做 Three.js 真实渲染。 */}
      <div
        ref={stageRef}
        style={{
          backgroundColor: current.palette.bg,
          border: `2px solid ${current.palette.accent}`,
          borderRadius: 12,
          height: 320,
          overflow: 'hidden',
          position: 'relative',
          width: '100%',
        }}
      >
        {current.layers.map((layer, i) => (
          <img
            key={layer.id}
            alt={`${current.stage}-${layer.id}`}
            src={layerUrl(layer.image_url)}
            style={{
              height: '100%',
              left: `${i * 4}px`,
              objectFit: 'cover',
              position: 'absolute',
              top: `${i * 3}px`,
              width: '100%',
            }}
          />
        ))}
      </div>

      <p style={{ fontSize: 18, lineHeight: 1.8 }}>{current.text}</p>
      <p>
        第 {page} / {book.pages.length} 页 · 阶段：{current.stage} ·
        背景 {current.palette.bg} · 强调 {current.palette.accent}
      </p>
      <p>
        情绪 VA：效价 {current.emotion_va.valence.toFixed(2)} · 唤醒{' '}
        {current.emotion_va.arousal.toFixed(2)}
      </p>

      <div style={{ display: 'flex', gap: 12 }}>
        <button disabled={page <= 1} onClick={() => goTo(page - 1)} type="button">
          上一页
        </button>
        <button disabled={page >= book.pages.length} onClick={() => goTo(page + 1)} type="button">
          下一页
        </button>
      </div>

      <p style={{ color: '#666', fontSize: 14 }}>
        Gate 0 说明：本页为占位渲染，Three.js 视差 / 翻页曲面 / 情绪 Shader 由队友 A 在 Gate 1
        于 frontend/src/graphics/PopUpBookEngine.ts 中实现；UI 部分由队长在 frontend/src/ui/ 开发。
      </p>
    </div>
  );
}
