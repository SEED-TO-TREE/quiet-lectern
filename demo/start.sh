#!/bin/zsh
# The demo shelf: the same app on its own port with its own books. Ctrl+C stops it.
set -e
cd "${0:A:h}/.."
node demo/setup.mjs "$@"
(sleep 2; open "http://127.0.0.1:5180/") &
LECTERN_DEMO=1 PORT=5180 LECTERN_DATA=/Users/Shared/quiet-lectern-demo/.shelf/library.json exec node server.js
