# Pixelflow

Pixelflow is a browser-based image-matrix experiment that pushes Canvas 2D beyond small illustrations and charts. It presents a collection of **~25,000 photographs** in a responsive, scrollable matrix while keeping the DOM independent of the collection size.

The idea was pretty simple: I wanted to push Canvas beyond its usual comfort zone.

Canvas is mostly associated with games, drawing and visual effects. I wanted to see whether it could handle something different — an entire image collection — without creating a DOM element for every image.

The interesting part was retaining a useful screen-reader experience through a lightweight, visually hidden DOM layer, without bringing back the thousands of DOM nodes I wanted to avoid in the first place.

## Live demo

[Open Pixelflow](https://weluvabid.github.io/pixelflow/)

## Rendering model

- **Canvas 2D** draws the visible image tiles and a small overscan region. The full collection contributes to the scrollable height; it does not create one DOM node per photograph.
- **A dedicated Web Worker** owns dataset access and answers bounded range queries. It loads compact JSON chunks on demand and keeps only a small chunk LRU in memory.
- **Viewport-priority image loading** fetches visible images first, delays overscan until scrolling settles, and aborts obsolete requests.
- **Bounded decoding and memory** use `createImageBitmap()`, limited fetch/decode concurrency, and an LRU of decoded bitmaps. The renderer closes evicted bitmaps.
- **Native scrolling** remains browser-driven. Canvas work is scheduled with `requestAnimationFrame`.
- **Accessibility** is provided through a bounded semantic list for the current viewport. Each item exposes its position in the full collection and photographer attribution. The Canvas is hidden from the accessibility tree to avoid duplicate representations.

The semantic layer exposes each photograph’s position in the collection and photographer attribution.

## Live measurements

In recorded runs, the browser delivered approximately 120 requestAnimationFrame callbacks per second on Mac, 90 on Motorola, and 60 on iPhone. These values are reported as **rAF/s**: callback delivery rate, not frames actually presented by the display.

The rAF/s counter measures how many `requestAnimationFrame` callbacks the browser delivers per second while the canvas is active. It is useful for observing the browser scheduling cadence during scrolling, but it is **not FPS**: it does not measure how many frames the compositor successfully presented or guarantee that every callback produced a visible frame. Sampling pauses while idle and retains the last measured value.

The performance dock reports:

- requestAnimationFrame callback rate (rAF/s) while the canvas is active
- Canvas render duration
- Worker query duration
- Number of decoded images currently retained
- A bounded rolling history of Canvas render duration

## Stack

- Node.js 26 LTS and pnpm 12
- Astro static output
- Svelte 5
- TypeScript
- Web Workers
- Canvas 2D
- Iris UI

## Development

```sh
pnpm install --frozen-lockfile
pnpm dev
```

## Dataset

The checked-in generated dataset contains 24,997 records in 50 chunks of up to 500 records each.

To regenerate it from the source Unsplash TSV:

```sh
pnpm dataset:prepare
pnpm dataset:build
```

## Verification

Run the complete local quality gate:

```sh
pnpm check
```
