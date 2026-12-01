#!/usr/bin/env bash
# Shared helpers for the V4 scripts. Source it, do not execute it.
#
# On load it reads config.env (values already in the environment win), applies defaults and exposes
# ROOT, MODES, SETS, BASE_TOOLS, UPSTREAM, BASE_COMMIT, BENCH_HOME, WORKDIR, SNAPSHOT_DIR, RESULTS_DIR.

[[ -n "${_BENCH_COMMON_LOADED:-}" ]] && return 0
_BENCH_COMMON_LOADED=1

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
readonly ROOT
readonly MODES=(baseline mega skills subagents team)
readonly SETS=(dev test)
# Tools every mode may use; modes.sh adds the delegation tools per mode.
readonly BASE_TOOLS="Bash,PowerShell,Monitor,TaskOutput,TaskStop,Read,Glob,Grep,Write,Edit,TodoWrite"

log()  { printf '%s\n' "$*" >&2; }
warn() { log "WARN: $*"; }
die()  { log "ERROR: $*"; exit 1; }

upper() { printf '%s' "$1" | tr '[:lower:]' '[:upper:]'; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "required command '$1' was not found in PATH"
}

in_list() {
  local needle=$1 item
  shift
  for item in "$@"; do [[ "$item" == "$needle" ]] && return 0; done
  return 1
}
is_valid_mode() { in_list "$1" "${MODES[@]}"; }
is_valid_set()  { in_list "$1" "${SETS[@]}"; }

# Reads KEY=VALUE lines from config.env without executing it. Existing environment variables win.
load_config() {
  local file="$ROOT/config.env" key value
  [[ -f "$file" ]] || return 0
  while IFS='=' read -r key value || [[ -n "$key" ]]; do
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    [[ -z "${!key+x}" ]] || continue
    value="${value%\"}"; value="${value#\"}"
    value="${value%\'}"; value="${value#\'}"
    printf -v "$key" '%s' "$value"
  done < <(tr -d '\r' < "$file")
}

run_logged() {
  local log_file=$1
  shift
  "$@" > "$log_file" 2>&1
}

load_config

: "${CLAUDE_BIN:=claude}"
: "${BENCH_MODEL:=sonnet}"
: "${BENCH_MAX_TURNS:=400}"
: "${BENCH_TIMEOUT:=7200}"
: "${BENCH_UPSTREAM:=$ROOT/../orchardcore/upstream}"
: "${BENCH_BASE_COMMIT:=c5583e57dc675b9581231bbb6c4e8bd1ed91c845}"
# Snapshots and workspaces live here, outside the testbench tree, so agents cannot reach the ground truth.
: "${BENCH_HOME:=D:/bench-v4}"
: "${BENCH_RESULTS_DIR:=$ROOT/results}"
# V3 ran OrchardCore.Tests on the same base commit; its result is the regression baseline of a snapshot.
: "${BENCH_BASELINE_XML:=$ROOT/../orchardcore-backlog/baseline/regression-OrchardCore.Tests.xml}"
UPSTREAM="$BENCH_UPSTREAM"
BASE_COMMIT="$BENCH_BASE_COMMIT"
WORKDIR="$BENCH_HOME/workspaces"
SNAPSHOT_DIR="$BENCH_HOME/snapshots"
RESULTS_DIR="$BENCH_RESULTS_DIR"

export MSBUILDDISABLENODEREUSE=1
export DOTNET_CLI_USE_MSBUILD_SERVER=0
export DOTNET_CLI_TELEMETRY_OPTOUT=1
export DOTNET_NOLOGO=1

# Dies when <dir> is inside the testbench tree (compared as Windows paths, case-insensitive).
assert_outside_testbench() {
  [[ -n "${1:-}" ]] || die "assert_outside_testbench: empty path"
  local dir tb
  dir="$(cygpath -m "$1" | tr '[:upper:]' '[:lower:]')"
  tb="$(cygpath -m "$ROOT/.." | tr '[:upper:]' '[:lower:]')"; tb="${tb%/}"
  [[ "$dir/" != "$tb/"* ]] || die "$1 is inside the testbench tree ($tb); agents could reach the ground truth"
}

# Stops every process whose command line points into WORKDIR (agents leave test hosts running).
stop_workspace_processes() {
  command -v powershell > /dev/null 2>&1 || return 0
  local needle
  needle="$(cygpath -w "$WORKDIR" 2> /dev/null)" || return 0
  powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { \$_.CommandLine -like '*${needle}*' -and \$_.ProcessId -ne \$PID } | ForEach-Object { Stop-Process -Id \$_.ProcessId -Force -ErrorAction SilentlyContinue }" > /dev/null 2>&1 || true
}

# Keeps Windows awake while process <pid> lives (copied from V3).
keep_awake_while() {
  command -v powershell > /dev/null 2>&1 || return 0
  local winpid
  winpid="$(cat "/proc/$1/winpid" 2> /dev/null)" || return 0
  powershell -NoProfile -Command "
    Add-Type -Namespace Bench -Name Power -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint flags);'
    [Bench.Power]::SetThreadExecutionState(0x80000003) | Out-Null
    while (Get-Process -Id $winpid -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 30 }" > /dev/null 2>&1 &
}

# Where the repository of <set> lives. The pristine snapshot (no seeded bugs) stays in the git-ignored
# .authoring/ folder of the testbench tree, which agents cannot reach; dev and test are under BENCH_HOME.
snapshot_path() {
  if [[ "$1" == pristine ]]; then printf '%s' "$ROOT/.authoring/pristine"; else printf '%s' "$SNAPSHOT_DIR/$1"; fi
}

# Dies when the clone in <dir> still points to its source: a reflog (it records the clone source path and
# the user's git identity) or any remote.
assert_clean_clone() {
  local dir=$1 remotes
  [[ -d "$dir/.git" ]] || die "assert_clean_clone: $dir is not a git clone"
  [[ ! -e "$dir/.git/logs" ]] || die "clone $dir still has .git/logs (reflog leaks the snapshot path)"
  remotes="$(git -C "$dir" config --get-regexp remote 2> /dev/null || true)"
  [[ -z "$remotes" ]] || die "clone $dir still has remote configuration: $remotes"
}

# A fresh clone of the snapshot of <set> (one commit, no upstream history, no reflog, no remote).
clone_snapshot() {
  local set=$1 target=$2 src
  src="$(snapshot_path "$set")"
  [[ -d "$src/.git" ]] || { log "no snapshot for '$set'; run scripts/prep/build-snapshot.sh $set"; return 1; }
  rm -rf "$target"
  # The identity is set on the command line because clone writes the reflog before any repo config exists.
  git -c user.name=bench -c user.email=bench@localhost -c core.autocrlf=false clone -q "$src" "$target" || return 1
  git -C "$target" remote remove origin || return 1
  git -C "$target" config user.name bench
  git -C "$target" config user.email bench@localhost
  git -C "$target" reflog expire --expire=now --all
  rm -rf "$target/.git/logs" "$target/.git/ORIG_HEAD" "$target/.git/FETCH_HEAD"
  assert_clean_clone "$target"
}
