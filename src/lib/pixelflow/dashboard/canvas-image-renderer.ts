import { ImageCache } from './image-cache.ts';
import {
  IMAGE_FADE_DURATION_MS,
  IMAGE_ROW_HEIGHT,
  IMAGE_TILE_SIZE,
  type PhotoRecord,
} from '../images.ts';

const MAX_DPR = 2;
const INSET = 12;
const GAP = 14;

function drawSkeleton(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  muted: string,
  cardSurface: string,
): void {
  const skeleton = context.createLinearGradient(x, y, x + width, y + IMAGE_TILE_SIZE);

  skeleton.addColorStop(0, muted);
  skeleton.addColorStop(0.52, cardSurface);
  skeleton.addColorStop(1, muted);

  context.fillStyle = skeleton;

  context.beginPath();
  context.roundRect(x, y, width, IMAGE_TILE_SIZE, 8);
  context.fill();
}

export interface CanvasImageRendererOptions {
  readonly getCanvas: () => HTMLCanvasElement | null;
  readonly getScroller: () => HTMLElement | null;
  readonly getScrollTop: () => number;
  readonly getViewportHeight: () => number;
  readonly getRecords: () => readonly PhotoRecord[];
  readonly getWindowOffset: () => number;
  readonly getTotal: () => number;
  readonly getColumns: () => number;
  readonly onMetrics: (metrics: { renderMs: number; loadedImages: number }) => void;
  readonly onImageError: (error: Error) => void;
}

export class CanvasImageRenderer {
  readonly #options: CanvasImageRendererOptions;
  readonly #cache: ImageCache;
  #frame = 0;
  #destroyed = false;
  #canvas: HTMLCanvasElement | null = null;
  #context: CanvasRenderingContext2D | null = null;
  #palette: { background: string; muted: string; cardSurface: string } | null = null;
  #cacheRangeKey = '';
  #cacheRecords: readonly PhotoRecord[] | null = null;
  #cacheOffset = -1;
  #cacheColumns = -1;
  #cacheTotal = -1;
  readonly #fadeStartedAt = new Map<string, number>();

  constructor(options: CanvasImageRendererOptions) {
    this.#options = options;
    this.#cache = new ImageCache((photoId) => {
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.#fadeStartedAt.set(photoId, performance.now());

        while (this.#fadeStartedAt.size > 48) {
          const oldest = this.#fadeStartedAt.keys().next().value;

          if (oldest === undefined) {
            break;
          }

          this.#fadeStartedAt.delete(oldest);
        }
      }

      this.schedule();
    }, options.onImageError);
  }

  schedule(): void {
    if (this.#destroyed || this.#frame || !this.#options.getCanvas()) {
      return;
    }

    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0;

      this.draw();
    });
  }

  invalidateTheme(): void {
    this.#palette = null;

    this.schedule();
  }

  destroy(): void {
    this.#destroyed = true;

    if (this.#frame) {
      cancelAnimationFrame(this.#frame);
    }

    this.#frame = 0;

    this.#cache.destroy();
    this.#fadeStartedAt.clear();

    this.#canvas = null;
    this.#context = null;
    this.#palette = null;
  }

  draw(): void {
    const started = performance.now();
    const canvas = this.#options.getCanvas();
    const scroller = this.#options.getScroller();

    if (!canvas || !scroller) {
      return;
    }

    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, this.#options.getViewportHeight());
    const cssHeight = `${height}px`;

    if (canvas.style.height !== cssHeight) {
      canvas.style.height = cssHeight;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const backingWidth = Math.round(width * dpr);
    const backingHeight = Math.round(height * dpr);

    if (this.#canvas !== canvas) {
      this.#canvas = canvas;
      this.#context = canvas.getContext('2d', { alpha: false });

      if (!this.#context) {
        throw new Error('Canvas 2D context is unavailable.');
      }
    }

    const context = this.#context;

    if (!context) {
      throw new Error('Canvas 2D context is unavailable.');
    }

    if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
      canvas.width = backingWidth;
      canvas.height = backingHeight;
    }

    context.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (this.#palette === null) {
      const styles = getComputedStyle(canvas);
      const background = styles.getPropertyValue('--color-background').trim() || '#fff';
      const muted = styles.getPropertyValue('--color-muted').trim() || '#eee';

      this.#palette = {
        background,
        muted,
        cardSurface: styles.getPropertyValue('--color-card').trim() || background,
      };
    }

    const { background, muted, cardSurface } = this.#palette;

    context.fillStyle = background;

    context.fillRect(0, 0, width, height);

    const total = this.#options.getTotal();
    const scrollTop = this.#options.getScrollTop();
    const columns = this.#options.getColumns();
    const rowCount =
      total > 0 ? Math.ceil(total / columns) : Math.ceil(height / IMAGE_ROW_HEIGHT) + 1;
    const renderTotal = total > 0 ? total : rowCount * columns;
    const firstVisibleRow = Math.max(0, Math.floor(scrollTop / IMAGE_ROW_HEIGHT));
    const lastVisibleRow = Math.min(
      rowCount - 1,
      Math.max(firstVisibleRow, Math.ceil((scrollTop + height) / IMAGE_ROW_HEIGHT) - 1),
    );
    const firstRow = firstVisibleRow;
    const lastRow = lastVisibleRow;
    const cardWidth = (width - INSET * 2 - GAP * (columns - 1)) / columns;
    const records = this.#options.getRecords();
    const offset = this.#options.getWindowOffset();
    const firstWantedRow = Math.max(0, firstVisibleRow - 1);
    const lastWantedRow = Math.min(Math.ceil(total / columns) - 1, lastVisibleRow + 1);

    // Image-cache reconciliation is row-granular, not frame-granular. Avoid
    // allocating ID sets and walking request queues on every scroll frame.
    const cacheRangeKey = `${firstWantedRow}:${lastWantedRow}:${firstVisibleRow}:${lastVisibleRow}`;

    if (
      cacheRangeKey !== this.#cacheRangeKey ||
      records !== this.#cacheRecords ||
      offset !== this.#cacheOffset ||
      columns !== this.#cacheColumns ||
      total !== this.#cacheTotal
    ) {
      const visibleRecords: PhotoRecord[] = [];
      const overscanRecords: PhotoRecord[] = [];

      for (let row = firstWantedRow; row <= lastWantedRow; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const index = row * columns + column;

          if (index >= total) {
            break;
          }

          const record = records[index - offset];

          if (!record) {
            continue;
          }

          if (row >= firstVisibleRow && row <= lastVisibleRow) {
            visibleRecords.push(record);
          } else {
            overscanRecords.push(record);
          }
        }
      }

      this.#cache.updateViewport(visibleRecords, overscanRecords);

      this.#cacheRangeKey = cacheRangeKey;
      this.#cacheRecords = records;
      this.#cacheOffset = offset;
      this.#cacheColumns = columns;
      this.#cacheTotal = total;
    }

    let hasActiveFades = false;
    const fadeNow = performance.now();

    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const index = row * columns + column;

        if (index >= renderTotal) {
          break;
        }

        const localIndex = index - offset;
        const record = records[localIndex];
        const x = INSET + column * (cardWidth + GAP);
        const y = row * IMAGE_ROW_HEIGHT - scrollTop + (IMAGE_ROW_HEIGHT - IMAGE_TILE_SIZE) / 2;

        // Tile geometry is independent of worker-window coverage. Missing records
        // are transient during rapid scrolling and must remain visibly loading.
        if (!record) {
          drawSkeleton(context, x, y, cardWidth, muted, cardSurface);

          continue;
        }

        const bitmap = this.#cache.get(record.id);

        if (!bitmap) {
          drawSkeleton(context, x, y, cardWidth, muted, cardSurface);
        } else {
          context.save();
          context.beginPath();
          context.roundRect(x, y, cardWidth, IMAGE_TILE_SIZE, 8);
          context.clip();
          const sourceRatio = bitmap.width / bitmap.height;
          const targetRatio = cardWidth / IMAGE_TILE_SIZE;
          let sourceX = 0;
          let sourceY = 0;
          let sourceWidth = bitmap.width;
          let sourceHeight = bitmap.height;

          if (sourceRatio > targetRatio) {
            sourceWidth = bitmap.height * targetRatio;
            sourceX = (bitmap.width - sourceWidth) / 2;
          } else if (sourceRatio < targetRatio) {
            sourceHeight = bitmap.width / targetRatio;
            sourceY = (bitmap.height - sourceHeight) / 2;
          }

          const fadeStartedAt = this.#fadeStartedAt.get(record.id);

          if (fadeStartedAt !== undefined) {
            const progress = Math.min(1, (fadeNow - fadeStartedAt) / IMAGE_FADE_DURATION_MS);

            context.globalAlpha = progress;

            if (progress < 1) {
              hasActiveFades = true;
            } else {
              this.#fadeStartedAt.delete(record.id);
            }
          }

          context.drawImage(
            bitmap,
            sourceX,
            sourceY,
            sourceWidth,
            sourceHeight,
            x,
            y,
            cardWidth,
            IMAGE_TILE_SIZE,
          );
          context.restore();

          context.globalAlpha = 1;
        }
      }
    }

    this.#options.onMetrics({
      renderMs: performance.now() - started,
      loadedImages: this.#cache.size,
    });

    if (hasActiveFades) {
      this.schedule();
    }
  }
}
