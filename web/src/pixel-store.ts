export interface PixelChange {
  x: number;
  y: number;
}

type Listener = (change: PixelChange | null) => void;

/** Empty pixels are 255; palette entries are 0..15. */
export const EMPTY_PIXEL = 255;

export class PixelStore {
  readonly data: Uint8Array;
  private readonly listeners = new Set<Listener>();

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.data = new Uint8Array(width * height).fill(EMPTY_PIXEL);
  }

  reset(pixels: Array<[number, number, number]>): void {
    this.data.fill(EMPTY_PIXEL);
    for (const [x, y, color] of pixels) {
      if (this.contains(x, y)) {
        this.data[y * this.width + x] = color;
      }
    }
    this.emit(null);
  }

  set(x: number, y: number, color: number): void {
    if (!this.contains(x, y)) {
      return;
    }
    const index = y * this.width + x;
    if (this.data[index] === color) {
      return;
    }
    this.data[index] = color;
    this.emit({ x, y });
  }

  get(x: number, y: number): number {
    return this.contains(x, y) ? this.data[y * this.width + x] : EMPTY_PIXEL;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private contains(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  private emit(change: PixelChange | null): void {
    for (const listener of this.listeners) {
      listener(change);
    }
  }
}
