#!/usr/bin/env bash
# Mode setup shared by run.sh and probe.sh. Source after common.sh.

# The agent must not see the user's Claude setup (plugins, their skills and hooks, MCP servers, user settings).
isolation_flags() {
  printf '%s' "--setting-sources project,local --strict-mcp-config --mcp-config $BENCH_HOME/mcp-empty.json --permission-mode acceptEdits"
}

# Tools per mode: single-session modes cannot delegate, only skills mode can load skills.
mode_tool_flags() {
  case "$1" in
    baseline|mega) printf '%s' "--allowedTools $BASE_TOOLS --disallowedTools Agent,Task,Skill" ;;
    skills)        printf '%s' "--allowedTools $BASE_TOOLS,Skill --disallowedTools Agent,Task" ;;
    subagents)     printf '%s' "--allowedTools $BASE_TOOLS,Agent,Task --disallowedTools Skill" ;;
    team)          printf '%s' "--allowedTools $BASE_TOOLS,Agent,Task,SendMessage,TaskCreate,TaskUpdate,TaskList,TaskGet --disallowedTools Skill" ;;
  esac
}

# Writes the empty MCP config once and exports a clean Claude config dir when one is configured.
prepare_claude_env() {
  mkdir -p "$BENCH_HOME"
  [[ -f "$BENCH_HOME/mcp-empty.json" ]] || printf '{"mcpServers":{}}\n' > "$BENCH_HOME/mcp-empty.json"
  if [[ -n "${BENCH_CLAUDE_CONFIG_DIR:-}" ]]; then export CLAUDE_CONFIG_DIR="$BENCH_CLAUDE_CONFIG_DIR"; fi
}

# Copies the mode's files and the common workspace settings into <workspace>. They stay untracked.
install_mode() {
  local mode=$1 workspace=$2
  [[ -d "$ROOT/modes/$mode" ]] || die "missing modes/$mode; run node scripts/build-modes.mjs"
  cp -r "$ROOT/modes/$mode/." "$workspace/"
  rm -f "$workspace/.gitkeep"
  mkdir -p "$workspace/.claude"
  if [[ "$mode" == skills ]]; then
    write_skills_settings "$workspace/.claude/settings.json"
  else
    cp "$ROOT/config/workspace-settings.json" "$workspace/.claude/settings.json"
  fi
}

# Skills mode may load only the oc-* skills (see probes/SKILL-RESTRICTION.md). Two layers, both written
# into the workspace settings so no CLI flag is needed:
#  1. "disableBundledSkills": true turns off every CLI-bundled skill (code-review, debug, verify, ...).
#  2. permissions.deny "Skill(<name>)" for the skills that setting does not cover (design, doctor,
#     plugin-authoring in CLI 2.1.318) plus every non-oc skill in the baseline probe init "skills" array,
#     so a newer CLI that adds or reclassifies a skill stays covered once the baseline probe is re-run.
# A blanket deny of Skill(*) cannot be used: it removes the Skill tool, oc-* included.
write_skills_settings() {
  node "$ROOT/scripts/lib/skills-settings.mjs" "$ROOT/config/workspace-settings.json" "$ROOT/probes/baseline.jsonl" > "$1" \
    || die "could not write skills-mode settings"
}
