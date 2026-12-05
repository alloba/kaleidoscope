# 3 - Remember settings

## Problem

Every load starts at volume 0.2 (`videoElement.volume = 0.2` in `initializePage`) and the `all` category, whatever
you had set last time.

## Proposal

Save three things to localStorage:

| Key                       | Value                 | Written on                      |
|---------------------------|-----------------------|---------------------------------|
| `kaleidoscope.volume`     | number, 0–1           | the video's `volumechange` event |
| `kaleidoscope.muted`      | `"true"` / `"false"`  | the video's `volumechange` event |
| `kaleidoscope.category`   | category name         | category switch                 |

On load:

- **Volume:** read it, check it's a finite number, clamp it to 0–1, and fall back to 0.2.
- **Muted:** restore it. Note that 11 may force mute when the browser blocks autoplay. That forced mute is **not**
  saved, so it doesn't stick on later visits (11 sets a flag to skip the save while it applies it).
- **Category:** what plays first is decided in this order:
  1. the category in a shared link (1),
  2. the saved category, if it still exists,
  3. `all`.

  The radio for the chosen category is checked. The current code clicks the `all` radio to start playback; this
  replaces that with an explicit `selectCategory(name)` call.

Helpers, wrapped in try/catch (storage can be blocked or full):

```js
function loadSetting(name, fallback) { ... }
function saveSetting(name, value) { ... }
```

`volumechange` fires often while dragging the slider. Writing to localStorage that often is cheap, so it isn't
debounced.


## Feedback 

- just keep track of volume + muted. category can be ignored. 

## Test checklist

- [ ] Set the volume to 0.6, reload: 0.6.
- [ ] Mute, reload: still muted.
- [ ] Pick `gondola`, reload: `gondola` is selected and playing.
- [ ] Set `kaleidoscope.category` to a name that doesn't exist, reload: falls back to `all`.
- [ ] Set `kaleidoscope.volume` to `"abc"`, reload: 0.2.
- [ ] With site data blocked in the browser: the page still plays, at 0.2.
