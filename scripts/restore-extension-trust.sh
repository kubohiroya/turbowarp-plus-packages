#!/usr/bin/env bash
# Carry forward a successful main deployment, never a failed build or a CDN fallback cache.
set -euo pipefail
previous=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/pages.yml/runs?branch=main&status=success&per_page=1" \
  --jq '.workflow_runs[0] | [.id, .head_sha, .run_attempt] | @tsv')
read -r run sha attempt <<< "$previous"
[[ "$run" =~ ^[0-9]+$ && "$sha" =~ ^[0-9a-f]{40}$ && "$attempt" =~ ^[0-9]+$ ]] || exit 1

file=extension-trust-v1.json
if gh run download "$run" --repo "$GITHUB_REPOSITORY" --name "extension-trust-$attempt" --dir data/prior-trust; then
  cp "data/prior-trust/$file" "data/previous-$file"
else
  # Artifacts expire. Pages still serves the cumulative history, checked against the run ID.
  # Only a deployment whose source predates the migration can bootstrap from extensions-v1.
  tree=$(gh api "repos/$GITHUB_REPOSITORY/git/trees/$sha?recursive=1")
  jq -e '.truncated == false and (.tree | type == "array")' <<< "$tree" >/dev/null
  if ! jq -e 'any(.tree[]; .path == "scripts/lib/extension-trust.ts")' <<< "$tree" >/dev/null; then
    file=extensions-v1.json
  fi
  curl --fail --silent --show-error --retry 3 --max-time 60 \
    "https://kubohiroya.github.io/turbowarp-plus-packages/$file?run=$run" -o "data/previous-$file"
fi
echo "TW_PLUS_PREVIOUS_RUN=$run" >> "$GITHUB_ENV"
echo "TW_PLUS_PREVIOUS_FILE=$file" >> "$GITHUB_ENV"
