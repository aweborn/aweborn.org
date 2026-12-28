#!/usr/bin/env bash
# A stand-in for the `aws` command, for cfn-apply.test.mjs. It answers the few
# calls infra/cfn-apply.sh makes from files, and writes every call that would
# change something to $FAKE_AWS_LOG. It never talks to AWS.
#   FAKE_AWS_CHANGE_SET   the describe-change-set JSON to answer with
#   FAKE_AWS_LOG          where calls are written, one per line
#   FAKE_AWS_NO_STACK=1   describe-stacks fails (the stack does not exist)
#   FAKE_AWS_DESCRIBE_FAILS=1  describe-change-set fails after the change set was made
#   FAKE_AWS_STATE        the stack's state before the update (default UPDATE_COMPLETE)
#   FAKE_AWS_AFTER        the stack's state after execute-change-set (default UPDATE_COMPLETE)
set -euo pipefail
[[ "${1:-}" == cloudformation ]] || { echo "fake aws: unexpected service: $*" >&2; exit 2; }
cmd="$2"; shift 2
log() { printf '%s %s\n' "$cmd" "$*" >> "$FAKE_AWS_LOG"; }
case "$cmd" in
  validate-template) echo '{}' ;;
  get-template-summary) printf 'HostedZoneId\tBrandNewParameter\n' ;;
  describe-stacks)
    [[ -z "${FAKE_AWS_NO_STACK:-}" ]] || { echo "Stack does not exist" >&2; exit 254; }
    if [[ " $* " == *" --query "* ]]; then
      if grep -q '^execute-change-set' "$FAKE_AWS_LOG" 2>/dev/null; then echo "${FAKE_AWS_AFTER:-UPDATE_COMPLETE}"; else echo "${FAKE_AWS_STATE:-UPDATE_COMPLETE}"; fi
    else
      printf '{"Stacks":[{"StackStatus":"%s","Parameters":[{"ParameterKey":"HostedZoneId","ParameterValue":"Z0"},{"ParameterKey":"StripeSecretKey","ParameterValue":"****"}]}]}\n' "${FAKE_AWS_STATE:-UPDATE_COMPLETE}"
    fi ;;
  create-change-set)
    [[ "$*" == *"--query Id --output text"* ]] || { echo "fake aws: create-change-set without --query Id" >&2; exit 2; }
    id="arn:aws:cloudformation:us-east-1:000000000000:changeSet/fake/$RANDOM$RANDOM"
    log "$* => $id"; echo "$id" ;;
  wait) : ;;
  describe-change-set|execute-change-set|delete-change-set)
    # Every later call has to name the change set by the id create-change-set gave.
    want="$(grep '^create-change-set' "$FAKE_AWS_LOG" | tail -n 1 | sed 's/.* => //')"
    [[ " $* " == *" --change-set-name $want "* ]] || { echo "fake aws: $cmd for another change set than the one created: $*" >&2; exit 2; }
    log "$*"
    if [[ "$cmd" == describe-change-set ]]; then
      [[ -z "${FAKE_AWS_DESCRIBE_FAILS:-}" ]] || { echo "An error occurred (Throttling)" >&2; exit 254; }
      cat "$FAKE_AWS_CHANGE_SET"
    fi ;;
  *) echo "fake aws: unexpected call: cloudformation $cmd $*" >&2; exit 2 ;;
esac
