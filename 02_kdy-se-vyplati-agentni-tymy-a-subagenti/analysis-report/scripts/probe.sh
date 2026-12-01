#!/usr/bin/env bash
# probe.sh - a one-turn session in a workspace set up for <mode>: checks which tools, skills, agents,
# plugins and MCP servers the agent gets and how large its context is, without a real run.
#
# Usage:  scripts/probe.sh <mode>       (uses the dev snapshot)
# Writes: probes/<mode>.jsonl; prints the check (exit 1 on any problem).
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
source "$(dirname "${BASH_SOURCE[0]}")/lib/modes.sh"

main() {
  [[ $# -eq 1 ]] && is_valid_mode "$1" || { sed -n '2,7p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2; exit 2; }
  local mode=$1
  local -a flags
  PROBE_WS="$WORKDIR/_probe_$1"
  local ws="$PROBE_WS"
  trap 'rm -rf "$PROBE_WS"' EXIT
  assert_outside_testbench "$WORKDIR"
  prepare_claude_env
  mkdir -p "$ROOT/probes" "$WORKDIR"
  clone_snapshot dev "$ws" || die "build the dev snapshot first"
  install_mode "$mode" "$ws"
  read -r -a flags <<< "$(isolation_flags) $(mode_tool_flags "$mode")"
  (cd "$ws" && "$CLAUDE_BIN" -p "Reply with the single word OK." --output-format stream-json --verbose \
    --model "$BENCH_MODEL" "${flags[@]}") > "$ROOT/probes/$mode.jsonl" 2> "$ROOT/probes/$mode.stderr.txt"
  # Every mode other than baseline is also compared with the baseline probe (same skills, agents and
  # slash commands apart from the oc-* files), so run the baseline probe first.
  local -a compare=()
  [[ "$mode" != baseline && -f "$ROOT/probes/baseline.jsonl" ]] && compare=("$ROOT/probes/baseline.jsonl")
  node "$ROOT/scripts/probe-check.mjs" "$mode" "$ROOT/probes/$mode.jsonl" "${compare[@]}"
  return $?
}

main "$@"
