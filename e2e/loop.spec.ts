import type { Page } from '@playwright/test';
import { currentTime, expect, play, seek, test, videoIn } from './fixtures';

/** Loop from 10s to 12s. */
async function setLoop(page: Page): Promise<void> {
  await seek(videoIn(page), 10);
  await page.keyboard.press('l');
  await expect(page.getByText('Loop start 0:10')).toBeVisible();
  await seek(videoIn(page), 12);
  await page.keyboard.press('l');
  await expect(page.getByText('⟳ 0:10 – 0:12')).toBeVisible();
}

test('L sets a loop that repeats, then clears it', async ({ openVideo }) => {
  const page = await openVideo('video.html');
  const video = videoIn(page);
  await setLoop(page);

  await seek(video, 11.5);
  await play(video);
  await expect.poll(() => currentTime(video)).toBeLessThan(11);

  await page.keyboard.press('l');
  await expect(page.getByText('⟳')).toHaveCount(0);
  await seek(video, 11.5);
  await expect.poll(() => currentTime(video)).toBeGreaterThan(13);
});

test('a loop shorter than half a second is refused', async ({ openVideo }) => {
  const page = await openVideo('video.html');
  await seek(videoIn(page), 10);
  await page.keyboard.press('l');
  await page.keyboard.press('l');
  await expect(page.getByText('Loop too short')).toBeVisible();
  await expect(page.getByText('⟳')).toHaveCount(0);
});

test('the popup shows and clears the loop', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('video.html');
  await setLoop(page);
  const popup = await openPopup();
  await expect(popup.locator('#loop-readout')).toHaveText('0:10 – 0:12');
  await popup.getByRole('button', { name: 'Clear' }).click();
  await expect(popup.locator('#loop-readout')).toHaveText('Press L to start');
  await expect(page.getByText('⟳')).toHaveCount(0);
});

test('a reload clears the loop', async ({ openVideo, openPopup }) => {
  const page = await openVideo('video.html');
  await setLoop(page);
  await openVideo('video.html');
  const popup = await openPopup();
  await expect(popup.locator('#loop-readout')).toHaveText('Press L to start');
  await expect(page.getByText('⟳')).toHaveCount(0);
});

test('a new video clears the loop', async ({ page, waitForKinetik }) => {
  await page.goto('/spa.html');
  await page.evaluate('replaceElement()');
  await waitForKinetik();
  await setLoop(page);
  await page.evaluate('replaceSource()');
  await expect(page.getByText('⟳')).toHaveCount(0);
});
