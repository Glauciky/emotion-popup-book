import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { PopUpBookEngine } from '../graphics/PopUpBookEngine';
import type { BookDef } from './types';

export interface StageMetrics {
  fps: number;
  frameMs: number;
  frameHistory: number[];
  canvasWidth: number;
  canvasHeight: number;
  dpr: number;
}

export interface BookStageProps {
  book: BookDef;
  page: number;
  valence: number;
  arousal: number;
  paused: boolean;
  measureFps?: boolean;
  showFullscreenButton?: boolean;
  stageRef?: RefObject<HTMLDivElement | null>;
  onMetricsSample?: (metrics: StageMetrics) => void;
  onPointerOffset?: (offset: { x: number; y: number }) => void;
  onWebGLFallbackChange?: (isFallback: boolean) => void;
  onPrevPage?: () => void;
  onNextPage?: () => void;
}

function canUseWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function BookStage({
  book,
  page,
  valence,
  arousal,
  paused,
  measureFps = false,
  showFullscreenButton = false,
  stageRef,
  onMetricsSample,
  onPointerOffset,
  onWebGLFallbackChange,
  onPrevPage,
  onNextPage,
}: BookStageProps) {
  const internalStageRef = useRef<HTMLDivElement | null>(null);
  const resolvedStageRef = stageRef ?? internalStageRef;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<PopUpBookEngine | null>(null);
  const loadedBookRef = useRef<BookDef | null>(null);
  const loadedPageRef = useRef<number>(1);
  const latestBookRef = useRef<BookDef>(book);
  const latestPageRef = useRef<number>(page);
  const latestVARef = useRef({ valence, arousal });
  const latestPausedRef = useRef<boolean>(paused);
  const swipeRef = useRef<{ pointerId: number; startX: number; startY: number } | null>(null);
  const touchSwipeRef = useRef<{ startX: number; startY: number } | null>(null);
  const lastSwipeFlipRef = useRef<number>(0);
  const lastPointerEmitRef = useRef<number>(0);

  const [webglFallback, setWebglFallback] = useState(false);
  const [hintDismissed, setHintDismissed] = useState(false);
  const [fallbackOffset, setFallbackOffset] = useState({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);

  latestBookRef.current = book;
  latestPageRef.current = page;
  latestVARef.current = { valence, arousal };
  latestPausedRef.current = paused;

  const currentPage =
    book.pages[Math.min(Math.max(page, 1), book.pages.length) - 1] ?? book.pages[0];

  useEffect(() => {
    onWebGLFallbackChange?.(webglFallback);
  }, [onWebGLFallbackChange, webglFallback]);

  // 提示条在 3.5s 后自动淡出，避免一直压在插画左下角。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHintDismissed(true);
    }, 3500);
    return () => window.clearTimeout(timer);
  }, []);

  // 挂载时只构造一次引擎（构造函数内部已调用 loadBook）。
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    if (!canUseWebGL()) {
      setWebglFallback(true);
      return;
    }

    let engine: PopUpBookEngine | null = null;
    try {
      const initialBook = latestBookRef.current;
      const initialPage = latestPageRef.current;
      const initialVA = latestVARef.current;

      engine = new PopUpBookEngine(container, initialBook);
      engineRef.current = engine;
      loadedBookRef.current = initialBook;
      loadedPageRef.current = 1;

      if (initialPage !== 1) {
        engine.goToPage(initialPage);
        loadedPageRef.current = initialPage;
      }
      engine.setEmotionVA(initialVA.valence, initialVA.arousal);
      if (!latestPausedRef.current) {
        engine.start();
      }
      setWebglFallback(false);
    } catch {
      engine?.dispose();
      engineRef.current = null;
      loadedBookRef.current = null;
      setWebglFallback(true);
    }

    return () => {
      if (engine) {
        engine.stop();
        engine.dispose();
      }
      engineRef.current = null;
      loadedBookRef.current = null;
      loadedPageRef.current = 1;
    };
  }, []);

  // 换书和翻页复用同一个 WebGL 上下文。
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;

    if (loadedBookRef.current !== book) {
      engine.loadBook(book);
      loadedBookRef.current = book;
      loadedPageRef.current = 1;
    }
    if (loadedPageRef.current !== page) {
      engine.goToPage(page);
      loadedPageRef.current = page;
    }
    // loadBook 和 goToPage 都会把目标 VA 重置为本页默认值，所以这里必须在后面重新下发。
    engine.setEmotionVA(valence, arousal);
  }, [book, page, valence, arousal]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (paused) engine.stop();
    else engine.start();
  }, [paused]);

  // 仅在参数透视面板展开时采样最近 48 帧耗时与画布像素尺寸。
  useEffect(() => {
    if (!measureFps || paused || webglFallback || !onMetricsSample) return;

    let rafId = 0;
    let lastTime = 0;
    let lastEmit = 0;
    const samples: number[] = [];
    const maxSamples = 48;

    const sample = (now: number) => {
      if (lastTime > 0) {
        const delta = now - lastTime;
        if (delta > 0 && delta < 600) {
          samples.push(Number(delta.toFixed(1)));
          if (samples.length > maxSamples) samples.shift();
        }
      }
      lastTime = now;

      if (samples.length > 0 && now - lastEmit >= 420) {
        const avgMs = samples.reduce((sum, item) => sum + item, 0) / samples.length;
        const fps = avgMs > 0 ? Math.min(120, Math.round(1000 / avgMs)) : 0;
        const canvas = mountRef.current?.querySelector('canvas');
        onMetricsSample({
          fps,
          frameMs: Number(avgMs.toFixed(1)),
          frameHistory: samples.slice(),
          canvasWidth: canvas?.width ?? 0,
          canvasHeight: canvas?.height ?? 0,
          dpr: Number(Math.min(window.devicePixelRatio || 1, 2).toFixed(2)),
        });
        lastEmit = now;
      }
      rafId = requestAnimationFrame(sample);
    };

    rafId = requestAnimationFrame(sample);
    return () => cancelAnimationFrame(rafId);
  }, [measureFps, onMetricsSample, paused, webglFallback]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === resolvedStageRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, [resolvedStageRef]);

  const dismissHint = useCallback(() => {
    setHintDismissed((prev) => (prev ? prev : true));
  }, []);

  const triggerSwipeFlip = useCallback(
    (dx: number, dy: number) => {
      if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy) * 1.4) return;
      const now = Date.now();
      if (now - lastSwipeFlipRef.current < 260) return;
      lastSwipeFlipRef.current = now;
      if (dx < 0) onNextPage?.();
      else onPrevPage?.();
    },
    [onNextPage, onPrevPage],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dismissHint();
    if (event.pointerType === 'touch') {
      swipeRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
      };
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    dismissHint();
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;

    if (webglFallback) {
      setFallbackOffset({ x, y });
    }
    if (measureFps && onPointerOffset) {
      const now = performance.now();
      if (now - lastPointerEmitRef.current >= 65) {
        lastPointerEmitRef.current = now;
        onPointerOffset({ x, y });
      }
    }
  };

  const handlePointerLeave = () => {
    if (webglFallback) setFallbackOffset({ x: 0, y: 0 });
    if (measureFps && onPointerOffset) {
      onPointerOffset({ x: 0, y: 0 });
    }
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipeRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    swipeRef.current = null;
    triggerSwipeFlip(event.clientX - start.startX, event.clientY - start.startY);
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    dismissHint();
    const touch = event.changedTouches[0];
    if (!touch) return;
    touchSwipeRef.current = { startX: touch.clientX, startY: touch.clientY };
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = touchSwipeRef.current;
    touchSwipeRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch) return;
    triggerSwipeFlip(touch.clientX - start.startX, touch.clientY - start.startY);
  };

  const toggleFullscreen = async () => {
    const el = resolvedStageRef.current;
    if (!el || typeof el.requestFullscreen !== 'function') return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // 某些无头或受限环境会拒绝全屏请求。
    }
  };

  const warmTintOpacity = Math.max(0, (valence - 0.5) * 0.24);
  const coolTintOpacity = Math.max(0, (0.5 - valence) * 0.26);

  return (
    <div
      ref={resolvedStageRef}
      className="book-stage"
      role="region"
      aria-label={`${book.title} 第 ${page} 页立体绘本舞台`}
    >
      <div
        className="book-stage__frame"
        style={{ backgroundColor: currentPage?.palette.bg ?? '#EFE8DC' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          swipeRef.current = null;
        }}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          touchSwipeRef.current = null;
        }}
      >
        <div
          ref={mountRef}
          className="book-stage__canvas"
          style={{ display: webglFallback ? 'none' : 'block' }}
        />

        {webglFallback && currentPage && (
          <div className="book-stage__fallback" aria-label="CSS 多层视差降级舞台">
            {currentPage.layers.map((layer) => {
              const shift = (layer.z_depth - 0.35) * 14;
              return (
                <img
                  key={`${book.id}-${currentPage.page}-${layer.id}`}
                  src={layer.image_url}
                  alt={`${book.title} 第 ${currentPage.page} 页 ${layer.id} 图层`}
                  className="book-stage__fallback-layer"
                  style={{
                    transform: `translate3d(${(-fallbackOffset.x * shift).toFixed(2)}px, ${(-fallbackOffset.y * shift * 0.7).toFixed(2)}px, 0) scale(1.06)`,
                  }}
                  draggable={false}
                />
              );
            })}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                background:
                  valence >= 0.5
                    ? `radial-gradient(circle at 70% 25%, rgba(255, 198, 118, ${warmTintOpacity.toFixed(3)}), transparent 65%)`
                    : `linear-gradient(180deg, rgba(112, 146, 178, ${coolTintOpacity.toFixed(3)}), rgba(70, 96, 128, ${(coolTintOpacity * 0.65).toFixed(3)}))`,
              }}
              aria-hidden="true"
            />
          </div>
        )}

        {(showFullscreenButton || isFullscreen) && !isFullscreen && (
          <button
            type="button"
            className="book-stage__fullscreen"
            onClick={() => void toggleFullscreen()}
            aria-label="全屏欣赏"
          >
            全屏
          </button>
        )}

        <div
          className={`book-stage__hint${hintDismissed ? ' is-hidden' : ''}`}
          aria-hidden={hintDismissed}
        >
          移动指针感受立体视差 · ← → 翻页
        </div>

        {paused && (
          <div
            style={{
              position: 'absolute',
              top: 12,
              left: 12,
              zIndex: 6,
              padding: '6px 12px',
              borderRadius: 999,
              border: '1px solid rgba(252, 249, 243, 0.42)',
              background: 'rgba(42, 37, 32, 0.56)',
              color: '#fcf9f3',
              fontSize: '0.78rem',
              backdropFilter: 'blur(6px)',
              pointerEvents: 'none',
            }}
            aria-live="polite"
          >
            渲染已暂停
          </div>
        )}
      </div>

      {/* 全屏模式下由样式控制显示的底部放映条 */}
      {currentPage && (
        <div className="book-stage__fs-hud" role="toolbar" aria-label="全屏放映控制栏">
          <div className="book-stage__fs-caption">
            <small>
              第 {page} / {book.pages.length} 页 · {currentPage.stage}
            </small>
            <span>{currentPage.text}</span>
          </div>
          <div className="book-stage__fs-controls">
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={page <= 1}
              onClick={onPrevPage}
            >
              上一页
            </button>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={page >= book.pages.length}
              onClick={onNextPage}
            >
              下一页
            </button>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => void toggleFullscreen()}
            >
              退出全屏
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
