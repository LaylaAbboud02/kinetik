import type { Page } from '@playwright/test';
import {
  currentTime,
  expect,
  expectRate,
  play,
  seek,
  test,
  videoIn,
} from './fixtures';

/** Start playback the way a player's own play button does: no click on it. */
async function start(page: Page, index: number): Promise<void> {
  await videoIn(page)
    .nth(index)
    .evaluate((el: HTMLVideoElement) => el.play());
}

for (const file of ['two-videos.html', 'two-players.html']) {
  test(`${file}: controls and speed follow the video you play`, async ({
    openVideo,
    openPopup,
  }) => {
    const page = await openVideo(file);
    const first = videoIn(page).first();
    const second = videoIn(page).nth(1);
    // A click elsewhere first, which Chromium needs before it allows sound.
    await page.mouse.click(2, 400);
    await page.keyboard.press('d');
    await page.keyboard.press('d');
    await expectRate(first, 1.5);
    await expectRate(second, 1);

    await start(page, 1);
    await expectRate(second, 1.5);
    await page.keyboard.press('d');
    await expectRate(second, 1.75);
    await expectRate(first, 1.5);

    const popup = await openPopup();
    await popup.getByRole('button', { name: '2.5×' }).click();
    await expectRate(second, 2.5);
    await expectRate(first, 1.5);

    await start(page, 0);
    await expectRate(first, 2.5);
  });
}

test('clicking a video moves the controls to it', async ({ openVideo }) => {
  const page = await openVideo('two-videos.html');
  const first = videoIn(page).first();
  const second = videoIn(page).nth(1);
  await seek(second, 5);
  await second.click();
  await page.keyboard.press('x');
  await expect.poll(() => currentTime(second)).toBe(15);
  expect(await currentTime(first)).toBe(0);
});

test('a muted video starting by itself does not take over', async ({
  openVideo,
}) => {
  const page = await openVideo('two-videos.html');
  const first = videoIn(page).first();
  const second = videoIn(page).nth(1);
  await play(first);
  await second.evaluate((el: HTMLVideoElement) => {
    el.muted = true;
    return el.play();
  });
  await page.keyboard.press('d');
  await expectRate(first, 1.25);
  await expectRate(second, 1);
});

test('switching videos clears the loop', async ({ openVideo }) => {
  const page = await openVideo('two-videos.html');
  await seek(videoIn(page).first(), 20);
  await page.keyboard.press('l');
  await seek(videoIn(page).first(), 22);
  await page.keyboard.press('l');
  await expect(page.getByText('⟳ 0:20 – 0:22')).toBeVisible();
  await play(videoIn(page).nth(1));
  await expect(page.getByText('⟳')).toHaveCount(0);
});

test('skip silence follows you there and back', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('two-videos.html');
  const first = videoIn(page).first();
  const second = videoIn(page).nth(1);
  await play(first);
  const popup = await openPopup();
  await popup.getByRole('switch', { name: 'Skip silence' }).check();
  const level = popup.locator('#level-readout');
  const heard = () =>
    expect.poll(async () => Number(await level.innerText())).toBeGreaterThan(0.1);
  await heard();

  for (const [from, to] of [
    [first, second],
    [second, first],
  ]) {
    await from.evaluate((el: HTMLVideoElement) => el.pause());
    await seek(to, 0);
    await play(to);
    // Hearing the tone proves this video's audio is connected and audible.
    await heard();
    await seek(to, 5);
    await expectRate(to, 8);
    await expectRate(from, 1);
    await seek(to, 15);
    await expectRate(to, 1);
  }
});

test('when the video in use is removed, another takes over', async ({
  openVideo,
}) => {
  const page = await openVideo('two-videos.html');
  await videoIn(page)
    .first()
    .evaluate((el) => el.remove());
  const left = videoIn(page);
  await expect(left).toHaveCount(1);
  await page.keyboard.press('d');
  await expectRate(left, 1.25);
});

for (const file of ['two-videos.html', 'two-players.html']) {
  test(`${file}: each video has its own notes`, async ({
    openVideo,
    openPopup,
  }) => {
    const page = await openVideo(file);
    await page.mouse.click(2, 400);
    const addNote = async (text: string) => {
      await page.keyboard.press('n');
      await page.keyboard.type(text);
      await page.keyboard.press('Enter');
      await expect(page.getByText('Note saved')).toBeVisible();
    };

    await addNote('on the first');
    await start(page, 1);
    await addNote('on the second');
    let popup = await openPopup();
    await expect(popup.locator('.note__text')).toHaveText(['on the second']);
    await popup.close();

    // Still apart after a reload.
    await openVideo(file);
    popup = await openPopup();
    await expect(popup.locator('.note__text')).toHaveText(['on the first']);
  });
}
