# 10 - Layout and mobile

## Problem

- The video is `position: absolute` with min/max width and height of 80%. The display area doesn't really contain it,
  and it distorts on odd screen sizes. `background-size: cover` does nothing on a `<video>`.
- The categories are bare radio inputs with plain labels.
- The counter is `position: fixed` in the corner and covers the video controls on small screens.
- `height: 100vh` is taller than the visible area on mobile browsers with a collapsing toolbar.
- On a phone there's no way to go next/previous except the small buttons. There's no `playsinline`, so iOS may
  force fullscreen.

## Proposal

### Structure

```html
<main id="stage">              <!-- fills the space; this is what fullscreen (2) targets -->
  <video class="player active" ...></video>
  <video class="player" ...></video>   <!-- standby, from 8 -->
  <div id="overlay">...</div>          <!-- from 9 -->
</main>
<nav id="categories">...</nav>
<footer id="controls">
  <button id="previous-button">← Previous</button>
  <span id="counter"></span>
  <button id="next-button">Next →</button>
  <button id="fullscreen-button" aria-label="Fullscreen">⛶</button>
</footer>
```

- The body is a grid with rows `1fr auto auto` and `height: 100dvh` (falling back to `100vh`).
- The videos fill the stage with `width: 100%; height: 100%; object-fit: contain`, so they're letterboxed but never
  cropped or distorted.
- The counter moves into the controls bar, so it no longer covers anything.
- CSS moves to `src/style.css`. It's long enough now, and the deploy syncs the folder as is.

### Categories

Keep the radio inputs (they give keyboard and screen-reader behaviour for free) but hide them visually, and style
the labels as pill buttons. The selected one is styled with `:checked + label`, with a visible focus ring via
`:focus-visible + label`. On narrow screens the row scrolls horizontally instead of wrapping.

### Mobile

- `playsinline` on both videos.
- Buttons are at least 44px tall.
- **Swipe** on the stage: left is Next, right is Previous. It counts when the horizontal movement is over 60px and
  larger than the vertical movement. Touches that start in the bottom 48px of the video are ignored, because that's
  where the native controls (seek bar) are.

### Fullscreen and idle

- The fullscreen button (and `f` from 2) calls `requestFullscreen()` on `#stage`, not on the video. That way the
  overlay from 9 stays visible in fullscreen. The categories and controls bar are outside the stage, so they're hidden
  automatically.
- An `idle` class on `<body>` is added after 3s without mouse movement or touch while playing. It fades the overlay
  and hides the cursor over the stage. 9 uses the same class.

### Small things

- `prefers-reduced-motion` turns off the button lift on hover.
- The `<title>` changes to the cleaned filename (from 9) while playing.

## Out of scope

- File counts on the category pills (that was suggestion 6).
- A light theme.

## Feedback 

- looks fine to go ahead with. 

## Test checklist

- [ ] Desktop at 1080p, a 4:3 window, and an ultrawide window: video letterboxed, never cropped, nothing overlaps.
- [ ] Phone (or devtools device mode, portrait and landscape): no page scroll, the pills scroll sideways, buttons are
      easy to tap.
- [ ] Swiping left and right changes video. Dragging the seek bar doesn't.
- [ ] iOS Safari: video plays inline.
- [ ] Fullscreen: video and overlay show, categories and controls don't. Esc exits.
- [ ] Tab through the page: every control has a visible focus state, and arrow keys move between category pills.
