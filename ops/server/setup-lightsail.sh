#!/usr/bin/env bash
# Aweborn operations server on Lightsail: what the instance runs at first boot.
# Called as root by the UserData in infra/cloudformation-ops.yml, after the box
# has joined the Tailnet and cloned this repository. Safe to run again.
#
# It installs the programs and an EMPTY Paperclip. It holds no secret and asks
# for none: the company, its secrets and the Drive and calendar sign-ins arrive
# with a restore (infra/restore-ops.sh). It is also run again by hand on the
# live machine to bring it in line with this file.
#
# Replaces history/bootstrap.ps1 and history/setup-wsl.sh, which were for the home server.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "run as root" >&2; exit 1; }

# Root runs this file, so it has to come from a copy that only root can change.
# The agents' copy of the repository (/srv/aweborn/aweborn.org) belongs to the
# user aweborn: an agent running as that user could edit what root runs next.
# So root keeps its own copy, taken from GitHub, and this script goes on from
# there. Everything root reads or installs below comes from that copy ($TRUSTED).
# On the machine afterwards:  sudo aweborn-setup   (updates the copy, runs this)
TRUSTED=/usr/local/lib/aweborn-agents/repo
REPO_URL="${AWEBORN_REPO_URL:-https://github.com/aweborn/aweborn.org}"
if [[ "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)" != "$TRUSTED/ops/server" ]]; then
  install -d -o root -g root -m 755 /usr/local/lib/aweborn-agents
  if [[ -d "$TRUSTED/.git" ]]; then
    git -C "$TRUSTED" pull -q --ff-only
  else
    [[ ! -e "$TRUSTED" ]] || { echo "setup: $TRUSTED exists and is not a repository; refusing" >&2; exit 1; }
    git clone -q "$REPO_URL" "$TRUSTED"
  fi
  echo "setup: continuing from root's own copy of the repository, $TRUSTED at $(git -C "$TRUSTED" rev-parse --short HEAD)"
  exec bash "$TRUSTED/ops/server/setup-lightsail.sh" "$@"
fi

PAPERCLIP_VERSION=2026.1214.0     # the pin. Change it on purpose (ops/server/README.md -> Day to day)
CLAUDE_CODE_VERSION=2.1.354       # the pin: what the live machine runs and what the switch was proven on.
                                  # Unpinned, the rebuilt machine of 2026-12-22 got 2.1.356 by itself.
OPS_USER=aweborn
say() { printf '\n== %s\n' "$*"; }
export DEBIAN_FRONTEND=noninteractive

say "0/7 swap (headroom for installs and for agent runs on 4 GB)"
if ! swapon --show | grep -q /swapfile; then
  [[ -f /swapfile ]] || { fallocate -l 4G /swapfile; chmod 600 /swapfile; mkswap /swapfile; }
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
free -m | head -3

say "1/7 packages"
apt-get install -y git curl ca-certificates jq rclone fuse3 gh age unzip nftables
# A compiler and make. The project's own installs build one native part from source
# (better-sqlite3, in server/sync-service and server/agent-runner). Without these,
# `npm ci` fails for an agent with "not found: make": found on the live machine,
# 2026-12-22, the first time an agent's user ran the project's install there.
apt-get install -y --no-install-recommends build-essential python3
# The AWS command line, for the nightly upload to S3 (ops/server/backup.sh).
# Ubuntu 24.04 has no package for it; this is Amazon's own installer.
if ! command -v aws >/dev/null; then
  tmp="$(mktemp -d)"
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o "$tmp/awscli.zip"
  unzip -q "$tmp/awscli.zip" -d "$tmp" && "$tmp/aws/install" >/dev/null
  rm -rf "$tmp"
fi
aws --version
# A browser, for the checks that look at the running app: scripts/verify/rig/browser.mjs
# starts /usr/bin/google-chrome headless. Ubuntu 24.04 has Chromium only as a snap,
# and a snap does not run for a user whose home is outside /home, which is every
# agent's. So this is Google's own package from Google's apt repository, with its
# signing key tied to that one source.
# Not fatal: a rebuild must not stop because that repository cannot be reached. Without
# it the agents lose only the browser checks, and running this script again tries again.
# A source that did not work is taken away again, so it cannot disturb later apt runs.
# apt-get gets no terminal and `timeout` stays in the foreground: run from a terminal
# without both, apt-get stopped for good at its last step (it resets the terminal, and
# timeout had put it in the background). Found on the live machine, 2026-12-22.
if ! command -v google-chrome >/dev/null; then
  {
    install -d -m 755 /etc/apt/keyrings &&
    curl -fsSL --max-time 60 https://dl.google.com/linux/linux_signing_key.pub -o /etc/apt/keyrings/google-chrome.asc &&
    grep -q 'BEGIN PGP PUBLIC KEY BLOCK' /etc/apt/keyrings/google-chrome.asc &&
    echo 'deb [arch=amd64 signed-by=/etc/apt/keyrings/google-chrome.asc] https://dl.google.com/linux/chrome/deb/ stable main' > /etc/apt/sources.list.d/google-chrome.list &&
    timeout --foreground 300 apt-get update -o DPkg::Lock::Timeout=120 < /dev/null &&
    timeout --foreground 900 apt-get install -y --no-install-recommends -o DPkg::Lock::Timeout=120 google-chrome-stable < /dev/null
  } || true
  if ! command -v google-chrome >/dev/null; then
    rm -f /etc/apt/sources.list.d/google-chrome.list /etc/apt/keyrings/google-chrome.asc
    echo "  browser: NOT installed (the lines above say why); the browser checks will not run until this script gets it"
  fi
fi
# Once installed, Google's package keeps an apt source and a key of its own
# (google-chrome.sources, /usr/share/keyrings/google-chrome.gpg) and removes the list
# written above. What this step fetched to get that far is then no longer used.
if [[ -e /etc/apt/sources.list.d/google-chrome.sources ]]; then
  rm -f /etc/apt/sources.list.d/google-chrome.list /etc/apt/keyrings/google-chrome.asc
fi
echo "  browser: $(google-chrome --version 2>/dev/null || echo none)"
timedatectl set-timezone America/New_York   # timers and logs read in Alex's time

say "2/7 Node.js 24 (Paperclip needs 24.11 or newer)"
if ! node --version 2>/dev/null | grep -q '^v24\.'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node --version

say "3/7 Claude Code (the program each agent runs as)"
command -v claude >/dev/null || npm install -g "@anthropic-ai/claude-code@$CLAUDE_CODE_VERSION"   # after any later npm update of it, run this script again: step 7 puts the switch back
claude --version || true

say "4/7 the agents' user, its folders and its systemd session"
id "$OPS_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$OPS_USER"
mkdir -p /srv/aweborn
chown "$OPS_USER:$OPS_USER" /srv/aweborn
# The two Drive mount points. Once mounted they belong to the user aweborn
# alone and even root may not look at them, so leave a mounted one untouched
# (found on the first run on the live machine, 2026-12-22).
# Not mounted, each is a plain folder, and it is closed to everyone but aweborn
# (700): on a machine whose Drive is not connected yet, or whose mount has
# stopped, an agent's user must not be able to walk in or find what a shared
# agent wrote there meanwhile. The rebuild drill of 2026-12-22 found them open.
for d in /srv/aweborn/drive /srv/aweborn/ops-write; do
  findmnt -n "$d" >/dev/null 2>&1 && continue
  mkdir -p "$d"; chown "$OPS_USER:$OPS_USER" "$d"; chmod 700 "$d"
done
loginctl enable-linger "$OPS_USER"          # its services run with nobody signed in
OPS_UID="$(id -u "$OPS_USER")"
systemctl start "user@$OPS_UID.service"
# Run a command as the agents' user with its systemd session reachable.
# umask 022: Ubuntu gives a new user 002 (group-writable files), and Paperclip's
# installer then refuses its own bundled binary with "Copilot executable has
# unsafe permissions", exiting 1 with no message under npx (first boot, 2026-12-21).
as_ops() { sudo -u "$OPS_USER" -H env XDG_RUNTIME_DIR="/run/user/$OPS_UID" PATH="/home/$OPS_USER/.local/bin:/usr/bin:/bin" bash -lc "umask 022; $*" < /dev/null; }   # no terminal: a prompt fails at once instead of waiting forever

say "5/7 Paperclip $PAPERCLIP_VERSION, bound to the Tailnet address only, sign-in on"
if ! as_ops 'command -v paperclipai' >/dev/null 2>&1; then
  as_ops "npx --yes --registry https://registry.npmjs.org paperclipai@$PAPERCLIP_VERSION install --version $PAPERCLIP_VERSION --yes"
fi
as_ops 'paperclipai --version'
if [[ ! -d "/home/$OPS_USER/.paperclip/instances" ]]; then
  as_ops 'paperclipai onboard --yes --bind tailnet --install-service'
  FRESH_PAPERCLIP=1                                  # nothing can be running yet: step 7 may restart it
fi
SELF="$(tailscale status --json | jq -r '.Self.HostName')"
FQDN="$(tailscale status --json | jq -r '.Self.DNSName' | sed 's/\.$//')"
for h in "$SELF" "$FQDN" aweborn-ops "${FQDN/#$SELF/aweborn-ops}"; do
  as_ops "paperclipai allowed-hostname '$h'" || true
done

say "6/7 units from the repository (installed, NOT started: they need the sign-ins that arrive with a move or a restore)"
UNITS="/home/$OPS_USER/.config/systemd/user"
as_ops "mkdir -p '$UNITS/paperclipai.service.d'"
as_ops "cp $TRUSTED/ops/server/aweborn-drive.service $TRUSTED/ops/server/aweborn-ops-write.service $TRUSTED/ops/server/aweborn-backup.service $TRUSTED/ops/server/aweborn-backup.timer '$UNITS/'"
# Restart Paperclip only when its drop-in is new or changed: a restart ends any run in progress.
if ! as_ops "cmp -s $TRUSTED/ops/server/paperclipai-env.conf '$UNITS/paperclipai.service.d/paperclipai-env.conf'"; then
  as_ops "cp $TRUSTED/ops/server/paperclipai-env.conf '$UNITS/paperclipai.service.d/'"
  as_ops 'systemctl --user daemon-reload'
  as_ops 'paperclipai service restart' || true     # picks up the telemetry-off drop-in
else
  as_ops 'systemctl --user daemon-reload'
fi
as_ops 'paperclipai service status' || true

say "7/7 a Linux user for each agent role, the switch, and the fence (ops/server/README.md -> Separate users)"
# Each role gets its own user, home and copy of the repository. One root-owned
# switch (agent-user/claude-switch.sh), installed where the command "claude"
# already is, starts Claude Code as that user when the run's CLAUDE_CONFIG_DIR is
# /srv/aweborn/agents/<role>/claude. Nothing changes for an agent until that
# variable is set on it in Paperclip.
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/agent-user"
AG=/usr/local/lib/aweborn-agents
groupadd -f aweborn-agents
# Written beside the real file and checked BEFORE it takes its place: a file here
# that does not parse breaks sudo for everyone. (sudo skips names with a dot.)
cat > /etc/sudoers.d/aweborn-agents.new <<'SUDO'
# Paperclip (user aweborn) may start programs as an agent user. Not the reverse.
aweborn ALL=(%aweborn-agents) NOPASSWD:SETENV: ALL
# An agent's user may ask root for a GitHub token: this one script, with no
# arguments, and nothing else (agent-user/github-token.sh). The key stays with root.
%aweborn-agents ALL=(root) NOPASSWD: /usr/local/lib/aweborn-agents/github-token.sh ""
# Stief reads Alex's mail through this one program, run as the user aweborn-gmail,
# which keeps the sign-in and shows only the allowed labels (gmail/gmail-read).
# She runs as aweborn until she has a user of her own; then this line names that user.
aweborn ALL=(aweborn-gmail) NOPASSWD: /usr/local/lib/aweborn-agents/gmail-read
SUDO
chmod 440 /etc/sudoers.d/aweborn-agents.new
visudo -cf /etc/sudoers.d/aweborn-agents.new
mv -f /etc/sudoers.d/aweborn-agents.new /etc/sudoers.d/aweborn-agents
install -d -o root -g root -m 755 /srv/aweborn/agents "$AG" "$AG/real"
new_users=""
for dir in "$TRUSTED"/ops/company/agents/*/; do
  role="$(basename "$dir")"; user="agent-$role"; home="/srv/aweborn/agents/$role"
  [[ "$role" =~ ^[a-z][a-z0-9-]{0,40}$ ]] || { echo "setup: '$role' is not a role name this script will make a user for; refusing" >&2; exit 1; }
  id "$user" >/dev/null 2>&1 || { useradd -d "$home" -M -s /bin/bash -G aweborn-agents "$user"; new_users+=" $user"; }
  usermod -a -G "$user" "$OPS_USER"                 # Paperclip can read and write the agent's files
  # The home belongs to root and is sticky: the agent may add to it but cannot
  # rename or replace the three folders below, which the switch and this script
  # walk into. Each is taken over BEFORE it is looked at, without following a
  # link, so an agent cannot swap one for a link to somewhere else in between.
  #   claude  its Claude Code settings and sessions (the agent writes, Paperclip reads)
  #   run     each run's copies of what Paperclip hands it (Paperclip writes, the agent reads)
  #   tasks   one working folder per task (Paperclip makes them, the agent works in them)
  [[ -L "$home" ]] && { echo "setup: $home is a link; refusing" >&2; exit 1; }
  mkdir -p "$home"; chown root:"$user" "$home"; chmod 3770 "$home"
  for spec in "claude root 2770" "run $OPS_USER 2750" "tasks $OPS_USER 2750"; do
    read -r name owner mode <<< "$spec"; p="$home/$name"
    [[ -e "$p" || -L "$p" ]] || mkdir "$p"
    chown -h "$owner:$user" "$p"
    [[ -d "$p" && ! -L "$p" ]] || { echo "setup: $p is not a plain folder; refusing" >&2; exit 1; }
    chmod "$mode" "$p"
  done
  find "$home/run" -mindepth 1 -maxdepth 1 ! -user "$OPS_USER" -exec rm -rf {} +    # copies left by the first trials
  [[ -d "$home/aweborn.org/.git" ]] || sudo -u "$user" -H git clone -q https://github.com/aweborn/aweborn.org "$home/aweborn.org"
  echo "  $user  home $home  switch on with CLAUDE_CONFIG_DIR=$home/claude"
done

# The switch. Paperclip refuses to resume an agent unless its start-up test
# passes, and that test only ever runs the "claude" it finds on its own PATH,
# never a command set on the agent (found 2026-12-22). So the switch has to BE
# that "claude".
install -o root -g root -m 755 "$SRC/as-agent.sh" "$SRC/watch.sh" "$SRC/check.sh" "$SRC/fence.sh" "$SRC/github-token.sh" "$AG/"
# Root's folder for a GitHub App's settings and key (README -> "GitHub for an agent").
# Empty until an App is made for a role; then <role>.env and <role>.pem go here.
install -d -o root -g root -m 700 /etc/aweborn /etc/aweborn/github-app
# Alex's Gmail, read only, under the labels he allowed (docs/operations/staff-gmail.md).
# Google's read permission covers the whole mailbox, so the sign-in belongs to a user
# of its own that no agent can become: it is in no group but its own, and above all
# not in aweborn-agents, whose members the user aweborn may run anything as. The folder
# is empty until Alex signs in (sudo aweborn-gmail-auth); it is in no backup, on purpose.
id aweborn-gmail >/dev/null 2>&1 || useradd --system -d /var/lib/aweborn-gmail -M -s /usr/sbin/nologin aweborn-gmail
if id -nG aweborn-gmail | tr ' ' '\n' | grep -qx -e aweborn-agents -e "$OPS_USER" -e sudo; then
  echo "setup: aweborn-gmail is in a group it must not be in ($(id -nG aweborn-gmail)); refusing" >&2; exit 1
fi
install -d -o aweborn-gmail -g aweborn-gmail -m 700 /var/lib/aweborn-gmail
install -o root -g root -m 755 "$SRC/../gmail/gmail-read" "$AG/gmail-read"
# The two things root runs by hand later, as commands that start from root's own copy.
cat > /usr/local/sbin/aweborn-setup <<EOF
#!/usr/bin/env bash
# Brings this machine in line with the repository: updates root's own copy, then runs the setup script from it.
set -euo pipefail
[[ \$EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; }
git -C $TRUSTED pull -q --ff-only
exec bash $TRUSTED/ops/server/setup-lightsail.sh "\$@"
EOF
cat > /usr/local/sbin/aweborn-selftest <<EOF
#!/usr/bin/env bash
# The agents' self-test, from root's own copy of the repository:  sudo aweborn-selftest engineering [--quick]
exec bash $TRUSTED/ops/server/agent-user/selftest.sh "\$@"
EOF
cat > /usr/local/sbin/aweborn-gmail-auth <<EOF
#!/usr/bin/env bash
# The one-time read-only sign-in to Alex's Gmail, from root's own copy:  sudo aweborn-gmail-auth <address> [--label aweborn]
exec /usr/bin/python3 -I $TRUSTED/ops/server/gmail/gmail-auth.py "\$@"
EOF
chmod 755 /usr/local/sbin/aweborn-setup /usr/local/sbin/aweborn-selftest /usr/local/sbin/aweborn-gmail-auth
cur="$(command -v claude)"
if [[ -L "$cur" ]]; then                             # npm's own link: keep where it points, take its place
  ln -sfn "$(readlink -f "$cur")" "$AG/real/claude"
elif ! grep -q 'aweborn-agents switch' "$cur"; then
  echo "setup: $cur is neither npm's link nor our switch; leaving it alone" >&2; cur=""
fi
if [[ -n "$cur" ]]; then
  install -o root -g root -m 755 "$SRC/claude-switch.sh" "$AG/switch.new"
  mv -f "$AG/switch.new" "$cur"                      # in one step: no moment without a "claude"
  if ! claude --version >/dev/null 2>&1; then        # never leave the machine without a working claude
    ln -sfn "$(readlink -f "$AG/real/claude")" "$cur"
    echo "setup: the switch did not start Claude Code; put npm's link back at $cur" >&2
  else
    echo "  switch at $cur -> $(readlink -f "$AG/real/claude")  ($(claude --version))"
  fi
fi

# The fence. Paperclip's database answers on this machine, on a port and on a
# socket in /tmp, to anyone who knows its standard password. An agent's user that
# could reach it could read every task and rewrite the other agents' settings.
conf="/home/$OPS_USER/.paperclip/instances/default/db/postgresql.conf"
for _ in $(seq 30); do sudo -u "$OPS_USER" test -f "$conf" && break; sleep 2; done   # a first start takes a moment to make its database
install -o root -g root -m 644 "$SRC/aweborn-agent-fence.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable -q aweborn-agent-fence.service
systemctl restart aweborn-agent-fence.service
echo "  fence: $(nft list table inet aweborn_agents 2>/dev/null | grep -o 'skuid {[^}]*}' || echo 'NO RULE'); socket mode $(stat -c %a /tmp/.s.PGSQL.54329 2>/dev/null || echo 'not there yet')"

# Paperclip's services were started before a new agent user existed, so they are
# not in its group yet and the switch cannot write that agent's folders.
if [[ -n "$new_users" ]]; then
  if [[ -n "${FRESH_PAPERCLIP:-}" ]]; then
    systemctl restart "user@$OPS_UID.service"; echo "  restarted Paperclip's session to join the new groups"
  else
    echo "  NEW USERS:$new_users. When no agent is running, once:  sudo systemctl restart user@$OPS_UID.service"
  fi
fi
# Git for a role that has a GitHub App (README -> "GitHub for an agent"): whose
# name its commits carry, and how git hands GitHub the run's token. Nothing to do
# until /etc/aweborn/github-app/<role>.env exists with BOT_NAME and BOT_ID in it.
for f in /etc/aweborn/github-app/*.env; do
  [[ -f "$f" ]] || continue
  role="$(basename "$f" .env)"; user="agent-$role"
  id "$user" >/dev/null 2>&1 || continue
  bot="$(awk -F= '$1 == "BOT_NAME" { print $2; exit }' "$f")"; bid="$(awk -F= '$1 == "BOT_ID" { print $2; exit }' "$f")"
  [[ "$bot" =~ ^[a-z0-9-]{1,40}\[bot\]$ && "$bid" =~ ^[0-9]{1,20}$ ]] || { echo "  $f: no BOT_NAME and BOT_ID yet; git identity for $user not set"; continue; }
  as_agent_git() { sudo -u "$user" -H git config --global "$@"; }
  as_agent_git user.name "$bot"
  as_agent_git user.email "$bid+$bot@users.noreply.github.com"
  # The token is in GH_TOKEN for the length of a run (as-agent.sh). With no token git gets no answer and the push fails.
  as_agent_git credential.https://github.com.helper '!f() { test "$1" = get && test -n "$GH_TOKEN" && printf "username=x-access-token\npassword=%s\n" "$GH_TOKEN"; }; f'
  echo "  $user commits as $bot and pushes with the token of its run"
done

# The short self-test for every role. It reports; it does not stop a first boot.
for _ in $(seq 30); do curl -fsS -m 2 -o /dev/null "http://$FQDN:3100/api/health" 2>/dev/null && break; sleep 2; done
for dir in "$TRUSTED"/ops/company/agents/*/; do
  PAPERCLIP_API_URL="http://$FQDN:3100" "$SRC/selftest.sh" "$(basename "$dir")" --quick 2>&1 | tail -1 || true
done

echo
echo "Done. Paperclip is on port 3100 of this machine's Tailnet name (Tailnet only)."
