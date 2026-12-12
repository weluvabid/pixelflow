<script lang="ts">
  import * as Popover from '@weluvabid/iris/components/ui/popover';
  import { buildPerformancePolyline } from '@lib/pixelflow/dashboard/performance-history.ts';

  let {
    rafRate,
    renderMs,
    workerMs,
    loadedImages,
    frameSamples,
  }: {
    rafRate: number;
    renderMs: number;
    workerMs: number;
    loadedImages: number;
    frameSamples: readonly number[];
  } = $props();

  let open = $state(false);

  const graphPoints = $derived(buildPerformancePolyline(frameSamples, 320, 70, 9));
</script>

<div
  class="pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom)+1rem)] right-4 z-40 sm:right-6"
>
  <Popover.Root bind:open>
    <Popover.Trigger
      class="pointer-events-auto inline-flex min-h-11 items-center gap-2.5 rounded-full border border-border bg-background/95 px-3.5 py-2 text-foreground shadow-lg backdrop-blur-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      aria-label={open ? 'Close live performance details' : 'Open live performance details'}
    >
      <svg
        viewBox="0 0 24 24"
        class="size-[18px] shrink-0 text-muted-foreground"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 12h4l3-8 4 16 3-8h4" />
      </svg>
      <span class="font-mono text-sm font-semibold tabular-nums">{rafRate}</span>
      <span class="text-[11px] text-muted-foreground">rAF/s</span>
      <span class="h-5 w-px bg-border" aria-hidden="true"></span>
      <span class="font-mono text-sm tabular-nums">{renderMs.toFixed(2)}</span>
      <span class="text-[11px] text-muted-foreground">ms</span>
      <svg
        viewBox="0 0 20 20"
        class={`size-3.5 shrink-0 text-muted-foreground transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m5 8 5 5 5-5" />
      </svg>
    </Popover.Trigger>

    <Popover.Content
      side="top"
      align="end"
      sideOffset={10}
      class="w-[min(22rem,calc(100vw-2rem))] gap-4 rounded-xl border border-border bg-background/95 p-4 text-foreground shadow-xl backdrop-blur-xl"
    >
      <div class="flex items-center justify-between gap-3">
        <Popover.Title
          class="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground"
        >
          Live performance
        </Popover.Title>
        <span class="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <span class="size-1.5 rounded-full bg-emerald-500" aria-hidden="true"></span>
          Sampling
        </span>
      </div>

      <dl class="grid grid-cols-2 gap-x-5 gap-y-4">
        <div class="min-w-0">
          <dt class="text-[10px] uppercase tracking-wider text-muted-foreground">rAF rate</dt>
          <dd class="mt-1 font-mono text-xl tabular-nums">
            {rafRate}<span class="ml-1 text-xs text-muted-foreground">rAF/s</span>
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-[10px] uppercase tracking-wider text-muted-foreground">Canvas render</dt>
          <dd class="mt-1 font-mono text-xl tabular-nums">
            {renderMs.toFixed(2)}<span class="ml-1 text-xs text-muted-foreground">ms</span>
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-[10px] uppercase tracking-wider text-muted-foreground">Worker query</dt>
          <dd class="mt-1 font-mono text-xl tabular-nums">
            {workerMs.toFixed(2)}<span class="ml-1 text-xs text-muted-foreground">ms</span>
          </dd>
        </div>
        <div class="min-w-0">
          <dt class="text-[10px] uppercase tracking-wider text-muted-foreground">Loaded images</dt>
          <dd class="mt-1 font-mono text-xl tabular-nums">{loadedImages.toLocaleString()}</dd>
        </div>
      </dl>

      <div class="hidden border-t border-border pt-3 md:block">
        <div class="mb-2 flex items-center justify-between gap-3">
          <p class="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            Frame render history
          </p>
          <p class="font-mono text-[10px] text-muted-foreground">{frameSamples.length} samples</p>
        </div>
        <svg
          viewBox="0 0 320 70"
          preserveAspectRatio="none"
          class="h-16 w-full text-foreground"
          role="img"
          aria-label="Rolling canvas render duration history"
        >
          <path
            d="M0 10H320 M0 35H320 M0 60H320"
            stroke="currentColor"
            opacity=".12"
            stroke-dasharray="3 4"
            fill="none"
          />
          {#if graphPoints}
            <polyline
              points={graphPoints}
              stroke="currentColor"
              stroke-width="1.8"
              fill="none"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          {/if}
        </svg>
      </div>
    </Popover.Content>
  </Popover.Root>
</div>
