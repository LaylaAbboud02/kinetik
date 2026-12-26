import type { Frame, Page } from '@playwright/test';
import { expect, test } from '../e2e/fixtures';

// Real sites, so these run on a schedule and never on a pull request. They only
// ask the basic question: does Kinetik find the video and change its speed?
// Each site is here for a different kind of player.
const sites = [
  {
    name: 'Wikimedia Commons (plain HTML5 player)',
    url: 'https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm',
  },
  {
    name: 'YouTube (single-page site)',
    url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
  },
  {
    name: 'Mux (video in a shadow root)',
    url: 'https://www.mux.com/player',
  },
  {
    name: 'Microsoft Learn (player in an iframe)',
    url: 'https://learn.microsoft.com/en-us/shows/azure-friday/vs-code-for-the-web',
  },
];

/** Frames that have a video. Playwright looks inside open shadow roots. */
async function framesWithVideo(page: Page): Promise<Frame[]> {
  const counts = await Promise.all(
    page.frames().map((frame) =>
      frame
        .locator('video')
        .count()
        .catch(() => 0), // the frame went away
    ),
  );
  return page.frames().filter((_, i) => counts[i] > 0);
}

for (const { name, url } of sites) {
  test(name, async ({ page, waitForKinetik }) => {
    await page.goto(url, { waitUntil: 'domcontentloaded' });

    // Checked first, so a failure says whether to suspect the site or Kinetik.
    await expect
      .poll(async () => (await framesWithVideo(page)).length, {
        message:
          'The site showed no video: it may have blocked the test browser, ' +
          'put a wall in front, or changed its page.',
      })
      .toBeGreaterThan(0);
    await waitForKinetik();

    await expect(async () => {
      const rates: number[] = [];
      for (const frame of await framesWithVideo(page)) {
        const videos = frame.locator('video');
        // Keys go to the focused frame. Focusing avoids clicking, which could
        // hit an ad or a consent banner.
        await videos.first().evaluate((el) => {
          el.tabIndex = -1;
          el.focus();
        });
        await page.keyboard.press('r');
        await page.keyboard.press('d');
        rates.push(
          ...(await videos.evaluateAll((all) =>
            all.map((el) => (el as HTMLVideoElement).playbackRate),
          )),
        );
      }
      expect(rates, 'Pressing D did not speed up any video').toContain(1.25);
    }).toPass({ timeout: 20_000 });
  });
}
