#!/usr/bin/env bash
# Publish an update: test, stamp a new app version, commit and push to GitHub.
# GitHub Pages then serves it, and phones pick it up the next time Duit is opened online.
# Usage: tools/publish.sh "feat: what changed"
set -euo pipefail
cd "$(dirname "$0")/.."

message="${1:?Give a commit message, e.g. tools/publish.sh \"feat: add receipts\"}"

node --test tests/ >/dev/null || { echo "Tests failed: nothing published." >&2; exit 1; }

# A new VERSION makes phones drop the old offline copy.
stamp="duit-$(date +%Y%m%d-%H%M)"
sed -i "s/^const VERSION = '[^']*';/const VERSION = '${stamp}';/" sw.js
grep -q "const VERSION = '${stamp}';" sw.js || { echo "Could not set VERSION in sw.js" >&2; exit 1; }

# Only the app and its source: never stray files such as a saved backup.
git add css js icons tests tools index.html sw.js manifest.webmanifest README.md package.json .gitignore
git commit -q -m "$message"
git push -q origin main
echo "Published ${stamp}: $(git log -1 --format=%h)"
