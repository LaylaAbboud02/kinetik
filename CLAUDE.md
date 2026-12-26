# Kinetik: project context

Kinetik is a free, open-source Chrome extension (Manifest V3) that controls
playback speed on any site with HTML5 video, plus tools for getting through
courses and lectures faster.

**Every feature is free.** There is no paid tier, account, license check or
backend, and none is planned.

If something here doesn't match what you see when you run the code, say so and
propose a fix. Don't silently work around it.

## Features

- **Speed control:** 0.25x to 16x. Slider in the popup, 0.25x keyboard steps.
  A brief on-screen badge shows the new speed.
- **Skip silence:** speeds through silent parts. Sensitivity is adjustable in
  the popup (default threshold 0.02 on a 0.0-1.0 scale).
- **Per-site profiles:** saved from the popup, applied automatically, managed in
  the options page. Sites with no saved profile start at 1x.
- **A-B loop:** repeats a section. Kept in memory only, cleared on reload.
- **Timestamped notes:** saved per video, including each of several on one
  page. Clicking a note jumps to its time.
- **Several videos on a page:** the controls follow the one last played or
  clicked. Speed and skip silence go with it, and a loop is cleared. A muted
  video that starts by itself doesn't take over.

Default shortcuts mirror Video Speed Controller and can be changed in options:

| Key | Action |
|-----|--------|
| S / D | Decrease / increase speed |
| R | Reset to 1x |
| Z / X | Rewind / advance 10 seconds |
| V | Show/hide the speed badge |
| L | Set point A, then point B and loop, then clear |
| N | Add a note at the current time |

**Do not build pitch correction.** Browsers already preserve pitch when
`playbackRate` changes (`HTMLMediaElement.preservesPitch` defaults to `true`).

## Stack and structure

WXT, TypeScript, Web Audio API, `chrome.storage`, Vitest. No UI framework.

```
entrypoints/
  background.ts        service worker
  content/
    index.ts           entry point: video detection, speed, messages, shortcuts
    overlay.ts         speed badge
    skip-silence.ts    Web Audio wiring
    ab-loop.ts         A-B loop
    note-input.ts      inline note capture
  popup/               main control surface
  options/             saved profiles, shortcut customization
utils/                 shared logic, with *.test.ts beside the source
  types.ts             shared types and the Message union
  messaging.ts         typed message helpers
  storage.ts           site profiles (storage.sync)
  shortcuts.ts         key bindings (storage.sync)
  notes.ts             notes (storage.local, since they can outgrow sync limits)
  silence.ts, loop.ts  pure logic for skip silence and loops
  host-key.ts          identifies a site, for profiles
  video-key.ts         identifies one video, for notes
  note-media.ts        tells apart the videos on one page, for notes
e2e/                   Playwright tests, run against the built extension
  fixtures.ts          loads the extension, opens the popup and options
  site/                fixture pages and clips, served by server.ts
scripts/               icon generator, test clip generator
public/                icons
```

WXT entrypoints must be at most one level deep inside `entrypoints/`. Shared
code belongs in `utils/`.

## Things that are easy to break

- **Finding the video.** Single-page sites add or replace `<video>` without a
  reload, and some players hide it in a shadow root (Laracasts uses
  `<mux-player>`). A `MutationObserver` alone can't see into shadow roots, so
  detection also uses a recursive search of open shadow roots and a ~1s poll
  that runs only while no video is bound.
- **Play events in shadow roots.** They don't reach `document`, so each video
  also gets its own listener, added again on every click or key press.
- **Iframes.** The content script runs in all frames, because some sites embed
  their player (Microsoft Learn). Frames without a video must leave keys alone.
- **Video keys.** A page URL doesn't reliably identify a video. Add special
  cases, with tests, in `utils/video-key.ts`.
- **Skip silence audio.** `AudioContext` needs a user gesture to start.
  Connecting cross-origin media can mute it, so that case is detected and
  reported as unsupported.
  A saved profile must never connect audio before the user has interacted with
  the page, or connect cross-origin media.
- **Note text is user input.** Render it with `textContent`, never `innerHTML`.
- **Messages** use the discriminated union in `utils/types.ts`. Add new message
  types there.

## Status and next steps

Done: all features above, the options page, icons, the popup redesign,
README, MIT license, and browser tests on local fixture pages in CI.

1. **Next: scheduled smoke checks on public sites** (see below).
2. Optional: a list of saved notes across all videos in the options page. The
   popup only shows the current video's notes.
3. Final polish, Chrome Web Store listing and privacy policy.

## Testing

`npm test`, `npm run compile` and `npm run test:e2e` must pass before a PR is
opened. `test:e2e` runs the production build first.

Playwright tests run against the built extension:

1. **Local fixture pages, on every PR in GitHub Actions.** They cover a normal
   video, one in an open shadow root, one in an iframe, several on one page, one
   swapped without a page reload, and a clip with a silent gap. New features
   need a test here.
2. **Smoke checks on a few public sites, on a schedule (not built yet).** These
   must never block a PR: ads, consent banners and bot detection make them
   unreliable.

Playwright can't attach to the real toolbar popup, so the tests open the popup
page in a background tab. Clips are WebM because Playwright's Chromium can't
decode H.264.

Use Playwright's bundled Chromium (`channel: 'chromium'`) with a persistent
context; branded Chrome no longer accepts the flags that side-load extensions.
Sites that need a login or use protected video (Netflix, Udemy, Coursera) are
out of scope and are checked by hand before a release.

## Pull requests

- Never merge a PR or push to `main`. The maintainer does that.
- Keep each PR to one feature or fix.
- In the description, list anything the automated tests could not cover.
- This repo is public. Never commit secrets or personal information.
