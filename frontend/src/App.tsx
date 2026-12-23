import { Component, useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, ErrorInfo, ReactNode } from 'react';
import './ui/styles.css';
import {
  checkHealth,
  fetchPresetBook,
  fetchPresets,
  generateBookOrFallback,
} from './ui/api';
import { getOfflineBook, getOfflinePresetList } from './ui/offlinePresets';
import type { ActiveBookSession, PresetSummary, RouteView } from './ui/types';
import { HomeView } from './ui/HomeView';
import { PresetsView } from './ui/PresetsView';
import { ReaderView } from './ui/ReaderView';

interface ParsedRoute {
  view: RouteView;
  bookId?: string;
}

function parseHashRoute(hash: string): ParsedRoute {
  const cleaned = hash.replace(/^#/, '');
  if (!cleaned || cleaned === '/') {
    return { view: 'home' };
  }
  if (cleaned === '/presets' || cleaned.startsWith('/presets/')) {
    return { view: 'presets' };
  }
  if (cleaned.startsWith('/read/')) {
    const rawId = cleaned.slice('/read/'.length).split('?')[0].split('/')[0];
    if (rawId) {
      try {
        return { view: 'reader', bookId: decodeURIComponent(rawId) };
      } catch {
        return { view: 'reader', bookId: rawId };
      }
    }
    return { view: 'reader', bookId: 'breath' };
  }
  return { view: 'home' };
}

function routeToHash(view: RouteView, bookId?: string): string {
  if (view === 'presets') return '#/presets';
  if (view === 'reader') return `#/read/${encodeURIComponent(bookId ?? 'breath')}`;
  return '#/';
}

class ErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || '渲染过程中出现意外状况' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('应用界面异常:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary" role="alert">
          <h1>纸页暂时合上了</h1>
          <p>{this.state.message}。点击下方按钮可以重新展开首页。</p>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              this.setState({ hasError: false, message: '' });
              window.location.hash = '#/';
            }}
          >
            回到首页
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function BrandIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M3.5 6.5c3.2-1.4 6-1 8.5 1v11c-2.5-1.8-5.3-2.2-8.5-.8v-11.2z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
        fill="rgba(194,122,78,0.14)"
      />
      <path
        d="M20.5 6.5c-3.2-1.4-6-1-8.5 1v11c2.5-1.8 5.3-2.2 8.5-.8v-11.2z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
        fill="rgba(60,99,88,0.12)"
      />
      <path
        d="M9 11l3-3 3 3"
        stroke="#c27a4e"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function AppContent() {
  const initialRoute = parseHashRoute(window.location.hash);
  const [view, setView] = useState<RouteView>(initialRoute.view);
  const [backendOnline, setBackendOnline] = useState(false);
  const [presets, setPresets] = useState<PresetSummary[]>(() => getOfflinePresetList());
  const [presetsFromApi, setPresetsFromApi] = useState(false);
  const [session, setSession] = useState<ActiveBookSession | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [loadingPresetId, setLoadingPresetId] = useState<string | null>(null);
  const [readerPalette, setReaderPalette] = useState<{ bg: string; accent: string }>({
    bg: '#dce9f2',
    accent: '#c27a4e',
  });

  const sessionRef = useRef<ActiveBookSession | null>(null);
  sessionRef.current = session;
  const suppressHashBookRef = useRef<string | null>(null);

  const navigateHash = useCallback((nextView: RouteView, bookId?: string) => {
    const nextHash = routeToHash(nextView, bookId);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    setView(nextView);
  }, []);

  const openPreset = useCallback(
    async (presetId: string, options?: { syncHash?: boolean }) => {
      setLoadingPresetId(presetId);
      try {
        const result = await fetchPresetBook(presetId);
        const nextSession: ActiveBookSession = {
          book: result.book,
          source: result.source,
          notice: result.notice,
        };
        setSession(nextSession);
        setReaderPalette(result.book.pages[0]?.palette ?? { bg: '#dce9f2', accent: '#c27a4e' });
        if (options?.syncHash !== false) {
          suppressHashBookRef.current = result.book.id;
          navigateHash('reader', result.book.id);
        } else {
          setView('reader');
        }
      } catch {
        const fallback = getOfflineBook(presetId);
        setSession({
          book: fallback,
          source: 'offline-fallback',
          notice: '当前处于离线模式，已使用内置典藏资源为你展开绘本。',
        });
        setReaderPalette(fallback.pages[0]?.palette ?? { bg: '#dce9f2', accent: '#c27a4e' });
        setView('reader');
      } finally {
        setLoadingPresetId(null);
      }
    },
    [navigateHash],
  );

  const handleGenerate = useCallback(
    async (emotionText: string, initialVA: { valence: number; arousal: number }) => {
      setIsGenerating(true);
      try {
        const nextSession = await generateBookOrFallback(emotionText, initialVA);
        setSession(nextSession);
        setReaderPalette(
          nextSession.book.pages[0]?.palette ?? { bg: '#dce9f2', accent: '#c27a4e' },
        );
        suppressHashBookRef.current = nextSession.book.id;
        navigateHash('reader', nextSession.book.id);
      } finally {
        setIsGenerating(false);
      }
    },
    [navigateHash],
  );

  // Initial health & presets bootstrap.
  useEffect(() => {
    let active = true;
    void Promise.all([checkHealth(), fetchPresets()]).then(([online, presetResult]) => {
      if (!active) return;
      setBackendOnline(online || presetResult.fromApi);
      setPresets(presetResult.presets);
      setPresetsFromApi(presetResult.fromApi);
    });
    return () => {
      active = false;
    };
  }, []);

  const bootstrappedReaderRef = useRef(false);

  // Load book automatically if entering directly via #/read/<id>.
  useEffect(() => {
    if (bootstrappedReaderRef.current) return;
    bootstrappedReaderRef.current = true;
    const parsed = parseHashRoute(window.location.hash);
    if (parsed.view === 'reader' && parsed.bookId) {
      void openPreset(parsed.bookId, { syncHash: false });
    }
  }, [openPreset]);

  // Keep view synced with browser hash changes.
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute(window.location.hash);
      if (parsed.view === 'reader') {
        const targetId = parsed.bookId ?? 'breath';
        if (suppressHashBookRef.current === targetId) {
          suppressHashBookRef.current = null;
          setView('reader');
          return;
        }
        if (sessionRef.current?.book.id === targetId) {
          setView('reader');
          return;
        }
        void openPreset(targetId, { syncHash: false });
        return;
      }
      suppressHashBookRef.current = null;
      setView(parsed.view);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [openPreset]);

  const handleOpenReaderNav = () => {
    if (session) {
      suppressHashBookRef.current = session.book.id;
      navigateHash('reader', session.book.id);
    } else {
      void openPreset('breath');
    }
  };

  const shellStyle =
    view === 'reader'
      ? ({
          '--page-bg': readerPalette.bg,
          '--page-accent': readerPalette.accent,
        } as CSSProperties)
      : undefined;

  return (
    <div
      className={`app-shell${view === 'reader' ? ' app-shell--reader' : ''}`}
      style={shellStyle}
    >
      <header className="site-header">
        <div className="site-header__inner">
          <button
            type="button"
            className="brand"
            onClick={() => navigateHash('home')}
          >
            <span className="brand__mark">
              <BrandIcon />
            </span>
            <span className="brand__text">
              <span className="brand__title">纸间光景</span>
              <span className="brand__sub">情绪疗愈 2.5D 立体绘本</span>
            </span>
          </button>

          <nav className="site-nav" aria-label="主导航">
            <button
              type="button"
              className={`site-nav__btn${view === 'home' ? ' is-active' : ''}`}
              aria-current={view === 'home' ? 'page' : undefined}
              onClick={() => navigateHash('home')}
            >
              情绪倾诉
            </button>
            <button
              type="button"
              className={`site-nav__btn${view === 'presets' ? ' is-active' : ''}`}
              aria-current={view === 'presets' ? 'page' : undefined}
              onClick={() => navigateHash('presets')}
            >
              离线典藏
            </button>
            <button
              type="button"
              className={`site-nav__btn${view === 'reader' ? ' is-active' : ''}`}
              aria-current={view === 'reader' ? 'page' : undefined}
              onClick={handleOpenReaderNav}
            >
              立体阅读
            </button>
          </nav>

          <span className={`status-pill${backendOnline ? ' is-online' : ' is-offline'}`}>
            {backendOnline ? '服务已连接' : '离线模式'}
          </span>
        </div>
      </header>

      <main className="app-main">
        {view === 'home' && (
          <HomeView
            backendOnline={backendOnline}
            isGenerating={isGenerating}
            loadingPresetId={loadingPresetId}
            onGenerate={handleGenerate}
            onOpenPreset={(presetId) => openPreset(presetId)}
          />
        )}

        {view === 'presets' && (
          <PresetsView
            presets={presets}
            fromApi={presetsFromApi}
            backendOnline={backendOnline}
            loadingPresetId={loadingPresetId}
            onOpenPreset={(presetId) => openPreset(presetId)}
          />
        )}

        {view === 'reader' &&
          (session ? (
            <ReaderView
              session={session}
              presets={presets}
              loadingPresetId={loadingPresetId}
              onBackToPresets={() => navigateHash('presets')}
              onSelectPreset={(presetId) => openPreset(presetId)}
              onPaletteChange={setReaderPalette}
            />
          ) : (
            <section className="error-boundary" aria-live="polite">
              <h1>正在展开绘本…</h1>
              <p>请稍候，正在准备三层纸艺插画与深度图资源。</p>
            </section>
          ))}
      </main>

      <footer className="site-footer">
        <div className="site-footer__inner">
          <span>纸间光景 · 2.5D 分层景深视差与情绪着色立体绘本</span>
          <span>
            {presetsFromApi
              ? '支持云端生成接口与离线典藏无缝切换'
              : '当前可完整离线阅读三套精选典藏绘本'}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
