#!/usr/bin/env bash
# Encode a captured frame sequence to mp4. Uses the ffmpeg bundled with
# Playwright's browser package when a system ffmpeg is not present.
set -euo pipefail
FRAMES="${1:?usage: encode-video.sh <frames-dir> <out.mp4> [fps]}"
OUT="${2:?usage: encode-video.sh <frames-dir> <out.mp4> [fps]}"
FPS="${3:-24}"

FFMPEG="$(command -v ffmpeg || true)"
if [ -z "$FFMPEG" ]; then
  for c in /opt/pw-browsers/ffmpeg-*/ffmpeg-linux; do
    [ -x "$c" ] && FFMPEG="$c" && break
  done
fi
[ -z "$FFMPEG" ] && { echo "ffmpeg not found" >&2; exit 1; }

"$FFMPEG" -y -framerate "$FPS" -i "$FRAMES/f%04d.png" \
  -c:v libx264 -profile:v high -crf 18 -pix_fmt yuv420p \
  -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" \
  -movflags +faststart "$OUT"
echo "wrote $OUT"
