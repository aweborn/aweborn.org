#!/usr/bin/env bash
# Applies a stack after a merge, only when the change is maintenance: every
# change in its change set is a Modify, in place, of a resource that already
# exists, or a row that only follows such a change (infra/cfn-classify.mjs
# decides; read its header for the exact rule).
# For anything else it applies nothing for that stack and says why: a resource
# added, removed, replaced, or one that may be replaced. Never aweborn-vps.
#
#   infra/cfn-apply.sh                      # the stacks the workflow applies
#   infra/cfn-apply.sh aweborn-mail         # one of them
#   infra/cfn-apply.sh --dry-run            # decide and report, execute nothing
#
# Run by .github/workflows/infra.yml (job "apply") with the role InfraApplyRole
# from infra/cloudformation-ci.yml. That role cannot create a resource or
# change IAM, so a mistake here fails on AWS's side and rolls back.
#
# It executes the SAME change set it classified, never a second one, so what
# was read is what is applied. A change set that is not applied is deleted.
# (If the run is cancelled while it waits for AWS, the delete may not happen.
# A change set left behind changes nothing; it is named apply-<commit>-<time>.)
#
# Writes a markdown report to stdout and to $GITHUB_STEP_SUMMARY (if set).
# Exit codes: 0 = every stack applied or already in sync; 4 = at least one
# stack waits for Alex (nothing applied for it); 1 = error.
#
# The workflow pins this file and infra/cfn-classify.mjs by checksum. After
# changing either, Alex updates the pin in infra.yml, or the apply job stops.
set -euo pipefail
cd "$(dirname "$0")/.."

# stack name → template. Only the stacks the workflow may apply; the same
# three as APPLY_STACKS in infra/cfn-classify.mjs and the role's resources.
template_for() {
  case "$1" in
    aweborn-website) echo infra/cloudformation.yml ;;
    aweborn-mail)    echo infra/cloudformation-mail.yml ;;
    aweborn-staff)   echo infra/cloudformation-staff.yml ;;
    *) return 1 ;;
  esac
}
ORDER=(aweborn-website aweborn-mail aweborn-staff)

DRY=0; STACKS=()
for a in "$@"; do
  case "$a" in
    --dry-run) DRY=1 ;;
    -h|--help) sed -n '2,27p' "$0"; exit 0 ;;
    -*) echo "unknown option: $a" >&2; exit 1 ;;
    *) STACKS+=("$a") ;;
  esac
done
(( ${#STACKS[@]} )) || STACKS=("${ORDER[@]}")

REPORT="$(mktemp)"
out() { printf '%s\n' "$*" >> "$REPORT"; }
held=0; failed=0
stack=""; cs=""; executed=0
# On any way out: a change set that was not executed is deleted, and the
# report so far is printed (also when a command failed or the run was cancelled).
finish() {
  if [[ -n "$cs" ]] && (( ! executed )); then
    aws cloudformation delete-change-set --stack-name "$stack" --change-set-name "$cs" >/dev/null 2>&1 || true
  fi
  cat "$REPORT"
  if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then cat "$REPORT" >> "$GITHUB_STEP_SUMMARY"; fi
  rm -f "$REPORT" "$REPORT.err"
}
trap finish EXIT
trap 'exit 130' INT TERM

SHA="$(git rev-parse --short=7 HEAD 2>/dev/null || echo local)"
out "## CloudFormation: apply after a merge (\`$SHA\`)$( (( DRY )) && echo ' (dry run: nothing is executed)')"
out ""

reasons_md() { jq -r '.reasons[] | "- " + .' <<<"$1"; }

for stack in "${STACKS[@]}"; do
  cs=""; executed=0
  out "### \`$stack\`"

  # Stacks outside the list never get as far as a change set.
  if ! tpl="$(template_for "$stack")"; then
    verdict="$(node infra/cfn-classify.mjs "$stack" - <<<'{}' || true)"
    out "⏸️ **Waits for Alex. Nothing applied.**"; out ""; out "$(reasons_md "$verdict")"; out ""
    held=1; continue
  fi

  if ! aws cloudformation validate-template --template-body "file://$tpl" >/dev/null 2>"$REPORT.err"; then
    out "❌ **Invalid template:** $(tr '\n' ' ' < "$REPORT.err")"; out ""; failed=1; continue
  fi
  if ! deployed="$(aws cloudformation describe-stacks --stack-name "$stack" --output json 2>/dev/null)"; then
    out "⏸️ **Waits for Alex. Nothing applied.** The stack does not exist (or this role cannot see it); creating a stack is not maintenance."
    out ""; held=1; continue
  fi
  state="$(jq -r '.Stacks[0].StackStatus' <<<"$deployed")"
  case "$state" in
    CREATE_COMPLETE|UPDATE_COMPLETE|UPDATE_ROLLBACK_COMPLETE) ;;
    *) out "⏸️ **Waits for Alex. Nothing applied.** The stack is in state \`$state\`; a person looks at that first."
       out ""; held=1; continue ;;
  esac

  # Keep every deployed parameter value (NoEcho secrets included, never seen
  # here); a parameter new in the template takes its default.
  tpl_params="$(aws cloudformation get-template-summary --template-body "file://$tpl" \
    --query 'Parameters[].ParameterKey' --output text)"
  params=()
  for p in $tpl_params; do
    if jq -e --arg p "$p" '.Stacks[0].Parameters // [] | any(.ParameterKey == $p)' <<<"$deployed" >/dev/null; then
      params+=("ParameterKey=$p,UsePreviousValue=true")
    fi
  done

  # From here on the change set is known by the id AWS gives it, not by its
  # name: describe, execute and delete all speak of that one change set.
  cs="$(aws cloudformation create-change-set --stack-name "$stack" --change-set-name "apply-$SHA-$(date +%s)" \
    --change-set-type UPDATE --template-body "file://$tpl" \
    --capabilities CAPABILITY_IAM CAPABILITY_NAMED_IAM CAPABILITY_AUTO_EXPAND \
    ${params[@]+--parameters "${params[@]}"} --query Id --output text)"
  [[ "$cs" == arn:* ]] || { cs=""; out "❌ **Not applied:** AWS gave no id for the change set."; out ""; failed=1; continue; }
  # `wait` exits non-zero when the change set FAILED (incl. "no changes"); the classifier reads it.
  aws cloudformation wait change-set-create-complete --stack-name "$stack" --change-set-name "$cs" 2>/dev/null || true
  desc="$(aws cloudformation describe-change-set --stack-name "$stack" --change-set-name "$cs" --output json)"

  rc=0; verdict="$(node infra/cfn-classify.mjs "$stack" - <<<"$desc")" || rc=$?
  table() {
    out "| Action | Resource | Type | Replacement | Changed |"
    out "|---|---|---|---|---|"
    jq -r '.Changes[]?.ResourceChange |
      "| \(.Action) | `\(.LogicalResourceId)` | \(.ResourceType) | \(.Replacement // "-") | \(
        [.Details[]?.Target | select(.Attribute != null) |
          (if .Name then "\(.Attribute).\(.Name)" else .Attribute end)] | unique | join(", ")) |"' <<<"$desc" >> "$REPORT"
    out ""
  }

  case "$rc" in
    3) out "✅ In sync: nothing to apply." ;;
    2) out "⏸️ **Waits for Alex. Nothing applied.**"; out ""; out "$(reasons_md "$verdict")"; out ""; table
       out "To apply it by hand: HANDOFF.md → Infrastructure stacks."
       held=1 ;;
    0)
      n="$(jq -r .changes <<<"$verdict")"
      if (( DRY )); then
        out "🟢 **Would apply $n change(s)**, all in place to resources that exist (dry run, nothing executed)."; out ""; table
      else
        aws cloudformation execute-change-set --stack-name "$stack" --change-set-name "$cs" >/dev/null
        executed=1
        aws cloudformation wait stack-update-complete --stack-name "$stack" 2>/dev/null || true
        after="$(aws cloudformation describe-stacks --stack-name "$stack" --query 'Stacks[0].StackStatus' --output text)"
        if [[ "$after" == "UPDATE_COMPLETE" ]]; then
          out "🟢 **Applied $n change(s)**, all in place to resources that exist."; out ""; table
        else
          out "❌ **The update did not finish: the stack is in state \`$after\`.** CloudFormation rolls a failed update back by itself; read the stack's events. The change that was tried:"
          out ""; table
          failed=1
        fi
      fi ;;
    *) out "❌ **Not applied:** $(jq -r '.reasons | join("; ")' <<<"$verdict" 2>/dev/null || echo "the classifier failed (exit $rc)")"
       failed=1 ;;
  esac

  if (( ! executed )); then
    aws cloudformation delete-change-set --stack-name "$stack" --change-set-name "$cs" >/dev/null 2>&1 || true
  fi
  cs=""
  out ""
done

if (( failed )); then out "**Result:** error. Read the stacks marked ❌ above."
elif (( held )); then out "**Result:** at least one stack waits for Alex. Nothing was applied for it."
else out "**Result:** done."
fi
if (( failed )); then exit 1; fi
if (( held )); then exit 4; fi
exit 0
