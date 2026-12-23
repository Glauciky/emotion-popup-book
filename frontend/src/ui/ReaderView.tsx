import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { HealingAudioEngine } from './audioEngine';
import { NarrationController } from './narration';
import { CURATED_PRESET_IDS, getPresetCardMeta } from './offlinePresets';
import type { ActiveBookSession, PresetSummary } from './types';
import { BookStage } from './BookStage';
import type { StageMetrics } from './BookStage';
import { EmotionPad } from './EmotionPad';
import { RenderInspector } from './RenderInspector';

export interface ReaderViewProps {
  session: ActiveBookSession;
  presets: PresetSummary[];
  loadingPresetId: string | null;
  onBackToPresets: () => void;
  onSelectPreset: (presetId: string) => Promise<void>;
  onPaletteChange?: (palette: { bg: string; accent: string }) => void;
}

const AUTOPLAY_DWELL_MS = 7000;
const AUTOPLAY_AFTER_SPEECH_MS = 1000;
const AUTOPLAY_MAX_WAIT_MS = 15000;

const EMPTY_METRICS: StageMetrics = {
  fps: 0,
  frameMs: 0,
  frameHistory: [],
  canvasWidth: 0,
  canvasHeight: 0,
  dpr: 1,
};

export function ReaderView({
  session,
  presets,
  loadingPresetId,
  onBackToPresets,
  onSelectPreset,
  onPaletteChange,
}: ReaderViewProps) {
  const { book } = session;
  const [sessionState, setSessionState] = useState<{
    session: ActiveBookSession;
    page: number;
    manualVA: { valence: number; arousal: number } | null;
    noticeDismissed: boolean;
  }>(() => ({
    session,
    page: 1,
    manualVA: session.initialVA ?? null,
    noticeDismissed: false,
  }));

  const isSameSession = sessionState.session === session;
  const page = isSameSession ? sessionState.page : 1;
  const manualVA = isSameSession ? sessionState.manualVA : (session.initialVA ?? null);
  const noticeDismissed = isSameSession ? sessionState.noticeDismissed : false;

  const [paused, setPaused] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [audioOn, setAudioOn] = useState(false);
  const [narrationOn, setNarrationOn] = useState(false);
  const [autoPlay, setAutoPlay] = useState(false);
  const [autoProgress, setAutoProgress] = useState(0);
  const [webglFallback, setWebglFallback] = useState(false);
  const [metrics, setMetrics] = useState<StageMetrics>(EMPTY_METRICS);
  const [hasMetrics, setHasMetrics] = useState(false);
  const [pointerOffset, setPointerOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HealingAudioEngine | null>(null);
  const narrationRef = useRef<NarrationController | null>(null);

  if (!narrationRef.current) {
    narrationRef.current = new NarrationController();
  }
  const narrationSupported = useMemo(
    () => narrationRef.current?.isSupported() ?? false,
    [],
  );

  // 切书时重置页码、情绪覆盖和放映状态，同时复用同一个 BookStage WebGL 上下文。
  useEffect(() => {
    if (!isSameSession) {
      setSessionState({
        session,
        page: 1,
        manualVA: session.initialVA ?? null,
        noticeDismissed: false,
      });
      setAutoPlay(false);
      setAutoProgress(0);
      setHasMetrics(false);
      setMetrics(EMPTY_METRICS);
    }
  }, [isSameSession, session]);

  const currentPage =
    book.pages[Math.min(Math.max(page, 1), book.pages.length) - 1] ?? book.pages[0];

  const effectiveVA = manualVA ?? currentPage.emotion_va;
  const isManualVA = manualVA !== null;

  useEffect(() => {
    onPaletteChange?.(currentPage.palette);
  }, [currentPage.palette, onPaletteChange]);

  useEffect(() => {
    const narration = narrationRef.current;
    return () => {
      narration?.cancel();
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (audioOn && audioRef.current) {
      audioRef.current.setEmotionVA(effectiveVA.valence, effectiveVA.arousal);
    }
  }, [audioOn, effectiveVA.arousal, effectiveVA.valence]);

  useEffect(() => {
    const narration = narrationRef.current;
    if (!narration) return;
    if (narrationOn && narration.isSupported()) {
      narration.speak(currentPage.text);
    }
  }, [book.id, currentPage.page, currentPage.text, narrationOn]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(document.fullscreenElement === stageRef.current);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const flipToPage = useCallback(
    (nextPage: number, fromAutoPlay = false) => {
      const clamped = Math.min(Math.max(Math.round(nextPage), 1), book.pages.length);
      if (clamped === page) return;
      if (!fromAutoPlay) {
        setAutoPlay(false);
        setAutoProgress(0);
      }
      if (audioOn) {
        audioRef.current?.playPageTurnSound();
      }
      setSessionState((prev) => ({
        session,
        page: clamped,
        manualVA: null,
        noticeDismissed: prev.session === session ? prev.noticeDismissed : false,
      }));
    },
    [audioOn, book.pages.length, page, session],
  );

  const goPrev = useCallback(() => flipToPage(page - 1), [flipToPage, page]);
  const goNext = useCallback(() => flipToPage(page + 1), [flipToPage, page]);

  // 自动放映：每页停留约 7s，若开着旁白则等朗读结束后再稍停 1s，到末页自然停下。
  useEffect(() => {
    if (!autoPlay) {
      setAutoProgress(0);
      return;
    }

    const startedAt = performance.now();
    let speechDoneAt: number | null = null;
    const totalPages = book.pages.length;

    const timer = window.setInterval(() => {
      const now = performance.now();
      const elapsed = now - startedAt;
      setAutoProgress(Math.min(1, elapsed / AUTOPLAY_DWELL_MS));

      const waitingSpeech = narrationOn && narrationSupported && (narrationRef.current?.isSpeaking() ?? false);
      if (!waitingSpeech && speechDoneAt === null && elapsed >= AUTOPLAY_DWELL_MS) {
        speechDoneAt = now;
      }

      const speechReady =
        !narrationOn ||
        !narrationSupported ||
        elapsed >= AUTOPLAY_MAX_WAIT_MS ||
        (speechDoneAt !== null && now - speechDoneAt >= AUTOPLAY_AFTER_SPEECH_MS);

      if (elapsed >= AUTOPLAY_DWELL_MS && speechReady) {
        window.clearInterval(timer);
        if (page >= totalPages) {
          setAutoPlay(false);
          setAutoProgress(0);
        } else {
          const next = page + 1;
          flipToPage(next, true);
          if (next >= totalPages) {
            setAutoPlay(false);
            setAutoProgress(0);
          }
        }
      }
    }, 100);

    return () => window.clearInterval(timer);
  }, [autoPlay, book.id, book.pages.length, flipToPage, narrationOn, narrationSupported, page]);

  const handleToggleAutoPlay = () => {
    if (autoPlay) {
      setAutoPlay(false);
      setAutoProgress(0);
      return;
    }
    if (page >= book.pages.length) {
      flipToPage(1, true);
    }
    setAutoProgress(0);
    setAutoPlay(true);
  };

  const handleToggleFullscreen = useCallback(async () => {
    const el = stageRef.current;
    if (!el || typeof el.requestFullscreen !== 'function') return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // 无头或受限环境可能拒绝全屏请求。
    }
  }, []);

  const restorePageVA = useCallback(() => {
    setSessionState((prev) => ({
      session,
      page: prev.session === session ? prev.page : 1,
      manualVA: null,
      noticeDismissed: prev.session === session ? prev.noticeDismissed : false,
    }));
  }, [session]);

  const setManualVA = useCallback(
    (nextV: number, nextA: number) => {
      setSessionState((prev) => ({
        session,
        page: prev.session === session ? prev.page : 1,
        manualVA: { valence: nextV, arousal: nextA },
        noticeDismissed: prev.session === session ? prev.noticeDismissed : false,
      }));
    },
    [session],
  );

  // 键盘快捷键：←/→ 翻页，Space 暂停/继续，1–4 跳页，R 恢复本页情绪，F 全屏。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      } else if (event.key === ' ') {
        event.preventDefault();
        setPaused((prev) => !prev);
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        restorePageVA();
      } else if (event.key === 'f' || event.key === 'F') {
        event.preventDefault();
        void handleToggleFullscreen();
      } else if (event.key >= '1' && event.key <= String(Math.min(9, book.pages.length))) {
        event.preventDefault();
        flipToPage(Number(event.key));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [book.pages.length, flipToPage, goNext, goPrev, handleToggleFullscreen, restorePageVA]);

  const handleToggleAudio = async () => {
    if (!audioRef.current) {
      audioRef.current = new HealingAudioEngine();
    }
    const engine = audioRef.current;
    if (audioOn) {
      engine.stop();
      setAudioOn(false);
    } else {
      await engine.start(effectiveVA.valence, effectiveVA.arousal);
      setAudioOn(engine.isPlaying());
    }
  };

  const handleToggleNarration = () => {
    const narration = narrationRef.current;
    if (!narration || !narrationSupported) return;
    if (narrationOn) {
      narration.cancel();
      setNarrationOn(false);
    } else {
      setNarrationOn(true);
    }
  };

  const handleMetricsSample = useCallback((sample: StageMetrics) => {
    setMetrics(sample);
    setHasMetrics(true);
  }, []);

  const curatedSwitcher = useMemo(() => {
    const summaryMap = new Map(presets.map((item) => [item.id, item]));
    return CURATED_PRESET_IDS.map((id) => {
      const fallback = getPresetCardMeta(id, false);
      const summary = summaryMap.get(id);
      return { id, title: summary?.title ?? fallback.title };
    });
  }, [presets]);

  const pageThemeVars = {
    '--page-bg': currentPage.palette.bg,
    '--page-accent': currentPage.palette.accent,
  } as CSSProperties;

  return (
    <div className="reader-view" style={pageThemeVars}>
      <div className="reader-toolbar">
        <div className="reader-toolbar__left">
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={onBackToPresets}
          >
            ← 返回典藏
          </button>
        </div>

        <div className="reader-toolbar__switcher" role="group" aria-label="切换预设绘本">
          {curatedSwitcher.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`preset-pill${book.id === item.id ? ' is-active' : ''}`}
              disabled={loadingPresetId !== null}
              onClick={() => void onSelectPreset(item.id)}
            >
              {loadingPresetId === item.id ? '切换中…' : item.title}
            </button>
          ))}
        </div>

        <div className="reader-toolbar__actions">
          <button
            type="button"
            className={`preset-pill${inspectorOpen ? ' is-active' : ''}`}
            aria-expanded={inspectorOpen}
            onClick={() => setInspectorOpen((open) => !open)}
          >
            {inspectorOpen ? '收起参数透视' : '渲染参数透视'}
          </button>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => void handleToggleFullscreen()}
          >
            {isFullscreen ? '退出全屏' : '全屏欣赏'}
          </button>
        </div>
      </div>

      {session.notice && !noticeDismissed && (
        <div className="notice-banner" role="status">
          <p className="notice-banner__text">{session.notice}</p>
          <button
            type="button"
            className="notice-banner__close"
            aria-label="关闭提示"
            onClick={() =>
              setSessionState((prev) => ({
                session,
                page: prev.session === session ? prev.page : 1,
                manualVA: prev.session === session ? prev.manualVA : (session.initialVA ?? null),
                noticeDismissed: true,
              }))
            }
          >
            ×
          </button>
        </div>
      )}

      <div className="reader-grid">
        <div className="stage-column">
          <BookStage
            book={book}
            page={page}
            valence={effectiveVA.valence}
            arousal={effectiveVA.arousal}
            paused={paused}
            measureFps={inspectorOpen}
            stageRef={stageRef}
            onMetricsSample={handleMetricsSample}
            onPointerOffset={setPointerOffset}
            onWebGLFallbackChange={setWebglFallback}
            onPrevPage={goPrev}
            onNextPage={goNext}
          />

          {autoPlay && (
            <div className="autoplay-bar" aria-label="自动放映进度">
              <div
                className="autoplay-bar__fill"
                style={{ width: `${(autoProgress * 100).toFixed(1)}%` }}
              />
            </div>
          )}

          <div className="stage-progress" role="tablist" aria-label="四阶段阅读进度">
            {book.pages.map((item) => {
              const isCurrent = item.page === page;
              const isDone = item.page < page;
              return (
                <button
                  key={`${book.id}-step-${item.page}`}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  className={`stage-step${isCurrent ? ' is-current' : isDone ? ' is-done' : ''}`}
                  onClick={() => flipToPage(item.page)}
                >
                  <span>
                    {item.page} {item.stage}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="stage-nav">
            <button
              type="button"
              className="btn btn--secondary"
              disabled={page <= 1}
              onClick={goPrev}
            >
              ← 上一页
            </button>
            <span className="stage-nav__indicator">
              第 {page} / {book.pages.length} 页 · {currentPage.stage}
            </span>
            <button
              type="button"
              className="btn btn--secondary"
              disabled={page >= book.pages.length}
              onClick={goNext}
            >
              下一页 →
            </button>
          </div>
        </div>

        <aside className="panel-column" aria-label="故事文案与实时控制">
          <article className="story-card">
            <div className="story-card__head">
              <span className="stage-badge">
                {currentPage.page} · {currentPage.stage}
              </span>
              <div className="palette-chips" aria-label="当前页色板">
                <span className="palette-chip">
                  <span
                    className="palette-swatch"
                    style={{ backgroundColor: currentPage.palette.bg }}
                    aria-hidden="true"
                  />
                  {currentPage.palette.bg}
                </span>
                <span className="palette-chip">
                  <span
                    className="palette-swatch"
                    style={{ backgroundColor: currentPage.palette.accent }}
                    aria-hidden="true"
                  />
                  {currentPage.palette.accent}
                </span>
              </div>
            </div>

            <p key={`${book.id}-${currentPage.page}`} className="story-card__text">
              {currentPage.text}
            </p>

            <p className="story-card__book-meta">
              《{book.title}》 · {book.theme} · 快捷键 ← → / 1–4 / Space / R / F
            </p>
          </article>

          <section className="controls-card" aria-label="媒体与实时情绪控制">
            <div className="controls-row">
              <button
                type="button"
                className={`toggle-btn${narrationOn ? ' is-active' : ''}`}
                disabled={!narrationSupported}
                title={!narrationSupported ? '当前浏览器不支持语音朗读' : undefined}
                aria-pressed={narrationOn}
                onClick={handleToggleNarration}
              >
                {narrationOn ? '旁白：开' : '旁白朗读'}
              </button>

              <button
                type="button"
                className={`toggle-btn${audioOn ? ' is-active' : ''}`}
                aria-pressed={audioOn}
                onClick={() => void handleToggleAudio()}
              >
                {audioOn ? '音乐：开' : '疗愈音乐'}
              </button>

              <button
                type="button"
                className={`toggle-btn${autoPlay ? ' is-active' : ''}`}
                aria-pressed={autoPlay}
                onClick={handleToggleAutoPlay}
              >
                {autoPlay ? '停止放映' : '自动放映'}
              </button>

              <button
                type="button"
                className={`toggle-btn${paused ? ' is-active' : ''}`}
                aria-pressed={paused}
                onClick={() => setPaused((prev) => !prev)}
              >
                {paused ? '继续渲染' : '暂停渲染'}
              </button>
            </div>

            {!narrationSupported && (
              <p className="metric-sub" style={{ margin: '-8px 0 12px' }}>
                当前浏览器未提供语音朗读接口
              </p>
            )}

            <div className="va-control-head">
              <span className={`va-mode-tag${isManualVA ? ' is-manual' : ''}`}>
                {isManualVA ? '手动调节' : '跟随本页'}
              </span>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                disabled={!isManualVA}
                onClick={restorePageVA}
              >
                恢复本页情绪
              </button>
            </div>

            <EmotionPad
              compact
              valence={effectiveVA.valence}
              arousal={effectiveVA.arousal}
              onChange={setManualVA}
            />
          </section>
        </aside>
      </div>

      <RenderInspector
        open={inspectorOpen}
        bookId={book.id}
        currentPage={currentPage}
        valence={effectiveVA.valence}
        arousal={effectiveVA.arousal}
        fps={hasMetrics ? metrics.fps : null}
        frameMs={hasMetrics ? metrics.frameMs : null}
        frameHistory={metrics.frameHistory}
        canvasWidth={metrics.canvasWidth}
        canvasHeight={metrics.canvasHeight}
        dpr={metrics.dpr}
        pointerOffset={pointerOffset}
        paused={paused}
        webglFallback={webglFallback}
        onApplySnapshot={setManualVA}
      />
    </div>
  );
}
