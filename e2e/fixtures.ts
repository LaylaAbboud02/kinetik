import path from 'node:path';
import {
  chromium,
  expect,
  test as base,
  type FrameLocator,
  type Locator,
  type Page,
  type Worker,
} from '@playwright/test';
import type { Browser } from 'wxt/browser';
import { startServer } from './server';

// Exists inside worker.evaluate(), which runs in the extension.
declare const chrome: typeof Browser;

const EXTENSION = path.join(
  import.meta.dirname,
  '..',
  '.output',
  'chrome-mv3',
);

interface TestFixtures {
  worker: Worker;
  extensionUrl: string;
  /** Open a page from e2e/site and wait until Kinetik has found its video. */
  openVideo(file: string, host?: string): Promise<Page>;
  /** Open the popup, controlling the test's page. */
  openPopup(): Promise<Page>;
  openOptions(): Promise<Page>;
  /** Wait until Kinetik has a video in the page currently in front. */
  waitForKinetik(): Promise<void>;
}

interface WorkerFixtures {
  port: number;
}

export const test = base.extend<TestFixtures, WorkerFixtures>({
  port: [
    async ({}, use) => {
      const server = await startServer();
      await use(server.port);
      await server.close();
    },
    { scope: 'worker' },
  ],

  baseURL: async ({ port }, use) => use(`http://localhost:${port}`),

  // Extensions only load in a persistent context. An empty path gives every
  // test a new temporary profile, so saved settings can't leak between tests.
  context: async ({ baseURL }, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      baseURL,
      args: [
        `--disable-extensions-except=${EXTENSION}`,
        `--load-extension=${EXTENSION}`,
      ],
    });
    await use(context);
    await context.close();
  },

  page: async ({ context }, use) => {
    await use(context.pages()[0] ?? (await context.newPage()));
  },

  worker: async ({ context }, use) => {
    await use(
      context.serviceWorkers()[0] ??
        (await context.waitForEvent('serviceworker')),
    );
  },

  extensionUrl: async ({ worker }, use) => use(new URL('/', worker.url()).href),

  waitForKinetik: async ({ worker }, use) => {
    await use(async () => {
      // Only a frame that owns a video replies, so a reply means it's bound.
      await expect
        .poll(() =>
          worker.evaluate(async () => {
            const [tab] = await chrome.tabs.query({
              active: true,
              lastFocusedWindow: true,
            });
            return chrome.tabs
              .sendMessage(tab.id!, { type: 'GET_SPEED' })
              .then((reply) => typeof reply?.speed)
              .catch(() => 'no reply');
          }),
        )
        .toBe('number');
    });
  },

  openVideo: async ({ page, port, waitForKinetik }, use) => {
    await use(async (file, host = 'localhost') => {
      await page.goto(`http://${host}:${port}/${file}`);
      await waitForKinetik();
      return page;
    });
  },

  // Playwright can't attach to the real toolbar popup, so this loads the same
  // page in a tab. It stays in the background because the popup controls
  // whichever tab is active.
  openPopup: async ({ context, page, extensionUrl }, use) => {
    await use(async () => {
      const popup = await context.newPage();
      await page.bringToFront();
      await popup.goto(`${extensionUrl}popup.html`);
      // This site's profile is the last thing the popup loads.
      await expect(
        popup.locator(
          '#empty-state:visible, #profile-readout:not(:text-is("Not saved"))',
        ),
      ).toBeVisible();
      return popup;
    });
  },

  openOptions: async ({ context, extensionUrl }, use) => {
    await use(async () => {
      const options = await context.newPage();
      await options.goto(`${extensionUrl}options.html`);
      return options;
    });
  },
});

export { expect };

/** The video in a page or frame. Playwright looks inside open shadow roots. */
export function videoIn(root: Page | FrameLocator): Locator {
  return root.locator('video');
}

/** Check the rate the video is really playing at. */
export async function expectRate(video: Locator, rate: number): Promise<void> {
  await expect(video).toHaveJSProperty('playbackRate', rate);
}

export function currentTime(video: Locator): Promise<number> {
  return video.evaluate((el: HTMLVideoElement) => el.currentTime);
}

export async function seek(video: Locator, seconds: number): Promise<void> {
  await video.evaluate(
    (el: HTMLVideoElement, time) =>
      new Promise<void>((resolve) => {
        el.addEventListener('seeked', () => resolve(), { once: true });
        el.currentTime = time;
      }),
    seconds,
  );
}

/** Click first: Chromium blocks sound until the user interacts with the page. */
export async function play(video: Locator): Promise<void> {
  await video.click();
  await video.evaluate((el: HTMLVideoElement) => el.play());
}
