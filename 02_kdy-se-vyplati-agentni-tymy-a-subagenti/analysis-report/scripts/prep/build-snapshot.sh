#!/usr/bin/env bash
# build-snapshot.sh - the repository every run of a set starts from: OrchardCore at the base commit plus
# the set's patches, as ONE commit without upstream history.
#
# Usage:  scripts/prep/build-snapshot.sh <pristine|dev|test>
#         pristine = no patches (the starting point for authoring patches); it is written to
#         .authoring/pristine inside the testbench tree, never to BENCH_HOME, so agents cannot find it.
# Env:    BENCH_HIDDEN_PATCH  test set only: the user's patch, applied last; only its hash is recorded
# Writes: $SNAPSHOT_DIR/<set> (pristine: $ROOT/.authoring/pristine), snapshots/<set>.env (inputs and snapshot commit)
set -uo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/../lib/common.sh"

_BS_TMP=""
_BS_ENV_TMP=""
cleanup() {
  [[ -z "$_BS_TMP" ]] || rm -rf "$_BS_TMP"
  [[ -z "$_BS_ENV_TMP" ]] || rm -f "$_BS_ENV_TMP"
}

# Paths a patch adds or modifies (the "+++ b/<path>" lines; deleted files show /dev/null).
patch_paths() {
  grep -h '^+++ b/' "$@" | sed -e 's/\r$//' -e 's|^+++ b/||' -e 's/\t.*$//' | sort -u
}

main() {
  [[ $# -eq 1 ]] || { sed -n '2,11p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2; exit 2; }
  local set=$1
  [[ "$set" == pristine ]] || is_valid_set "$set" || die "unknown set '$set'"
  require_cmd git; require_cmd tar; require_cmd node
  [[ "$set" == pristine ]] || assert_outside_testbench "$SNAPSHOT_DIR"

  local out tmp date p env_file
  out="$(snapshot_path "$set")"
  tmp="$out.tmp"
  _BS_TMP="$tmp"
  trap cleanup EXIT
  rm -rf "$tmp"
  mkdir -p "$tmp" "$ROOT/snapshots"
  git -C "$UPSTREAM" archive "$BASE_COMMIT" | tar -x -C "$tmp" || die "git archive failed"

  local -a patches=()
  if [[ "$set" != pristine ]]; then
    mapfile -t patches < <(node "$ROOT/scripts/truth-cli.mjs" patches "$set" | tr -d '\r')
    # git apply also works outside a repository; the archive has no .git yet.
    for p in "${patches[@]}"; do
      (cd "$tmp" && git apply --whitespace=nowarn "$p") || die "patch does not apply: $p"
    done
    if [[ "$set" == test && -n "${BENCH_HIDDEN_PATCH:-}" ]]; then
      (cd "$tmp" && git apply --whitespace=nowarn "$BENCH_HIDDEN_PATCH" > /dev/null 2>&1) || die "the hidden patch does not apply"
    fi
  fi

  # The commit date is the upstream one for every set. -f keeps files that upstream tracks although
  # .gitignore matches them.
  date="$(git -C "$UPSTREAM" show -s --format=%cI "$BASE_COMMIT")"
  git -C "$tmp" init -q -b main
  git -C "$tmp" -c core.autocrlf=false add -A -f
  GIT_AUTHOR_DATE="$date" GIT_COMMITTER_DATE="$date" git -C "$tmp" \
    -c user.name=OrchardCore -c user.email=snapshot@localhost -c core.autocrlf=false commit -q -m "OrchardCore source snapshot" \
    || die "commit failed"

  # Every upstream file must be in the snapshot.
  local tracked upstream_count
  tracked="$(git -C "$tmp" ls-files | wc -l | tr -d ' ')"
  if [[ "$set" == pristine ]]; then
    upstream_count="$(git -C "$UPSTREAM" ls-tree -r --name-only "$BASE_COMMIT" | wc -l | tr -d ' ')"
    [[ "$tracked" == "$upstream_count" ]] || die "snapshot tracks $tracked files, upstream has $upstream_count"
  else
    local f missing=0
    local -a all_patches=("${patches[@]}")
    [[ "$set" == test && -n "${BENCH_HIDDEN_PATCH:-}" ]] && all_patches+=("$BENCH_HIDDEN_PATCH")
    if [[ ${#all_patches[@]} -gt 0 ]]; then
      while IFS= read -r f; do
        [[ -n "$f" ]] || continue
        git -C "$tmp" ls-files --error-unmatch -- "$f" > /dev/null 2>&1 || { log "patched file is not tracked: $f"; missing=1; }
      done < <(patch_paths "${all_patches[@]}")
    fi
    [[ $missing -eq 0 ]] || die "some patched files are missing from the snapshot"
    log "snapshot tracks $tracked files"
  fi

  env_file="$ROOT/snapshots/$set.env"
  _BS_ENV_TMP="$env_file.tmp"
  {
    echo "set=$set"
    echo "base_commit=$BASE_COMMIT"
    echo "snapshot_commit=$(git -C "$tmp" rev-parse HEAD)"
    echo "patches=${#patches[@]}"
    for p in "${patches[@]}"; do echo "patch=$(sha256sum "$p" | cut -d' ' -f1) groundtruth/${p##*/groundtruth/}"; done
    if [[ "$set" == test && -n "${BENCH_HIDDEN_PATCH:-}" ]]; then
      echo "hidden_patch_sha256=$(sha256sum "$BENCH_HIDDEN_PATCH" | cut -d' ' -f1)"
    fi
  } > "$env_file.tmp" || die "could not write $env_file.tmp"

  # Swap: the old snapshot stays until the new one is in place.
  rm -rf "$out.old"
  if [[ -e "$out" ]]; then mv "$out" "$out.old" || die "could not move the old snapshot away"; fi
  mv "$tmp" "$out" || die "could not move the new snapshot into place"
  _BS_TMP=""
  rm -rf "$out.old"
  mv -f "$env_file.tmp" "$env_file"
  _BS_ENV_TMP=""
  echo "snapshot $set: $(git -C "$out" rev-parse --short HEAD), ${#patches[@]} patch(es)"
}

main "$@"
