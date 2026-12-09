<script lang="ts">
  import { onMount } from 'svelte';
  import * as ScrollArea from '@weluvabid/iris/components/ui/scroll-area';
  import { Toaster, toast } from '@weluvabid/iris/components/ui/sonner';
  import LivePerformanceDock from './LivePerformanceDock.svelte';
  import { ImageWorkerClient } from '@lib/pixelflow/worker/client.ts';
  import { CanvasImageRenderer } from '@lib/pixelflow/dashboard/canvas-image-renderer.ts';
  import { VisibleWindowController } from '@lib/pixelflow/dashboard/visible-window.ts';
  import {
    IMAGE_COLUMNS,
    IMAGE_OVERSCAN_ROWS,
    IMAGE_ROW_HEIGHT,
    type PhotoRecord,
  } from '@lib/pixelflow/images.ts';
  import { getMatrixColumns } from '@lib/pixelflow/dashboard/matrix-layout.ts';

  let scrollElement: HTMLElement | null = $state(null);
  let spacerElement: HTMLDivElement | null = $state(null);
  let canvasElement: HTMLCanvasElement | null = $state(null);
  let total = $state(0);
  let columns = $state(IMAGE_COLUMNS);
  let viewportHeight = $state(1);
  let skeletonRows = $derived(Math.ceil(viewportHeight / IMAGE_ROW_HEIGHT) + 1);
  let records = $state<readonly PhotoRecord[]>([]);
  let accessibleRecords = $state<readonly { record: PhotoRecord; position: number }[]>([]);
  let windowOffset = $state(0);
  let status = $state<'initializing' | 'ready' | 'error'>('initializing');
  let errorMessage = $state('');
  let renderMs = $state(0);
  let workerMs = $state(0);
  let loadedImages = $state(0);
  let rafRate = $state(0);
  let frameSamples = $state<number[]>([]);
  let renderer: CanvasImageRenderer | null = null;
  let initialized = false;
  let imageFailureCount = 0;
  let imageFailureTimer: ReturnType<typeof setTimeout> | undefined;
  let accessibilityTimer: ReturnType<typeof setTimeout> | undefined;

  const IMAGE_FAILURE_TOAST_ID = 'pixelflow-image-load-failures';

  function handleImageError(): void {
    imageFailureCount += 1;

    if (imageFailureTimer) {
      clearTimeout(imageFailureTimer);
    }

    imageFailureTimer = setTimeout(() => {
      const count = imageFailureCount;

      toast.error(`${count.toLocaleString()} image${count === 1 ? '' : 's'} couldn't be loaded.`, {
        id: IMAGE_FAILURE_TOAST_ID,
        description: 'The rest of the collection is still available.',
        duration: 5_000,
      });

      imageFailureTimer = undefined;
    }, 300);
  }
  let controller: VisibleWindowController<PhotoRecord> | null = null;

  function getRange() {
    const viewportHeight = Math.max(1, scrollElement?.clientHeight ?? 1);
    const scrollTop = scrollElement?.scrollTop ?? 0;
    const rows = Math.ceil(total / columns);
    const firstRow = Math.max(0, Math.floor(scrollTop / IMAGE_ROW_HEIGHT) - IMAGE_OVERSCAN_ROWS);
    const lastRow = Math.min(
      rows - 1,
      Math.ceil((scrollTop + viewportHeight) / IMAGE_ROW_HEIGHT) - 1 + IMAGE_OVERSCAN_ROWS,
    );

    return {
      first: firstRow * columns,
      last: Math.max(firstRow * columns, Math.min(total - 1, (lastRow + 1) * columns - 1)),
    };
  }

  function updateAccessibleRecords(): void {
    accessibilityTimer = undefined;

    if (!scrollElement || total === 0 || records.length === 0) {
      accessibleRecords = [];

      return;
    }

    const firstRow = Math.max(0, Math.floor(scrollElement.scrollTop / IMAGE_ROW_HEIGHT));
    const lastRow = Math.min(
      Math.ceil(total / columns) - 1,
      Math.ceil((scrollElement.scrollTop + scrollElement.clientHeight) / IMAGE_ROW_HEIGHT) - 1,
    );
    const first = firstRow * columns;
    const last = Math.min(total - 1, (lastRow + 1) * columns - 1);
    const next: { record: PhotoRecord; position: number }[] = [];

    for (let position = first; position <= last; position += 1) {
      const record = records[position - windowOffset];

      if (record) {
        next.push({ record, position: position + 1 });
      }
    }

    accessibleRecords = next;
  }

  function scheduleAccessibleRecords(): void {
    if (accessibilityTimer) {
      return;
    }

    accessibilityTimer = setTimeout(updateAccessibleRecords, 120);
  }

  function requestWindow(force = false): Promise<void> {
    return initialized ? (controller?.request(force) ?? Promise.resolve()) : Promise.resolve();
  }
  function draw(): void {
    renderer?.schedule();
  }
  function handleThemeChange(): void {
    renderer?.invalidateTheme();
  }

  function handleScroll(): void {
    void requestWindow();
    draw();
    scheduleAccessibleRecords();
  }
  function handleResize(): void {
    void requestWindow(true);
    draw();
    scheduleAccessibleRecords();
  }

  onMount(() => {
    const worker = new ImageWorkerClient(
      new URL(`${import.meta.env.BASE_URL}dataset/`, window.location.href).toString(),
    );
    let disposed = false;
    let lastMetrics = 0;
    let lastHistory = 0;

    renderer = new CanvasImageRenderer({
      getCanvas: () => canvasElement,
      getScroller: () => scrollElement,
      getScrollTop: () => scrollElement?.scrollTop ?? 0,
      getViewportHeight: () => scrollElement?.clientHeight ?? 1,
      getRecords: () => records,
      getWindowOffset: () => windowOffset,
      getTotal: () => total,
      getColumns: () => columns,
      onImageError: handleImageError,
      onMetrics: (metrics) => {
        const now = performance.now();

        loadedImages = metrics.loadedImages;

        if (now - lastMetrics >= 250) {
          renderMs = metrics.renderMs;
          lastMetrics = now;
        }

        if (window.innerWidth >= 768 && now - lastHistory >= 500) {
          frameSamples = [...frameSamples.slice(-47), metrics.renderMs];
          lastHistory = now;
        }
      },
    });
    controller = new VisibleWindowController<PhotoRecord>({
      query: async (offset, limit) => {
        const started = performance.now();
        const page = await worker.query(offset, limit);

        workerMs = performance.now() - started;

        return { offset: page.offset, total: page.total, records: page.records };
      },
      getRange,
      hasCachedRange: ({ first, last }) =>
        first >= windowOffset && last < windowOffset + records.length,
      getExpectedTotal: () => total || null,
      onPage: (page) => {
        records = page.records;
        windowOffset = page.offset;

        draw();
        scheduleAccessibleRecords();
      },
      onError: (error) => {
        errorMessage = error instanceof Error ? error.message : 'Unable to retrieve image records.';
        status = 'error';
      },
    });

    let frameCount = 0;
    let lastRafSample = 0;
    let rafFrame = 0;

    const stopRafSampling = () => {
      if (rafFrame) {
        cancelAnimationFrame(rafFrame);

        rafFrame = 0;
      }

      frameCount = 0;
      lastRafSample = 0;
    };

    const sampleRafRate = (now: number) => {
      if (disposed || document.visibilityState !== 'visible') {
        rafFrame = 0;

        return;
      }

      frameCount += 1;

      const elapsed = now - lastRafSample;

      if (elapsed >= 500) {
        rafRate = Math.round((frameCount * 1_000) / elapsed);
        frameCount = 0;
        lastRafSample = now;
      }

      rafFrame = requestAnimationFrame(sampleRafRate);
    };

    const startRafSampling = () => {
      if (disposed || document.visibilityState !== 'visible' || rafFrame) {
        return;
      }

      frameCount = 0;
      lastRafSample = performance.now();
      rafFrame = requestAnimationFrame(sampleRafRate);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        startRafSampling();
      } else {
        stopRafSampling();
      }
    };

    const resizeObserver = new ResizeObserver(() => {
      viewportHeight = Math.max(1, scrollElement?.clientHeight ?? 1);

      const nextColumns = getMatrixColumns(
        spacerElement?.clientWidth ?? scrollElement?.clientWidth ?? window.innerWidth,
      );

      if (nextColumns !== columns) {
        columns = nextColumns;

        void requestWindow(true);
      }

      draw();
    });

    if (scrollElement) {
      scrollElement.classList.add('pixelflow-scroll-viewport');
      resizeObserver.observe(scrollElement);
      scrollElement.addEventListener('scroll', handleScroll, { passive: true });

      viewportHeight = Math.max(1, scrollElement.clientHeight);
      columns = getMatrixColumns(
        spacerElement?.clientWidth ?? scrollElement.clientWidth ?? window.innerWidth,
      );
    }

    draw();

    if (spacerElement) {
      resizeObserver.observe(spacerElement);
    }

    window.addEventListener('resize', handleResize, { passive: true });
    document.addEventListener('pixelflow:themechange', handleThemeChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    startRafSampling();

    void worker.ready
      .then(async (summary) => {
        if (disposed) {
          return;
        }

        total = summary.total;
        initialized = true;
        status = 'ready';

        await requestWindow(true);
        draw();
      })
      .catch((error: unknown) => {
        if (disposed) {
          return;
        }

        errorMessage =
          error instanceof Error ? error.message : 'Image worker failed to initialize.';
        status = 'error';
      });

    return () => {
      disposed = true;

      stopRafSampling();

      if (imageFailureTimer) {
        clearTimeout(imageFailureTimer);
      }

      if (accessibilityTimer) {
        clearTimeout(accessibilityTimer);
      }

      imageFailureTimer = undefined;
      accessibilityTimer = undefined;

      resizeObserver.disconnect();
      scrollElement?.removeEventListener('scroll', handleScroll);
      scrollElement?.classList.remove('pixelflow-scroll-viewport');
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('pixelflow:themechange', handleThemeChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      renderer?.destroy();
      controller?.close();
      worker.close();

      renderer = null;
      controller = null;
    };
  });
</script>

<section class="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-4 sm:gap-6">
  {#if errorMessage}<div
      role="alert"
      class="border-y border-destructive/40 py-3 text-sm text-destructive"
    >
      {errorMessage}
    </div>{/if}
  <div class="flex shrink-0 items-center justify-between gap-3">
    <div>
      <p class="text-xs font-semibold uppercase tracking-[0.18em]">
        Image matrix {#if total > 0}[{columns} column(s)]{/if}
      </p>
      <p class="mt-1 text-xs text-muted-foreground">
        {total.toLocaleString()} photographs · Canvas 2D
      </p>
    </div>
  </div>
  <ScrollArea.Root
    bind:viewportRef={scrollElement}
    orientation="vertical"
    class="relative min-h-[180px] min-w-0 flex-1"
  >
    <div
      bind:this={spacerElement}
      class="relative w-full"
      style={`height:${(total > 0 ? Math.ceil(total / columns) : skeletonRows) * IMAGE_ROW_HEIGHT}px`}
    >
      <canvas
        bind:this={canvasElement}
        class="sticky top-0 z-10 block w-full bg-background touch-pan-y"
        aria-hidden="true"
      ></canvas>
    </div>
    {#if status === 'initializing'}
      <span class="sr-only" role="status" aria-live="polite" aria-busy="true">
        Loading photographs
      </span>
    {/if}
  </ScrollArea.Root>
  <ul class="sr-only" aria-label="Photographs">
    {#each accessibleRecords as item (item.record.id)}
      <li aria-posinset={item.position} aria-setsize={total}>
        Photograph {item.position} of {total}, by {item.record.photographer}.
      </li>
    {/each}
  </ul>
  <LivePerformanceDock {rafRate} {renderMs} {workerMs} {loadedImages} {frameSamples} />
  <Toaster position="top-center" richColors />
</section>
