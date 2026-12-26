import { describe, it, expect } from 'vitest';
import { mediaSource, notesForVideo } from './note-media';
import type { NoteMedia } from './types';

const note = (media?: NoteMedia) => ({
  id: 'n',
  videoKey: 'k',
  timestamp: 1,
  text: 't',
  createdAt: 1,
  media,
});

/** Which videos on the page show this note. */
const shownOn = (media: NoteMedia | undefined, sources: string[]) =>
  sources.flatMap((_, i) =>
    notesForVideo([note(media)], sources, i).length ? [i] : [],
  );

describe('mediaSource', () => {
  it('keeps the path and query, not the host', () => {
    expect(mediaSource('https://cdn3.example.com/v.mp4?id=7')).toBe(
      '/v.mp4?id=7',
    );
  });

  it('is empty for addresses that change on every load', () => {
    expect(mediaSource('blob:https://example.com/1b2c')).toBe('');
    expect(mediaSource('')).toBe('');
  });
});

describe('notesForVideo', () => {
  it('shows every note when the page has one video', () => {
    expect(shownOn({ src: '/b.mp4', index: 1 }, ['/a.mp4'])).toEqual([0]);
  });

  it('follows the source when videos are reordered', () => {
    expect(shownOn({ src: '/a.mp4', index: 0 }, ['/b.mp4', '/a.mp4'])).toEqual([
      1,
    ]);
  });

  it('uses the position when the source does not tell videos apart', () => {
    expect(shownOn({ src: '', index: 1 }, ['', ''])).toEqual([1]);
    expect(shownOn({ src: '/a', index: 1 }, ['/a', '/a'])).toEqual([1]);
    expect(shownOn({ src: '/old', index: 1 }, ['/x', '/y'])).toEqual([1]);
  });

  it('shows a note everywhere if its video cannot be told', () => {
    expect(shownOn(undefined, ['/a', '/b'])).toEqual([0, 1]);
    expect(shownOn({ src: '/gone', index: 5 }, ['/a', '/b'])).toEqual([0, 1]);
  });
});
