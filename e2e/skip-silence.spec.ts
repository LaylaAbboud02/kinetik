import {
  currentTime,
  expect,
  expectRate,
  play,
  seek,
  test,
  videoIn,
} from './fixtures';

// gap.webm is a steady tone with silence from 4s to 14s.

test('speeds through silence, then returns to the chosen speed', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('gap.html');
  const video = videoIn(page);
  await page.keyboard.press('d');
  await play(video);

  const popup = await openPopup();
  await popup.getByRole('switch', { name: 'Skip silence' }).check();
  // Hearing the tone proves the audio is connected, not just reading as zero.
  await expect
    .poll(async () => Number(await popup.locator('#level-readout').innerText()))
    .toBeGreaterThan(0.1);
  await expectRate(video, 1.25);

  await seek(video, 3);
  await expectRate(video, 8);
  expect(await currentTime(video)).toBeGreaterThan(4);
  await expectRate(video, 1.25);
  expect(await currentTime(video)).toBeGreaterThan(13.5);
});

test('turning it off during silence restores the speed', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('gap.html');
  const video = videoIn(page);
  await play(video);
  const popup = await openPopup();
  const toggle = popup.getByRole('switch', { name: 'Skip silence' });
  await toggle.check();
  // Paused audio reads as silent too, which holds the state still.
  await video.evaluate((el: HTMLVideoElement) => el.pause());
  await expectRate(video, 8);
  await toggle.uncheck();
  await expectRate(video, 1);
});

test('sensitivity decides what counts as silence', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('video.html');
  const video = videoIn(page);
  // This clip has no silent parts. The tone's level is about 0.2; turned down
  // to a fifth, it sits between the default sensitivity (0.02) and the
  // maximum (0.1).
  await video.evaluate((el: HTMLVideoElement) => {
    el.volume = 0.2;
  });
  await play(video);
  const popup = await openPopup();
  await popup.getByRole('switch', { name: 'Skip silence' }).check();
  await expect
    .poll(async () => Number(await popup.locator('#level-readout').innerText()))
    .toBeGreaterThan(0.02);
  await expectRate(video, 1);
  await popup.getByRole('slider', { name: 'Silence sensitivity' }).fill('0.1');
  await expectRate(video, 8);
});

test('warns about audio from another origin and leaves it alone', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('cross-origin-media.html');
  await play(videoIn(page));
  const popup = await openPopup();
  await expect(popup.getByText('Enabling may mute audio')).toBeVisible();

  const toggle = popup.getByRole('switch', { name: 'Skip silence' });
  popup.once('dialog', (dialog) => dialog.dismiss());
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expectRate(videoIn(page), 1);
});
