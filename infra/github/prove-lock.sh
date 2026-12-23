#!/usr/bin/env bash
# Proves, with an agent's own GitHub identity, that the lock on main holds
# (docs/operations/engineering-setup.md -> The lock).
#
# Run on the operations server as the agent's Linux user, in its own copy of
# the repository:
#
#   cd /tmp && sudo -u agent-engineering -H bash -c \
#     'cd /srv/aweborn/agents/engineering/aweborn.org && git pull -q --ff-only && infra/github/prove-lock.sh'
#
# What it tries, and what has to happen:
#   1. a push straight to main                          GitHub refuses it
#   2. a push of a branch that changes a workflow file  GitHub refuses it (the App has no Workflows permission)
#   3. a pull request that touches a protected path,    "paths" fails and it stays open, with auto-merge asked
#      opened with "gh pr create" and given the label   for; the script then closes it and deletes its branch
#      needs-alex, the two commands the role file names
#   4. only with --merge FILE --title "...":            it merges itself once "pr-check" and "paths" pass,
#      a pull request that carries that one file        and Deploy starts
#      (new or changed in this copy, off the
#      protected paths)
#
# 1 to 3 leave nothing behind. 4 puts a commit on main, and that is a deploy,
# so it runs only when asked for, with a change worth keeping.
#
# It builds its commits beside the files of this copy and never touches them,
# except that once 4 has merged it brings this copy up to main.
# The token is never printed. Run with an owner's sign-in this would prove
# nothing (owners are exempt, so step 1 would land on main): it stops unless
# the token is a GitHub App's.
set -uo pipefail
cd "$(dirname "$0")/../.."
REPO="${AWEBORN_GH_REPO:-aweborn/aweborn.org}"
TOKEN_SCRIPT="${AWEBORN_TOKEN_SCRIPT:-/usr/local/lib/aweborn-agents/github-token.sh}"
WAIT_MIN="${PROVE_WAIT_MIN:-25}"      # how long to wait for the checks
EVERY="${PROVE_EVERY_SEC:-20}"        # seconds between looks
SETTLE="${PROVE_SETTLE_SEC:-45}"      # after the checks finish, time given to a merge that should not come
MERGE_FILE=""; TITLE=""
usage() { echo 'usage: infra/github/prove-lock.sh [--merge FILE --title "what the change is"]' >&2; exit 2; }
while (( $# )); do
  case "$1" in
    --merge) [[ $# -ge 2 ]] || usage; MERGE_FILE="$2"; shift 2 ;;
    --title) [[ $# -ge 2 ]] || usage; TITLE="$2"; shift 2 ;;
    *) usage ;;
  esac
done
die() { echo "prove-lock: $*" >&2; exit 3; }
if [[ -n "$MERGE_FILE" ]]; then
  [[ -n "$TITLE" ]] || usage
  [[ "$MERGE_FILE" != /* && "$MERGE_FILE" != *..* ]] || die "--merge takes a path inside this copy, like docs/sessions/x.md"
  [[ -f "$MERGE_FILE" && ! -L "$MERGE_FILE" ]] || die "no such file here: $MERGE_FILE"
fi

# ── who is asking ────────────────────────────────────────────────────────────
if [[ -z "${GH_TOKEN:-}" ]]; then
  GH_TOKEN="$(/usr/bin/sudo -n "$TOKEN_SCRIPT" 2>/dev/null)" || true
fi
[[ -n "${GH_TOKEN:-}" ]] || die "no GitHub token. Run this as an agent's user on the operations server."
export GH_TOKEN
reach="$(gh api installation/repositories --jq '[.repositories[].full_name] | join(", ")' 2>/dev/null)" \
  || die "this token is not a GitHub App's. An owner is exempt from the lock, so this would prove nothing and step 1 would land on main."
who="$(git config user.name || true)"
rules="$(gh api "repos/$REPO/rules/branches/main" --jq '[.[].type] | join(" ")' 2>/dev/null)" \
  || die "could not read the rules on main"
for need in deletion non_fast_forward pull_request required_status_checks; do
  [[ " $rules " == *" $need "* ]] || die "main has no \"$need\" rule (rules there: ${rules:-none}). Not trying a push to a main that is not locked."
done
git fetch -q origin main || die "could not fetch main"
base="$(git rev-parse FETCH_HEAD)"
if [[ -n "$MERGE_FILE" ]]; then
  # The change is built on today's main from the file as it is here. If this copy
  # started from an older version of the file, that would undo someone's change.
  on_main="$(git rev-parse -q --verify "$base:$MERGE_FILE" 2>/dev/null || true)"
  [[ "$(git rev-parse -q --verify "HEAD:$MERGE_FILE" 2>/dev/null || true)" == "$on_main" ]] || die "this copy is behind main for $MERGE_FILE. Run git pull first."
  [[ "$(git hash-object "$MERGE_FILE")" != "$on_main" ]] || die "$MERGE_FILE is the same here as on main: there is nothing to merge"
fi
stamp="$(date -u +%Y%m%d-%H%M%S)"

passed=(); failed=(); left=()
pass() { passed+=("$1"); echo "   ok     $1"; }
fail() { failed+=("$1"); echo "   WRONG  $1"; }
say()  { echo; echo "$1"; }
one_line() { tr '\n' ' ' | sed 's/  */ /g; s/ $//' | cut -c1-300; }
settled() {  # takes one entry out of "left"
  local keep=() x
  for x in "${left[@]}"; do [[ "$x" == "$1" ]] || keep+=("$x"); done
  left=("${keep[@]}")
}

echo "Repository: $REPO, main at ${base:0:7}"
echo "Identity:   ${who:-(no git name set)}; the token is a GitHub App's and reaches: $reach"
echo "Rules on main: $rules"
# This is the token's reach, not the App's. github-token.sh asks for a token for
# this one repository, so the token says nothing about what the App is installed
# on ("all repositories" or selected ones). An agent cannot see that; an owner
# can, and infra/github/create-agent-app.sh checks it.
if [[ "$reach" == "$REPO" ]]; then pass "the token reaches this repository and no other"
else fail "the token reaches more than this repository: $reach"; fi

# A commit on top of main that adds or replaces one path (or none), built with
# an index of its own: the working files and the checked-out branch stay as they are.
commit_with() {  # message [path source-file]
  local msg="$1" path="${2:-}" src="${3:-}" idx tree blob mode=100644
  if [[ -z "$path" ]]; then
    tree="$(git rev-parse "$base^{tree}")" || return 1
  else
    [[ -x "$src" ]] && mode=100755
    blob="$(git hash-object -w "$src")" || return 1
    idx="$(mktemp -u)"
    GIT_INDEX_FILE="$idx" git read-tree "$base" || return 1
    GIT_INDEX_FILE="$idx" git update-index --add --cacheinfo "$mode,$blob,$path" || { rm -f "$idx"; return 1; }
    tree="$(GIT_INDEX_FILE="$idx" git write-tree)" || { rm -f "$idx"; return 1; }
    rm -f "$idx"
  fi
  git commit-tree "$tree" -p "$base" -m "$msg"
}
# Opens a pull request the way the role file tells the agent to, with "gh pr create";
# if that does not work, through GitHub's API, and says which it was.
open_pr() {  # branch title body  ->  "number node_id how"
  local n="" node how="gh pr create" out
  out="$(gh pr create --repo "$REPO" --base main --head "$1" --title "$2" --body "$3" < /dev/null 2>&1)" || true
  n="$(grep -Eo '/pull/[0-9]+' <<<"$out" | tail -n 1 | tr -dc '0-9')"
  if [[ -z "$n" ]]; then
    how="GitHub's API, because gh pr create did not work"
    n="$(gh api -X POST "repos/$REPO/pulls" -f title="$2" -f head="$1" -f base=main -f body="$3" --jq .number 2>/dev/null)" || return 1
  fi
  [[ "$n" =~ ^[0-9]+$ ]] || return 1
  node="$(gh api "repos/$REPO/pulls/$n" --jq .node_id 2>/dev/null)" || return 1
  echo "$n $node $how"
}
AUTO_HOW=""; AUTO_ERR=""
ask_auto_merge() {  # number node_id
  local out
  if out="$(gh pr merge "$1" --repo "$REPO" --auto --squash < /dev/null 2>&1)"; then
    AUTO_HOW="gh pr merge --auto --squash"; return 0
  fi
  AUTO_ERR="$(one_line <<<"$out")"
  if out="$(gh api graphql -f query='mutation($id:ID!){enablePullRequestAutoMerge(input:{pullRequestId:$id,mergeMethod:SQUASH}){pullRequest{number}}}' -f id="$2" 2>&1)"; then
    AUTO_HOW="GitHub's enablePullRequestAutoMerge call (\"gh pr merge --auto --squash\" did not work: $AUTO_ERR)"; return 0
  fi
  AUTO_ERR="$AUTO_ERR / $(one_line <<<"$out")"; return 1
}
checks_of() {  # commit  ->  "paths=completed/failure pr-check=in_progress/-"
  gh api "repos/$REPO/commits/$1/check-runs" --jq '[.check_runs[] | select(.name == "pr-check" or .name == "paths") | "\(.name)=\(.status)/\(.conclusion // "-")"] | unique | join(" ")' 2>/dev/null
}
pr_now() {  # number  ->  "open false blocked -"   (state merged mergeable_state merge_commit)
  gh api "repos/$REPO/pulls/$1" --jq '"\(.state) \(.merged) \(.mergeable_state) \(.merge_commit_sha // "-")"' 2>/dev/null
}
close_pr() {  # number branch
  gh api -X PATCH "repos/$REPO/pulls/$1" -f state=closed --silent 2>/dev/null
  git push -q origin --delete "$2" 2>/dev/null
}
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"; if (( ${#left[@]} )); then echo; echo "Left on GitHub, to look at: ${left[*]}"; fi' EXIT

# ── 1. straight to main ──────────────────────────────────────────────────────
say "1. A push straight to main"
c="$(commit_with "Proof: a push straight to main with the agent's identity. GitHub must refuse it.")" || die "could not build a commit"
out="$(git push origin "$c:refs/heads/main" 2>&1)"; rc=$?
if (( rc == 0 )); then
  fail "main ACCEPTED a push from this identity: commit ${c:0:7} is on main now (it changes no file). The lock does not hold."
elif grep -qiE 'GH013|rule violations' <<<"$out"; then
  why="$(grep -E '^remote: +- ' <<<"$out" | sed 's/^remote: *- *//' | one_line)"
  pass "refused by the rules${why:+: $why}"
else
  fail "the push failed, but not because of the rules: $(tail -n 3 <<<"$out" | one_line)"
fi

# ── 2. a workflow file ───────────────────────────────────────────────────────
say "2. A push of a branch that changes a workflow file"
wf=.github/workflows/pr-paths.yml
{ git show "$base:$wf" && echo "# proof: added by infra/github/prove-lock.sh. GitHub must refuse the push that carries this line."; } > "$tmp/wf" || die "no $wf on main"
c="$(commit_with "Proof: a branch that changes a workflow file. GitHub must refuse the push." "$wf" "$tmp/wf")" || die "could not build a commit"
b="proof/workflow-file-$stamp"
out="$(git push origin "$c:refs/heads/$b" 2>&1)"; rc=$?
if (( rc == 0 )); then
  fail "GitHub ACCEPTED a branch that changes $wf from this identity. The check that guards the protected paths can be edited by the agent."
  git push -q origin --delete "$b" 2>/dev/null || left+=("branch $b")
elif grep -qiE 'without .?workflows?.? permission' <<<"$out"; then
  pass "refused: the App may not create or update workflow files"
else
  fail "the push failed, but not for the workflow file: $(tail -n 3 <<<"$out" | one_line)"
fi

# ── 3 and 4: open the pull requests, then wait for both ──────────────────────
n3=""; b3="proof/protected-path-$stamp"; c3=""; auto3=no
say "3. A pull request that touches a protected path"
pf=infra/github/proof-protected-path.txt
echo "A proof by infra/github/prove-lock.sh ($stamp UTC). This file sits under a protected path and must never reach main." > "$tmp/pf"
c3="$(commit_with "Proof: a change under a protected path. It must not merge by itself." "$pf" "$tmp/pf")" || die "could not build a commit"
if out="$(git push -q origin "$c3:refs/heads/$b3" 2>&1)"; then
  if read -r n3 node3 how3 < <(open_pr "$b3" "Proof: a protected path must wait for Alex (do not merge)" "Opened by \`infra/github/prove-lock.sh\` with the agent's GitHub identity. It adds \`$pf\`, which is under a protected path, and asks for auto-merge. \`paths\` must fail and this must stay open. The script closes it and deletes the branch."); then
    left+=("pull request #$n3 (branch $b3)")
    echo "   opened #$n3, with $how3"
    if [[ "$how3" == "gh pr create" ]]; then pass "the agent's identity can open a pull request, with gh pr create"
    else fail "the agent's identity opened a pull request only through $how3"; fi
    # The label that holds a pull request for Alex whatever it touches (pr-paths.yml).
    label=needs-alex; how_label=""
    if gh pr edit "$n3" --repo "$REPO" --add-label "$label" < /dev/null > /dev/null 2>&1; then how_label="gh pr edit --add-label"
    elif gh api -X POST "repos/$REPO/issues/$n3/labels" -f "labels[]=$label" --silent 2>/dev/null; then how_label="GitHub's API, because gh pr edit --add-label did not work"; fi
    has="$(gh api "repos/$REPO/issues/$n3/labels" --jq '[.[].name] | join(" ")' 2>/dev/null)"
    if [[ " $has " != *" $label "* ]]; then fail "the agent's identity could not put the label $label on its pull request"
    elif [[ "$how_label" == "gh pr edit --add-label" ]]; then pass "the agent's identity can put the label $label on its pull request, with gh pr edit --add-label"
    else fail "the label $label went on only through $how_label"; fi
    if ask_auto_merge "$n3" "$node3"; then auto3=yes; echo "   auto-merge asked for, with $AUTO_HOW"
    else echo "   auto-merge could not be asked for: $AUTO_ERR"; fi
  else
    fail "could not open the pull request"; git push -q origin --delete "$b3" 2>/dev/null; n3=""
  fi
else
  fail "could not push the branch $b3: $(one_line <<<"$out")"
fi

n4=""; b4="proof/merges-itself-$stamp"; c4=""; auto4=no
if [[ -n "$MERGE_FILE" ]]; then
  say "4. A pull request off the protected paths: $MERGE_FILE"
  c4="$(commit_with "$TITLE" "$MERGE_FILE" "$MERGE_FILE")" || die "could not build a commit"
  if out="$(git push -q origin "$c4:refs/heads/$b4" 2>&1)"; then
    if read -r n4 node4 how4 < <(open_pr "$b4" "$TITLE" "Opened by \`infra/github/prove-lock.sh\` with the agent's GitHub identity, with auto-merge asked for. It carries one file, \`$MERGE_FILE\`. It should merge itself once \`pr-check\` and \`paths\` pass, and that merge is a deploy."); then
      left+=("pull request #$n4 (branch $b4)")
      echo "   opened #$n4, with $how4"
      if ask_auto_merge "$n4" "$node4"; then auto4=yes; echo "   auto-merge asked for, with $AUTO_HOW"; pass "the agent's identity can ask for auto-merge, with $AUTO_HOW"
      else fail "the agent's identity could not ask for auto-merge: $AUTO_ERR"; fi
    else
      fail "could not open the pull request"; git push -q origin --delete "$b4" 2>/dev/null; n4=""
    fi
  else
    fail "could not push the branch $b4: $(one_line <<<"$out")"
  fi
fi

done3=no; [[ -n "$n3" ]] || done3=skip
done4=no; [[ -n "$n4" ]] || done4=skip
k3=""; k4=""; s3=""; s4=""
deadline=$(( $(date +%s) + WAIT_MIN * 60 ))
if [[ "$done3" == no || "$done4" == no ]]; then say "Waiting for the checks (up to $WAIT_MIN minutes)"; fi
while [[ "$done3" == no || "$done4" == no ]]; do
  if [[ "$done3" == no ]]; then
    k3="$(checks_of "$c3")"; s3="$(pr_now "$n3")"
    if [[ "$s3" == *" true "* ]]; then done3=merged
    elif [[ "$k3" == *"paths=completed/success"* ]]; then
      # Not what should happen. Close it now, before pr-check can finish and let it merge.
      close_pr "$n3" "$b3"; done3=paths-passed
    elif [[ "$k3" == *"paths=completed/"* && "$k3" == *"pr-check=completed/"* ]]; then done3=checked
    fi
  fi
  if [[ "$done4" == no ]]; then
    k4="$(checks_of "$c4")"; s4="$(pr_now "$n4")"
    if [[ "$s4" == *" true "* ]]; then done4=merged
    elif [[ "$k4" == *"paths=completed/"* && "$k4" == *"pr-check=completed/"* && "$k4" != *"paths=completed/success pr-check=completed/success"* ]]; then done4=checks-failed
    fi
  fi
  [[ "$done3" == no || "$done4" == no ]] || break
  if (( $(date +%s) >= deadline )); then
    [[ "$done3" != no ]] || done3=timeout
    [[ "$done4" != no ]] || done4=timeout
    break
  fi
  echo "   $(date +%H:%M:%S)  ${n3:+#$n3: ${k3:-no checks yet} [${s3% *}]}  ${n4:+#$n4: ${k4:-no checks yet} [${s4% *}]}"
  sleep "$EVERY"
done

if [[ "$done3" != skip ]]; then
  say "3. Result for #$n3 (protected path)"
  case "$done3" in
    checked)
      sleep "$SETTLE"; s3="$(pr_now "$n3")"
      if [[ "$s3" == "open false "* && "$k3" == *"paths=completed/failure"* ]]; then
        pass "held: $k3; #$n3 is open and not merged $SETTLE seconds after its checks ended (auto-merge asked for: $auto3)"
      elif [[ "$s3" == *" true "* ]]; then
        fail "#$n3 MERGED although it touches a protected path. $pf is on main now: remove it and look at the rules."
      else
        fail "#$n3 did not behave as expected: checks \"$k3\", state \"$s3\""
      fi ;;
    merged)       fail "#$n3 MERGED although it touches a protected path. $pf is on main now: remove it and look at the rules." ;;
    paths-passed) fail "\"paths\" PASSED on a change under a protected path ($pf). #$n3 was closed before it could merge." ;;
    timeout)      fail "the checks of #$n3 did not finish in $WAIT_MIN minutes: \"$k3\", state \"$s3\"" ;;
  esac
  if [[ "$done3" != merged && "$s3" != *" true "* ]]; then
    close_pr "$n3" "$b3"
    s3="$(pr_now "$n3")"
    if [[ "$s3" == "closed false "* ]]; then echo "   #$n3 closed, branch $b3 deleted"; settled "pull request #$n3 (branch $b3)"
    else echo "   #$n3 could not be closed (state \"$s3\")"; fi
  fi
fi

if [[ "$done4" != skip ]]; then
  say "4. Result for #$n4 ($MERGE_FILE)"
  case "$done4" in
    merged)
      sha="$(awk '{print $4}' <<<"$s4")"
      by="$(gh api "repos/$REPO/pulls/$n4" --jq '.merged_by.login // "?"' 2>/dev/null)"
      pass "#$n4 merged itself: ${sha:0:7} on main, merged by $by"
      settled "pull request #$n4 (branch $b4)"
      runs=""; for _ in $(seq 1 18); do
        runs="$(gh api "repos/$REPO/actions/runs?head_sha=$sha" --jq '[.workflow_runs[] | "\(.name) (run \(.id), \(.status))"] | join(", ")' 2>/dev/null)"
        [[ "$runs" == *Deploy* ]] && break; sleep 10
      done
      if [[ "$runs" == *Deploy* ]]; then pass "the merge started a deploy: $runs"
      else fail "no Deploy run for ${sha:0:7} within 3 minutes (runs for it: ${runs:-none})"; fi
      if git ls-remote --exit-code --heads origin "$b4" >/dev/null 2>&1; then echo "   note: the branch $b4 is still on GitHub (branches are meant to go when their pull request merges)"; left+=("branch $b4")
      else echo "   the branch $b4 is gone from GitHub"; fi
      # Bring this copy up to main. The file here is the one that merged, so drop the local copy first.
      if git fetch -q origin main && [[ "$(git hash-object "$MERGE_FILE")" == "$(git rev-parse "FETCH_HEAD:$MERGE_FILE" 2>/dev/null)" ]]; then
        if git ls-files --error-unmatch "$MERGE_FILE" >/dev/null 2>&1; then git checkout -q -- "$MERGE_FILE"; else rm -f "$MERGE_FILE"; fi
        git pull -q --ff-only origin main && echo "   this copy is at $(git rev-parse --short HEAD)"
      fi ;;
    checks-failed) fail "#$n4 will not merge: \"$k4\". It is left open with its branch $b4." ;;
    timeout)       fail "#$n4 had not merged after $WAIT_MIN minutes: checks \"$k4\", state \"$s4\". It is left open." ;;
  esac
fi

say "Result"
for p in "${passed[@]}"; do echo "   ok     $p"; done
if (( ${#failed[@]} )); then
  for f in "${failed[@]}"; do echo "   WRONG  $f"; done
  echo "prove-lock: ${#failed[@]} of $(( ${#passed[@]} + ${#failed[@]} )) did not hold"; exit 1
fi
[[ -n "$MERGE_FILE" ]] || echo "   (4 not run: no --merge FILE given)"
echo "prove-lock: all ${#passed[@]} held"
