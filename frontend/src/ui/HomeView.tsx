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
    label: '焦虑：赶作业睡不着',
    text: '最近赶作业和考试压力很大，晚上总是静不下来，有点睡不着。',
    va: { valence: 0.24, arousal: 0.8 },
  },
  {
    id: 'harbor',
    label: '孤独：房间有些冷清',
    text: '一个人待在房间里觉得有些冷清，突然很想家，希望有盏灯陪着。',
    va: { valence: 0.25, arousal: 0.24 },
  },
  {
    id: 'sunshower',
    label: '低落：下雨天好疲惫',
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
        <img
          src={bgSrc}
          alt=""
          onError={() => setFallbackImages(true)}
        />
        <img
          src={mgSrc}
          alt=""
          onError={() => setFallbackImages(true)}
        />
        <img
          src={fgSrc}
          alt=""
          onError={() => setFallbackImages(true)}
        />
      </div>
      <div className="quick-preset-card__body">
        <span className="quick-preset-card__theme">{meta.theme}</span>
        <h3 className="quick-preset-card__title">
          {loading ? '正在翻开…' : meta.title}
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
      setHintError('可以先写下一句此刻的心情，或点选上方的心情例句。');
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
        <p className="home-eyebrow">纸间光景 · 情绪疗愈 2.5D 动态立体绘本</p>
        <h1 className="home-title">把此刻的心情，折进一页会呼吸的纸景里</h1>
        <p className="home-lead">
          写下眼前的感受，或在右侧轻点情绪坐标。提交后将优先请求云端故事与插画生成服务；若当前未配置密钥或处于离线状态，会自动匹配最贴合心境的离线典藏绘本。
        </p>
      </section>

      <section className="home-grid" aria-label="情绪倾诉与坐标设定">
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
            placeholder="比如：今天心里像揣了一团乱麻，想找一个安静的地方慢慢喘口气……"
            value={emotionText}
            onChange={(event) => {
              setEmotionText(event.currentTarget.value);
              if (hintError) setHintError(null);
            }}
          />
          <div className="composer-meta">
            <span>自动衔接「共情 → 接纳 → 转化 → 希望」四页分镜</span>
            <span className="char-count">{emotionText.length} / 500</span>
          </div>

          <div className="prompt-chips" role="group" aria-label="一键填入心情例句">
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
              {isGenerating ? '正在编织纸层光景…' : '生成疗愈立体绘本'}
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              disabled={isGenerating || loadingPresetId !== null}
              onClick={() => void onOpenPreset('breath')}
            >
              先翻开示例绘本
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
            坐标将同步调制立体书的冷暖色温、柔光薄雾、雨丝/花瓣粒子与疗愈音色，进入阅读页后仍可随时微调。
          </p>
        </aside>
      </section>

      <section className="home-presets" aria-label="离线典藏快捷入口">
        <div className="section-heading">
          <h2 className="section-title">离线典藏 · 随时翻开</h2>
          <p className="section-sub">
            无需等待云端接口，直接体验三套完整三层纸艺与深度视差绘本。
          </p>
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
