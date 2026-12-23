import { PopUpBookEngine, type BookDef } from './PopUpBookEngine';

const byId = (id: string) => document.getElementById(id)!;
const v = byId('v') as HTMLInputElement;
const a = byId('a') as HTMLInputElement;

async function getBook(): Promise<BookDef> {
  try {
    if (location.protocol === 'file:') throw new Error('本地文件');
    const res = await fetch('/api/presets/mock_book', { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(String(res.status));
    const book = await res.json();
    if (book.pages?.length !== 4) throw new Error('预设数据不完整');
    byId('source').textContent = 'API 预设';
    return book;
  } catch {
    const { default: data } = await import('@assets/presets/mock_book/book.json');
    const images = import.meta.glob<string>('../../../assets/presets/mock_book/layers/*.png',
      { eager: true, query: '?url', import: 'default' });
    const url = (path: string) => images['../../../assets/presets/mock_book/' + path];
    const book = structuredClone(data) as BookDef;
    for (const page of book.pages) {
      for (const layer of page.layers) {
        layer.image_url = url(layer.image_url);
        if (layer.depth_map_url) layer.depth_map_url = url(layer.depth_map_url);
      }
    }
    byId('source').textContent = '本地预设 · 离线模式';
    return book;
  }
}

function mount(book: BookDef) {
  const engine = new PopUpBookEngine(byId('stage'), book);
  const keys = new AbortController();
  const prev = byId('prev') as HTMLButtonElement;
  const next = byId('next') as HTMLButtonElement;
  byId('title').textContent = book.title;
  function update() {
    byId('val').textContent = v.valueAsNumber.toFixed(2);
    byId('aro').textContent = a.valueAsNumber.toFixed(2);
    engine.setEmotionVA(v.valueAsNumber, a.valueAsNumber);
  }
  function sync() {
    const n = engine.getCurrentPage();
    const page = book.pages[n - 1];
    byId('story').textContent = page.text;
    byId('phase').textContent = book.theme + ' · ' + page.stage;
    byId('count').textContent = n + ' / ' + book.pages.length;
    prev.disabled = n === 1;
    next.disabled = n === book.pages.length;
    v.valueAsNumber = page.emotion_va.valence;
    a.valueAsNumber = page.emotion_va.arousal;
    update();
  }
  v.oninput = a.oninput = update;
  prev.onclick = () => { engine.prevPage(); sync(); };
  next.onclick = () => { engine.nextPage(); sync(); };
  byId('reset').onclick = sync;
  let paused = false;
  byId('pause').onclick = () => {
    paused = !paused;
    if (paused) engine.stop();
    else engine.start();
    byId('pause').textContent = paused ? '继续' : '暂停';
  };
  window.addEventListener('keydown', e => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === 'ArrowLeft') prev.click();
    if (e.key === 'ArrowRight') next.click();
  }, { signal: keys.signal });
  function cleanup() {
    keys.abort();
    engine.dispose();
  }
  window.addEventListener('pagehide', e => { if (!e.persisted) cleanup(); }, { once: true });
  import.meta.hot?.dispose(cleanup);
  sync();
  engine.start();
}

getBook().then(mount).catch(err => {
  byId('source').textContent = '无法启动，请检查预设和 WebGL 2 支持';
  console.error(err);
});

