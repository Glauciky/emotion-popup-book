import breathJson from '@assets/presets/breath/book.json';
import harborJson from '@assets/presets/harbor/book.json';
import sunshowerJson from '@assets/presets/sunshower/book.json';
import mockBookJson from '@assets/presets/mock_book/book.json';
import type { BookDef, PresetId, PresetMeta, PresetSummary } from './types';

export const CURATED_PRESET_IDS: readonly PresetId[] = ['breath', 'harbor', 'sunshower'];

const ASSET_GLOB_PREFIX = '../../../assets/presets/';

const presetLayerUrls = import.meta.glob<string>(
  '../../../assets/presets/*/layers/*.png',
  { eager: true, query: '?url', import: 'default' },
);

const RAW_BOOKS: Record<string, BookDef> = {
  breath: breathJson as unknown as BookDef,
  harbor: harborJson as unknown as BookDef,
  sunshower: sunshowerJson as unknown as BookDef,
  mock_book: mockBookJson as unknown as BookDef,
};

const PRESET_COPY: Record<PresetId, { tagline: string; leadQuote: string }> = {
  breath: {
    tagline: '放慢心口咚咚的节奏，和风中的长草一起缓缓呼气。',
    leadQuote: '“远山还在老地方。小兔挑了一条开着小花的路，按自己的步子走。”',
  },
  harbor: {
    tagline: '在蓝得很深的夜海里，总有一盏温暖的灯先为你留着。',
    leadQuote: '“远处的灯塔眨了一下眼睛。小船也把自己的小灯点亮了。”',
  },
  sunshower: {
    tagline: '先躲进伞下听一会儿雨点敲鼓，花朵终会重新抬起头。',
    leadQuote: '“滴答，滴答。鼓声渐渐稀了，水洼里露出一角蓝天。”',
  },
};

function resolveBundledLayerUrl(presetId: string, relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\.\//, '');
  const key = `${ASSET_GLOB_PREFIX}${presetId}/${normalized}`;
  return presetLayerUrls[key] ?? '';
}

function cloneAndRewriteBook(presetId: string, source: BookDef): BookDef {
  return {
    id: source.id,
    title: source.title,
    theme: source.theme,
    pages: source.pages.map((page) => ({
      page: page.page,
      stage: page.stage,
      text: page.text,
      palette: {
        bg: page.palette.bg,
        accent: page.palette.accent,
      },
      emotion_va: {
        valence: page.emotion_va.valence,
        arousal: page.emotion_va.arousal,
      },
      layers: page.layers.map((layer) => {
        const imageUrl = resolveBundledLayerUrl(presetId, layer.image_url);
        const rewritten = {
          id: layer.id,
          z_depth: layer.z_depth,
          image_url: imageUrl,
        };
        if (layer.depth_map_url) {
          const depthUrl = resolveBundledLayerUrl(presetId, layer.depth_map_url);
          return depthUrl ? { ...rewritten, depth_map_url: depthUrl } : rewritten;
        }
        return rewritten;
      }),
    })),
  };
}

export function getOfflineBook(id: string): BookDef {
  const safeId = Object.prototype.hasOwnProperty.call(RAW_BOOKS, id) ? id : 'breath';
  return cloneAndRewriteBook(safeId, RAW_BOOKS[safeId]);
}

export function getOfflinePresetList(): PresetSummary[] {
  const orderedIds = [...CURATED_PRESET_IDS, 'mock_book'];
  return orderedIds
    .filter((id) => Object.prototype.hasOwnProperty.call(RAW_BOOKS, id))
    .map((id) => {
      const book = RAW_BOOKS[id];
      return {
        id: book.id,
        title: book.title,
        theme: book.theme,
      };
    });
}

export function getPresetCardMeta(id: PresetId, useApiAssets: boolean): PresetMeta {
  const book = RAW_BOOKS[id] ?? RAW_BOOKS.breath;
  const resolvedId: PresetId = CURATED_PRESET_IDS.includes(id) ? id : 'breath';
  const copy = PRESET_COPY[resolvedId];
  const firstPage = book.pages[0];

  const coverUrl = (filename: string): string => {
    if (useApiAssets) {
      return `/api/assets/presets/${resolvedId}/layers/${filename}`;
    }
    return resolveBundledLayerUrl(resolvedId, `layers/${filename}`);
  };

  return {
    id: book.id,
    title: book.title,
    theme: book.theme,
    tagline: copy.tagline,
    leadQuote: copy.leadQuote,
    coverBg: coverUrl('p4_bg.png'),
    coverMg: coverUrl('p4_mg.png'),
    coverFg: coverUrl('p4_fg.png'),
    stageColors: book.pages.map((page) => page.palette.bg),
    defaultVA: firstPage
      ? { valence: firstPage.emotion_va.valence, arousal: firstPage.emotion_va.arousal }
      : { valence: 0.3, arousal: 0.5 },
  };
}

const BREATH_KEYWORDS = /焦虑|紧张|压力|考试|失眠|睡不着|急|催|慌|喘|心跳|工作|作业|ddl|赶/i;
const HARBOR_KEYWORDS = /孤独|孤单|寂寞|一个人|想家|深夜|冷清|空虚|没人|安静|失联|漂泊/i;
const SUNSHOWER_KEYWORDS = /难过|委屈|失落|哭|雨|低落|疲惫|累|伤心|沮丧|郁闷|放晴|阴天/i;

export function matchOfflinePreset(
  emotionText: string,
  valence: number,
  arousal: number,
): { id: PresetId; reason: string } {
  const text = emotionText.trim();

  if (text && BREATH_KEYWORDS.test(text)) {
    return { id: 'breath', reason: '契合舒缓紧绷与焦虑的节奏' };
  }
  if (text && HARBOR_KEYWORDS.test(text)) {
    return { id: 'harbor', reason: '契合安静独处与被陪伴的心境' };
  }
  if (text && SUNSHOWER_KEYWORDS.test(text)) {
    return { id: 'sunshower', reason: '契合雨后放晴、温柔抚慰的氛围' };
  }

  if (arousal >= 0.58 && valence < 0.6) {
    return { id: 'breath', reason: '当前唤醒度偏高，适合先放慢呼吸' };
  }
  if (arousal < 0.45 && valence < 0.6) {
    return { id: 'harbor', reason: '当前情绪偏安静低沉，适合灯火陪伴' };
  }

  return { id: 'sunshower', reason: '适合在温暖柔光中慢慢过渡心情' };
}
