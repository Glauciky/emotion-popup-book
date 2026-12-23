import { useCallback, useId, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export interface EmotionPadProps {
  valence: number;
  arousal: number;
  onChange: (valence: number, arousal: number) => void;
  compact?: boolean;
  disabled?: boolean;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export function describeEmotionAtmosphere(valence: number, arousal: number): string {
  const v = clamp01(valence);
  const a = clamp01(arousal);

  if (v < 0.34) {
    if (a >= 0.66) return '细雨微凉 · 紧绷';
    if (a >= 0.36) return '薄雾低垂 · 沉静';
    return '深蓝夜海 · 孤单';
  }
  if (v < 0.66) {
    if (a >= 0.66) return '风起草梢 · 微澜';
    if (a >= 0.36) return '云间微光 · 缓释';
    return '林间薄暮 · 安宁';
  }
  if (a >= 0.66) return '暖阳花瓣 · 轻盈';
  if (a >= 0.36) return '晴日纸窗 · 明朗';
  return '晚风清茶 · 安稳';
}

export function EmotionPad({
  valence,
  arousal,
  onChange,
  compact = false,
  disabled = false,
}: EmotionPadProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<number | null>(null);
  const idPrefix = useId();
  const valenceId = `${idPrefix}-valence`;
  const arousalId = `${idPrefix}-arousal`;

  const v = clamp01(Number.isFinite(valence) ? valence : 0.5);
  const a = clamp01(Number.isFinite(arousal) ? arousal : 0.5);
  const moodLabel = describeEmotionAtmosphere(v, a);

  const updateFromClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const el = padRef.current;
      if (!el || disabled) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nextV = Math.round(clamp01((clientX - rect.left) / rect.width) * 100) / 100;
      const nextA = Math.round(clamp01(1 - (clientY - rect.top) / rect.height) * 100) / 100;
      onChange(nextV, nextA);
    },
    [disabled, onChange],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    draggingRef.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingRef.current !== event.pointerId) return;
    updateFromClientPoint(event.clientX, event.clientY);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingRef.current !== event.pointerId) return;
    draggingRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  // 将圆点中心微收于画板内边距，避免紧贴边缘时被圆角裁切。
  const dotLeft = `${(v * 100).toFixed(2)}%`;
  const dotTop = `${((1 - a) * 100).toFixed(2)}%`;

  return (
    <div className={`emotion-pad${compact ? ' emotion-pad--compact' : ''}`}>
      <div className="emotion-pad__mood">
        <span className="emotion-pad__mood-label">{moodLabel}</span>
        <span className="emotion-pad__coords">
          V {v.toFixed(2)} · A {a.toFixed(2)}
        </span>
      </div>

      <div className="emotion-pad__canvas-wrap">
        <div
          ref={padRef}
          className="emotion-pad__surface"
          role="group"
          aria-label="二维效价与唤醒度情绪坐标画板"
          aria-disabled={disabled}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          style={{
            touchAction: 'none',
            opacity: disabled ? 0.65 : 1,
            cursor: disabled ? 'not-allowed' : 'crosshair',
          }}
        >
          <div className="emotion-pad__axis emotion-pad__axis--x" aria-hidden="true" />
          <div className="emotion-pad__axis emotion-pad__axis--y" aria-hidden="true" />

          <span className="emotion-pad__quadrant emotion-pad__quadrant--tl">焦虑紧绷</span>
          <span className="emotion-pad__quadrant emotion-pad__quadrant--tr">明朗雀跃</span>
          <span className="emotion-pad__quadrant emotion-pad__quadrant--bl">低落孤单</span>
          <span className="emotion-pad__quadrant emotion-pad__quadrant--br">宁静安稳</span>

          <span
            className="emotion-pad__dot"
            style={{ left: dotLeft, top: dotTop, zIndex: 3 }}
            aria-hidden="true"
          />
        </div>
      </div>

      <div className="emotion-pad__sliders">
        <label className="va-slider" htmlFor={valenceId}>
          <span className="va-slider__head">
            <span className="va-slider__label">效价 Valence</span>
            <span className="va-slider__value">{v.toFixed(2)}</span>
          </span>
          <input
            id={valenceId}
            className="va-slider__input"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={v}
            disabled={disabled}
            onChange={(event) => onChange(event.currentTarget.valueAsNumber, a)}
          />
        </label>

        <label className="va-slider" htmlFor={arousalId}>
          <span className="va-slider__head">
            <span className="va-slider__label">唤醒度 Arousal</span>
            <span className="va-slider__value">{a.toFixed(2)}</span>
          </span>
          <input
            id={arousalId}
            className="va-slider__input"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={a}
            disabled={disabled}
            onChange={(event) => onChange(v, event.currentTarget.valueAsNumber)}
          />
        </label>
      </div>
    </div>
  );
}
