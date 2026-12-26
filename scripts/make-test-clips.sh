#!/usr/bin/env bash
# Regenerate the clips used by the browser tests. The output is committed, so
# this only needs running to change them. Requires ffmpeg.
#
# WebM (VP8 + Opus) because Playwright's Chromium has no H.264/AAC decoder.
set -euo pipefail
cd "$(dirname "$0")/../e2e/site/media"

encode() { # name, duration, audio expression
  ffmpeg -y -loglevel error \
    -f lavfi -i "testsrc=size=320x180:rate=5:duration=$2" \
    -f lavfi -i "aevalsrc='$3':s=48000:d=$2" \
    -c:v libvpx -b:v 40k -g 5 -c:a libopus -b:a 24k \
    -map_metadata -1 -fflags +bitexact "$1.webm"
}

# A steady tone, long enough to seek around in.
encode tone 60 '0.3*sin(2*PI*440*t)'
# Tone with one silent gap, from 4s to 14s.
encode gap 24 '0.3*sin(2*PI*440*t)*not(between(t,4,14))'
