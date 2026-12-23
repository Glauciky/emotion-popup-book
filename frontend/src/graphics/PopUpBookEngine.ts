import * as THREE from 'three';
import { paperVertex, paperFragment, particleVertex, particleFragment } from './shaders';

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
type Sheet = THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;

function makeParticles() {
  const geometry = new THREE.BufferGeometry();
  const seeds = Float32Array.from({ length: 150 * 3 }, () => Math.random());
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const material = new THREE.ShaderMaterial({
    vertexShader: particleVertex, fragmentShader: particleFragment,
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: {
      va: { value: new THREE.Vector2() }, clockTime: { value: 0 },
      travel: { value: 0 }, scale: { value: 1 },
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
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 100);
  private particles = makeParticles();
  private pages: Sheet[][] = [];
  private textures = new Map<string, THREE.Texture>();
  private observer = new ResizeObserver(() => this.resize());
  private aspect = 1;
  private pointer = new THREE.Vector2();
  private view = new THREE.Vector2();
  private target = new THREE.Vector2();
  private va = new THREE.Vector2();

  constructor(container: HTMLElement, book: BookDef) {
    this.container = container;
    this.book = book;
    this.camera.position.z = 50;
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
      this.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
        1 - (event.clientY - rect.top) / rect.height * 2);
    }
  };

  private center = () => { this.pointer.set(0, 0); };

  private resize() {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.aspect = w / h;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.particles.material.uniforms.scale.value = this.renderer.getPixelRatio() * clamp(h / 450, .6, 2);
  }

  loadBook(book: BookDef): void {
    if (this.disposed) return;
    this.releasePages();
    this.book = book;
    this.currentPage = 1;
    this.outgoing = this.elapsed = 0;
    this.selectEmotion();
    this.va.copy(this.target);
    // Each load owns its cache. Late callbacks cannot assign to another book's uniforms.
    const cache = this.textures;
    const loader = new THREE.TextureLoader();
    const texture = (url: string, color: boolean) => {
      const key = (color ? 'rgb:' : 'depth:') + url;
      let map = cache.get(key);
      if (!map) {
        map = loader.load(url, loaded => {
          if (cache !== this.textures) loaded.dispose();
        }, undefined, () => {
          // Missing maps keep image=null. The draw loop uses paper or zero displacement.
        });
        if (color) map.colorSpace = THREE.SRGBColorSpace;
        cache.set(key, map);
      }
      return map;
    };
    this.pages = book.pages.map(page => page.layers.map(layer => {
      const material = new THREE.ShaderMaterial({
        vertexShader: paperVertex, fragmentShader: paperFragment,
        transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
        uniforms: {
          artwork: { value: texture(layer.image_url, true) },
          relief: { value: layer.depth_map_url ? texture(layer.depth_map_url, false) : null },
          paper: { value: new THREE.Color(page.palette.bg) }, base: { value: Number(layer.id === 'bg') },
          depth: { value: layer.z_depth }, ready: { value: 0 }, hasRelief: { value: 0 },
          va: { value: this.va }, clockTime: { value: 0 }, aspect: { value: 1 },
          lift: { value: 1 }, turn: { value: 0 }, direction: { value: 1 }, shadow: { value: 0 },
          crop: { value: new THREE.Vector2() }, pan: { value: new THREE.Vector2() },
          viewOffset: { value: new THREE.Vector2() },
        },
      });
      material.forceSinglePass = true;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2, 80, 40), material);
      mesh.visible = false;
      this.scene.add(mesh);
      return mesh;
    }));
  }

  private selectEmotion() {
    const mood = this.book.pages[this.currentPage - 1].emotion_va;
    this.setEmotionVA(mood.valence, mood.arousal);
  }

  setEmotionVA(valence: number, arousal: number): void {
    if (Number.isFinite(valence) && Number.isFinite(arousal))
      this.target.set(clamp(valence, 0, 1), clamp(arousal, 0, 1));
  }

  nextPage(): void {
    this.goToPage(this.currentPage + 1);
  }

  prevPage(): void {
    this.goToPage(this.currentPage - 1);
  }

  goToPage(n: number): void {
    if (this.disposed || !Number.isFinite(n)) return;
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
    const dt = this.last ? Math.min((now - this.last) / 1000, .08) : 0;
    this.last = now;
    this.elapsed += dt;
    this.va.lerp(this.target, 1 - Math.exp(-4 * dt));
    this.view.lerp(this.pointer, 1 - Math.exp(-7 * dt));
    const fx = this.particles.material.uniforms;
    fx.va.value = this.va;
    fx.clockTime.value += dt;
    fx.travel.value += dt * (.12 + .48 * this.va.y) * (1.45 - 1.22 * this.va.x);
    const turn = smooth(this.elapsed / .85);
    if (turn >= 1) this.outgoing = 0;
    this.pages.forEach((layers, i) => layers.forEach((mesh, j) => {
      const old = i + 1 === this.outgoing;
      mesh.visible = old || i + 1 === this.currentPage;
      if (!mesh.visible) return;
      mesh.renderOrder = (old ? 10 : 0) + j;
      const u = mesh.material.uniforms;
      const image = u.artwork.value.image;
      const ratio = image ? image.width / image.height / this.aspect : 1;
      u.crop.value.set(Math.min(1, 1 / ratio), Math.min(1, ratio));
      u.ready.value = Number(!!image);
      u.hasRelief.value = Number(!!u.relief.value?.image);
      u.clockTime.value = fx.clockTime.value;
      u.aspect.value = this.aspect;
      u.direction.value = this.currentPage > this.outgoing ? 1 : -1;
      u.turn.value = old ? turn : 0;
      u.shadow.value = !old && this.outgoing ? .32 * (1 - turn) : 0;
      u.lift.value = old || j !== 2 ? 1 : smooth((this.elapsed - .31) / .78);
      u.pan.value.copy(this.view).multiplyScalar(.009);
      u.viewOffset.value.set(-.18 * this.view.x,
        -.16 * this.view.y + .014 * Math.sin(fx.clockTime.value * 1.4));
    }));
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
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    canvas.remove();
  }
}
