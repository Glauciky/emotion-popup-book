// PopUpBookEngine —— 2.5D 动态立体绘本渲染引擎（Gate 0 空壳占位类）
//
// 本文件由总管搭建，仅严格定义类型与方法签名，供队友 A 在 Gate 1 替换为
// Three.js + 自定义 GLSL Shader 的真实实现。
// 方法签名与 SPEC.md 逐字一致，替换实现时不得改动签名；自查导出方法签名
// 与 SPEC.md 100% 一致后再提 PR。

export interface LayerDef {
  id: string;
  z_depth: number;
  image_url: string;
  depth_map_url?: string;
}

export interface BookPage {
  page: number;
  stage: '共情' | '接纳' | '转化' | '希望';
  text: string;
  layers: LayerDef[];
  palette: { bg: string; accent: string };
  emotion_va: { valence: number; arousal: number };
}

export interface BookDef {
  id: string;
  title: string;
  theme: string;
  pages: BookPage[];
}

export class PopUpBookEngine {
  private container: HTMLElement;
  private book: BookDef;
  private currentPage: number;

  constructor(container: HTMLElement, book: BookDef) {
    this.container = container;
    this.book = book;
    this.currentPage = 1;
    // TODO(Gate 1, 队友 A): 在 container 内初始化 Three.js 渲染器、场景、相机。
  }

  loadBook(book: BookDef): void {
    this.book = book;
    this.currentPage = 1;
    // TODO(Gate 1, 队友 A): 按 book.pages 加载各页分层图与深度图，构建多层透明图层
    // （按 z_depth 空间排布），并做边缘防拉伸 / 防撕裂处理。
  }

  setEmotionVA(valence: number, arousal: number): void {
    // TODO(Gate 1, 队友 A): 根据 valence / arousal 实时插值控制画面色温、柔光
    // （Bloom / 光晕）、暗角和氛围粒子（低效价偏冷雨丝 / 薄雾，高效价偏暖光斑 /
    // 飘落花瓣）。参数取值范围 0–1。
    void valence;
    void arousal;
  }

  nextPage(): void {
    // TODO(Gate 1, 队友 A): 翻页时实现三维曲面弯曲（贝塞尔或正弦顶点变形），
    // 再把内部页码推进到下一页。
    this.goToPage(this.currentPage + 1);
  }

  prevPage(): void {
    this.goToPage(this.currentPage - 1);
  }

  goToPage(n: number): void {
    const clamped = Math.min(Math.max(n, 1), this.book.pages.length);
    this.currentPage = clamped;
    // TODO(Gate 1, 队友 A): 翻到新页时前景纸片绕底部铰链轴从 0° 平滑旋转立起至 90°，
    // 并切换到对应页的分层渲染。
    void this.container;
  }

  getCurrentPage(): number {
    return this.currentPage;
  }

  start(): void {
    // TODO(Gate 1, 队友 A): 启动渲染循环（requestAnimationFrame），驱动视差、
    // 粒子与呼吸浮动动画。
  }

  stop(): void {
    // TODO(Gate 1, 队友 A): 停止渲染循环。
  }

  dispose(): void {
    // TODO(Gate 1, 队友 A): 释放 Three.js 渲染器、几何体、材质与纹理，移除事件监听。
  }
}
