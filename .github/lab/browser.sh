#!/usr/bin/env bash
# #231, pull request 1, the last points. "both": the viewer's browser tests on the new app, then on the web app of before, where some are meant to fail.
set -o pipefail
mkdir -p lab-out
specs() { (cd apps/e2e && npx playwright test "$@" --retries=0 --reporter=list); }
VIEWER="tests/document-viewer-room.spec.ts tests/document-viewer.spec.ts tests/document-pages.spec.ts"
case "$1" in
  both)
    specs $VIEWER --workers=2 --repeat-each=2; new=$?; echo "THE VIEWER ON THE NEW APP, TWICE: exit $new"
    git apply --whitespace=nowarn web-old.patch && docker compose build web > /dev/null 2>&1 && docker compose up -d --no-deps --no-build --wait web || exit 1
    specs $VIEWER --workers=2; echo "THE VIEWER ON THE APP OF BEFORE, WHERE SOME ARE MEANT TO FAIL: exit $?"
    exit $new ;;
  *) echo "no variant $1"; exit 1 ;;
esac
