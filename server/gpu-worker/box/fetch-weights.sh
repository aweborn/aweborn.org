#!/usr/bin/env bash
# Puts every weight file in ../models.json where ComfyUI looks for it, and
# refuses any file whose SHA-256 is not the one written there.
#
# Order for a missing file: Aweborn's own copy in the weights bucket
# (s3://$WEIGHTS_BUCKET/<sha256>/<file>), else the source in models.json. A file
# fetched from its source is then saved to the bucket, so a rebuilt box does not
# depend on anyone else's server.
#
#   VERIFY=all   hash every file, not only the ones fetched now (about a minute per 10 GB)
#   ONLY_DIR=x   only the files whose dir is x or under it (box/setup-model3d.sh)
#
# Not yet run on a real box (2026-12-23).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MODELS_DIR="${MODELS_DIR:-/opt/comfy/ComfyUI/models}"
BUCKET="${WEIGHTS_BUCKET:-}"
VERIFY="${VERIFY:-fetched}"

jq -c '.files[]' "$HERE/../models.json" | while read -r f; do
  file=$(jq -r .file <<<"$f"); dir=$(jq -r .dir <<<"$f"); sha=$(jq -r .sha256 <<<"$f")
  bytes=$(jq -r .bytes <<<"$f"); src=$(jq -r .source <<<"$f")
  [[ -z "${ONLY_DIR:-}" || "$dir" == "$ONLY_DIR" || "$dir" == "$ONLY_DIR"/* ]] || continue
  # A dir may be a path under the models folder (model3d/trellis/ckpts); a file name may not.
  case "$file" in */*|*..*) echo "!!! bad name in models.json: $dir/$file" >&2; exit 1 ;; esac
  case "$dir" in /*|*..*) echo "!!! bad name in models.json: $dir/$file" >&2; exit 1 ;; esac
  dest="$MODELS_DIR/$dir/$file"
  mkdir -p "$(dirname "$dest")"

  if [[ -f "$dest" && "$(stat -c %s "$dest")" == "$bytes" ]]; then
    if [[ "$VERIFY" == all ]]; then
      got=$(sha256sum "$dest" | cut -d' ' -f1)
      [[ "$got" == "$sha" ]] || { echo "!!! $file on disk has SHA-256 $got, expected $sha." >&2; exit 1; }
      echo "ok (hash) $file"
    else
      echo "ok (size) $file"
    fi
    continue
  fi

  tmp="$dest.part"
  if [[ -n "$BUCKET" ]] && aws s3 cp --only-show-errors "s3://$BUCKET/$sha/$file" "$tmp" 2>/dev/null; then
    from="our copy"
  else
    curl -fL --retry 5 --retry-delay 5 -C - -o "$tmp" "$src"
    from="$src"
  fi
  got=$(sha256sum "$tmp" | cut -d' ' -f1)
  if [[ "$got" != "$sha" ]]; then
    echo "!!! $file from $from has SHA-256 $got, expected $sha. Not installed." >&2
    rm -f "$tmp"
    exit 1
  fi
  mv "$tmp" "$dest"
  echo "fetched $file from $from"
  if [[ -n "$BUCKET" && "$from" != "our copy" ]]; then
    aws s3 cp --only-show-errors "$dest" "s3://$BUCKET/$sha/$file" || echo "(could not save our copy of $file; the next rebuild will fetch it from its source again)"
  fi
done
