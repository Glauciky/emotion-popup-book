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
        <div className="inspector-sparkline__head">
          <span>最近 48 帧耗时折线（ms）</span>
          <span className="va-slider__value">采样中</span>
        </div>
        <div className="metric-sub" style={{ padding: '16px 0' }}>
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
        <text x={padX + 2} y={Math.max(11, ref16Y - 3)} fontSize="9" fill="#6b6156">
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

function DepthProfileDiagram({
  pointerOffset,
  valence,
}: {
  pointerOffset: { x: number; y: number };
  valence: number;
}) {
  const width = 320;
  const height = 112;
  // 对齐 PopUpBookEngine.ts 透视相机 3D 轨道偏移（camX = view.x * 0.34，主光随 v 游走）。
  const camX = 278;
  const camY = 58 - pointerOffset.y * 14 - pointerOffset.x * 10;
  const lightX = 228 + valence * 28;
  const lightY = 16;

  // 左侧为书壳背板与三层纸片真实 3D 深度位置（zBase = 0.082 + 0.255 * depth）。
  const layers = [
    { id: 'bg', z: 0.082, x: 74, color: '#7c9eb2', label: 'bg 0.082' },
    { id: 'mg', z: 0.21, x: 118, color: '#3c6358', label: 'mg 0.210' },
    { id: 'fg', z: 0.337, x: 162, color: '#c27a4e', label: 'fg 0.337' },
  ];

  return (
    <div className="inspector-depth-diagram">
      <div className="inspector-depth-diagram__head">
        <span>3D 透视视锥与分层剖面（随指针偏移）</span>
        <span className="va-slider__value">orbit {pointerOffset.x.toFixed(2)}</span>
      </div>
      <svg
        className="inspector-depth-diagram__svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="透视相机视锥、主光方向与三层纸艺 3D 深度剖面图"
      >
        {/* 精装书底座与承影面 */}
        <line x1="22" y1="88" x2="298" y2="88" stroke="rgba(42,37,32,0.18)" strokeWidth="1" />
        <rect x="44" y="81" width="132" height="7" rx="2" fill="rgba(186,155,127,0.55)" />
        <text x="44" y="102" fontSize="9" fill="#6b6156">
          精装书壳与叠页底座
        </text>

        {/* 透视视锥边界 */}
        <polygon
          points={`${camX},${camY} ${layers[0].x},24 ${layers[0].x},82`}
          fill="rgba(60, 99, 88, 0.07)"
        />
        <line
          x1={camX}
          y1={camY}
          x2={layers[0].x}
          y2="24"
          stroke="rgba(60,99,88,0.34)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <line
          x1={camX}
          y1={camY}
          x2={layers[0].x}
          y2="82"
          stroke="rgba(60,99,88,0.34)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* 主方向光投射向量 */}
        <line
          x1={lightX}
          y1={lightY}
          x2="132"
          y2="62"
          stroke="rgba(194,122,78,0.6)"
          strokeWidth="1.4"
          strokeDasharray="4 2"
        />
        <circle cx={lightX} cy={lightY} r="4" fill="#d99a54" />
        <text x={lightX - 4} y="11" textAnchor="end" fontSize="8.8" fill="#8c5a37">
          DirectionalLight
        </text>

        {/* 透视相机节点 */}
        <circle cx={camX} cy={camY} r="4.2" fill="#2a2520" />
        <text x={camX} y={camY + 15} textAnchor="middle" fontSize="8.8" fill="#433b33">
          FOV 34°
        </text>

        {/* 三层纸艺平面 */}
        {layers.map((layer) => (
          <g key={layer.id}>
            <line
              x1={layer.x}
              y1="26"
              x2={layer.x}
              y2="82"
              stroke={layer.color}
              strokeWidth={layer.id === 'fg' ? 3.8 : 3}
              strokeLinecap="round"
            />
            <text x={layer.x} y="20" textAnchor="middle" fontSize="8.6" fill="#6b6156">
              {layer.label}
            </text>
          </g>
        ))}

        {/* Z 轴箭头 */}
        <text x="190" y="102" fontSize="8.6" fill="#8a7f72">
          +z 朝向观者 →
        </text>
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

  // 以下数值公式与新版 frontend/src/graphics/shaders.ts 和 PopUpBookEngine.ts 严格一致。
  const metrics = useMemo(() => {
    const tintR = 0.78 + (1.05 - 0.78) * v;
    const tintG = 0.89 + (0.95 - 0.89) * v;
    const tintB = 1.04 + (0.83 - 1.04) * v;
    const keyIntensity = 1.85 + 0.45 * v;
    const specWeight = 0.12 + 0.04 * v;
    const glowPeak = 0.06 + 0.32 * v;
    const glowFreq = 0.7 + 2.0 * a;
    const mistBase = (1 - v) * 0.09;
    const mistPeak = (1 - v) * 0.15;
    const vignette = 0.1 + 0.36 * (1 - v) + 0.15 * a;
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
      keyIntensity,
      specWeight,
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
    { label: '暗角边缘强度', pct: Math.min(100, (metrics.vignette / 0.61) * 100), value: metrics.vignette.toFixed(3) },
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
          {!webglFallback && (
            <>
              <span className="inspector-chip">PerspectiveCamera 34°</span>
              <span className="inspector-chip">PCFSoftShadowMap 1024²</span>
              <span className="inspector-chip">Blinn-Phong</span>
            </>
          )}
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
              <span className="metric-label">当前页 + 精装书底座</span>
              <span className="metric-value">23,040 三角面</span>
              <span className="metric-sub">
                纸层 3×80×48（11,907 顶点）· 书壳 7 网格（300v/178t）
              </span>
            </div>

            <div className="metric-item">
              <span className="metric-label">3D 体积情绪粒子</span>
              <span className="metric-value">150 颗 · {metrics.particleMode}</span>
              <span className="metric-sub">
                速率 {metrics.particleSpeed.toFixed(2)}× · α≤{metrics.particleAlphaPeak.toFixed(2)}
              </span>
            </div>

            <div className="metric-item">
              <span className="metric-label">Blinn-Phong 光照参数</span>
              <span className="metric-value">
                主光 {metrics.keyIntensity.toFixed(2)} · 高光 {metrics.specWeight.toFixed(2)}
              </span>
              <span className="metric-sub">
                色温 {metrics.tintR.toFixed(2)}/{metrics.tintG.toFixed(2)}/{metrics.tintB.toFixed(2)} · 半球补光 2.15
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
          <DepthProfileDiagram pointerOffset={pointerOffset} valence={v} />

          <div className="metric-label" style={{ marginTop: 4 }}>
            当前页分层插画与灰度深度图（浮雕 +0.064 · 边缘 0.12 平滑衰减 · 阴影强度 0.72）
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
