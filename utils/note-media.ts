// Tells apart the videos on one page, for notes. The page's video key (see
// video-key.ts) is the same for all of them.
import type { NoteMedia, VideoNote } from './types';

/** The part of a video's address that survives a reload, or '' if none does. */
export function mediaSource(url: string): string {
  try {
    const { protocol, pathname, search } = new URL(url);
    // blob: and data: addresses don't identify anything across page loads. The
    // host is left out because media servers often vary it.
    return protocol === 'http:' || protocol === 'https:'
      ? `${pathname}${search}`
      : '';
  } catch {
    return '';
  }
}

/**
 * Which of the page's videos a note was taken on, or -1 if it can't be told.
 * The source decides when exactly one video has it, so reordering is harmless.
 * Otherwise (streamed players, or a signed address that changed) the position
 * on the page decides.
 */
function owner(media: NoteMedia, sources: string[]): number {
  const first = sources.indexOf(media.src);
  if (media.src && first !== -1 && first === sources.lastIndexOf(media.src)) {
    return first;
  }
  return media.index >= 0 && media.index < sources.length ? media.index : -1;
}

/**
 * The page's notes that belong with the video at `current`. `sources` holds
 * mediaSource() of every video on the page, in page order. A note is never
 * hidden unless it clearly belongs to another video that is there now: notes
 * saved before videos were told apart show on all of them.
 */
export function notesForVideo(
  notes: VideoNote[],
  sources: string[],
  current: number,
): VideoNote[] {
  if (sources.length < 2) return notes;
  return notes.filter((note) => {
    const index = note.media ? owner(note.media, sources) : -1;
    return index === -1 || index === current;
  });
}
