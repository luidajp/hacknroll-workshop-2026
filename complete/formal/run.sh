#!/bin/sh
# Needs only Docker. With "<module> <property>" it prints one counterexample instead of every check.
set -eu
cd "$(dirname "$0")"
docker build --quiet --tag live-qa-formal . >/dev/null
docker run --rm --network none live-qa-formal bash check.sh "$@"
