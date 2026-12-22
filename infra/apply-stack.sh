#!/usr/bin/env bash
# Applies a template change to the two stacks that hold no machine and nothing
# an update could replace: aweborn-ci (the roles GitHub Actions use) and
# aweborn-backups (bucket kept by its policy, IAM, the backup alarm).
# Shows what would change with infra/cfn-preview.sh, asks once, then applies.
#
#   AWS_PROFILE=aweborn infra/apply-stack.sh aweborn-ci aweborn-backups
#
# It refuses when the preview shows a resource being REPLACED. Every other stack
# has its own script and guards (HANDOFF.md -> Infrastructure stacks).
set -euo pipefail
cd "$(dirname "$0")/.."
. infra/ops-common.sh
template_for() {
  case "$1" in
    aweborn-ci)      echo infra/cloudformation-ci.yml ;;
    aweborn-backups) echo infra/cloudformation-backups.yml ;;
    *) return 1 ;;
  esac
}
(( $# )) || die "which stacks? For example: infra/apply-stack.sh aweborn-ci aweborn-backups"
for s in "$@"; do
  template_for "$s" >/dev/null || die "$s is not a stack this script applies (only aweborn-ci and aweborn-backups)"
done
need_account

say "what would change (a preview; nothing is applied yet)"
rc=0; infra/cfn-preview.sh "$@" || rc=$?
case "$rc" in
  0) echo "Nothing to apply: these stacks already match the repository."; exit 0 ;;
  3) ;;                                            # changes pending, all in place
  2) die "the preview shows a resource being REPLACED. Nothing was applied; read the preview above." ;;
  *) die "the preview failed (exit $rc). Nothing was applied." ;;
esac
read -r -p 'Type "apply" to apply the changes above: ' ok
[[ "$ok" == apply ]] || { echo "Nothing changed."; exit 0; }
for s in "$@"; do
  say "applying $s"
  aws cloudformation deploy --stack-name "$s" --template-file "$(template_for "$s")" \
    --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset
done
echo
echo "Done. The check runs again by itself on the next push, or now:  gh workflow run infra.yml"
