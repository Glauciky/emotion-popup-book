export type { BookDef, BookPage, LayerDef } from '../graphics/PopUpBookEngine';

export type RouteView = 'home' | 'presets' | 'reader';

export type PresetId = 'breath' | 'harbor' | 'sunshower';

export interface PresetSummary {
  id: string;
  title: string;
  theme: string;
}

export interface PresetMeta extends PresetSummary {
  tagline: string;
  leadQuote: string;
  coverBg: string;
  coverMg: string;
  coverFg: string;
  stageColors: string[];
  defaultVA: { valence: number; arousal: number };
}

export type BookSourceKind = 'api-preset' | 'api-generated' | 'offline-fallback';

export interface ActiveBookSession {
  book: import('../graphics/PopUpBookEngine').BookDef;
  source: BookSourceKind;
  notice?: string;
  initialVA?: { valence: number; arousal: number };
}

export interface BackendHealth {
  online: boolean;
  checkedAt: number;
  totalPresets: number;
}
