import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { HealingAudioEngine } from './audioEngine';
import { NarrationController } from './narration';
import { CURATED_PRESET_IDS, getPresetCardMeta } from './offlinePresets';
import type { ActiveBookSession, PresetSummary } from './types';
import { BookStage } from './BookStage';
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
  const [webglFallback, setWebglFallback] = useState(false);
  const [fpsSample, setFpsSample] = useState<{ fps: number | null; frameMs: number | null }>({
    fps: null,
    frameMs: null,
  });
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

  // Sync state snapshot after a new book session arrives so subsequent updates stay anchored.
  useEffect(() => {
    if (!isSameSession) {
      setSessionState({
        session,
        page: 1,
        manualVA: session.initialVA ?? null,
        noticeDismissed: false,
      });
      setFpsSample({ fps: null, frameMs: null });
    }
  }, [isSameSession, session]);

  const currentPage =
    book.pages[Math.min(Math.max(page, 1), book.pages.length) - 1] ?? book.pages[0];

  const effectiveVA = manualVA ?? currentPage.emotion_va;
  const isManualVA = manualVA !== null;

  useEffect(() => {
    onPaletteChange?.(currentPage.palette);
  }, [currentPage.palette, onPaletteChange]);

  // Clean up audio & speech controllers on unmount.
  useEffect(() => {
    const narration = narrationRef.current;
    return () => {
      narration?.cancel();
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  // Keep ambient audio modulated with current VA while playing.
  useEffect(() => {
    if (audioOn && audioRef.current) {
      audioRef.current.setEmotionVA(effectiveVA.valence, effectiveVA.arousal);
    }
  }, [audioOn, effectiveVA.arousal, effectiveVA.valence]);

  // Automatically narrate current page when narration toggle is ON.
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

  const goToPage = useCallback(
    (nextPage: number) => {
      const clamped = Math.min(Math.max(Math.round(nextPage), 1), book.pages.length);
      if (clamped === page) return;
      setSessionState((prev) => ({
        session,
        page: clamped,
        manualVA: null,
        noticeDismissed: prev.session === session ? prev.noticeDismissed : false,
      }));
    },
    [book.pages.length, page, session],
  );

  const goPrev = useCallback(() => goToPage(page - 1), [goToPage, page]);
  const goNext = useCallback(() => goToPage(page + 1), [goToPage, page]);

  // Keyboard navigation with ArrowLeft / ArrowRight (ignored when editing inputs).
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
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev]);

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

  const handleToggleFullscreen = async () => {
    const el = stageRef.current;
    if (!el || typeof el.requestFullscreen !== 'function') return;
    try {
      if (document.fullscreenElement === el) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen rejection in headless or restricted environments.
    }
  };

  const handleFpsSample = useCallback((fps: number, frameMs: number) => {
    setFpsSample({ fps, frameMs });
  }, []);

  const curatedSwitcher = useMemo(() => {
    const summaryMap = new Map(presets.map((item) => [item.id, item]));
    return CURATED_PRESET_IDS.map((id) => {
      const fallback = getPresetCardMeta(id, false);
      const summary = summaryMap.get(id);
      return {
        id,
        title: summary?.title ?? fallback.title,
      };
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

        <div className="reader-toolbar__switcher" role="group" aria-label="快捷切换预设绘本">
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
            onFpsSample={handleFpsSample}
            onWebGLFallbackChange={setWebglFallback}
            onPrevPage={goPrev}
            onNextPage={goNext}
          />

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
                  onClick={() => goToPage(item.page)}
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

            <p className="story-card__text">{currentPage.text}</p>

            <p className="story-card__book-meta">
              《{book.title}》 · {book.theme}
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
                className={`toggle-btn${paused ? ' is-active' : ''}`}
                aria-pressed={paused}
                onClick={() => setPaused((prev) => !prev)}
              >
                {paused ? '继续渲染' : '暂停渲染'}
              </button>
            </div>

            {!narrationSupported && (
              <p className="metric-sub" style={{ margin: '-8px 0 12px' }}>
                当前浏览器环境未提供语音朗读接口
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
                onClick={() =>
                  setSessionState((prev) => ({
                    session,
                    page: prev.session === session ? prev.page : 1,
                    manualVA: null,
                    noticeDismissed: prev.session === session ? prev.noticeDismissed : false,
                  }))
                }
              >
                恢复本页情绪
              </button>
            </div>

            <EmotionPad
              compact
              valence={effectiveVA.valence}
              arousal={effectiveVA.arousal}
              onChange={(nextV, nextA) =>
                setSessionState((prev) => ({
                  session,
                  page: prev.session === session ? prev.page : 1,
                  manualVA: { valence: nextV, arousal: nextA },
                  noticeDismissed: prev.session === session ? prev.noticeDismissed : false,
                }))
              }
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
        fps={fpsSample.fps}
        frameMs={fpsSample.frameMs}
        paused={paused}
        webglFallback={webglFallback}
      />
    </div>
  );
}
