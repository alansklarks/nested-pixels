import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { EMPTY_PIXEL, PixelStore } from './pixel-store.js';

interface CanvasBoardProps {
  store: PixelStore;
  palette: string[];
  selectedColor: number;
  canPlace: boolean;
  onPlace: (x: number, y: number) => void;
  /** Daily-challenge region outlined on the canvas, when known. */
  highlightRegion?: { x: number; y: number; width: number; height: number } | null;
  /** When set, clicks inspect a pixel's history instead of placing. */
  onInspect?: (x: number, y: number) => void;
  inspectMode?: boolean;
  onToggleInspect?: () => void;
}

interface View {
  scale: number;
  x: number;
  y: number;
}

interface Drag {
  pointerId: number;
  button: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.replace('#', ''), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function CanvasBoard({
  store,
  palette,
  selectedColor,
  canPlace,
  onPlace,
  highlightRegion,
  onInspect,
  inspectMode,
  onToggleInspect,
}: CanvasBoardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const imageDataRef = useRef<ImageData | null>(null);
  const viewRef = useRef<View>({ scale: 1, x: 0, y: 0 });
  const fittedRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const hoverRef = useRef<{ x: number; y: number } | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [zoom, setZoom] = useState(1);

  const optionsRef = useRef({ palette, selectedColor, canPlace, highlightRegion });
  optionsRef.current = { palette, selectedColor, canPlace, highlightRegion };

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) {
      return;
    }

    const dpr = window.devicePixelRatio || 1;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (
      canvas.width !== Math.round(width * dpr) ||
      canvas.height !== Math.round(height * dpr)
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.fillStyle = '#0a0c11';
    context.fillRect(0, 0, width, height);

    const view = viewRef.current;
    const offscreen = offscreenRef.current;
    if (offscreen) {
      context.imageSmoothingEnabled = false;
      context.drawImage(
        offscreen,
        view.x,
        view.y,
        store.width * view.scale,
        store.height * view.scale,
      );
    }

    context.strokeStyle = 'rgba(255,255,255,0.16)';
    context.lineWidth = 1;
    context.strokeRect(
      view.x,
      view.y,
      store.width * view.scale,
      store.height * view.scale,
    );

    const region = optionsRef.current.highlightRegion;
    if (region) {
      const regionX = view.x + region.x * view.scale;
      const regionY = view.y + region.y * view.scale;
      context.fillStyle = 'rgba(110,231,183,0.08)';
      context.fillRect(
        regionX,
        regionY,
        region.width * view.scale,
        region.height * view.scale,
      );
      context.strokeStyle = '#6ee7b7';
      context.lineWidth = 2;
      context.setLineDash([8, 5]);
      context.strokeRect(
        regionX,
        regionY,
        region.width * view.scale,
        region.height * view.scale,
      );
      context.setLineDash([]);
    }

    // Grid lines, only once a pixel is big enough to aim at.
    if (view.scale >= 8) {
      const startX = Math.max(0, Math.floor(-view.x / view.scale));
      const endX = Math.min(
        store.width,
        Math.ceil((width - view.x) / view.scale),
      );
      const startY = Math.max(0, Math.floor(-view.y / view.scale));
      const endY = Math.min(
        store.height,
        Math.ceil((height - view.y) / view.scale),
      );
      context.strokeStyle = 'rgba(255,255,255,0.07)';
      context.beginPath();
      for (let x = startX; x <= endX; x += 1) {
        const px = view.x + x * view.scale;
        context.moveTo(px, startY * view.scale + view.y);
        context.lineTo(px, endY * view.scale + view.y);
      }
      for (let y = startY; y <= endY; y += 1) {
        const py = view.y + y * view.scale;
        context.moveTo(startX * view.scale + view.x, py);
        context.lineTo(endX * view.scale + view.x, py);
      }
      context.stroke();
    }

    const hover = hoverRef.current;
    if (hover && optionsRef.current.canPlace) {
      const color =
        optionsRef.current.palette[optionsRef.current.selectedColor];
      context.fillStyle = color ?? '#ffffff';
      context.globalAlpha = 0.55;
      context.fillRect(
        view.x + hover.x * view.scale,
        view.y + hover.y * view.scale,
        view.scale,
        view.scale,
      );
      context.globalAlpha = 1;
      context.strokeStyle = '#ffffff';
      context.lineWidth = 2;
      context.strokeRect(
        view.x + hover.x * view.scale,
        view.y + hover.y * view.scale,
        view.scale,
        view.scale,
      );
    }
  }, [store.height, store.width]);

  const requestDraw = useCallback(() => {
    if (frameRef.current !== null) {
      return;
    }
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;
      draw();
    });
  }, [draw]);

  const fit = useCallback(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const width = container.clientWidth;
    const height = container.clientHeight;
    const scale = Math.min(width / store.width, height / store.height) * 0.96;
    viewRef.current = {
      scale,
      x: (width - store.width * scale) / 2,
      y: (height - store.height * scale) / 2,
    };
    setZoom(scale);
    requestDraw();
  }, [requestDraw, store.height, store.width]);

  const applyPixel = useCallback(
    (image: ImageData, x: number, y: number, color: number) => {
      const offset = (y * store.width + x) * 4;
      if (color === EMPTY_PIXEL) {
        image.data[offset] = 0;
        image.data[offset + 1] = 0;
        image.data[offset + 2] = 0;
        image.data[offset + 3] = 0;
        return;
      }
      const [r, g, b] = hexToRgb(palette[color] ?? '#000000');
      image.data[offset] = r;
      image.data[offset + 1] = g;
      image.data[offset + 2] = b;
      image.data[offset + 3] = 255;
    },
    [palette, store.width],
  );

  useEffect(() => {
    const offscreen = document.createElement('canvas');
    offscreen.width = store.width;
    offscreen.height = store.height;
    const context = offscreen.getContext('2d');
    if (!context) {
      return;
    }
    offscreenRef.current = offscreen;
    const image = context.createImageData(store.width, store.height);
    imageDataRef.current = image;

    const update = (change: { x: number; y: number } | null) => {
      if (change) {
        applyPixel(image, change.x, change.y, store.get(change.x, change.y));
      } else {
        for (let y = 0; y < store.height; y += 1) {
          for (let x = 0; x < store.width; x += 1) {
            applyPixel(image, x, y, store.get(x, y));
          }
        }
      }
      context.putImageData(image, 0, 0);
      requestDraw();
    };

    update(null);
    const unsubscribe = store.subscribe(update);
    return () => {
      unsubscribe();
      offscreenRef.current = null;
      imageDataRef.current = null;
    };
  }, [applyPixel, requestDraw, store]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const observer = new ResizeObserver(() => {
      if (!fittedRef.current) {
        fittedRef.current = true;
        fit();
      } else {
        requestDraw();
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [fit, requestDraw]);

  useEffect(() => {
    requestDraw();
  }, [canPlace, highlightRegion, requestDraw, selectedColor]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = container.getBoundingClientRect();
      const mouseX = event.clientX - rect.left;
      const mouseY = event.clientY - rect.top;
      const view = viewRef.current;
      const worldX = (mouseX - view.x) / view.scale;
      const worldY = (mouseY - view.y) / view.scale;
      const factor = Math.exp(-event.deltaY * 0.0015);
      const scale = Math.min(40, Math.max(0.25, view.scale * factor));
      viewRef.current = {
        scale,
        x: mouseX - worldX * scale,
        y: mouseY - worldY * scale,
      };
      setZoom(scale);
      requestDraw();
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [requestDraw]);

  const toPixel = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const container = containerRef.current;
      if (!container) {
        return null;
      }
      const rect = container.getBoundingClientRect();
      const view = viewRef.current;
      const x = Math.floor((clientX - rect.left - view.x) / view.scale);
      const y = Math.floor((clientY - rect.top - view.y) / view.scale);
      if (x < 0 || y < 0 || x >= store.width || y >= store.height) {
        return null;
      }
      return { x, y };
    },
    [store.height, store.width],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      button: event.button,
      startX: event.clientX,
      startY: event.clientY,
      originX: viewRef.current.x,
      originY: viewRef.current.y,
      moved: false,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (drag) {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) > 4) {
        drag.moved = true;
      }
      if (drag.moved) {
        viewRef.current = {
          ...viewRef.current,
          x: drag.originX + dx,
          y: drag.originY + dy,
        };
        requestDraw();
        return;
      }
    }
    hoverRef.current = toPixel(event.clientX, event.clientY);
    requestDraw();
  };

  const finishDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!drag || drag.moved) {
      return;
    }
    const pixel = toPixel(event.clientX, event.clientY);
    if (!pixel || drag.button !== 0) {
      return;
    }
    if (onInspect) {
      onInspect(pixel.x, pixel.y);
    } else if (canPlace) {
      onPlace(pixel.x, pixel.y);
    }
  };

  const zoomBy = (factor: number) => {
    const container = containerRef.current;
    if (!container) {
      return;
    }
    const width = container.clientWidth;
    const height = container.clientHeight;
    const view = viewRef.current;
    const worldX = (width / 2 - view.x) / view.scale;
    const worldY = (height / 2 - view.y) / view.scale;
    const scale = Math.min(40, Math.max(0.25, view.scale * factor));
    viewRef.current = {
      scale,
      x: width / 2 - worldX * scale,
      y: height / 2 - worldY * scale,
    };
    setZoom(scale);
    requestDraw();
  };

  return (
    <div
      ref={containerRef}
      className={`canvas-board ${canPlace ? 'can-place' : 'read-only'}${onInspect ? ' inspecting' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onPointerLeave={() => {
        hoverRef.current = null;
        requestDraw();
      }}
    >
      <canvas ref={canvasRef} />
      <div className="canvas-tools">
        <button
          type="button"
          onClick={() => zoomBy(1.4)}
          aria-label="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1 / 1.4)}
          aria-label="Zoom out"
        >
          −
        </button>
        <button type="button" className="fit" onClick={fit}>
          Fit
        </button>
        {onToggleInspect && (
          <button
            type="button"
            className={inspectMode ? 'fit inspecting' : 'fit'}
            aria-pressed={inspectMode}
            onClick={onToggleInspect}
          >
            {inspectMode ? 'Inspect: on' : 'Inspect'}
          </button>
        )}
      </div>
      <div className="zoom-label">{Math.round(zoom * 100)}%</div>
    </div>
  );
}
