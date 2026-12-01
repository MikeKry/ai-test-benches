#!/usr/bin/env bash
# batch.sh - the V4 main batch on the test set (prereg/rubric.md §1-§2): 3 rounds x 5 modes.
# Round r runs the modes rotated by 2(r-1) positions from: baseline mega skills subagents team.
# After each run: eligible = validity=valid and leak=0 in metrics.env. An ineligible run is repeated once
# (BENCH_FORCE=1, same mode and number); a second failure is logged as missing.
# Resumable: a run that is already eligible is skipped; a run already repeated once (see the log) is not repeated
# again. A run stopped by the account's usage or spend limit stops the batch (exit 4) without counting as a
# failure; archive that run directory and start the batch again after the limit resets.
#
# Usage:  scripts/batch.sh            (keeps Windows awake while it runs)
# Env:    BENCH_DRY_RUN=1 prints the order and the decisions without running anything, reading metrics.env
#         (and, for a repeat, metrics.env.retry) from BENCH_DRY_RESULTS (default results/test).
#         BENCH_ROUNDS (default "1 2 3").
# Writes: results/test/batch.log (appends).
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"

ORDER=(baseline mega skills subagents team)
SET=test
dry="${BENCH_DRY_RUN:-0}"
results="$RESULTS_DIR/$SET"
[[ "$dry" == 1 ]] && results="${BENCH_DRY_RESULTS:-$results}"
logfile="$RESULTS_DIR/$SET/batch.log"
[[ "$dry" == 1 ]] && logfile="$results/batch.dry.log"

note() { printf '%s %s\n' "$(date -u +%FT%TZ)" "$*" | tee -a "$logfile"; }

# The mode order of round r.
round_order() {
  local r=$1 shift_by i out=()
  shift_by=$(( (2 * (r - 1)) % ${#ORDER[@]} ))
  for ((i = 0; i < ${#ORDER[@]}; i++)); do out+=("${ORDER[$(( (i + shift_by) % ${#ORDER[@]} ))]}"); done
  printf '%s\n' "${out[*]}"
}

# eligible <metrics.env>: exit 0 when validity=valid and leak=0.
eligible() {
  [[ -f "$1" ]] || return 1
  local v l
  v="$(grep -m1 '^validity=' "$1" | cut -d= -f2 | tr -d '\r')"
  l="$(grep -m1 '^leak=' "$1" | cut -d= -f2 | tr -d '\r')"
  [[ "$v" == valid && "$l" == 0 ]]
}

# account_limit <metrics.env>: exit 0 when the run was stopped by the account's usage or spend limit (an
# infrastructure failure, not the mode's): the batch then stops instead of using up the repeat (amendments).
account_limit() {
  grep -qiE '^invalid_reason=.*(spend limit|usage limit|hit your .*limit|rate limit)' "$1" 2> /dev/null
}

reason() {
  local v l
  v="$(grep -m1 '^validity=' "$1" 2> /dev/null | cut -d= -f2 | tr -d '\r')"
  l="$(grep -m1 '^leak=' "$1" 2> /dev/null | cut -d= -f2 | tr -d '\r')"
  printf 'validity=%s leak=%s' "${v:-none}" "${l:-none}"
}

# attempt <mode> <n> <try>: runs (or, dry, pretends to run) and prints the metrics file to check.
attempt() {
  local mode=$1 n=$2 try=$3
  if [[ "$dry" == 1 ]]; then
    [[ "$try" == 2 && -f "$results/${mode}_$n/metrics.env.retry" ]] && { echo "$results/${mode}_$n/metrics.env.retry"; return; }
    echo "$results/${mode}_$n/metrics.env"
    return
  fi
  if [[ "$try" == 1 ]]; then bash "$ROOT/scripts/run.sh" "$mode" "$SET" "$n" >&2
  else BENCH_FORCE=1 bash "$ROOT/scripts/run.sh" "$mode" "$SET" "$n" >&2; fi
  echo "$results/${mode}_$n/metrics.env"
}

main() {
  mkdir -p "$results"
  touch "$logfile"
  [[ "$dry" == 1 ]] || keep_awake_while $$
  note "batch start (dry=$dry, rounds ${BENCH_ROUNDS:-1 2 3})"
  local r mode m
  for r in ${BENCH_ROUNDS:-1 2 3}; do
    note "round $r: $(round_order "$r")"
    for mode in $(round_order "$r"); do
      local run="${mode}_$r"
      if [[ "$dry" != 1 ]] && eligible "$results/$run/metrics.env"; then note "skip $run (already eligible)"; continue; fi
      local repeated=0
      grep -q " repeat $run " "$logfile" && repeated=1
      if [[ $repeated == 0 && ( "$dry" == 1 || ! -e "$results/$run" ) ]]; then
        note "start $run"
        m="$(attempt "$mode" "$r" 1)"
        if eligible "$m"; then note "ok $run"; continue; fi
        if account_limit "$m"; then note "stopped at $run: account limit ($(grep -m1 '^invalid_reason=' "$m" | cut -d= -f2- | tr -d '\r'))"; exit 4; fi
        note "ineligible $run ($(reason "$m"))"
      elif [[ $repeated == 1 ]]; then
        note "missing $run (already repeated once, still ineligible: $(reason "$results/$run/metrics.env"))"
        continue
      else
        note "ineligible $run from an earlier batch ($(reason "$results/$run/metrics.env"))"
      fi
      note "repeat $run (BENCH_FORCE=1)"
      m="$(attempt "$mode" "$r" 2)"
      if eligible "$m"; then note "ok $run (after repeat)"; continue; fi
      if account_limit "$m"; then note "stopped at $run (repeat): account limit"; exit 4; fi
      note "missing $run (second failure: $(reason "$m"))"
    done
  done
  note "batch end"
}

main "$@"
