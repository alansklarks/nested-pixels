/** The r/place 2017 palette: sixteen fixed colors, addressed by index. */
export const PALETTE = [
  '#FFFFFF',
  '#E4E4E4',
  '#888888',
  '#222222',
  '#FFA7D1',
  '#E50000',
  '#E59500',
  '#A06A42',
  '#E5D900',
  '#94E044',
  '#02BE01',
  '#00D3DD',
  '#0083C7',
  '#0000EA',
  '#CF6EE4',
  '#820080',
] as const;

export const CANVAS_WIDTH = 1000;
export const CANVAS_HEIGHT = 1000;
/** Side length of one cached canvas chunk. */
export const CANVAS_CHUNK_SIZE = 50;
export const DEFAULT_PIXEL_COOLDOWN_MS = 30_000;

export type ColorIndex = number;
