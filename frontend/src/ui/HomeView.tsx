import { useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { CURATED_PRESET_IDS, getPresetCardMeta } from './offlinePresets';
import type { PresetId, PresetMeta } from './types';
import { EmotionPad } from './EmotionPad';

export interface HomeViewProps {
  backendOnline: boolean;
  isGenerating: boolean;
  loadingPresetId: string | null;
  onGenerate: (emotionText: string, initialVA: { valence: number; arousal: number }) => Promise<void>;
  onOpenPreset: (presetId: PresetId) => Promise<void>;
}

interface MoodExample {
  id: PresetId;
  label: string;
  text: string;
  va: { valence: number; arousal: number };
}

const MOOD_EXAMPLES: readonly MoodExample[] = [
  {
    id: 'breath',
    label: '赶作业睡不着',
    text: '最近赶作业和考试压力很大，晚上总是静不下来，有点睡不着。',
    va: { valence: 0.24, arousal: 0.8 },
  },
  {
    id: 'harbor',
    label: '房间有些冷清',
    text: '一个人待在房间里觉得有些冷清，突然很想家，希望有盏灯陪着。',
    va: { valence: 0.25, arousal: 0.24 },
  },
  {
    id: 'sunshower',
    label: '下雨天有点累',
    text: '外面下了一整天雨，心里也跟着沉沉的，有点委屈和疲惫。',
    va: { valence: 0.28, arousal: 0.48 },
  },
];

function QuickPresetCard({
  meta,
  loading,
  disabled,
  onClick,
}: {
  meta: PresetMeta;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const localMeta = useMemo(() => getPresetCardMeta(meta.id as PresetId, false), [meta.id]);
  const [fallbackImages, setFallbackImages] = useState(false);

  const bgSrc = fallbackImages ? localMeta.coverBg : meta.coverBg;
  const mgSrc = fallbackImages ? localMeta.coverMg : meta.coverMg;
  const fgSrc = fallbackImages ? localMeta.coverFg : meta.coverFg;

  return (
    <button
      type="button"
      className="quick-preset-card"
      onClick={onClick}
      disabled={disabled}
      aria-busy={loading}
    >
      <div className="quick-preset-card__thumb" aria-hidden="true">
        <img src={bgSrc} alt="" onError={() => setFallbackImages(true)} />
        <img src={mgSrc} alt="" onError={() => setFallbackImages(true)} />
        <img src={fgSrc} alt="" onError={() => setFallbackImages(true)} />
      </div>
      <div className="quick-preset-card__body">
        <span className="quick-preset-card__theme">{meta.theme}</span>
        <h3 className="quick-preset-card__title">
          {loading ? '正在打开…' : meta.title}
        </h3>
        <div className="quick-preset-card__swatches" aria-hidden="true">
          {meta.stageColors.slice(0, 4).map((color, idx) => (
            <span key={`${meta.id}-swatch-${idx}`} style={{ backgroundColor: color }} />
          ))}
        </div>
      </div>
    </button>
  );
}

export function HomeView({
  backendOnline,
  isGenerating,
  loadingPresetId,
  onGenerate,
  onOpenPreset,
}: HomeViewProps) {
  const [emotionText, setEmotionText] = useState('');
  const [va, setVA] = useState<{ valence: number; arousal: number }>({
    valence: 0.3,
    arousal: 0.62,
  });
  const [hintError, setHintError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const presetCards = useMemo(
    () => CURATED_PRESET_IDS.map((id) => getPresetCardMeta(id, backendOnline)),
    [backendOnline],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isGenerating) return;
    if (emotionText.trim().length === 0) {
      setHintError('先写一句此刻的心情，或点选下面的例句。');
      textareaRef.current?.focus();
      return;
    }
    setHintError(null);
    await onGenerate(emotionText, va);
  };

  const applyExample = (example: MoodExample) => {
    setEmotionText(example.text);
    setVA(example.va);
    setHintError(null);
  };

  return (
    <div className="home-view">
      <section className="home-hero">
        <p className="home-eyebrow">情绪倾诉</p>
        <h1 className="home-title">把此刻的心情，折进一页会呼吸的纸景里</h1>
        <p className="home-lead">
          写下眼前的感受，或在右侧调好情绪坐标。提交后会优先请求云端故事与插画生成服务；未配置密钥或离线时，会挑一本相近的内置典藏打开。
        </p>
      </section>

      <section className="home-grid" aria-label="情绪输入与坐标设置">
        <form className="composer-card" onSubmit={handleSubmit}>
          <label className="composer-label" htmlFor="emotion-input">
            此刻想说的话
          </label>
          <textarea
            ref={textareaRef}
            id="emotion-input"
            className="emotion-textarea"
            rows={5}
            maxLength={500}
            disabled={isGenerating}
            placeholder="比如：今天心里有点乱，想找个安静的地方慢慢喘口气……"
            value={emotionText}
            onChange={(event) => {
              setEmotionText(event.currentTarget.value);
              if (hintError) setHintError(null);
            }}
          />
          <div className="composer-meta">
            <span>共情、接纳、转化、希望四页分镜</span>
            <span className="char-count">{emotionText.length} / 500</span>
          </div>

          <div className="prompt-chips" role="group" aria-label="心情例句">
            {MOOD_EXAMPLES.map((example) => (
              <button
                key={example.id}
                type="button"
                className="prompt-chip"
                disabled={isGenerating}
                onClick={() => applyExample(example)}
              >
                {example.label}
              </button>
            ))}
          </div>

          {hintError && (
            <p
              role="alert"
              style={{ margin: '12px 0 0', fontSize: '0.86rem', color: '#8c4f28' }}
            >
              {hintError}
            </p>
          )}

          <div className="composer-actions">
            <button
              type="submit"
              className={`btn btn--primary${isGenerating ? ' is-busy' : ''}`}
              disabled={isGenerating}
              aria-busy={isGenerating}
            >
              {isGenerating && <span className="spinner" aria-hidden="true" />}
              {isGenerating ? '正在准备绘本…' : '生成疗愈立体绘本'}
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={isGenerating || loadingPresetId !== null}
              onClick={() => void onOpenPreset('breath')}
            >
              直接翻看典藏
            </button>
          </div>
        </form>

        <aside className="pad-panel" aria-label="二维情绪坐标画板">
          <EmotionPad
            valence={va.valence}
            arousal={va.arousal}
            disabled={isGenerating}
            onChange={(nextV, nextA) => setVA({ valence: nextV, arousal: nextA })}
          />
          <p className="section-sub" style={{ marginTop: 14 }}>
            坐标会联动绘本的冷暖色温、薄雾柔光、雨丝与花瓣粒子以及背景音色，翻页后也可以随时再调。
          </p>
        </aside>
      </section>

      <section className="home-presets" aria-label="离线典藏入口">
        <div className="section-heading">
          <h2 className="section-title">内置典藏</h2>
          <p className="section-sub">不用等待生成，可以直接翻看这三套三层纸艺绘本。</p>
        </div>

        <div className="quick-presets-grid">
          {presetCards.map((meta) => (
            <QuickPresetCard
              key={meta.id}
              meta={meta}
              loading={loadingPresetId === meta.id}
              disabled={isGenerating || loadingPresetId !== null}
              onClick={() => void onOpenPreset(meta.id as PresetId)}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
