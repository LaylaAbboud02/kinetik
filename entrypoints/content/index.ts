import { defineContentScript } from 'wxt/utils/define-content-script';
import { browser } from 'wxt/browser';
import {
  DEFAULT_SILENCE_THRESHOLD,
  DEFAULT_SPEED,
  KEYBOARD_SPEED_STEP,
  MAX_SPEED,
  MIN_SPEED,
  type GetSpeedResponse,
  type LoopState,
  type Message,
  type NotesState,
  type SiteContext,
  type SkipSilenceState,
} from '@/utils/types';
import { flashMessage, flashSpeed, toggleOverlay } from './overlay';
import * as skipSilence from './skip-silence';
import * as abLoop from './ab-loop';
import { promptForNote } from './note-input';
import { getVideoKey } from '@/utils/video-key';
import { mediaSource, notesForVideo } from '@/utils/note-media';
import { getNotes, addNote, deleteNote } from '@/utils/notes';
import { getHostKey } from '@/utils/host-key';
import { getProfile, saveProfile, deleteProfile } from '@/utils/storage';
import {
  DEFAULT_BINDINGS,
  resolveAction,
  getBindings,
  watchBindings,
  type ActionId,
  type Bindings,
} from '@/utils/shortcuts';
import {
  advanceLoop,
  formatTime,
  EMPTY_LOOP,
  type ABLoop,
} from '@/utils/loop';

// The content script runs in the context of the web page. It's the only part
// of the extension that can touch the page's <video> element. The popup talks
// to it via messages (see utils/messaging.ts).
//
// `defineContentScript` is WXT's wrapper: the `matches` array becomes the
// manifest's content_scripts match patterns (which URLs we run on), and
// `main` runs once the script is injected. `*://*/*` = all http/https pages,
// since "any site with HTML5 video" could be anywhere.
export default defineContentScript({
  matches: ['*://*/*'],
  // Run inside iframes too. Some sites (e.g. Microsoft Learn) play video in an
  // embedded player iframe, whose document the top-frame script can't see.
  // Consequence: one instance of this script runs per frame, so frames without
  // a video must stay out of the way — see the `!video` guards on keyboard
  // handling and on message replies below.
  allFrames: true,
  main() {
    // --- In-memory state -------------------------------------------------
    // userSpeed lives only for this page load. Every new page/video starts at
    // 1x unless the site has a saved profile.
    //
    // Two distinct notions of speed, deliberately kept apart:
    //   - userSpeed: what the USER chose (slider/keyboard). Source of truth.
    //   - the video's actual playbackRate: may be temporarily boosted by
    //     Skip Silence, without disturbing userSpeed.
    let userSpeed = DEFAULT_SPEED;
    let video: HTMLVideoElement | null = null;

    // The rate we intend the video to be playing at right now — userSpeed
    // normally, or the boosted rate while Skip Silence is skipping. Tracked
    // separately so the rate guard below knows what to re-assert when a site's
    // own player overwrites playbackRate.
    let effectiveRate = DEFAULT_SPEED;

    /** Clamp to the allowed range and round to avoid float drift. */
    function clampSpeed(speed: number): number {
      const bounded = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
      return Number(bounded.toFixed(2));
    }

    /** User-initiated change: stores the speed, applies it, flashes the badge. */
    function setUserSpeed(speed: number): void {
      userSpeed = clampSpeed(speed);
      setEffectiveRate(userSpeed);
      flashSpeed(userSpeed);
    }

    /**
     * Automatic rate change (Skip Silence). Sets playbackRate ONLY — it does
     * not change userSpeed and does not flash the badge, which would otherwise
     * strobe constantly as we dip in and out of silence.
     */
    function setEffectiveRate(rate: number): void {
      effectiveRate = rate;
      if (video) video.playbackRate = rate;
    }

    /**
     * Sites like Udemy reset playbackRate to their own preferred speed when
     * playback starts, wiping out whatever we applied. So we watch for rate
     * changes we didn't make and re-assert ours.
     *
     * Ignores a rate of 0: players use it while stalling or buffering, and
     * forcing a real speed there would fight the player's own state handling.
     */
    function guardRate(): void {
      if (!video) return;
      const actual = video.playbackRate;
      if (actual === 0) return;
      if (Math.abs(actual - effectiveRate) < 0.01) return;
      video.playbackRate = effectiveRate;
    }

    /** Return the video to the user's chosen speed. */
    function restoreUserSpeed(): void {
      setEffectiveRate(userSpeed);
    }

    // --- Skip Silence state (ephemeral) ------------------------
    // Only persisted when the user saves a profile for the site, and restored
    // from it below.
    let skipSilenceEnabled = false;
    let silenceThreshold = DEFAULT_SILENCE_THRESHOLD;

    // How skip-silence reaches back into speed control. Passing these as hooks
    // keeps the audio module ignorant of user-speed bookkeeping.
    const skipSilenceHooks: skipSilence.SkipSilenceHooks = {
      setRate: setEffectiveRate,
      restore: restoreUserSpeed,
    };

    // Set while the site's profile asks for skip silence but it isn't safe to
    // start yet.
    let skipSilencePending = false;

    async function enableSkipSilence(el: HTMLVideoElement): Promise<void> {
      // Stays pending until it has started, so that switching videos while we
      // wait carries the request over.
      skipSilencePending = true;
      skipSilence.connect(el);
      await skipSilence.resume();
      // The user may have switched videos or turned it off while we waited.
      if (video !== el || !skipSilencePending) return;
      skipSilencePending = false;
      skipSilence.start(silenceThreshold, skipSilenceHooks);
      skipSilenceEnabled = true;
    }

    /**
     * Turn on skip silence for a saved profile, once that can't break playback:
     *   - Before the user has interacted with the page, an AudioContext stays
     *     suspended, and routing the video into it would silence the video.
     *   - Cross-origin media is never connected automatically, because it would
     *     be muted until reload. That needs the popup's confirmation, after
     *     which the video is already connected.
     * Called again on each event that could change either answer.
     */
    function startPendingSkipSilence(): void {
      if (!skipSilencePending || !video) return;
      if (!navigator.userActivation.hasBeenActive) return;
      if (
        !skipSilence.isConnected(video) &&
        skipSilence.checkSupport(video) !== 'safe'
      ) {
        return;
      }
      void enableSkipSilence(video).catch((error) => {
        console.error('[Kinetik] failed to start skip silence', error);
      });
    }

    // A click or key press is what gives the page user activation.
    document.addEventListener('pointerup', startPendingSkipSilence, true);
    document.addEventListener('keyup', startPendingSkipSilence, true);

    // --- A-B Loop state (ephemeral) --------------------
    let loop: ABLoop = EMPTY_LOOP;
    let detachLoop: (() => void) | null = null;

    /** Apply new loop state: render the badge and keep enforcement attached. */
    function setLoop(next: ABLoop): void {
      loop = next;
      abLoop.renderBadge(loop);
    }

    /** One press of L: cycle set-A -> set-B/loop -> clear, with feedback. */
    function cycleLoop(): void {
      if (!video) return;
      const { loop: next, outcome } = advanceLoop(loop, video.currentTime);
      setLoop(next);
      switch (outcome) {
        case 'set-a':
          flashMessage(`Loop start ${formatTime(next.pointA ?? 0)}`);
          break;
        case 'looping':
          flashMessage(
            `Looping ${formatTime(next.pointA ?? 0)} – ${formatTime(next.pointB ?? 0)}`,
          );
          break;
        case 'cleared':
          flashMessage('Loop cleared');
          break;
        case 'too-short':
          flashMessage('Loop too short');
          break;
      }
    }

    /** Every video on the page, for telling their notes apart. */
    function pageSources(): { videos: HTMLVideoElement[]; sources: string[] } {
      const videos = findVideosDeep();
      const sources = videos.map((v) => mediaSource(v.currentSrc || v.src));
      return { videos, sources };
    }

    /**
     * One press of N: pause, collect a note, save it, resume.
     * Playback resumes only if it was actually playing beforehand.
     */
    async function captureNote(): Promise<void> {
      if (!video) return;
      const timestamp = video.currentTime;
      const el = video;
      // Read now: the page can change while the user types.
      const { videos, sources } = pageSources();
      const index = videos.indexOf(el);
      const media = { src: sources[index] ?? '', index };
      const wasPlaying = !el.paused;
      if (wasPlaying) el.pause();

      const text = await promptForNote();
      if (text) {
        // Surface storage failures instead of dropping them: this function is
        // invoked with `void`, so an unhandled rejection would vanish and the
        // note would silently fail to save.
        try {
          await addNote(getVideoKey(), timestamp, text, media);
          flashMessage(`Note saved ${formatTime(timestamp)}`);
        } catch (error) {
          console.error('[Kinetik] failed to save note', error);
          flashMessage("Couldn't save note");
        }
      }

      // Clicking another video cancels the note. Don't restart this one then,
      // which would also take the controls back from the one just clicked.
      if (wasPlaying && video === el) void el.play();
    }

    // --- Video detection (SPA- and shadow-DOM-safe) ---------------------
    // Two complications to handle:
    //   1. SPA sites (YouTube/Udemy) inject the <video> after this script
    //      runs, and swap it out on in-page navigation without a reload.
    //   2. Some players (e.g. Mux Player on Laracasts) put the <video> inside
    //      a Web Component's SHADOW DOM. A normal document.querySelector and a
    //      normal MutationObserver cannot see into shadow roots, so we have to
    //      search through them explicitly.
    // Tracks which media we last reset for, so we can tell a genuinely new
    // video apart from ordinary events on the current one.
    let lastSrc = '';
    let detachSourceWatch: (() => void) | null = null;
    let detachRateGuard: (() => void) | null = null;

    // Guards against a stale profile lookup landing after newer media loaded.
    // Incremented on every reset; the async apply checks it before touching
    // playback.
    let mediaToken = 0;

    /**
     * Start fresh for new content: clear the loop, then apply this site's
     * saved profile (or 1x if there is none).
     *
     * Runs for EVERY new media source, not just page load, because SPA sites
     * reuse the <video> element when navigating between videos.
     */
    function resetForNewMedia(): void {
      const token = ++mediaToken;
      setLoop(EMPTY_LOOP); // old timestamps refer to a different video

      // Reset immediately so there is never a window at the previous video's
      // speed, then upgrade to the profile speed once storage answers.
      // Route through setEffectiveRate so effectiveRate resets too — otherwise
      // guardRate sees a stale effectiveRate and snaps the new video back to
      // the previous video's speed.
      userSpeed = DEFAULT_SPEED;
      setEffectiveRate(DEFAULT_SPEED);
      skipSilencePending = false;

      void getProfile(getHostKey())
        .then((profile) => {
          // Media changed again while we were reading storage — discard.
          if (token !== mediaToken || !profile) return;
          userSpeed = profile.speed;
          // setEffectiveRate, not setUserSpeed: auto-apply must not flash the
          // badge. The badge is feedback for user-initiated changes only.
          setEffectiveRate(userSpeed);

          silenceThreshold = profile.silenceThreshold;
          skipSilence.setThreshold(silenceThreshold);
          // Only ever turns it on: a profile saved without skip silence
          // doesn't switch off what the user enabled on this page.
          skipSilencePending = profile.skipSilence && !skipSilenceEnabled;
          startPendingSkipSilence();
        })
        .catch((error) => {
          console.error('[Kinetik] failed to load site profile', error);
        });
    }

    /**
     * SPA sites (YouTube, Udemy) often REUSE the same <video> element and just
     * swap its source when you navigate to another video. In that case
     * bindVideo never runs again, so watching for element changes alone misses
     * the new video entirely. We watch the element's source instead.
     */
    function watchSource(
      el: HTMLVideoElement,
      adoptFirst: boolean,
    ): () => void {
      const onSourceEvent = () => {
        const src = el.currentSrc || el.src;
        if (!src || src === lastSrc) return; // same media, ignore
        lastSrc = src;
        // A video the user switched to before it had a source: its first one
        // isn't a change of media, so the speed carries over.
        if (adoptFirst) adoptFirst = false;
        else resetForNewMedia();
      };
      // These all fire when an element starts playing different content.
      el.addEventListener('loadstart', onSourceEvent);
      el.addEventListener('emptied', onSourceEvent);
      el.addEventListener('loadedmetadata', onSourceEvent);
      // By now the source is known, so a waiting skip silence can be checked.
      el.addEventListener('loadedmetadata', startPendingSkipSilence);
      el.addEventListener('playing', startPendingSkipSilence);
      onSourceEvent(); // capture whatever is already loaded
      return () => {
        el.removeEventListener('loadstart', onSourceEvent);
        el.removeEventListener('emptied', onSourceEvent);
        el.removeEventListener('loadedmetadata', onSourceEvent);
        el.removeEventListener('loadedmetadata', startPendingSkipSilence);
        el.removeEventListener('playing', startPendingSkipSilence);
      };
    }

    /**
     * Point every control at `el`. With `keepSpeed`, the user moved between
     * videos that are both on the page, so their speed and skip silence go with
     * them. Without it, `el` is new content and starts fresh.
     */
    function bindVideo(el: HTMLVideoElement, keepSpeed = false): void {
      if (video === el) return; // already bound to this exact element
      const wantsSkipSilence = skipSilenceEnabled || skipSilencePending;
      // Before leaving, so a video we sped up through silence is put back.
      skipSilence.stop(skipSilenceHooks);
      skipSilence.release();
      skipSilenceEnabled = false;
      // Detach everything tied to the element we're leaving.
      detachLoop?.();
      detachSourceWatch?.();
      detachRateGuard?.();

      video = el;
      if (keepSpeed) {
        setLoop(EMPTY_LOOP); // old timestamps refer to the other video
        setEffectiveRate(userSpeed);
        lastSrc = el.currentSrc || el.src;
        skipSilencePending = wantsSkipSilence;
      } else {
        lastSrc = '';
        resetForNewMedia();
      }

      detachLoop = abLoop.attach(video, () => loop);
      detachSourceWatch = watchSource(video, keepSpeed && !lastSrc);

      video.addEventListener('ratechange', guardRate);
      detachRateGuard = () => el.removeEventListener('ratechange', guardRate);

      if (keepSpeed) startPendingSkipSilence();
    }

    // Every <video> in the document AND in any open shadow roots.
    // `querySelectorAll('*')` only returns a root's own elements, so at each
    // element that hosts a shadow root we recurse into it.
    function findVideosDeep(
      root: Document | ShadowRoot = document,
      found: HTMLVideoElement[] = [],
    ): HTMLVideoElement[] {
      for (const el of root.querySelectorAll<HTMLElement>('*')) {
        if (el instanceof HTMLVideoElement) found.push(el);
        if (el.shadowRoot) findVideosDeep(el.shadowRoot, found);
      }
      return found;
    }

    // --- Pages with several videos ---------------------------------------
    // The controls follow the video the user last played or clicked.

    /** Muted videos that start by themselves (previews, backgrounds) don't count. */
    function isAudible(el: HTMLVideoElement): boolean {
      return !el.muted && el.volume > 0;
    }

    /**
     * Move to a video the user chose. The speed only carries over while the one
     * we're leaving is still on the page: otherwise this is its replacement.
     */
    function switchTo(el: HTMLVideoElement): void {
      bindVideo(el, video?.isConnected === true);
    }

    function onPlay(e: Event): void {
      const el = e.composedPath()[0];
      if (el instanceof HTMLVideoElement && isAudible(el)) switchTo(el);
    }

    /**
     * Media events don't leave a shadow root, so the document listener below
     * can't hear them there: listen on each video too. Adding the same listener
     * twice does nothing.
     */
    function watchVideos(videos = findVideosDeep()): void {
      for (const el of videos) el.addEventListener('play', onPlay);
    }

    document.addEventListener('play', onPlay, true);
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!video) return;
        // Runs before the click starts playback, so a video added to a shadow
        // root since the last look is heard when it does.
        watchVideos();
        const el = e.composedPath()[0];
        if (el instanceof HTMLVideoElement) switchTo(el);
      },
      true,
    );

    function tryFindVideo(): void {
      // Fast path first: a plain top-level query covers the common case
      // cheaply. Only pay for the deep shadow-DOM walk if that misses.
      let videos = [...document.querySelectorAll('video')];
      if (videos.length === 0) videos = findVideosDeep();
      // One that's already being watched, otherwise the first on the page.
      const el = videos.find((v) => !v.paused && isAudible(v)) ?? videos[0];
      if (el) {
        bindVideo(el);
        watchVideos();
        stopPolling(); // found it — no need to keep scanning
      }
    }

    // Polling fallback: the MutationObserver below cannot see videos that
    // appear *inside* shadow DOM, so we also scan on a 1s timer — but only
    // while we have no connected video, to avoid wasting CPU once we're bound.
    let pollTimer: number | undefined;
    function startPolling(): void {
      if (pollTimer === undefined) {
        pollTimer = window.setInterval(tryFindVideo, 1000);
      }
    }
    function stopPolling(): void {
      if (pollTimer !== undefined) {
        clearInterval(pollTimer);
        pollTimer = undefined;
      }
    }

    tryFindVideo(); // in case the video is already present at injection time
    if (!video) startPolling();

    // MutationObserver is the fast path for ordinary (light-DOM) SPA sites: it
    // fires on DOM changes so we can rebind promptly when the video appears or
    // is replaced. When our video is gone, we re-scan and re-arm the poll (for
    // the shadow-DOM case the observer can't see).
    const observer = new MutationObserver(() => {
      if (!video || !video.isConnected) {
        video = null;
        tryFindVideo();
        if (!video) startPolling();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // --- Keyboard shortcuts ---------------------------------------------
    // Defaults mirror Video Speed Controller so switchers keep their muscle
    // memory; they're customizable via the options page (see utils/shortcuts).
    // Start from the defaults so shortcuts work immediately, then swap in the
    // user's bindings once storage answers.
    let bindings: Bindings = DEFAULT_BINDINGS;

    void getBindings()
      .then((loaded) => {
        bindings = loaded;
      })
      .catch((error) => {
        console.error('[Kinetik] failed to load shortcuts', error);
      });

    // Apply remaps live, so changing a key in the options tab takes effect in
    // already-open video tabs without a reload.
    watchBindings((next) => {
      bindings = next;
    });

    /** What each action does. Keys come from `bindings`, not hardcoded. */
    const actionHandlers: Record<ActionId, () => void> = {
      speedDown: () => setUserSpeed(userSpeed - KEYBOARD_SPEED_STEP),
      speedUp: () => setUserSpeed(userSpeed + KEYBOARD_SPEED_STEP),
      reset: () => setUserSpeed(DEFAULT_SPEED),
      rewind: () => {
        if (video) video.currentTime -= 10;
      },
      advance: () => {
        if (video) video.currentTime += 10;
      },
      toggleOverlay: () => {
        toggleOverlay();
      },
      loop: () => cycleLoop(),
      note: () => void captureNote(),
    };

    function shouldIgnoreKey(e: KeyboardEvent): boolean {
      // Don't hijack keys the OS/browser owns (Cmd+R reload, Ctrl+S save, …).
      if (e.ctrlKey || e.metaKey || e.altKey) return true;
      // Don't fire while the user is typing in a field.
      const t = e.target as HTMLElement | null;
      if (!t) return false;
      const tag = t.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        t.isContentEditable
      );
    }

    function onKeyDown(e: KeyboardEvent): void {
      // A keyboard press can start playback too (see the pointerdown listener).
      if (video && !e.repeat && !shouldIgnoreKey(e)) watchVideos();

      // No video in this frame: leave every key to the page. With allFrames,
      // this script also runs in ad/chat/embed iframes, which must not swallow
      // shortcuts or flash a speed badge for a video they don't have.
      if (!video) return;
      if (shouldIgnoreKey(e)) return;
      // e.code is the physical key ("KeyS"), independent of shift/caps lock.
      const action = resolveAction(bindings, e.code);
      // Unbound key: leave it entirely alone so the page can use it. This is
      // what makes remapping a real fix for shortcut conflicts.
      if (!action) return;

      actionHandlers[action]();

      // We acted on the key, so stop the page reacting to it too.
      e.preventDefault();
      e.stopPropagation();
    }

    // `capture: true` runs our handler before the page's own listeners, so our
    // stopPropagation can actually prevent the site from seeing the key.
    document.addEventListener('keydown', onKeyDown, { capture: true });

    // --- Messaging (from the popup) -------------------------------------
    // The popup sends SET_SPEED when the slider moves, and GET_SPEED when it
    // opens (to display the current speed). Returning a value from an async
    // listener sends it back as the response.
    // A popup message goes to EVERY frame in the tab, and the first frame to
    // answer wins. So only a frame that owns a video may answer: returning
    // plain `undefined` (not a promise) declines, letting the video's frame
    // respond. Without this, an ad iframe could answer GET_SPEED with "1x, no
    // video" and the popup would show the wrong state.
    browser.runtime.onMessage.addListener((message: Message) => {
      if (!video) return undefined;
      return handleMessage(message);
    });

    async function handleMessage(message: Message) {
      switch (message.type) {
        case 'SET_SPEED':
          setUserSpeed(message.speed);
          return;
        case 'GET_SPEED':
          return { speed: userSpeed } satisfies GetSpeedResponse;
        case 'TOGGLE_SKIP_SILENCE': {
          if (!video) return;
          if (!message.enabled) {
            skipSilencePending = false;
            skipSilence.stop(skipSilenceHooks);
            skipSilenceEnabled = false;
            return;
          }
          // Cross-origin media would be muted irreversibly, so only proceed
          // when it's safe or the user explicitly forced it.
          const safety = skipSilence.checkSupport(video);
          if (safety === 'cross-origin' && !message.force) return;
          await enableSkipSilence(video);
          return;
        }
        case 'SET_SILENCE_THRESHOLD':
          silenceThreshold = message.threshold;
          skipSilence.setThreshold(message.threshold);
          return;
        case 'GET_SKIP_SILENCE_STATE':
          return {
            enabled: skipSilenceEnabled,
            threshold: silenceThreshold,
            supported: video
              ? skipSilence.isConnected(video) ||
                skipSilence.checkSupport(video) !== 'cross-origin'
              : false,
            contextSuspended: skipSilence.isSuspended(),
            amplitude: skipSilence.readAmplitude(),
          } satisfies SkipSilenceState;
        case 'GET_LOOP_STATE':
          return {
            pointA: loop.pointA,
            pointB: loop.pointB,
            enabled: loop.enabled,
          } satisfies LoopState;
        case 'CLEAR_LOOP':
          setLoop(EMPTY_LOOP);
          return;
        case 'GET_NOTES': {
          const videoKey = getVideoKey();
          const notes = await getNotes(videoKey);
          const { videos, sources } = pageSources();
          const current = video ? videos.indexOf(video) : -1;
          return {
            videoKey,
            notes: notesForVideo(notes, sources, current),
          } satisfies NotesState;
        }
        case 'DELETE_NOTE':
          await deleteNote(getVideoKey(), message.id);
          return;
        case 'SEEK_TO':
          if (video) video.currentTime = message.timestamp;
          return;
        case 'GET_SITE_CONTEXT': {
          const hostKey = getHostKey();
          return {
            hostKey,
            profile: await getProfile(hostKey),
          } satisfies SiteContext;
        }
        case 'SAVE_SITE_PROFILE':
          // The content script owns the authoritative current settings, which
          // is why it saves rather than the popup writing storage directly.
          await saveProfile(getHostKey(), {
            speed: userSpeed,
            // Still waiting to start counts as on, so saving again keeps it.
            skipSilence: skipSilenceEnabled || skipSilencePending,
            silenceThreshold: silenceThreshold,
          });
          return;
        case 'REMOVE_SITE_PROFILE':
          await deleteProfile(getHostKey());
          return;
      }
    }
  },
});
