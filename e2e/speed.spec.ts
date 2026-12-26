import { expect, expectRate, test, videoIn } from './fixtures';

const players = [
  { name: 'plain video', file: 'video.html', framed: false },
  { name: 'video in a shadow root', file: 'shadow.html', framed: false },
  { name: 'video in an iframe', file: 'iframe.html', framed: true },
];

for (const { name, file, framed } of players) {
  test(`${name}: keys and popup change the speed`, async ({
    openVideo,
    openPopup,
  }) => {
    const page = await openVideo(file);
    const video = videoIn(framed ? page.frameLocator('iframe') : page);
    await video.click();

    await page.keyboard.press('d');
    await page.keyboard.press('d');
    await expectRate(video, 1.5);
    await page.keyboard.press('s');
    await expectRate(video, 1.25);
    await page.keyboard.press('r');
    await expectRate(video, 1);

    const popup = await openPopup();
    await popup.getByRole('button', { name: '2.5×' }).click();
    await expectRate(video, 2.5);
    await popup.getByRole('slider', { name: 'Playback speed' }).fill('4.25');
    await expectRate(video, 4.25);
  });
}

test('speed stays between 0.25x and 16x', async ({ openVideo }) => {
  const page = await openVideo('video.html');
  const video = videoIn(page);
  for (let i = 0; i < 5; i++) await page.keyboard.press('s');
  await expectRate(video, 0.25);
  for (let i = 0; i < 70; i++) await page.keyboard.press('d');
  await expect(page.getByText('16×', { exact: true })).toBeVisible();
  await expectRate(video, 16);
});

// Known bug: the slider counts in steps of 0.1 from 0.25, so it stops at 15.95
// and skips whole numbers. Remove `.fail` once it's fixed.
test.fail('the popup slider reaches 2x and 16x', async ({
  openVideo,
  openPopup,
}) => {
  await openVideo('video.html');
  const slider = (await openPopup()).getByRole('slider', {
    name: 'Playback speed',
  });
  const reachable = await slider.evaluate((el: HTMLInputElement) =>
    ['2', '16'].map((speed) => {
      el.value = speed;
      return el.value;
    }),
  );
  expect(reachable).toEqual(['2', '16']);
});

test('popup opens showing the current speed', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('video.html');
  await page.keyboard.press('d');
  const popup = await openPopup();
  await expect(popup.locator('#speed-readout')).toHaveText('1.25×');
});

test('speed survives a player that sets its own', async ({ openVideo }) => {
  const page = await openVideo('video.html');
  const video = videoIn(page);
  await page.keyboard.press('d');
  await expectRate(video, 1.25);

  // Record the change, so the test can't pass by looking before it happened.
  const rates = await video.evaluate(async (el: HTMLVideoElement) => {
    const before = el.playbackRate;
    el.playbackRate = 1;
    const overridden = el.playbackRate;
    await new Promise((resolve) => setTimeout(resolve, 200));
    return [before, overridden, el.playbackRate];
  });
  expect(rates).toEqual([1.25, 1, 1.25]);
});

test('a page without a video is left alone', async ({ page, openPopup }) => {
  await page.goto('/no-video.html');
  await page.evaluate(() => {
    document.addEventListener('keydown', (e) => {
      document.title = `page got ${e.key}, prevented: ${e.defaultPrevented}`;
    });
  });
  await page.keyboard.press('d');
  await expect(page).toHaveTitle('page got d, prevented: false');

  const popup = await openPopup();
  await expect(popup.getByText('No video on this page')).toBeVisible();
  await expect(popup.locator('#controls')).toBeHidden();
});

test('a frame without a video leaves keys to the page', async ({
  openVideo,
}) => {
  const page = await openVideo('iframe.html');
  const video = videoIn(page.frameLocator('iframe'));
  await page.evaluate(() => {
    document.addEventListener('keydown', (e) => {
      document.title = `page got ${e.key}, prevented: ${e.defaultPrevented}`;
    });
  });
  await page.getByText('The player is embedded').click();
  await page.keyboard.press('d');
  await expect(page).toHaveTitle('page got d, prevented: false');
  await expectRate(video, 1);
});

test.describe('video changed without a page load', () => {
  test.beforeEach(async ({ page, waitForKinetik }) => {
    await page.goto('/spa.html');
    await page.evaluate('replaceElement()');
    await waitForKinetik();
    await page.keyboard.press('d');
    await expectRate(videoIn(page), 1.25);
  });

  for (const swap of ['replaceElement', 'replaceSource', 'insertInShadowRoot']) {
    test(`${swap}: starts at 1x and can be controlled`, async ({ page }) => {
      const video = videoIn(page);
      const oldSrc = await video.evaluate(
        (el: HTMLVideoElement) => el.currentSrc,
      );
      await page.evaluate(`${swap}()`);
      await expect(video).not.toHaveJSProperty('currentSrc', oldSrc);
      await expectRate(video, 1);

      // Finding a video in a shadow root can take a 1s poll, so press again
      // until the new video responds.
      await expect(async () => {
        await page.keyboard.press('d');
        await expect(video).not.toHaveJSProperty('playbackRate', 1, {
          timeout: 100,
        });
      }).toPass();
      await page.keyboard.press('r');
      await expectRate(video, 1);
    });
  }
});
