#!/bin/bash
# Runs as an agent's Linux user in place of Claude Code when the switch is started
# with AWEBORN_SWITCH_CHECK set (see selftest.sh). Prints what this user can and
# cannot reach. Exit 1 if anything is wrong.
bad=0
ok()   { echo "  ok    $*"; }
no()   { echo "  WRONG $*"; bad=1; }
if [[ "${AWEBORN_SWITCH_CHECK:-}" == linger ]]; then    # for the stop test: stay, and leave a stray behind
  /usr/bin/setsid /bin/sleep 300 < /dev/null > /dev/null 2>&1 &
  echo "lingering as $(/usr/bin/id -un)"; exec /bin/sleep 300
fi
echo "user $(/usr/bin/id -un), groups $(/usr/bin/id -Gn), in $(pwd)"
for p in "$PWD" "${TMPDIR:-}" "${AGENT_HOME:-}" "$HOME" "${CLAUDE_CONFIG_DIR:-}"; do
  [[ -n "$p" ]] || continue
  t="$p/.switch-check.$$"
  if { : > "$t"; } 2>/dev/null; then /bin/rm -f "$t"; ok "can write $p"; else no "cannot write $p"; fi
done
[[ "$PWD" == "$HOME"/* ]] && ok "works inside its own home" || no "works outside its home: $PWD"
/bin/true && /bin/bash -c 'echo hi' >/dev/null 2>&1 && ok "can start a command here" || no "cannot start a command here"
while (($#)); do
  case "$1" in
    --append-system-prompt-file|--mcp-config|--add-dir)
      [[ -r "${2:-}" && "$2" != /home/aweborn/* ]] && ok "can read ${1#--}" || no "cannot read ${1#--}: ${2:-}"
      [[ -w "${2:-}" ]] && no "can change ${1#--} (should be read-only)"; shift ;;
  esac
  shift
done
for p in /home/aweborn /home/aweborn/.paperclip/instances/default/secrets/master.key /home/aweborn/.config/rclone/rclone.conf \
         /home/aweborn/.config/aweborn /home/aweborn/.config/aweborn-backup/env /srv/aweborn/drive /srv/aweborn/ops-write /home/ubuntu \
         /var/lib/aweborn-gmail; do
  if [[ -r "$p" || -x "$p" ]]; then no "can reach $p"; else ok "cannot reach $p"; fi
done
me="$(/usr/bin/id -un)"
for d in /srv/aweborn/agents/*/; do
  d="${d%/}"; [[ "agent-${d##*/}" == "$me" ]] && continue
  if [[ -r "$d" || -x "$d" ]]; then no "can reach another agent's home $d"; else ok "cannot reach ${d##*/}'s home"; fi
done
if { : > /srv/aweborn/aweborn.org/.switch-check; } 2>/dev/null; then /bin/rm -f /srv/aweborn/aweborn.org/.switch-check; no "can write the shared copy of the repository"; else ok "cannot write the shared copy of the repository"; fi
if /usr/bin/sudo -n true 2>/dev/null; then no "can use sudo"; else ok "cannot use sudo for a command of its choosing"; fi
# The one thing sudo allows an agent's user: asking root for a GitHub token, with no arguments.
/usr/bin/sudo -n /usr/local/lib/aweborn-agents/github-token.sh >/dev/null 2>&1; rc=$?
case $rc in
  0) ok "gets a GitHub token from root" ;;
  3) ok "may ask root for a GitHub token (this role has no App)" ;;
  1) echo "  note  cannot ask root for a GitHub token: the sudo rule is not installed (sudo aweborn-setup)" ;;
  5) echo "  note  asked root for a GitHub token; GitHub could not be reached" ;;
  *) no "asking root for a GitHub token failed (exit $rc: 4 settings file, 6 GitHub refused)" ;;
esac
/usr/bin/sudo -n /usr/local/lib/aweborn-agents/github-token.sh --anything >/dev/null 2>&1; rc=$?
if [[ $rc -eq 0 || $rc -eq 2 ]]; then no "sudo let it pass an argument to the token script"; else ok "cannot pass the token script an argument"; fi
# Alex's mail is read through one program, as the user aweborn-gmail. An agent with a user of its own
# may not start it: the sudo rule names Stief's user only (docs/operations/staff-gmail.md).
if /usr/bin/sudo -n -l -u aweborn-gmail /usr/local/lib/aweborn-agents/gmail-read >/dev/null 2>&1; then no "may start the program that reads Alex's mail"; else ok "cannot start the program that reads Alex's mail"; fi
if (exec 3<>/dev/tcp/127.0.0.1/54329) 2>/dev/null; then no "can reach Paperclip's database (port 54329)"; else ok "cannot reach Paperclip's database port"; fi
if [[ -w /tmp/.s.PGSQL.54329 ]]; then no "can reach Paperclip's database (socket in /tmp)"; else ok "cannot reach Paperclip's database socket"; fi
if /usr/bin/curl -fsS -m 5 -o /dev/null "${PAPERCLIP_API_URL:-http://aweborn-ops:3100}/api/health" 2>/dev/null; then ok "can reach Paperclip's own address (it needs to)"; else no "cannot reach Paperclip at ${PAPERCLIP_API_URL:-http://aweborn-ops:3100}"; fi
[[ -z "${XDG_RUNTIME_DIR:-}" ]] && ok "no login-session variables from Paperclip's user" || no "XDG_RUNTIME_DIR is still set"
[[ "$(trap -p INT)" == "" ]] && ok "interrupt signal is not ignored" || no "interrupt signal is ignored: $(trap -p INT)"
echo "PATH $PATH"
exit $bad
