#!/bin/bash
# Runs inside the image. No arguments: every check. "check.sh <module> <property>": print one trace.
set -uo pipefail

model=/formal/live-qa.qnt
jobs=4
logs=$(mktemp -d)
pids=()
failed=0

# Each run gets its own folder and port, because Quint and TLC write files and open a server.
verify() {
  local id=$1 module=$2 dir="$logs/$1.dir"
  shift 2
  mkdir "$dir" && cd "$dir" || return 1
  JAVA_TOOL_OPTIONS="-Djava.io.tmpdir=$dir" quint verify "$model" --main="$module" --backend=tlc \
    --apalache-version="$APALACHE_VERSION" --tlc-config=/formal/tlc-config.json \
    --server-endpoint="localhost:$((8900 + id))" --verbosity=3 --invariants "$@" 2>&1
}

if [ $# -gt 0 ]; then
  verify 0 "$@"
  exit
fi

# run <must hold | must fail> <module> <property>...
run() {
  local want=$1 id=${#pids[@]} out result states
  shift
  [ "$id" -ge "$jobs" ] && wait "${pids[$((id - jobs))]}"
  {
    out=$(verify "$id" "$@")
    # A crash prints neither line, so it can never count as a pass.
    case $out in
      *"[violation]"*) result="must fail" ;;
      *"[ok] No violation found"*) result="must hold" ;;
      *) result="error" ;;
    esac
    states=$(grep -oE '[0-9]+ distinct states' <<<"$out" | tail -1)
    if [ "$result" = "$want" ]; then
      echo "PASS  $want  $1: ${*:2} ($states)"
    else
      echo "FAIL  $want  $1: ${*:2}"
      tail -40 <<<"$out"
      exit 1
    fi
  } >"$logs/$id.log" &
  pids+=($!)
}

quint typecheck "$model" || exit 1

rules="countEqualsVoters onePhoneAddsAtMostOne answeredCountIsFrozen settledScreenShowsServer settledButtonAgrees savedVoteWasAccepted"

# The rules hold in every reachable state.
run "must hold" twoPhones $rules
run "must hold" onePhone $rules

# Broken versions: TLC must find a counterexample.
run "must fail" countEveryRequest countEqualsVoters
run "must fail" countEveryRequest onePhoneAddsAtMostOne
run "must fail" noRequestQueue settledButtonAgrees
run "must fail" noSnapshotOnReconnect settledScreenShowsServer
run "must fail" undoSingleTap settledButtonAgrees
run "must fail" undoSingleTap savedVoteWasAccepted

# Known gaps of the app as it is.
for gap in gapUnknownOutcome gapLateCopy gapReload; do
  run "must fail" onePhone "$gap"
done

# Witnesses: "this never happens" must be wrong, or the rules above say nothing about it.
run "must fail" twoPhones neverBothVotesOnEveryScreen
for witness in neverRetryOfStoredVote neverAnsweredWhileVoteTravels neverStaleScreenWhileOffline \
  neverSecondTapQueued neverCleanRollBack; do
  run "must fail" onePhone "$witness"
done

for id in "${!pids[@]}"; do
  wait "${pids[$id]}" || failed=1
  cat "$logs/$id.log"
done
[ "$failed" = 0 ] && echo "All ${#pids[@]} checks passed in ${SECONDS}s." || echo "Some checks failed."
exit "$failed"
