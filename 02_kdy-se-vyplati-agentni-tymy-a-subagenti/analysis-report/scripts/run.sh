#!/usr/bin/env bash
# run.sh - one V4 run: fresh workspace from the set's snapshot -> mode setup -> claude -> collected outputs.
#
# Usage:  scripts/run.sh <baseline|mega|skills|subagents|team> <dev|test> <run-number>
# Config: config.env / environment, see config.env.example. BENCH_FORCE=1 overwrites an existing run.
# Exit:   0 ok | 1 claude failed or run invalid | 2 usage error | 3 run already exists
# Note:   exit 1 can also be a valid run that hit max-turns (claude exited non-zero after real work);
#         batch drivers must read validity= in metrics.env, not just the exit code.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/lib/common.sh"
source "$(dirname "${BASH_SOURCE[0]}")/lib/modes.sh"

usage() { sed -n '2,6p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2; }

select_api_key() {
  local var
  var="KEY_$(upper "$1")"
  if [[ -n "${!var:-}" ]]; then export ANTHROPIC_API_KEY="${!var}"
  else warn "$var is not set; this run uses the current login"; fi
}

run_claude() {
  local mode=$1 workspace=$2 out=$3 session_id=$4 m claude_path
  # Inherited Claude Code markers would make the child think it is a nested session (no transcripts, etc.).
  local -a flags scrub=(-u ANTHROPIC_ADMIN_KEY -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CODE_CHILD_SESSION -u CLAUDE_CODE_SSE_PORT)
  read -r -a flags <<< "$(isolation_flags) $(mode_tool_flags "$mode")"
  for m in "${MODES[@]}"; do scrub+=(-u "KEY_$(upper "$m")"); done

  if [[ "$mode" == team ]]; then
    # Real agent teams need an interactive session (V3 amendment A2); the driver writes session.json.
    claude_path="$(cygpath -w "$(command -v "$CLAUDE_BIN")")"
    (cd "$workspace" && env "${scrub[@]}" CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1 \
      node "$ROOT/../tools/interactive-run/run-interactive.mjs" \
      --cwd "$(cygpath -w "$workspace")" --prompt-file "$out/prompt.md" --out "$out" --claude "$claude_path" \
      --timeout-s "$BENCH_TIMEOUT" --quiet-s "${BENCH_QUIET_S:-180}" \
      -- --model "$BENCH_MODEL" "${flags[@]}") > "$out/interactive.log" 2> "$out/stderr.txt"
    return
  fi
  (cd "$workspace" && env "${scrub[@]}" -u CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 \
    timeout "$BENCH_TIMEOUT" "$CLAUDE_BIN" -p "$(cat "$out/prompt.md")" \
    --output-format json --session-id "$session_id" --model "$BENCH_MODEL" --max-turns "$BENCH_MAX_TURNS" "${flags[@]}") \
    > "$out/session.json" 2> "$out/stderr.txt"
}

# The deliverables, plus a list of anything else the agent changed (it was told not to change code).
collect_outputs() {
  local workspace=$1 out=$2 snapshot=$3 f
  local -a excludes=(':!findings.json' ':!REPORT.md' ':!findings' ':!.claude' ':!CLAUDE.md')
  for f in findings.json REPORT.md; do [[ -f "$workspace/$f" ]] && cp "$workspace/$f" "$out/"; done
  [[ -d "$workspace/findings" ]] && cp -r "$workspace/findings" "$out/findings-partial"
  # Tracked changes against the snapshot (committed or not) plus untracked files; git errors land in the file.
  {
    git -C "$workspace" diff --name-status "$snapshot" -- . "${excludes[@]}" 2>&1 \
      || echo "ERROR: git diff failed"
    git -C "$workspace" ls-files --others --exclude-standard -- . "${excludes[@]}" 2>&1 \
      | sed 's/^/?\t/' || true
  } > "$out/code-changes.txt"
  echo "code_changes=$(wc -l < "$out/code-changes.txt" | tr -d ' ')" >> "$out/metrics.env"
}

main() {
  [[ $# -eq 3 ]] || { usage; exit 2; }
  local mode=$1 set=$2 run=$3
  is_valid_mode "$mode" || { log "unknown mode '$mode'"; usage; exit 2; }
  is_valid_set "$set" || { log "unknown set '$set'"; usage; exit 2; }
  [[ "$run" =~ ^[1-9][0-9]*$ ]] || { log "run number must be a positive integer"; usage; exit 2; }

  local workspace="$WORKDIR/${set}_${mode}_$run" out="$RESULTS_DIR/$set/${mode}_$run"
  if [[ -e "$out" && "${BENCH_FORCE:-0}" != 1 ]]; then log "run exists: $out (BENCH_FORCE=1 overwrites)"; exit 3; fi
  if [[ "$mode" == team && -n "${BENCH_CLAUDE_CONFIG_DIR:-}" ]]; then
    die "BENCH_CLAUDE_CONFIG_DIR is not supported in team mode: the interactive driver reads transcripts from ~/.claude/projects only"
  fi
  require_cmd git; require_cmd node; require_cmd timeout; require_cmd "$CLAUDE_BIN"
  assert_outside_testbench "$WORKDIR"
  prepare_claude_env
  stop_workspace_processes
  rm -rf "$out"
  mkdir -p "$out" "$WORKDIR"
  clone_snapshot "$set" "$workspace" || die "could not create the workspace"
  install_mode "$mode" "$workspace"
  node "$ROOT/scripts/render-prompt.mjs" "$mode" "$set" > "$out/prompt.md" || die "could not render the prompt"
  select_api_key "$mode"

  # Headless: the id is chosen here, so a run killed by the timeout (no JSON printed) keeps its transcripts.
  # Team: the interactive driver generates its own id and records it in session.json.
  local session_id snapshot_commit
  session_id="$(node -e "console.log(crypto.randomUUID())" | tr -d '\r')"
  [[ -n "$session_id" ]] || die "could not generate a session id"
  snapshot_commit="$(git -C "$workspace" rev-parse HEAD)"

  {
    echo "mode=$mode"; echo "set=$set"; echo "run=$run"; echo "model=$BENCH_MODEL"
    echo "snapshot_commit=$snapshot_commit"
    [[ "$mode" == team ]] || echo "session_id=$session_id"
    echo "claude_version=$("$CLAUDE_BIN" --version 2> /dev/null | head -1)"
    echo "start_utc=$(date -u +%FT%TZ)"
  } > "$out/metrics.env"

  local started ended code verdict
  started=$(date +%s)
  run_claude "$mode" "$workspace" "$out" "$session_id"
  code=$?
  ended=$(date +%s)
  { echo "end_utc=$(date -u +%FT%TZ)"; echo "duration_s=$((ended - started))"; echo "claude_exit=$code"; } >> "$out/metrics.env"

  verdict="$(node "$ROOT/scripts/classify-run.mjs" "$out")"
  stop_workspace_processes
  collect_outputs "$workspace" "$out" "$snapshot_commit"
  node "$ROOT/scripts/validate-findings.mjs" "$out"
  node "$ROOT/scripts/inspect-transcripts.mjs" "$out" "$(cygpath -w "$workspace")"
  # Fail closed: anything but an explicit "valid" counts as invalid.
  if [[ "$verdict" != valid && "$verdict" != invalid* ]]; then
    verdict="invalid: classification failed"
    { echo "validity=invalid"; echo "invalid_reason=classification failed"; } >> "$out/metrics.env"
  fi
  if [[ "$verdict" == invalid* ]]; then echo "$set/$mode #$run: INVALID (${verdict#invalid: })"; exit 1; fi
  if grep -q '^leak=[1-9]' "$out/metrics.env"; then echo "$set/$mode #$run: LEAK, see $out/leaks.json"; exit 1; fi
  if grep -q '^leak=unknown' "$out/metrics.env"; then echo "$set/$mode #$run: TRANSCRIPTS MISSING, leak check not possible"; exit 1; fi
  echo "$set/$mode #$run: done in $((ended - started)) s (claude exit $code)"
  [[ $code -eq 0 ]]
}

main "$@"
