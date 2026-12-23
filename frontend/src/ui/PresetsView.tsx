import { useMemo, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { CURATED_PRESET_IDS, getPresetCardMeta } from './offlinePresets';
import type { PresetId, PresetMeta, PresetSummary } from './types';

export interface PresetsViewProps {
  presets: PresetSummary[];
  fromApi: boolean;
  backendOnline: boolean;
  loadingPresetId: string | null;
  onOpenPreset: (presetId: string) => Promise<void>;
}

const STAGE_LABELS = ['共情', '接纳', '转化', '希望'] as const;

function PresetCard({
  meta,
  loading,
  disabled,
  onOpen,
}: {
  meta: PresetMeta;
  loading: boolean;
  disabled: boolean;
  onOpen: () => void;
}) {
  const localMeta = useMemo(() => getPresetCardMeta(meta.id as PresetId, false), [meta.id]);
  const [offset, setOffset] = useState<{ x: number; y: number } | null>(null);
  const [fallbackImages, setFallbackImages] = useState(false);

  const bgSrc = fallbackImages ? localMeta.coverBg : meta.coverBg;
  const mgSrc = fallbackImages ? localMeta.coverMg : meta.coverMg;
  const fgSrc = fallbackImages ? localMeta.coverFg : meta.coverFg;

  const handleMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    setOffset({ x, y });
  };

  const handleLeave = () => setOffset(null);

  return (
    <article className="preset-card">
      <div
        className="preset-card__cover"
        onPointerMove={handleMove}
        onPointerLeave={handleLeave}
        style={{ backgroundColor: meta.stageColors[0] ?? '#E9E0D3' }}
      >
        <img
          src={bgSrc}
          alt={`${meta.title} 背景图层`}
          className="preset-layer preset-layer--bg"
          style={
            offset
              ? {
                  transform: `translate3d(${(-offset.x * 4).toFixed(2)}px, ${(-offset.y * 3).toFixed(2)}px, 0) scale(1.05)`,
                }
              : undefined
          }
          onError={() => setFallbackImages(true)}
          draggable={false}
        />
        <img
          src={mgSrc}
          alt={`${meta.title} 中景图层`}
          className="preset-layer preset-layer--mg"
          style={
            offset
              ? {
                  transform: `translate3d(${(-offset.x * 9).toFixed(2)}px, ${(-offset.y * 6).toFixed(2)}px, 0) scale(1.07)`,
                }
              : undefined
          }
          onError={() => setFallbackImages(true)}
          draggable={false}
        />
        <img
          src={fgSrc}
          alt={`${meta.title} 前景图层`}
          className="preset-layer preset-layer--fg"
          style={
            offset
              ? {
                  transform: `translate3d(${(-offset.x * 16).toFixed(2)}px, ${(-offset.y * 10).toFixed(2)}px, 0) scale(1.09)`,
                }
              : undefined
          }
          onError={() => setFallbackImages(true)}
          draggable={false}
        />
      </div>

      <div className="preset-card__body">
        <div className="preset-card__meta">
          <span className="preset-card__theme">{meta.theme}</span>
          <span className="char-count">4 页 · 三层视差</span>
        </div>

        <h2 className="preset-card__title">{meta.title}</h2>
        <p className="preset-card__tagline">{meta.tagline}</p>

        <div className="preset-stages" aria-label="四阶段情绪色彩演变">
          <div className="preset-stage-bar">
            {meta.stageColors.slice(0, 4).map((color, idx) => (
              <span
                key={`${meta.id}-stage-${STAGE_LABELS[idx] ?? idx}`}
                style={{ backgroundColor: color }}
                title={`${STAGE_LABELS[idx] ?? `第${idx + 1}页`} ${color}`}
              />
            ))}
          </div>
          <div className="preset-stage-labels">
            {STAGE_LABELS.map((stage) => (
              <span key={`${meta.id}-${stage}`}>{stage}</span>
            ))}
          </div>
        </div>

        <blockquote className="preset-card__quote">{meta.leadQuote}</blockquote>

        <div className="preset-card__footer">
          <button
            type="button"
            className="btn btn--primary"
            disabled={disabled}
            aria-busy={loading}
            onClick={onOpen}
          >
            {loading ? '正在翻开…' : '翻开立体书'}
          </button>
        </div>
      </div>
    </article>
  );
}

export function PresetsView({
  presets,
  fromApi,
  backendOnline,
  loadingPresetId,
  onOpenPreset,
}: PresetsViewProps) {
  const curatedCards = useMemo(() => {
    const summaryMap = new Map(presets.map((item) => [item.id, item]));
    return CURATED_PRESET_IDS.map((id) => {
      const base = getPresetCardMeta(id, backendOnline);
      const override = summaryMap.get(id);
      if (!override) return base;
      return {
        ...base,
        title: override.title,
        theme: override.theme,
      };
    });
  }, [backendOnline, presets]);

  const mockSummary = presets.find((item) => item.id === 'mock_book');

  return (
    <div className="presets-view">
      <header className="presets-header">
        <p className="home-eyebrow">离线典藏</p>
        <h1 className="section-title">三套纸艺光景，陪伴不同的心境</h1>
        <p className="section-sub">
          将指针轻移过封面即可感受前、中、后三层纸艺的 2.5D 景深错位。每套绘本均包含「共情 → 接纳 → 转化 → 希望」四页情绪与色彩过渡。
        </p>
      </header>

      <div className="presets-grid">
        {curatedCards.map((meta) => (
          <PresetCard
            key={meta.id}
            meta={meta}
            loading={loadingPresetId === meta.id}
            disabled={loadingPresetId !== null}
            onOpen={() => void onOpenPreset(meta.id)}
          />
        ))}
      </div>

      <footer className="presets-footnote">
        <span>
          {fromApi
            ? `已同步后端预设目录（共 ${presets.length} 套可用）`
            : '当前未连接到后端预设接口，已自动呈现内置离线典藏'}
        </span>

        {mockSummary && (
          <button
            type="button"
            className="mock-book-link"
            disabled={loadingPresetId !== null}
            onClick={() => void onOpenPreset('mock_book')}
          >
            打开开发示例绘本 · 《{mockSummary.title}》
          </button>
        )}
      </footer>
    </div>
  );
}
