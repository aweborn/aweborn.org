#!/usr/bin/env bash
# The lock on main, kept in this repository (docs/operations/engineering-setup.md -> The lock).
# Run on Alex's Mac, where `gh` is signed in as an owner of the organization:
#
#   infra/github/apply-ruleset.sh --proof   the same rules on the branch "ruleset-proof" only: try them without touching main
#   infra/github/apply-ruleset.sh           the rules on main, and auto-merge allowed in the repository
#   infra/github/apply-ruleset.sh --remove-proof
#
# What the rules say (infra/github/ruleset-main.json):
#   - main cannot be deleted or force-pushed;
#   - a change reaches main through a pull request whose checks "pr-check" and
#     "paths" passed, both as reported by GitHub Actions and nobody else;
#   - owners of the organization are exempt, so Alex and the sessions that push
#     as him keep pushing straight to main, as AGENTS.md says.
# Everyone else, which will mean the engineering agent's GitHub App, goes through
# a pull request. It shows what exists, asks once, then creates or updates the
# ruleset by its name. Safe to run again.
#
# 2026-12-23: the rules are on main (ruleset "main", id 30332660), put there by
# importing ruleset-main.json on GitHub's own page (Settings -> Rules -> Rulesets
# -> New ruleset -> Import a ruleset), with auto-merge turned on under Settings
# -> General. A Claude session cannot run this script: its access to GitHub may
# not write rules or settings. So this script has still only been tried against
# a stand-in. It is kept for changing the rules from the file: edit the file,
# then run this on the Mac, or import the file again on that page.
set -euo pipefail
cd "$(dirname "$0")/../.."
REPO="${AWEBORN_GH_REPO:-aweborn/aweborn.org}"
FILE=infra/github/ruleset-main.json
MODE="${1:-main}"
case "$MODE" in main|--proof|--remove-proof) ;; *) echo "usage: infra/github/apply-ruleset.sh [--proof | --remove-proof]" >&2; exit 2 ;; esac
PROOF_NAME="main rules, tried on ruleset-proof"
id_of() { gh api "repos/$REPO/rulesets" --jq ".[] | select(.name == \"$1\") | .id" | sed -n 1p; }

if [[ "$MODE" == --remove-proof ]]; then
  id="$(id_of "$PROOF_NAME")"
  [[ -n "$id" ]] || { echo "No proof ruleset to remove."; exit 0; }
  gh api -X DELETE "repos/$REPO/rulesets/$id" >/dev/null && echo "Removed the proof ruleset. Delete the branch too:  git push origin --delete ruleset-proof"
  exit 0
fi

body="$(mktemp)"; trap 'rm -f "$body"' EXIT
if [[ "$MODE" == --proof ]]; then
  name="$PROOF_NAME"
  jq --arg n "$name" '.name = $n | .conditions.ref_name.include = ["refs/heads/ruleset-proof"]' "$FILE" > "$body"
else
  name="$(jq -r .name "$FILE")"
  cp "$FILE" "$body"
fi

echo "Repository: $REPO"
echo "Rulesets there now:"
have="$(gh api "repos/$REPO/rulesets" --jq '.[] | "  \(.name)  (\(.enforcement), id \(.id))"')"
echo "${have:-  (none)}"
echo "Auto-merge allowed: $(gh api "repos/$REPO" --jq .allow_auto_merge)"
echo
verb=create; [[ -z "$(id_of "$name")" ]] || verb=update
where="$(jq -r '.conditions.ref_name.include | join(", ")' "$body")"
echo "This would $verb the ruleset \"$name\" on $where:"
jq -r '.rules[] | "  - " + .type + (if .type == "required_status_checks" then ": " + ([.parameters.required_status_checks[].context] | join(", ")) else "" end)' "$body"
echo "  exempt: $(jq -r '[.bypass_actors[].actor_type] | join(", ")' "$body")"
[[ "$MODE" == main ]] && echo "and allow auto-merge in the repository, deleting a branch once its pull request is merged."
read -r -p 'Type "apply" to do it: ' ok
[[ "$ok" == apply ]] || { echo "Nothing changed."; exit 0; }

id="$(id_of "$name")"
if [[ -n "$id" ]]; then
  gh api -X PUT "repos/$REPO/rulesets/$id" --input "$body" --jq '"updated: \(.name) (id \(.id), \(.enforcement))"'
else
  gh api -X POST "repos/$REPO/rulesets" --input "$body" --jq '"created: \(.name) (id \(.id), \(.enforcement))"'
fi
if [[ "$MODE" == main ]]; then
  gh api -X PATCH "repos/$REPO" -F allow_auto_merge=true -F delete_branch_on_merge=true --jq '"auto-merge allowed: \(.allow_auto_merge); merged branches deleted: \(.delete_branch_on_merge)"'
fi
echo "Done."
