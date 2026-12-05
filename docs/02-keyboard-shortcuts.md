# 2 - Keyboard shortcuts

## Problem

Everything needs the mouse. For something you mostly watch and skip through, the keyboard is faster.

## Proposal

One `keydown` listener on `document`:

| Key            | Action                                               |
|----------------|------------------------------------------------------|
| `→` / `n`      | Next                                                 |
| `←` / `p`      | Previous                                             |
| `Space` / `k`  | Play / pause                                         |
| `f`            | Toggle fullscreen (on `#stage`, see 10)              |
| `m`            | Toggle mute                                          |
| `↑` / `↓`      | Volume up / down by 0.05 (saved by 3)                |
| `1`–`9`        | Switch to the Nth category in the row (`1` = `all`)  |
| `?`            | Show or hide a small help panel listing these        |

### Avoiding conflicts

- Ignore the event if Ctrl, Alt or Meta is held, so browser shortcuts still work.
- Ignore it if the focus is in a text field (the fallback field from 9). Category radios are fine to handle.
- **The video element has its own keys** when it has focus. In Chrome, arrows seek and space toggles play. Handling
  space and arrows on `document` with `preventDefault()` would conflict with that. Instead, the handler runs in the
  **capture** phase, calls `preventDefault()` and `stopPropagation()`, and does the action itself. Then the same keys
  behave the same no matter where the focus is. Without this, space can toggle twice (once from the page, once from
  the video) and do nothing.
- Space also stops scrolling the page.

### Seeking

Seeking isn't mapped to arrows, because arrows mean next/previous here. If that turns out to be wanted, `j`/`l`
(±5s) is the usual pair and can be added without conflicts.

## Feedback 

- next/previous are the only shortcuts i'd like implemented. everything else can be left. 

## Test checklist

- [ ] Each key does its action with focus on the page body, on the video, and on a category pill.
- [ ] Space toggles exactly once after clicking into the video.
- [ ] Ctrl+← / Cmd+R etc. are untouched.
- [ ] `↑`/`↓` stop at 0 and 1, and the value survives a reload.
- [ ] `?` shows the help panel. `?` or Esc closes it.
