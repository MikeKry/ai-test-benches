#!/usr/bin/env bash
# judge.sh - the blind judge: one independent no-tools claude session per packet (modelled on V3 acceptance/review/judge.sh).
# Usage: REVIEW_SET=<set> scripts/review/judge.sh [found|adjudicate|report|packet.md ...]
#   found / adjudicate / report: every packet of that directory; default: found and adjudicate (report is
#   judged on its own, it does not depend on the other verdicts).
#   A packet is skipped when its verdict carries the packet's current sha256 (collect.mjs fresh); a stale verdict
#   is replaced and its session kept as <name>.session.superseded-<n>.json.
# Env: REVIEW_SET (default test), REVIEW_DIR (default review/ for test, review-<set>/ otherwise),
#      JUDGE_MODEL (default claude-opus-5-5), JUDGE_JOBS (parallel sessions, default 1), BENCH_HOME (default D:/bench-v4).
# Writes <name>.verdict.json (the judge's JSON object plus packetSha256) and <name>.session.json (raw CLI output)
# next to each packet. A failed session is kept as <name>.session.failed-<n>.json (its cost still counts).
# Exits non-zero when any packet failed.
set -uo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
set_name="${REVIEW_SET:-test}"
if [[ -n "${REVIEW_DIR:-}" ]]; then dir="$root/$REVIEW_DIR"
elif [[ "$set_name" == test ]]; then dir="$root/review"
else dir="$root/review-$set_name"; fi
model="${JUDGE_MODEL:-claude-opus-5-5}"
jobs="${JUDGE_JOBS:-1}"
bench_home="${BENCH_HOME:-D:/bench-v4}"
mcp_empty="$bench_home/mcp-empty.json"
mkdir -p "$bench_home"
[[ -f "$mcp_empty" ]] || printf '{"mcpServers":{}}\n' > "$mcp_empty"
found_prompt="$(cat "$root/scripts/review/judge-found.md")"
adjudicate_prompt="$(cat "$root/scripts/review/judge-adjudicate.md")"
report_prompt="$(cat "$root/scripts/review/judge-report.md")"

shopt -s nullglob
case "${1:-}" in
  "") packets=("$dir"/found/*.md "$dir"/adjudicate/*.md) ;;
  found) packets=("$dir"/found/*.md) ;;
  adjudicate) packets=("$dir"/adjudicate/*.md) ;;
  report) packets=("$dir"/report/*.md) ;;
  *) packets=("$@") ;;
esac
[[ ${#packets[@]} -eq 0 ]] && { echo "no packets in $dir" >&2; exit 1; }

faildir="$(mktemp -d)"
trap 'rm -rf "$faildir"' EXIT

# The first free <stem>.session.<kind>-<n>.json.
next_free() {
  local n=1
  while [[ -e "$1.session.$2-$n.json" ]]; do n=$((n + 1)); done
  printf '%s' "$1.session.$2-$n.json"
}

judge_one() {
  local packet="$1" base name prompt tmp kept
  base="${packet%.md}"
  name="$(basename "$(dirname "$packet")")/$(basename "$base")"
  case "$(basename "$(dirname "$packet")")" in
    found) prompt="$found_prompt" ;;
    adjudicate) prompt="$adjudicate_prompt" ;;
    report) prompt="$report_prompt" ;;
    *) echo "  FAILED: $name (not in found/, adjudicate/ or report/)"; touch "$faildir/$(basename "$base")"; return 1 ;;
  esac
  # A fresh session per packet: no tools, no user settings, plugins or MCP servers, run outside the repository so
  # nothing but the packet is visible.
  tmp="$(mktemp -d)"
  (cd "$tmp" && claude -p --model "$model" --tools "" --max-turns 1 --output-format json \
    --setting-sources project --strict-mcp-config --mcp-config "$mcp_empty" \
    --append-system-prompt "$prompt" < "$packet") > "$base.session.json"
  rm -rf "$tmp"
  if node "$root/scripts/review/collect.mjs" extract "$base.session.json" "$base.verdict.json" "$packet" > "$base.extract.log" 2>&1; then
    echo "$name $(cat "$base.extract.log")"
  else
    rm -f "$base.verdict.json"
    kept="$(next_free "$base" failed)"
    mv "$base.session.json" "$kept"
    echo "  FAILED: $name ($(tr '\n' ' ' < "$base.extract.log"); session kept as $kept)"
    touch "$faildir/$(basename "$base")"
  fi
  rm -f "$base.extract.log"
}

running=0
for packet in "${packets[@]}"; do
  base="${packet%.md}"
  if node "$root/scripts/review/collect.mjs" fresh "$packet" "$base.verdict.json"; then
    echo "skip $(basename "$base") (verdict is for the current packet)"
    continue
  fi
  if [[ -e "$base.verdict.json" || -e "$base.session.json" ]]; then
    [[ -e "$base.session.json" ]] && mv "$base.session.json" "$(next_free "$base" superseded)"
    rm -f "$base.verdict.json"
  fi
  echo "judging $(basename "$(dirname "$packet")")/$(basename "$base")"
  judge_one "$packet" &
  running=$((running + 1))
  if (( running >= jobs )); then wait -n; running=$((running - 1)); fi
done
wait

failed=("$faildir"/*)
if (( ${#failed[@]} > 0 )); then
  echo "ERROR: ${#failed[@]} packet(s) failed: $(cd "$faildir" && ls | tr '\n' ' ')" >&2
  exit 1
fi
