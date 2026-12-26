import { expect, expectRate, test, videoIn } from './fixtures';

test('a saved speed applies to that site only, until removed', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('video.html');
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  let popup = await openPopup();
  await popup.getByRole('button', { name: 'Save for this site' }).click();
  await expect(popup.getByText('Saved · 1.5×')).toBeVisible();
  await popup.close();

  // Another page on the same site, then a different site.
  await openVideo('other-video.html');
  await expectRate(videoIn(page), 1.5);
  await openVideo('video.html', '127.0.0.1');
  await expectRate(videoIn(page), 1);
  popup = await openPopup();
  await expect(popup.locator('#profile-readout')).toHaveText('127.0.0.1');
  await popup.close();

  await openVideo('video.html');
  await expectRate(videoIn(page), 1.5);
  popup = await openPopup();
  await popup.getByRole('button', { name: 'Remove' }).click();
  await expect(popup.locator('#profile-readout')).toHaveText('localhost');
  await openVideo('video.html');
  await expectRate(videoIn(page), 1);
});

test('a saved speed applies to the next video on a single-page site', async ({
  page,
  waitForKinetik,
  openPopup,
}) => {
  await page.goto('/spa.html');
  await page.evaluate('replaceElement()');
  await waitForKinetik();
  await page.keyboard.press('d');
  const popup = await openPopup();
  await popup.getByRole('button', { name: 'Save for this site' }).click();
  await expect(popup.getByText('Saved · 1.25×')).toBeVisible();

  await page.keyboard.press('d');
  await expectRate(videoIn(page), 1.5);
  await page.evaluate('replaceSource()');
  await expectRate(videoIn(page), 1.25);
});

test('profiles can be edited and deleted in options', async ({
  openVideo,
  openPopup,
  openOptions,
}) => {
  const page = await openVideo('video.html');
  const popup = await openPopup();
  await popup.getByRole('button', { name: 'Save for this site' }).click();
  await expect(popup.getByText('Saved · 1×')).toBeVisible();
  await popup.close();

  const options = await openOptions();
  const row = options.getByRole('row', { name: 'localhost' });
  const speed = row.getByRole('spinbutton');
  await speed.fill('99'); // out of range, so it's put back
  await speed.blur();
  await expect(speed).toHaveValue('1');
  await speed.fill('2.25');
  await speed.blur();
  await page.bringToFront();
  await expect(async () => {
    await openVideo('video.html');
    await expectRate(videoIn(page), 2.25);
  }).toPass();

  await row.getByRole('button', { name: 'Delete' }).click();
  await expect(options.getByText('No saved profiles yet.')).toBeVisible();
  await openVideo('video.html');
  await expectRate(videoIn(page), 1);
});
