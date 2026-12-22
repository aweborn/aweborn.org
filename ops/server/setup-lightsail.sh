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

PAPERCLIP_VERSION=2026.1214.0     # the pin. Change it on purpose (ops/server/README.md -> Day to day)
OPS_USER=aweborn
REPO=/srv/aweborn/aweborn.org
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
apt-get install -y git curl ca-certificates jq rclone fuse3 gh age unzip
# The AWS command line, for the nightly upload to S3 (ops/server/backup.sh).
# Ubuntu 24.04 has no package for it; this is Amazon's own installer.
if ! command -v aws >/dev/null; then
  tmp="$(mktemp -d)"
  curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-$(uname -m).zip" -o "$tmp/awscli.zip"
  unzip -q "$tmp/awscli.zip" -d "$tmp" && "$tmp/aws/install" >/dev/null
  rm -rf "$tmp"
fi
aws --version
timedatectl set-timezone America/New_York   # timers and logs read in Alex's time

say "2/7 Node.js 24 (Paperclip needs 24.11 or newer)"
if ! node --version 2>/dev/null | grep -q '^v24\.'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
node --version

say "3/7 Claude Code (the program each agent runs as)"
command -v claude >/dev/null || npm install -g @anthropic-ai/claude-code   # after any later npm update of it, run this script again: step 7 puts the switch back
claude --version || true

say "4/7 the agents' user, its folders and its systemd session"
id "$OPS_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$OPS_USER"
mkdir -p /srv/aweborn
chown "$OPS_USER:$OPS_USER" /srv/aweborn
# The two Drive mount points. Once mounted they belong to the user aweborn
# alone and even root may not look at them, so leave a mounted one untouched
# (found on the first run on the live machine, 2026-12-22).
for d in /srv/aweborn/drive /srv/aweborn/ops-write; do
  findmnt -n "$d" >/dev/null 2>&1 && continue
  mkdir -p "$d"; chown "$OPS_USER:$OPS_USER" "$d"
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
fi
SELF="$(tailscale status --json | jq -r '.Self.HostName')"
FQDN="$(tailscale status --json | jq -r '.Self.DNSName' | sed 's/\.$//')"
for h in "$SELF" "$FQDN" aweborn-ops "${FQDN/#$SELF/aweborn-ops}"; do
  as_ops "paperclipai allowed-hostname '$h'" || true
done

say "6/7 units from the repository (installed, NOT started: they need the sign-ins that arrive with a move or a restore)"
UNITS="/home/$OPS_USER/.config/systemd/user"
as_ops "mkdir -p '$UNITS/paperclipai.service.d'"
as_ops "cp $REPO/ops/server/aweborn-drive.service $REPO/ops/server/aweborn-ops-write.service $REPO/ops/server/aweborn-backup.service $REPO/ops/server/aweborn-backup.timer '$UNITS/'"
# Restart Paperclip only when its drop-in is new or changed: a restart ends any run in progress.
if ! as_ops "cmp -s $REPO/ops/server/paperclipai-env.conf '$UNITS/paperclipai.service.d/paperclipai-env.conf'"; then
  as_ops "cp $REPO/ops/server/paperclipai-env.conf '$UNITS/paperclipai.service.d/'"
  as_ops 'systemctl --user daemon-reload'
  as_ops 'paperclipai service restart' || true     # picks up the telemetry-off drop-in
else
  as_ops 'systemctl --user daemon-reload'
fi
as_ops 'paperclipai service status' || true

say "7/7 a Linux user for each agent role (ops/server/README.md -> Separate users; not in use yet)"
# Each role gets its own user, home and copy of the repository. One root-owned
# switch, installed where the command "claude" already is, starts Claude Code as
# that user when the run's CLAUDE_CONFIG_DIR is /srv/aweborn/agents/<role>/claude.
# Nothing changes for an agent until that variable is set on it in Paperclip.
groupadd -f aweborn-agents
cat > /etc/sudoers.d/aweborn-agents <<'SUDO'
# Paperclip (user aweborn) may start programs as an agent user. Not the reverse.
aweborn ALL=(%aweborn-agents) NOPASSWD:SETENV: ALL
SUDO
chmod 440 /etc/sudoers.d/aweborn-agents
visudo -cf /etc/sudoers.d/aweborn-agents
mkdir -p /srv/aweborn/agents
for dir in "$REPO"/ops/company/agents/*/; do
  role="$(basename "$dir")"; user="agent-$role"; home="/srv/aweborn/agents/$role"
  id "$user" >/dev/null 2>&1 || useradd -d "$home" -M -s /bin/bash -G aweborn-agents "$user"
  usermod -a -G "$user" "$OPS_USER"                 # Paperclip can read and write the agent's files
  mkdir -p "$home/claude" "$home/run"                # run: each run's copies of what Paperclip hands it
  chown -R "$user:$user" "$home"
  chmod 2770 "$home" "$home/claude" "$home/run"     # the agent and Paperclip; nobody else
  [[ -d "$home/aweborn.org/.git" ]] || sudo -u "$user" -H git clone -q https://github.com/aweborn/aweborn.org "$home/aweborn.org"
  rm -rf "/usr/local/lib/aweborn-agents/$role" "/usr/local/bin/claude-agent-$role"   # the two earlier per-role launchers
  echo "  $user  home $home  switch on with CLAUDE_CONFIG_DIR=$home/claude"
done

# The switch. Paperclip refuses to resume an agent unless its start-up test
# passes, and that test only ever runs the "claude" it finds on its own PATH,
# never a command set on the agent (found 2026-12-22). So the switch has to BE
# that "claude". It is root-owned: Paperclip runs it before the change of user,
# so a switch an agent could edit would let the agent run programs as Paperclip.
AG=/usr/local/lib/aweborn-agents
cur="$(command -v claude)"
mkdir -p "$AG/real"
if [[ -L "$cur" ]]; then                             # npm's own link: keep where it points, take its place
  ln -sfn "$(readlink -f "$cur")" "$AG/real/claude"
elif ! grep -q 'aweborn-agents switch' "$cur"; then
  echo "setup: $cur is neither npm's link nor our switch; leaving it alone" >&2; cur=""
fi
if [[ -n "$cur" ]]; then
  cat > "$AG/switch.new" <<'WRAP'
#!/bin/bash
# aweborn-agents switch. Made by ops/server/setup-lightsail.sh; edit it there.
# Starts Claude Code. When Paperclip (user aweborn) starts it with
# CLAUDE_CONFIG_DIR=/srv/aweborn/agents/<role>/claude, it runs as the Linux user
# agent-<role> instead; the run's environment (its secrets for this agent) is
# passed through, and files are created so that Paperclip can read them.
real=/usr/local/lib/aweborn-agents/real/claude
case "${CLAUDE_CONFIG_DIR:-}" in
  /srv/aweborn/agents/*/claude)
    if [[ "$(/usr/bin/id -un)" == "aweborn" ]]; then
      role="${CLAUDE_CONFIG_DIR#/srv/aweborn/agents/}"; role="${role%/claude}"; user="agent-$role"
      if [[ ! "$role" =~ ^[a-z0-9-]+$ ]] || ! /usr/bin/id "$user" >/dev/null 2>&1; then
        echo "claude switch: no Linux user for CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR; not starting as aweborn instead" >&2
        exit 78
      fi
      # Paperclip hands Claude Code three paths inside its own home, which the
      # agent's user cannot read: the instructions file, the tool settings and
      # the skills folder. Copy each into the agent's run folder and pass that.
      runs="/srv/aweborn/agents/$role/run"; stage="$runs/$$"; args=(); umask 027
      /usr/bin/find "$runs" -mindepth 1 -maxdepth 1 -mmin +1440 -exec /bin/rm -rf {} + 2>/dev/null
      while (($#)); do
        case "$1" in
          --append-system-prompt-file|--mcp-config|--add-dir)
            if (($# >= 2)) && [[ "$2" == /home/aweborn/* && -e "$2" ]]; then
              dst="$stage/${1#--}/$(/usr/bin/basename "$2")"
              /bin/mkdir -p "$stage/${1#--}" && /bin/cp -rL "$2" "$dst" && /bin/chmod -R g+rX "$stage" \
                || { echo "claude switch: could not copy $2 for $user" >&2; exit 78; }
              args+=("$1" "$dst"); shift 2; continue
            fi ;;
        esac
        args+=("$1"); shift
      done
      # Paperclip also gives each run a private scratch folder in /tmp and points
      # the temporary-file variables at it. Share it with the agent's group.
      keep=()
      for v in TMPDIR TMP TEMP PAPERCLIP_TMPDIR PAPERCLIP_SCRATCH_DIR PAPERCLIP_RUN_SCRATCH_DIR PAPERCLIP_TASK_SCRATCH_DIR; do
        d="${!v:-}"; [[ -n "$d" ]] && keep+=("$v=$d")   # sudo may drop these; hand them over by name
        for t in "${d%/*}" "$d"; do                  # the folder Paperclip made, then the one named
          if [[ "$t" == /tmp/pc-* && -d "$t" && -O "$t" ]]; then
            /bin/chgrp -R "$user" "$t" && /bin/chmod -R g+rwX "$t" && /usr/bin/find "$t" -type d -exec /bin/chmod g+s {} + \
              || { echo "claude switch: could not share $t with $user" >&2; exit 78; }
          fi
        done
      done
      exec /usr/bin/sudo -n --preserve-env -u "$user" -- /usr/bin/env HOME="/srv/aweborn/agents/$role" USER="$user" LOGNAME="$user" "${keep[@]}" /bin/bash -c 'umask 007; exec "$0" "$@"' "$real" "${args[@]}"
    fi ;;
esac
exec "$real" "$@"
WRAP
  chown root:root "$AG/switch.new"; chmod 755 "$AG/switch.new"
  mv -f "$AG/switch.new" "$cur"                      # in one step: no moment without a "claude"
  if ! claude --version >/dev/null 2>&1; then        # never leave the machine without a working claude
    ln -sfn "$(readlink -f "$AG/real/claude")" "$cur"
    echo "setup: the switch did not start Claude Code; put npm's link back at $cur" >&2
  else
    echo "  switch at $cur -> $(readlink -f "$AG/real/claude")  ($(claude --version))"
  fi
fi
chown -R root:root "$AG"

echo
echo "Done. Paperclip is on port 3100 of this machine's Tailnet name (Tailnet only)."
