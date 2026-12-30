#!/usr/bin/env bash
# One real job through the worker on this box: asks for a picture, waits, and
# checks that PNG bytes came back. Prints how long the first one took (the
# model loads during it) and how long a second, warm one took.
# Run on the box as root. First run 2026-12-28. Both pictures use the SAME
# prompt and seed on purpose: a repeat must still come back (see {{job}} in
# src/recipes.ts). So the "warm" time printed is ComfyUI answering the sampler
# from its cache (0.5 s on 2026-12-29), not a measurement of a warm picture.
set -euo pipefail
set -a; . /etc/aweborn-gpu-worker.env; set +a
URL="http://127.0.0.1:${PORT:-8190}"
auth=(-H "Authorization: Bearer $WORKER_TOKEN" -H "Content-Type: application/json")

for i in $(seq 1 120); do
  curl -fsS "${auth[@]}" "$URL/health" 2>/dev/null | jq -e .ok >/dev/null && break
  [[ "$i" == 120 ]] && { echo "!!! the worker or ComfyUI did not come up in 10 minutes"; exit 1; }
  sleep 5
done
curl -fsS "${auth[@]}" "$URL/health" | jq -c '{gpu, recipes}'

for n in first warm; do
  id="smoke-$n-$(date +%s)"
  start=$(date +%s%N)
  curl -fsS "${auth[@]}" -X POST "$URL/jobs" \
    -d "{\"id\":\"$id\",\"recipe\":\"z-image-turbo\",\"inputs\":{\"prompt\":\"a lighthouse on a rocky shore at dawn, painted\",\"seed\":1}}" >/dev/null
  while :; do
    st=$(curl -fsS "${auth[@]}" "$URL/jobs/$id")
    case "$(jq -r .status <<<"$st")" in
      done) break ;;
      failed) echo "!!! $n picture failed: $(jq -r .error <<<"$st")"; exit 1 ;;
    esac
    sleep 1
  done
  curl -fsS "${auth[@]}" "$URL/jobs/$id/file" -o "/tmp/$id.png"
  magic=$(head -c 8 "/tmp/$id.png" | od -An -tx1 | tr -d ' \n')
  [[ "$magic" == 89504e470d0a1a0a ]] || { echo "!!! $n picture is not a PNG"; exit 1; }
  echo "$n picture: $(( ($(date +%s%N) - start) / 100000000 )) tenths of a second wall, $(jq -r .seconds <<<"$st") s on the card, $(stat -c %s "/tmp/$id.png") bytes"
  curl -fsS "${auth[@]}" -X DELETE "$URL/jobs/$id" >/dev/null
  rm -f "/tmp/$id.png"
done
