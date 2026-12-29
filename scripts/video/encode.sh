#!/usr/bin/env bash
# encode.sh <frames dir> <fps> <end card png> <out.mp4> [seconds the address shows = 4] [seconds the last picture is held = 0]
# Frames to an MP4 that plays everywhere (H.264, yuv420p, even sizes), with the address faded in at the end.
# The end card must be the size of a frame (endcard.mjs with the frames' device scale factor).
set -euo pipefail
F=${FFMPEG:-ffmpeg}
dir=$1; fps=$2; card=$3; out=$4; tail=${5:-4}; hold=${6:-0}
n=$(ls "$dir" | grep -c '^f[0-9]*\.jpg$')
dur=$(awk -v n="$n" -v f="$fps" -v h="$hold" 'BEGIN { printf "%.3f", n / f + h }')
start=$(awk -v d="$dur" -v t="$tail" 'BEGIN { printf "%.3f", d - t }')
"$F" -loglevel error -y -framerate "$fps" -i "$dir/f%05d.jpg" -loop 1 -framerate "$fps" -i "$card" \
  -filter_complex "[0:v]tpad=stop_mode=clone:stop_duration=${hold}[g];[1:v]format=rgba,fade=t=in:st=${start}:d=0.8:alpha=1[c];[g][c]overlay=0:0:shortest=1:enable='gte(t,${start})',crop=trunc(iw/2)*2:trunc(ih/2)*2:0:0,format=yuv420p[v]" \
  -map "[v]" -t "$dur" -c:v libx264 -preset slow -crf 18 -movflags +faststart -r "$fps" "$out"
echo "$out: $n frames + ${hold} s held = $dur s"
