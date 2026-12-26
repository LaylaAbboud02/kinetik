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

async function addNote(page: Page, seconds: number, text: string) {
  await seek(videoIn(page), seconds);
  await page.keyboard.press('n');
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Note saved')).toBeVisible();
}

test('N pauses, takes a note without triggering shortcuts, and resumes', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('video.html');
  const video = videoIn(page);
  await play(video);
  await page.keyboard.press('n');
  await expect(video).toHaveJSProperty('paused', true);

  const input = page.getByPlaceholder('What happened here?');
  await input.pressSequentially('sdrzxvln');
  await expect(input).toHaveValue('sdrzxvln');
  await expectRate(video, 1);
  await input.press('Enter');
  await expect(video).toHaveJSProperty('paused', false);

  const popup = await openPopup();
  await expect(popup.locator('.note__text')).toHaveText('sdrzxvln');
});

test('Escape cancels a note', async ({ openVideo, openPopup }) => {
  const page = await openVideo('video.html');
  await page.keyboard.press('n');
  await page.keyboard.type('never mind');
  await page.keyboard.press('Escape');
  await expect(page.getByPlaceholder('What happened here?')).toHaveCount(0);
  await expect(videoIn(page)).toHaveJSProperty('paused', true);
  const popup = await openPopup();
  await expect(popup.locator('.note')).toHaveCount(0);
});

test('notes are kept per video, in order, and jump to their time', async ({
  openVideo,
  openPopup,
}) => {
  const page = await openVideo('video.html');
  await addNote(page, 40, 'later');
  await addNote(page, 15, 'earlier');

  await openVideo('other-video.html');
  let popup = await openPopup();
  await expect(popup.getByText('Press N while watching')).toBeVisible();
  await popup.close();

  await openVideo('video.html');
  popup = await openPopup();
  await expect(popup.locator('.note__jump')).toHaveText([
    '0:15earlier',
    '0:40later',
  ]);
  await popup.getByRole('button', { name: 'later' }).click();
  await expect.poll(() => currentTime(videoIn(page))).toBe(40);

  await popup.getByTitle('Delete note').first().click();
  await expect(popup.locator('.note__text')).toHaveText(['later']);
});

test('note text is never treated as HTML', async ({ openVideo, openPopup }) => {
  const page = await openVideo('video.html');
  const text = '<img src=x onerror=alert(1)>';
  await addNote(page, 5, text);
  const popup = await openPopup();
  await expect(popup.locator('.note__text')).toHaveText(text);
  await expect(popup.locator('#notes-list img')).toHaveCount(0);
});
