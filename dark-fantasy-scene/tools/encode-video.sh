#!/usr/bin/env bash
# Encode a captured frame sequence to video.
#
# Prefers a full system ffmpeg (H.264/mp4). Falls back to the stripped ffmpeg
# that ships with Playwright, which has NO PNG decoder and NO mp4 muxer — only
# mjpeg in and VP8/WebM out. In that case PNG frames are first converted to
# JPEG with tools/png-to-jpeg.mjs and piped through image2pipe.
set -euo pipefail
FRAMES="${1:?usage: encode-video.sh <frames-dir> <out-file> [fps]}"
OUT="${2:?usage: encode-video.sh <frames-dir> <out-file> [fps]}"
FPS="${3:-24}"
HERE="$(cd "$(dirname "$0")" && pwd)"

SYS_FFMPEG="$(command -v ffmpeg || true)"
if [ -n "$SYS_FFMPEG" ]; then
  echo "using system ffmpeg -> H.264/mp4"
  "$SYS_FFMPEG" -y -framerate "$FPS" -i "$FRAMES/f%04d.png" \
    -c:v libx264 -profile:v high -crf 18 -pix_fmt yuv420p \
    -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" -movflags +faststart "$OUT"
  echo "wrote $OUT"; exit 0
fi

BUNDLED=""
for c in /opt/pw-browsers/ffmpeg-*/ffmpeg-linux; do [ -x "$c" ] && BUNDLED="$c" && break; done
[ -z "$BUNDLED" ] && { echo "no ffmpeg available" >&2; exit 1; }

echo "no system ffmpeg; using Playwright's stripped build -> VP8/WebM"
case "$OUT" in *.mp4) OUT="${OUT%.mp4}.webm"; echo "  (mp4 unsupported by this build; writing $OUT)";; esac

JPGDIR="$(dirname "$FRAMES")/frames-jpg"
if [ ! -d "$JPGDIR" ] || [ -z "$(ls -A "$JPGDIR" 2>/dev/null)" ]; then
  NODE_BIN="$(command -v node || echo /opt/node22/bin/node)"
  NODE_PATH=/opt/node22/lib/node_modules "$NODE_BIN" "$HERE/png-to-jpeg.mjs" "$FRAMES" "$JPGDIR" 0.93
fi

cat "$JPGDIR"/*.jpg | "$BUNDLED" -y -f image2pipe -c:v mjpeg -framerate "$FPS" -i pipe:0 \
  -c:v libvpx -b:v 3M -crf 10 -qmin 4 -qmax 42 -pix_fmt yuv420p \
  -auto-alt-ref 0 "$OUT"
echo "wrote $OUT"
