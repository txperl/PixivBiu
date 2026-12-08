#!/usr/bin/env bash
# Print the changelog base for a release tag: the newest lower ancestor tag the
# release's channel accepts (stable after stable; beta after beta or stable;
# alpha after any). An empty result means an initial release.
set -euo pipefail
cur="${1:?usage: previous-tag.sh <release-tag>}"

# rank: 2 stable, 1 beta, 0 alpha, -1 not a release tag (desktop-v*, legacy, rc).
rank() {
  local t="$1" number='(0|[1-9][0-9]*)'
  if [[ "$t" =~ ^v${number}\.${number}\.${number}$ ]]; then
    echo 2
  elif [[ "$t" =~ ^v${number}\.${number}\.${number}-(alpha|beta)\.${number}$ ]]; then
    case "${BASH_REMATCH[4]}" in
      alpha) echo 0 ;;
      beta) echo 1 ;;
    esac
  else
    echo -1
  fi
}

fl="$(rank "$cur")"
if [ "$fl" -lt 0 ]; then
  echo "unsupported release tag: $cur (expected vX.Y.Z or vX.Y.Z-(alpha|beta).N)" >&2
  exit 1
fi
commit="$(git rev-parse --verify "refs/tags/${cur}^{commit}")"
if [ "$commit" != "$(git rev-parse HEAD)" ]; then
  echo "release tag $cur does not point at HEAD" >&2
  exit 1
fi
# Capture first so git failures cannot disappear inside process substitution.
tags="$(git -c versionsort.suffix=-alpha \
             -c versionsort.suffix=-beta \
             tag --list 'v*' --merged "$commit" --sort=-version:refname)"
seen_current=0
while IFS= read -r t; do
  if [ "$t" = "$cur" ]; then
    seen_current=1
    continue
  fi
  # Same-commit tags may be NEWER than this release (especially on reruns).
  [ "$seen_current" -eq 1 ] || continue
  if [ "$(rank "$t")" -ge "$fl" ]; then
    printf '%s\n' "$t"
    exit 0
  fi
done <<< "$tags"
