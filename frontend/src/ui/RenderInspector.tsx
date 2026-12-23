import { useMemo } from 'react';
import type { BookPage } from './types';

export interface RenderInspectorProps {
  open: boolean;
  bookId: string;
  currentPage: BookPage;
  valence: number;
  arousal: number;
  fps: number | null;
  frameMs: number | null;
  frameHistory: number[];
  canvasWidth: number;
  canvasHeight: number;
  dpr: number;
  pointerOffset: { x: number; y: number };
  paused: boolean;
  webglFallback: boolean;
  onApplySnapshot?: (valence: number, arousal: number) => void;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

const EMOTION_SNAPSHOTS = [
  { label: '冷雨 · 低效价', valence: 0.15, arousal: 0.8 },
  { label: '微光 · 过渡', valence: 0.5, arousal: 0.45 },
  { label: '暖阳 · 花瓣', valence: 0.9, arousal: 0.35 },
] as const;

function FrameSparkline({ samples }: { samples: number[] }) {
  const width = 320;
  const height = 74;
  const padX = 6;
  const padY = 8;

  if (samples.length < 2) {
    return (
      <div className="inspector-sparkline">
        <div className="metric-label">最近 48 帧耗时折线</div>
        <div className="metric-sub" style={{ padding: '18px 0' }}>
          等待采样数据…
        </div>
      </div>
    );
  }

  const maxSample = Math.max(24, ...samples);
  const scaleMax = Math.ceil(maxSample / 10) * 10;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = samples.map((val, idx) => {
    const x = padX + (idx / Math.max(1, samples.length - 1)) * innerW;
    const y = height - padY - (Math.min(val, scaleMax) / scaleMax) * innerH;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const areaPoints = [
    `${padX},${height - padY}`,
    ...points,
    `${(padX + innerW).toFixed(1)},${height - padY}`,
  ].join(' ');

  const ref16Y = height - padY - (16.7 / scaleMax) * innerH;

  return (
    <div className="inspector-sparkline">
      <div className="inspector-sparkline__head">
        <span>最近 {samples.length} 帧耗时折线（ms）</span>
        <span className="va-slider__value">上限 {scaleMax}ms</span>
      </div>
      <svg
        className="inspector-sparkline__svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`最近 ${samples.length} 帧渲染耗时折线图`}
      >
        <line
          x1={padX}
          y1={ref16Y}
          x2={width - padX}
          y2={ref16Y}
          stroke="rgba(60, 99, 88, 0.35)"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        <text
          x={padX + 2}
          y={Math.max(11, ref16Y - 3)}
          fontSize="9"
          fill="#6b6156"
        >
          16.7ms
        </text>
        <polygon points={areaPoints} fill="rgba(194, 122, 78, 0.14)" />
        <polyline
          points={points.join(' ')}
          fill="none"
          stroke="#c27a4e"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

function DepthProfileDiagram({ pointerOffset }: { pointerOffset: { x: number; y: number } }) {
  const width = 320;
  const height = 104;
  // 与 shaders.ts 中的正交斜切方向一致 (viewOffset.x = -0.18 * view.x)。
  const shift = -pointerOffset.x * 16;
  const layers = [
    { id: 'bg', z: 0.0, baseX: 74, color: '#7c9eb2', label: 'bg z=0.0' },
    { id: 'mg', z: 0.5, baseX: 158, color: '#3c6358', label: 'mg z=0.5' },
    { id: 'fg', z: 1.0, baseX: 242, color: '#c27a4e', label: 'fg z=1.0' },
  ];

  const camX = 158 - shift * 0.45;
  const camY = 14;

  return (
    <div className="inspector-depth-diagram">
      <div className="inspector-depth-diagram__head">
        <span>2.5D Z-Depth 侧视剖面（随指针偏移）</span>
        <span className="va-slider__value">px {pointerOffset.x.toFixed(2)}</span>
      </div>
      <svg
        className="inspector-depth-diagram__svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="三层纸艺 Z-Depth 侧视剖面图"
      >
        <line x1="28" y1="84" x2="292" y2="84" stroke="rgba(42,37,32,0.22)" strokeWidth="1.5" />
        {layers.map((layer) => {
          const lx = layer.baseX + shift * layer.z * 0.28;
          return (
            <line
              key={`ray-${layer.id}`}
              x1={camX}
              y1={camY}
              x2={lx}
              y2="52"
              stroke="rgba(42,37,32,0.16)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          );
        })}
        <circle cx={camX} cy={camY} r="4" fill="#2a2520" />
        <text x={camX + 8} y={camY + 3} fontSize="9.5" fill="#433b33">
          正交斜切视角
        </text>
        {layers.map((layer) => {
          const lx = layer.baseX + shift * layer.z * 0.28;
          return (
            <g key={layer.id}>
              <line
                x1={lx}
                y1="30"
                x2={lx}
                y2="84"
                stroke={layer.color}
                strokeWidth={layer.id === 'fg' ? 4 : 3}
                strokeLinecap="round"
              />
              <text x={lx} y="98" textAnchor="middle" fontSize="9.5" fill="#6b6156">
                {layer.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function RenderInspector({
  open,
  bookId,
  currentPage,
  valence,
  arousal,
  fps,
  frameMs,
  frameHistory,
  canvasWidth,
  canvasHeight,
  dpr,
  pointerOffset,
  paused,
  webglFallback,
  onApplySnapshot,
}: RenderInspectorProps) {
  const v = clamp01(valence);
  const a = clamp01(arousal);

  // 以下数值公式与 frontend/src/graphics/shaders.ts、PopUpBookEngine.ts 保持一致。
  const metrics = useMemo(() => {
    const tintR = 0.69 + (1.16 - 0.69) * v;
    const tintG = 0.86 + (0.96 - 0.86) * v;
    const tintB = 1.12 + (0.74 - 1.12) * v;
    const glowPeak = 0.06 + 0.32 * v;
    const glowFreq = 0.7 + 2.0 * a;
    const mistBase = (1 - v) * 0.09;
    const mistPeak = (1 - v) * 0.15;
    const vignette = 0.12 + 0.42 * (1 - v) + 0.18 * a;
    const morph = smoothstep(0.25, 0.75, v);
    const particleAlphaPeak = 0.27 + 0.53 * a;
    const particleSpeed = (0.12 + 0.48 * a) * (1.45 - 1.22 * v);

    let particleMode = '过渡';
    if (v <= 0.25) particleMode = '雨丝';
    else if (v >= 0.75) particleMode = '光斑花瓣';

    return {
      tintR,
      tintG,
      tintB,
      glowPeak,
      glowFreq,
      mistBase,
      mistPeak,
      vignette,
      morph,
      particleAlphaPeak,
      particleSpeed,
      particleMode,
    };
  }, [a, v]);

  const depthUrl = currentPage.layers.find((layer) => Boolean(layer.depth_map_url))?.depth_map_url;

  if (!open) return null;

  const fpsDisplay = paused
    ? '已暂停'
    : webglFallback
      ? '降级'
      : fps !== null
        ? `${fps} FPS`
        : '采样中';

  const frameDisplay = paused
    ? '—'
    : webglFallback
      ? 'CSS 视差'
      : frameMs !== null
        ? `${frameMs.toFixed(1)} ms`
        : '等待首帧';

  const rows = [
    { label: '色温混合 (v)', pct: v * 100, value: v.toFixed(2) },
    { label: '柔光权重峰值', pct: (metrics.glowPeak / 0.38) * 100, value: metrics.glowPeak.toFixed(3) },
    { label: '薄雾系数基准', pct: (metrics.mistBase / 0.09) * 100, value: metrics.mistBase.toFixed(3) },
    { label: '暗角边缘强度', pct: Math.min(100, (metrics.vignette / 0.72) * 100), value: metrics.vignette.toFixed(3) },
    { label: `粒子·${metrics.particleMode}`, pct: metrics.morph * 100, value: metrics.morph.toFixed(2) },
  ];

  const hasCanvasSize = !webglFallback && canvasWidth > 0 && canvasHeight > 0;

  return (
    <section className="inspector-panel" aria-label="渲染参数透视面板" aria-live="polite">
      <div className="inspector-header">
        <h3 className="inspector-title">渲染参数透视</h3>
        <div className="inspector-chips">
          <span className="inspector-chip">
            {webglFallback ? 'CSS 视差降级' : 'WebGL 2'}
          </span>
          {hasCanvasSize && (
            <>
              <span className="inspector-chip">
                {canvasWidth}×{canvasHeight}
              </span>
              <span className="inspector-chip">DPR {dpr.toFixed(2)}</span>
            </>
          )}
          <span className="inspector-chip">
            {bookId} · 第 {currentPage.page} 页
          </span>
        </div>
      </div>

      <div className="inspector-grid">
        <div>
          <div className="inspector-metrics">
            <div className="metric-item">
              <span className="metric-label">实时帧率 / 帧耗时</span>
              <span className="metric-value">{fpsDisplay}</span>
              <span className="metric-sub">{frameDisplay}</span>
            </div>

            <div className="metric-item">
              <span className="metric-label">当前页几何规格</span>
              <span className="metric-value">19,200 三角面</span>
              <span className="metric-sub">3 层 × 80×40 网格（9,963 顶点）</span>
            </div>

            <div className="metric-item">
              <span className="metric-label">GPU 情绪粒子</span>
              <span className="metric-value">150 颗 · {metrics.particleMode}</span>
              <span className="metric-sub">
                速率 {metrics.particleSpeed.toFixed(2)}× · α≤{metrics.particleAlphaPeak.toFixed(2)}
              </span>
            </div>

            <div className="metric-item">
              <span className="metric-label">色温乘子 RGB</span>
              <span className="metric-value">
                {metrics.tintR.toFixed(2)}, {metrics.tintG.toFixed(2)}, {metrics.tintB.toFixed(2)}
              </span>
              <span className="metric-sub">
                呼吸频角 {metrics.glowFreq.toFixed(2)} rad/s · 薄雾峰值 {metrics.mistPeak.toFixed(3)}
              </span>
            </div>
          </div>

          <div className="shader-params">
            {rows.map((row) => (
              <div key={row.label} className="shader-param-row">
                <span>{row.label}</span>
                <div className="shader-param-bar" aria-hidden="true">
                  <div
                    className="shader-param-fill"
                    style={{ width: `${Math.max(2, Math.min(100, row.pct)).toFixed(1)}%` }}
                  />
                </div>
                <span className="va-slider__value">{row.value}</span>
              </div>
            ))}
          </div>

          {onApplySnapshot && (
            <div className="inspector-presets" role="group" aria-label="情绪着色对照快照">
              {EMOTION_SNAPSHOTS.map((snap) => {
                const active =
                  Math.abs(v - snap.valence) < 0.015 && Math.abs(a - snap.arousal) < 0.015;
                return (
                  <button
                    key={snap.label}
                    type="button"
                    className={`inspector-preset-btn${active ? ' is-active' : ''}`}
                    onClick={() => onApplySnapshot(snap.valence, snap.arousal)}
                  >
                    {snap.label} ({snap.valence.toFixed(2)}, {snap.arousal.toFixed(2)})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="inspector-layers">
          <FrameSparkline samples={frameHistory} />
          <DepthProfileDiagram pointerOffset={pointerOffset} />

          <div className="metric-label" style={{ marginTop: 4 }}>
            当前页分层插画与灰度深度图（单层 relief 位移 ±0.0475 · 边缘 0.12 平滑衰减）
          </div>
          <div className="layer-thumbs">
            {currentPage.layers.map((layer) => (
              <figure key={`${bookId}-${currentPage.page}-${layer.id}`} className="layer-thumb">
                <div className="layer-thumb__frame">
                  <img
                    className="layer-thumb__img"
                    src={layer.image_url}
                    alt={`第 ${currentPage.page} 页 ${layer.id} 分层插画`}
                    loading="lazy"
                  />
                </div>
                <figcaption className="layer-thumb__caption">
                  {layer.id.toUpperCase()} · z={layer.z_depth.toFixed(1)}
                </figcaption>
              </figure>
            ))}

            {depthUrl && (
              <figure className="layer-thumb">
                <div className="layer-thumb__frame">
                  <img
                    className="layer-thumb__img layer-thumb__img--depth"
                    src={depthUrl}
                    alt={`第 ${currentPage.page} 页灰度深度图`}
                    loading="lazy"
                  />
                </div>
                <figcaption className="layer-thumb__caption">DEPTH · relief</figcaption>
              </figure>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
