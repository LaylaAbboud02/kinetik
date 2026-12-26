<img src="public/icons/128.png" alt="" width="64" />

# Kinetik

A free, open-source Chrome extension that controls video speed on sites with
HTML5 video, with extra tools for getting through courses and lectures faster.

## Features

- **Speed control** from 0.25x to 16x
- **Skip silence:** speeds through quiet parts, with adjustable sensitivity
- **Per-site profiles:** save your preferred speed and skip-silence settings for a site.
  A saved skip silence starts once you click or press a key on the page
- **A-B loop:** repeat a section until you clear it
- **Pages with several videos:** the controls follow the one you last played or clicked, and your speed comes with you
- **Timestamped notes:** save a note at any moment and click it to jump back
- **Customizable keyboard shortcuts**

## Install

Kinetik isn't on the Chrome Web Store yet. To run it from source, you need
[Node.js](https://nodejs.org/) and npm:

```bash
git clone https://github.com/LaylaAbboud02/kinetik.git
cd kinetik
npm install
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, click
**Load unpacked** and choose the `.output/chrome-mv3` folder. That folder is
hidden on some systems; on a Mac, press Cmd+Shift+. in the file picker to show it.

Refresh any video tabs that were already open.

## Default shortcuts

| Key | Action |
|-----|--------|
| S / D | Decrease / increase speed |
| R | Reset to 1x |
| Z / X | Rewind / advance 10 seconds |
| V | Show or hide the speed badge |
| L | Set loop start, then loop end, then clear |
| N | Add a note |

You can change these in the extension's settings.

## Known limits

- Skip silence can't safely read audio on some sites. Kinetik warns you there,
  because turning it on could mute the video.
- Videos inside closed shadow roots can't be detected.

## Privacy

Kinetik has no account, analytics or server. Notes are stored in your browser.
Site profiles and shortcuts use Chrome's sync storage, so they follow your
Chrome profile if you have sync turned on.

## Development

```bash
npm run dev      # run with live reload
npm test         # unit tests
npm run compile  # type check
npm run build    # production build
npm run test:e2e # build, then test it in a real browser
npm run test:smoke # build, then check a few public sites
```

The browser tests need Playwright's Chromium. Install it once with
`npx playwright install --no-shell chromium`.

Built with [WXT](https://wxt.dev/) and TypeScript. Bug reports and pull requests
are welcome.

## License

[MIT](LICENSE)
