import { currentTime, expect, expectRate, seek, test, videoIn } from './fixtures';

test('Z and X move 10 seconds', async ({ openVideo }) => {
  const page = await openVideo('video.html');
  const video = videoIn(page);
  await seek(video, 20);
  await page.keyboard.press('x');
  await expect.poll(() => currentTime(video)).toBe(30);
  await page.keyboard.press('z');
  await page.keyboard.press('z');
  await expect.poll(() => currentTime(video)).toBe(10);
});

test('V hides and restores the speed badge', async ({ openVideo }) => {
  const page = await openVideo('video.html');
  const video = videoIn(page);
  await page.keyboard.press('d');
  const badge = page.getByText('1.25×', { exact: true });
  await expect(badge).toHaveCSS('opacity', '1');
  await expect(badge).toHaveCSS('opacity', '0'); // fades on its own

  await page.keyboard.press('v');
  await page.keyboard.press('d');
  await expectRate(video, 1.5);
  await expect(page.getByText('1.5×', { exact: true })).toHaveCount(0);

  await page.keyboard.press('v');
  await page.keyboard.press('d');
  await expect(page.getByText('1.75×', { exact: true })).toHaveCSS(
    'opacity',
    '1',
  );
});

test('typing and browser shortcuts are ignored', async ({ openVideo }) => {
  const page = await openVideo('video.html');
  const search = page.getByLabel('Search');
  await search.pressSequentially('sdrzxvln');
  await expect(search).toHaveValue('sdrzxvln');
  await search.blur();
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Alt+d');
  await expectRate(videoIn(page), 1);
});

test('a remapped key works in a tab that is already open', async ({
  openVideo,
  openOptions,
  openPopup,
}) => {
  const page = await openVideo('video.html');
  const video = videoIn(page);
  const options = await openOptions();
  const row = options.getByRole('row', { name: 'Increase speed' });

  await row.getByRole('button', { name: 'Change' }).click();
  await options.keyboard.press('s');
  await expect(
    options.getByText('S is already used by Decrease speed.'),
  ).toBeVisible();
  await options.keyboard.press('g');
  await expect(row.locator('.key-cap')).toHaveText('G');

  await page.keyboard.press('g');
  await expectRate(video, 1.25);
  await page.keyboard.press('d'); // no longer bound
  await expectRate(video, 1.25);

  const popup = await openPopup();
  await expect(
    popup.locator('#shortcut-list li', { hasText: 'Increase speed' }),
  ).toContainText('G');

  await options.getByRole('button', { name: 'Reset to defaults' }).click();
  await expect(row.locator('.key-cap')).toHaveText('D');
  await page.keyboard.press('d');
  await expectRate(video, 1.5);
});
