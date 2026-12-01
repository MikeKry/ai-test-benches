#!/usr/bin/env bash
# verify-snapshot.sh - a snapshot must build and must not fail tests that pass on the base commit,
# otherwise a build or test run would point the agent at a seeded bug.
#
# Usage:  scripts/prep/verify-snapshot.sh <pristine|dev|test>
# Builds the set's module projects and OrchardCore.Tests, runs the tests, compares with the V3 baseline
# (same base commit). Logs in snapshots/verify-<set>/ (git-ignored). Takes about 15 minutes.
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

main() {
  [[ $# -eq 1 ]] || { sed -n '2,8p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2; exit 2; }
  local set=$1 ws="$WORKDIR/_verify_$1" out="$ROOT/snapshots/verify-$1" m
  require_cmd dotnet
  [[ -f "$BENCH_BASELINE_XML" ]] || die "no baseline at $BENCH_BASELINE_XML"
  mkdir -p "$out" "$WORKDIR"
  # Results of an earlier run must not be mistaken for this one.
  rm -f "$out"/*.xml "$out/compare.txt"
  clone_snapshot "$set" "$ws" || die "no snapshot for $set"
  # From here on every failure also stops the test hosts started in the clone.
  fail() { stop_workspace_processes; die "$@"; }

  local -a modules=()
  if [[ "$set" != pristine ]]; then
    # The path goes in as an argument, so Git Bash converts it to a Windows path for node.
    mapfile -t modules < <(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).modules.join('\n'))" \
      "$ROOT/sets/$set.json" | tr -d '\r')
  fi
  for m in "${modules[@]}"; do
    (cd "$ws" && run_logged "$out/build-$m.log" dotnet build "src/OrchardCore.Modules/$m/$m.csproj" -c Debug) \
      || fail "$m does not build, see $out/build-$m.log"
  done
  (cd "$ws" && run_logged "$out/build-tests.log" dotnet build test/OrchardCore.Tests/OrchardCore.Tests.csproj -c Debug) \
    || fail "OrchardCore.Tests does not build, see $out/build-tests.log"
  local bin="$ws/test/OrchardCore.Tests/bin/Debug/net11.0"
  # A non-zero exit only means failing tests; compare-tests.mjs judges them against the baseline.
  (cd "$bin" && run_logged "$out/tests.log" ./OrchardCore.Tests.exe -noColor -xml "$(cygpath -w "$out/tests.xml")")
  [[ -f "$out/tests.xml" ]] || fail "the test run produced no tests.xml, see $out/tests.log"
  node "$ROOT/scripts/compare-tests.mjs" "$BENCH_BASELINE_XML" "$out/tests.xml" | tee "$out/compare.txt"
  local status=${PIPESTATUS[0]}
  stop_workspace_processes
  rm -rf "$ws"
  [[ $status -eq 0 ]] || fail "snapshot $set has new test failures (see $out/compare.txt)"
  echo "snapshot $set verified"
}

main "$@"
