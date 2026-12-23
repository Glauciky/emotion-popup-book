import * as THREE from 'three';
import {
  paperVertex,
  paperFragment,
  paperDepthVertex,
  paperDepthFragment,
  particleVertex,
  particleFragment,
} from './shaders';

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

const clamp = THREE.MathUtils.clamp;
const smooth = (x: number) => THREE.MathUtils.smoothstep(x, 0, 1);

const PAGE_W = 2.10;
const PAGE_H = 1.40;
const PAGE_ASPECT = PAGE_W / PAGE_H;
const SEG_X = 80;
const SEG_Y = 48;
const PARTICLE_COUNT = 150;
const CAMERA_FOV = 34;

type Sheet = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

interface BookStageRig {
  group: THREE.Group;
  deskMaterial: THREE.MeshStandardMaterial;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  textures: THREE.Texture[];
}

// 生成精装布面亚麻纹路贴图，零外部资源依赖。
function makeLinenTexture(): THREE.CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#b49578';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 256; i += 2) {
    const alpha = i % 4 === 0 ? 0.11 : 0.05;
    ctx.fillStyle = i % 6 === 0 ? `rgba(255,248,236,${alpha})` : `rgba(82,56,36,${alpha})`;
    ctx.fillRect(0, i, 256, 1);
    ctx.fillRect(i, 0, 1, 256);
  }

  // 封面外圈做柔和压痕暗边，增强书壳边缘手工装帧感。
  const grad = ctx.createRadialGradient(128, 128, 72, 128, 128, 180);
  grad.addColorStop(0, 'rgba(255,248,238,0.08)');
  grad.addColorStop(1, 'rgba(62,40,24,0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

// 生成书页侧边叠层细纹（vertical=true 用于左右切口，false 用于上下切口）。
function makePageEdgeTexture(vertical: boolean): THREE.CanvasTexture | null {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#f6efe2';
  ctx.fillRect(0, 0, 128, 128);

  const lines = 44;
  const step = 128 / lines;
  for (let i = 0; i < lines; i++) {
    const pos = i * step;
    const tone = i % 3 === 0 ? 'rgba(138,116,90,0.34)' : 'rgba(168,146,118,0.18)';
    ctx.fillStyle = tone;
    if (vertical) {
      ctx.fillRect(pos, 0, 1, 128);
    } else {
      ctx.fillRect(0, pos, 128, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

// 程序化构建 3D 精装立体书底座：承影桌面、硬壳封面、圆弧书脊、环衬纸、左右叠层书页与凹陷中缝。
function createBookBase(): BookStageRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const linenTex = makeLinenTexture();
  const edgeTexV = makePageEdgeTexture(true);
  const edgeTexH = makePageEdgeTexture(false);
  if (linenTex) textures.push(linenTex);
  if (edgeTexV) textures.push(edgeTexV);
  if (edgeTexH) textures.push(edgeTexH);

  // 1. 桌面承影面：颜色随当前页 palette.bg 与情绪 VA 柔和融合。
  const deskGeo = new THREE.PlaneGeometry(16, 12, 1, 1);
  const deskMaterial = new THREE.MeshStandardMaterial({
    color: 0xf4eee4,
    roughness: 0.96,
    metalness: 0.0,
  });
  const deskPlane = new THREE.Mesh(deskGeo, deskMaterial);
  deskPlane.position.set(0, 0, -0.044);
  deskPlane.receiveShadow = true;
  group.add(deskPlane);
  geometries.push(deskGeo);
  materials.push(deskMaterial);

  // 2. 硬壳精装封面（暖胡桃亚麻布面）
  const coverGeo = new THREE.BoxGeometry(2.30, 1.58, 0.044);
  const coverMat = new THREE.MeshStandardMaterial({
    color: 0xba9b7f,
    map: linenTex,
    roughness: 0.86,
    metalness: 0.02,
  });
  const hardcover = new THREE.Mesh(coverGeo, coverMat);
  hardcover.position.set(0, 0, -0.020);
  hardcover.castShadow = true;
  hardcover.receiveShadow = true;
  group.add(hardcover);
  geometries.push(coverGeo);
  materials.push(coverMat);

  // 3. 圆弧装帧外书脊
  const spineBackGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.584, 16, 1);
  const spineBackMat = new THREE.MeshStandardMaterial({
    color: 0x9c7c60,
    map: linenTex,
    roughness: 0.88,
    metalness: 0.03,
  });
  const spineBack = new THREE.Mesh(spineBackGeo, spineBackMat);
  spineBack.position.set(0, 0, -0.020);
  spineBack.scale.set(1.2, 1.0, 0.65);
  spineBack.castShadow = true;
  spineBack.receiveShadow = true;
  group.add(spineBack);
  geometries.push(spineBackGeo);
  materials.push(spineBackMat);

  // 4. 精装内衬环衬纸层
  const endpaperGeo = new THREE.BoxGeometry(2.21, 1.49, 0.006);
  const endpaperMat = new THREE.MeshStandardMaterial({
    color: 0xf0e7d8,
    roughness: 0.92,
    metalness: 0.0,
  });
  const endpaper = new THREE.Mesh(endpaperGeo, endpaperMat);
  endpaper.position.set(0, 0, 0.005);
  endpaper.castShadow = true;
  endpaper.receiveShadow = true;
  group.add(endpaper);
  geometries.push(endpaperGeo);
  materials.push(endpaperMat);

  // 5. 左右叠层书页厚度块（侧边带程序化纸页细纹，四边微露 0.015 纸页白边）
  const pageBlockGeo = new THREE.BoxGeometry(1.064, 1.432, 0.056);
  const edgeMatV = new THREE.MeshStandardMaterial({
    color: 0xf8f2e7,
    map: edgeTexV,
    roughness: 0.90,
    metalness: 0.0,
  });
  const edgeMatH = new THREE.MeshStandardMaterial({
    color: 0xf8f2e7,
    map: edgeTexH,
    roughness: 0.90,
    metalness: 0.0,
  });
  const pageTopMat = new THREE.MeshStandardMaterial({
    color: 0xfbf6ec,
    roughness: 0.92,
    metalness: 0.0,
  });
  const blockMats = [edgeMatV, edgeMatV, edgeMatH, edgeMatH, pageTopMat, pageTopMat];

  const pageBlockLeft = new THREE.Mesh(pageBlockGeo, blockMats);
  pageBlockLeft.position.set(-0.542, 0, 0.036);
  pageBlockLeft.castShadow = true;
  pageBlockLeft.receiveShadow = true;
  group.add(pageBlockLeft);

  const pageBlockRight = new THREE.Mesh(pageBlockGeo, blockMats);
  pageBlockRight.position.set(0.542, 0, 0.036);
  pageBlockRight.castShadow = true;
  pageBlockRight.receiveShadow = true;
  group.add(pageBlockRight);

  geometries.push(pageBlockGeo);
  materials.push(edgeMatV, edgeMatH, pageTopMat);

  // 6. 凹陷 3D 书脊中缝圆柱槽
  const spineGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.434, 16, 1);
  const spineMat = new THREE.MeshStandardMaterial({
    color: 0xddd0bc,
    roughness: 0.92,
    metalness: 0.0,
  });
  const spineMesh = new THREE.Mesh(spineGeo, spineMat);
  spineMesh.position.set(0, 0, 0.048);
  spineMesh.scale.set(1.0, 1.0, 0.65);
  spineMesh.castShadow = true;
  spineMesh.receiveShadow = true;
  group.add(spineMesh);
  geometries.push(spineGeo);
  materials.push(spineMat);

  return { group, deskMaterial, geometries, materials, textures };
}

function makeParticles() {
  const geometry = new THREE.BufferGeometry();
  const positions = Float32Array.from({ length: PARTICLE_COUNT * 3 }, () => Math.random());
  const seeds = Float32Array.from({ length: PARTICLE_COUNT }, () => Math.random());
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: particleVertex,
    fragmentShader: particleFragment,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    uniforms: {
      va: { value: new THREE.Vector2() },
      clockTime: { value: 0 },
      travel: { value: 0 },
      scale: { value: 1 },
    },
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 100;
  return points;
}

export class PopUpBookEngine {
  private container: HTMLElement;
  private book: BookDef;
  private currentPage = 1;
  private outgoing = 0;
  private elapsed = 0;
  private frame: number | null = null;
  private last = 0;
  private disposed = false;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(CAMERA_FOV, PAGE_ASPECT, 0.1, 100);
  private keyLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private bookRig: BookStageRig;
  private particles = makeParticles();

  private pages: Sheet[][] = [];
  private textures = new Map<string, THREE.Texture>();
  private observer = new ResizeObserver(() => this.resize());

  private aspect = PAGE_ASPECT;
  private baseCamZ = 2.95;
  private pointer = new THREE.Vector2();
  private view = new THREE.Vector2();
  private target = new THREE.Vector2();
  private va = new THREE.Vector2();

  private deskColor = new THREE.Color(0xf6f0e6);
  private targetDeskColor = new THREE.Color(0xf6f0e6);
  private readonly studioWarm = new THREE.Color(0xf7f1e7);
  private readonly pageBgTmp = new THREE.Color();
  private readonly coolLightColor = new THREE.Color(0xdce9f7);
  private readonly warmLightColor = new THREE.Color(0xffebd0);
  private readonly coolSkyColor = new THREE.Color(0xe6eff8);
  private readonly warmSkyColor = new THREE.Color(0xfff8ed);

  constructor(container: HTMLElement, book: BookDef) {
    this.container = container;
    this.book = book;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // 主方向光：1024×1024 PCF 软阴影，紧致正交视锥覆盖整本精装书与弹出层。
    this.keyLight = new THREE.DirectionalLight(0xfff1dc, 2.05);
    this.keyLight.position.set(0.85, 1.45, 3.10);
    this.keyLight.target.position.set(0, -0.02, 0.10);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.left = -2.2;
    this.keyLight.shadow.camera.right = 2.2;
    this.keyLight.shadow.camera.top = 1.8;
    this.keyLight.shadow.camera.bottom = -1.8;
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 7.5;
    this.keyLight.shadow.bias = -0.0006;
    this.keyLight.shadow.normalBias = 0.018;
    this.keyLight.shadow.radius = 2.6;
    this.keyLight.shadow.intensity = 0.72;

    this.hemiLight = new THREE.HemisphereLight(0xf6f1e8, 0xebdfd0, 2.15);

    this.bookRig = createBookBase();
    this.scene.background = this.deskColor;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);
    this.scene.add(this.hemiLight);
    this.scene.add(this.bookRig.group);
    this.scene.add(this.particles);

    const canvas = this.renderer.domElement;
    canvas.style.cssText = 'display:block;width:100%;height:100%;position:relative';
    container.appendChild(canvas);
    canvas.addEventListener('pointermove', this.move);
    canvas.addEventListener('pointerleave', this.center);
    canvas.addEventListener('pointercancel', this.center);

    this.resize();
    this.observer.observe(container);
    this.loadBook(book);
  }

  private move = (event: PointerEvent) => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width && rect.height) {
      this.pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        1 - ((event.clientY - rect.top) / rect.height) * 2,
      );
    }
  };

  private center = () => {
    this.pointer.set(0, 0);
  };

  private resize() {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.aspect = w / h;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);

    // 根据视口宽高比动态计算基准视距，让精装书在不同断点下始终居中舒展约占 88-92%。
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const fitHalfH = 0.87;
    const fitHalfW = 1.28;
    this.baseCamZ = Math.max(fitHalfH / tanHalf, fitHalfW / (tanHalf * this.aspect)) + 0.14;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();

    this.particles.material.uniforms.scale.value =
      this.renderer.getPixelRatio() * clamp(h / 450, 0.6, 2);
  }

  loadBook(book: BookDef): void {
    if (this.disposed) return;
    this.releasePages();
    this.book = book;
    this.currentPage = 1;
    this.outgoing = 0;
    this.elapsed = 0;
    this.selectEmotion();
    this.va.copy(this.target);
    this.syncDeskTarget(true);

    // 每次 loadBook 持有独立缓存引用，防止旧书延迟完成的纹理回调覆盖新书。
    const cache = this.textures;
    const loader = new THREE.TextureLoader();
    const texture = (url: string, color: boolean) => {
      const key = (color ? 'rgb:' : 'depth:') + url;
      let map = cache.get(key);
      if (!map) {
        map = loader.load(
          url,
          (loaded) => {
            if (cache !== this.textures) loaded.dispose();
          },
          undefined,
          () => {
            // 加载失败时 image 为空，渲染循环回退到纸底色或零浮雕位移。
          },
        );
        if (color) map.colorSpace = THREE.SRGBColorSpace;
        cache.set(key, map);
      }
      return map;
    };

    this.pages = book.pages.map((page) =>
      page.layers.map((layer) => {
        const isBg = layer.id === 'bg';
        const artTex = texture(layer.image_url, true);
        const relTex = layer.depth_map_url ? texture(layer.depth_map_url, false) : null;

        const customUniforms = {
          artwork: { value: artTex },
          relief: { value: relTex },
          paper: { value: new THREE.Color(page.palette.bg) },
          base: { value: Number(isBg) },
          depth: { value: layer.z_depth },
          ready: { value: 0 },
          hasRelief: { value: 0 },
          va: { value: this.va },
          clockTime: { value: 0 },
          lift: { value: 1 },
          turn: { value: 0 },
          direction: { value: 1 },
          shadow: { value: 0 },
          spreadPop: { value: 1 },
          crop: { value: new THREE.Vector2(1, 1) },
        };

        const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, customUniforms]);
        // UniformsUtils.merge 会克隆对象，重新绑定共享的 va 向量与纹理引用。
        uniforms.artwork.value = artTex;
        uniforms.relief.value = relTex;
        uniforms.va = customUniforms.va;

        const material = new THREE.ShaderMaterial({
          vertexShader: paperVertex,
          fragmentShader: paperFragment,
          uniforms,
          lights: true,
          transparent: true,
          depthWrite: isBg,
          depthTest: true,
          side: THREE.DoubleSide,
        });
        material.shadowSide = THREE.DoubleSide;
        material.forceSinglePass = true;

        // 共享同一组 uniform 包装对象，确保阴影深度 pass 与可视网格顶点变形完全一致。
        const depthMaterial = new THREE.ShaderMaterial({
          vertexShader: paperDepthVertex,
          fragmentShader: paperDepthFragment,
          side: THREE.DoubleSide,
          uniforms: {
            artwork: uniforms.artwork,
            relief: uniforms.relief,
            ready: uniforms.ready,
            hasRelief: uniforms.hasRelief,
            base: uniforms.base,
            depth: uniforms.depth,
            lift: uniforms.lift,
            turn: uniforms.turn,
            direction: uniforms.direction,
            spreadPop: uniforms.spreadPop,
            crop: uniforms.crop,
          },
        });

        const mesh = new THREE.Mesh(
          new THREE.PlaneGeometry(PAGE_W, PAGE_H, SEG_X, SEG_Y),
          material,
        );
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.customDepthMaterial = depthMaterial;
        mesh.visible = false;
        this.scene.add(mesh);
        return mesh;
      }),
    );
  }

  private selectEmotion() {
    const page = this.book.pages[this.currentPage - 1];
    if (!page) return;
    this.setEmotionVA(page.emotion_va.valence, page.emotion_va.arousal);
  }

  private syncDeskTarget(snap = false) {
    const page = this.book.pages[this.currentPage - 1];
    const v = this.va.x;
    this.pageBgTmp.set(page ? page.palette.bg : '#EFE8DC');
    this.targetDeskColor.copy(this.studioWarm).lerp(this.pageBgTmp, 0.36);
    // 随情绪效价微调桌面冷暖基调，使承影桌面与页面外框自然衔接。
    this.targetDeskColor.offsetHSL((v - 0.5) * 0.015, 0, (v - 0.5) * 0.02);
    if (snap) {
      this.deskColor.copy(this.targetDeskColor);
      this.bookRig.deskMaterial.color.copy(this.deskColor);
    }
  }

  setEmotionVA(valence: number, arousal: number): void {
    if (Number.isFinite(valence) && Number.isFinite(arousal)) {
      this.target.set(clamp(valence, 0, 1), clamp(arousal, 0, 1));
    }
  }

  nextPage(): void {
    this.goToPage(this.currentPage + 1);
  }

  prevPage(): void {
    this.goToPage(this.currentPage - 1);
  }

  goToPage(n: number): void {
    if (this.disposed || !Number.isFinite(n) || this.book.pages.length === 0) return;
    const page = clamp(Math.round(n), 1, this.book.pages.length);
    if (page === this.currentPage) return;
    this.outgoing = this.currentPage;
    this.currentPage = page;
    this.elapsed = 0;
    this.selectEmotion();
  }

  getCurrentPage(): number {
    return this.currentPage;
  }

  private tick = (now: number) => {
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.08) : 0;
    this.last = now;
    this.elapsed += dt;

    this.va.lerp(this.target, 1 - Math.exp(-4 * dt));
    this.view.lerp(this.pointer, 1 - Math.exp(-7 * dt));

    const fx = this.particles.material.uniforms;
    fx.va.value = this.va;
    fx.clockTime.value += dt;
    const t = fx.clockTime.value;
    fx.travel.value += dt * (0.12 + 0.48 * this.va.y) * (1.45 - 1.22 * this.va.x);

    // 真实透视相机 3D 轨道视差 + 轻柔微呼吸。
    const breatheX = 0.012 * Math.cos(t * 0.72);
    const breatheY = 0.018 * Math.sin(t * 1.15);
    const camX = this.view.x * 0.34 + breatheX;
    const camY = 0.30 + this.view.y * 0.22 + breatheY;
    const camZ = this.baseCamZ - Math.abs(this.view.x) * 0.05;
    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(0, -0.02, 0.10);

    // 主方向光与半球补光随情绪效价平滑游走，带动实时阴影角度与冷暖色调变化。
    const v = this.va.x;
    this.keyLight.position.set(
      0.45 + 0.80 * v + 0.16 * Math.sin(t * 0.43),
      1.55 - 0.20 * v,
      3.10,
    );
    this.keyLight.color.copy(this.coolLightColor).lerp(this.warmLightColor, v);
    this.keyLight.intensity = 1.85 + 0.45 * v;
    this.hemiLight.color.copy(this.coolSkyColor).lerp(this.warmSkyColor, v);

    this.syncDeskTarget();
    this.deskColor.lerp(this.targetDeskColor, 1 - Math.exp(-3.5 * dt));
    this.bookRig.deskMaterial.color.copy(this.deskColor);

    const turn = smooth(this.elapsed / 0.85);
    if (turn >= 1) this.outgoing = 0;

    // 翻页揭开新页时，新页分层由贴合书页平滑弹出至完整 3D 深度。
    const incomingPop = this.outgoing ? 0.12 + 0.88 * smooth((this.elapsed - 0.14) / 0.68) : 1;

    this.pages.forEach((layers, i) =>
      layers.forEach((mesh, j) => {
        const old = i + 1 === this.outgoing;
        mesh.visible = old || i + 1 === this.currentPage;
        if (!mesh.visible) return;

        mesh.renderOrder = (old ? 20 : 10) + j;
        const u = mesh.material.uniforms;
        const image = u.artwork.value?.image;
        const ratio = image ? image.width / image.height / PAGE_ASPECT : 1;
        u.crop.value.set(Math.min(1, 1 / ratio), Math.min(1, ratio));
        u.ready.value = Number(!!image);
        u.hasRelief.value = Number(!!u.relief.value?.image);
        u.clockTime.value = t;
        u.direction.value = this.currentPage > this.outgoing ? 1 : -1;
        u.turn.value = old ? turn : 0;
        u.shadow.value = !old && this.outgoing ? 0.22 * (1 - turn) : 0;
        u.spreadPop.value = old ? 1 : incomingPop;
        u.lift.value = old || j !== 2 ? 1 : smooth((this.elapsed - 0.31) / 0.78);
      }),
    );

    this.renderer.render(this.scene, this.camera);
    this.frame = requestAnimationFrame(this.tick);
  };

  start(): void {
    if (this.disposed || this.frame !== null) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  stop(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  private releasePages() {
    for (const mesh of this.pages.flat()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      if (mesh.customDepthMaterial) mesh.customDepthMaterial.dispose();
    }
    this.pages = [];
    for (const texture of this.textures.values()) texture.dispose();
    this.textures.clear();
    this.textures = new Map();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.observer.disconnect();

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.move);
    canvas.removeEventListener('pointerleave', this.center);
    canvas.removeEventListener('pointercancel', this.center);

    this.releasePages();
    this.particles.geometry.dispose();
    this.particles.material.dispose();

    for (const geo of this.bookRig.geometries) geo.dispose();
    for (const mat of this.bookRig.materials) mat.dispose();
    for (const tex of this.bookRig.textures) tex.dispose();
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }

    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    canvas.remove();
  }
}
