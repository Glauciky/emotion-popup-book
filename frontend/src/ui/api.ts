import { getOfflineBook, getOfflinePresetList, matchOfflinePreset } from './offlinePresets';
import type { ActiveBookSession, BookDef, BookSourceKind, PresetSummary } from './types';

const EXPECTED_STAGES = ['共情', '接纳', '转化', '希望'] as const;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function createTimeoutController(ms: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    cleanup: () => globalThis.clearTimeout(timer),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isFiniteUnit(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isValidBookDef(value: unknown): value is BookDef {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || !value.id.trim()) return false;
  if (typeof value.title !== 'string' || !value.title.trim()) return false;
  if (typeof value.theme !== 'string' || !value.theme.trim()) return false;
  if (!Array.isArray(value.pages) || value.pages.length !== 4) return false;

  for (let i = 0; i < value.pages.length; i += 1) {
    const page = value.pages[i];
    if (!isRecord(page)) return false;
    if (typeof page.page !== 'number' || !Number.isFinite(page.page)) return false;
    if (page.stage !== EXPECTED_STAGES[i]) return false;
    if (typeof page.text !== 'string' || !page.text.trim()) return false;

    if (!isRecord(page.palette)) return false;
    if (typeof page.palette.bg !== 'string' || !HEX_COLOR_RE.test(page.palette.bg)) return false;
    if (typeof page.palette.accent !== 'string' || !HEX_COLOR_RE.test(page.palette.accent)) {
      return false;
    }

    if (!isRecord(page.emotion_va)) return false;
    if (!isFiniteUnit(page.emotion_va.valence) || !isFiniteUnit(page.emotion_va.arousal)) {
      return false;
    }

    if (!Array.isArray(page.layers) || page.layers.length !== 3) return false;
    for (const layer of page.layers) {
      if (!isRecord(layer)) return false;
      if (typeof layer.id !== 'string' || !layer.id.trim()) return false;
      if (typeof layer.z_depth !== 'number' || !Number.isFinite(layer.z_depth)) return false;
      if (typeof layer.image_url !== 'string' || !layer.image_url.trim()) return false;
      if (
        layer.depth_map_url !== undefined &&
        (typeof layer.depth_map_url !== 'string' || !layer.depth_map_url.trim())
      ) {
        return false;
      }
    }
  }

  return true;
}

function isValidPresetSummary(value: unknown): value is PresetSummary {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.trim().length > 0 &&
    typeof value.title === 'string' &&
    value.title.trim().length > 0 &&
    typeof value.theme === 'string' &&
    value.theme.trim().length > 0
  );
}

export async function checkHealth(): Promise<boolean> {
  const { signal, cleanup } = createTimeoutController(3000);
  try {
    const response = await fetch('/api/health', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return false;
    const payload: unknown = await response.json();
    return isRecord(payload) && payload.status === 'ok';
  } catch {
    return false;
  } finally {
    cleanup();
  }
}

export async function fetchPresets(): Promise<{ presets: PresetSummary[]; fromApi: boolean }> {
  const { signal, cleanup } = createTimeoutController(4000);
  try {
    const response = await fetch('/api/presets', {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) {
      return { presets: getOfflinePresetList(), fromApi: false };
    }
    const payload: unknown = await response.json();
    if (!isRecord(payload) || !Array.isArray(payload.presets)) {
      return { presets: getOfflinePresetList(), fromApi: false };
    }
    const presets = payload.presets.filter(isValidPresetSummary);
    if (presets.length === 0) {
      return { presets: getOfflinePresetList(), fromApi: false };
    }
    return { presets, fromApi: true };
  } catch {
    return { presets: getOfflinePresetList(), fromApi: false };
  } finally {
    cleanup();
  }
}

export async function fetchPresetBook(
  presetId: string,
): Promise<{ book: BookDef; source: BookSourceKind; notice?: string }> {
  const encodedId = encodeURIComponent(presetId);
  const { signal, cleanup } = createTimeoutController(6000);
  try {
    const response = await fetch(`/api/presets/${encodedId}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (response.ok) {
      const payload: unknown = await response.json();
      if (isValidBookDef(payload)) {
        return { book: payload, source: 'api-preset' };
      }
      return {
        book: getOfflineBook(presetId),
        source: 'offline-fallback',
        notice: '服务端返回的数据格式不完整，已为你切换至内置典藏绘本。',
      };
    }

    const fallbackBook = getOfflineBook(presetId);
    const notice =
      response.status === 404 || response.status === 400
        ? `未在服务端找到“${presetId}”，已为你打开内置典藏《${fallbackBook.title}》。`
        : '当前服务暂时无法读取该绘本，已为你切换至内置典藏版本。';
    return { book: fallbackBook, source: 'offline-fallback', notice };
  } catch {
    return {
      book: getOfflineBook(presetId),
      source: 'offline-fallback',
      notice: '当前处于离线模式，已使用内置典藏资源为你展开绘本。',
    };
  } finally {
    cleanup();
  }
}

export async function generateBookOrFallback(
  emotionText: string,
  initialVA: { valence: number; arousal: number },
): Promise<ActiveBookSession> {
  const trimmed = emotionText.trim();
  const safeVA = {
    valence: Number.isFinite(initialVA.valence)
      ? Math.min(Math.max(initialVA.valence, 0), 1)
      : 0.35,
    arousal: Number.isFinite(initialVA.arousal)
      ? Math.min(Math.max(initialVA.arousal, 0), 1)
      : 0.5,
  };

  if (trimmed.length === 0) {
    const matched = matchOfflinePreset('', safeVA.valence, safeVA.arousal);
    const fallback = await fetchPresetBook(matched.id);
    return {
      book: fallback.book,
      source: 'offline-fallback',
      notice: `尚未输入文字，已先为你打开契合当前氛围的《${fallback.book.title}》（${matched.reason}）。`,
      initialVA: safeVA,
    };
  }

  const requestText = trimmed.slice(0, 500);
  const { signal, cleanup } = createTimeoutController(90000);
  try {
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ emotion_text: requestText }),
      signal,
    });

    if (response.ok) {
      const payload: unknown = await response.json();
      if (isValidBookDef(payload)) {
        return {
          book: payload,
          source: 'api-generated',
          initialVA: safeVA,
        };
      }
      const matched = matchOfflinePreset(requestText, safeVA.valence, safeVA.arousal);
      const fallback = await fetchPresetBook(matched.id);
      return {
        book: fallback.book,
        source: 'offline-fallback',
        notice: `云端生成接口返回的绘本结构不完整，已为你先打开《${fallback.book.title}》（${matched.reason}）。`,
        initialVA: safeVA,
      };
    }

    const matched = matchOfflinePreset(requestText, safeVA.valence, safeVA.arousal);
    const fallback = await fetchPresetBook(matched.id);
    let notice = `当前无法完成云端生成，已为你匹配内置典藏《${fallback.book.title}》（${matched.reason}）。`;

    if (response.status === 503) {
      notice = `云端故事与插画生成服务暂未配置密钥，已为你匹配内置典藏《${fallback.book.title}》（${matched.reason}）。`;
    } else if (response.status === 501) {
      notice = `当前服务尚未启用云端故事与插画生成服务，已为你匹配内置典藏《${fallback.book.title}》（${matched.reason}）。`;
    } else if (response.status === 502 || response.status === 504) {
      notice = `云端生成接口暂时响应超时或异常，已为你先打开《${fallback.book.title}》（${matched.reason}）。`;
    } else if (response.status === 422) {
      notice = `输入内容未能通过云端生成接口校验（需 1–500 字），已为你匹配《${fallback.book.title}》（${matched.reason}）。`;
    }

    return {
      book: fallback.book,
      source: 'offline-fallback',
      notice,
      initialVA: safeVA,
    };
  } catch {
    const matched = matchOfflinePreset(requestText, safeVA.valence, safeVA.arousal);
    const fallback = await fetchPresetBook(matched.id);
    return {
      book: fallback.book,
      source: 'offline-fallback',
      notice: `当前服务离线或网络连接受限，已为你切换至内置典藏《${fallback.book.title}》（${matched.reason}）。`,
      initialVA: safeVA,
    };
  } finally {
    cleanup();
  }
}
