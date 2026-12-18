# Aweborn operations server: Windows side. Run in PowerShell as administrator.
# Installs WSL2 with Ubuntu and makes Ubuntu start when Alex signs in to Windows.
# Safe to run again. Written 2026-12-18; not yet run on the server.

$ErrorActionPreference = 'Stop'
$Distro = 'Ubuntu-24.04'

# 1. WSL2 + Ubuntu. On a machine without WSL this turns on two Windows
#    features and asks for a restart; run this script again afterwards.
$installed = (wsl.exe --list --quiet 2>$null) -replace "`0", '' | Where-Object { $_ -eq $Distro }
if (-not $installed) {
    Write-Host "Installing WSL2 and $Distro ..."
    wsl.exe --install -d $Distro --no-launch
    Write-Host "If Windows asks to restart, restart, then run this script again."
}

# 2. Keep the Linux machine alive. By default WSL shuts Ubuntu down a few
#    seconds after its last window closes, which would stop the agents.
$wslconfig = Join-Path $env:USERPROFILE '.wslconfig'
if (-not (Test-Path $wslconfig)) {
    Set-Content -Path $wslconfig -Value "[wsl2]`r`nvmIdleTimeout=-1`r`n"
    Write-Host "Wrote $wslconfig (Ubuntu is never shut down for being idle)."
} else {
    Write-Host "$wslconfig already exists; check that it has vmIdleTimeout=-1 under [wsl2]."
}

# 3. Start Ubuntu at sign-in and hold it open with one sleeping process.
$taskName = 'Aweborn - keep Ubuntu running'
$action   = New-ScheduledTaskAction -Execute 'wsl.exe' -Argument "-d $Distro --exec /bin/sh -c `"exec sleep infinity`""
$trigger  = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host "Scheduled task '$taskName' registered."

Write-Host ""
Write-Host "Next: open '$Distro' from the Start menu once, choose a username and password,"
Write-Host "then inside it run:  bash /srv/aweborn/aweborn.org/ops/server/setup-wsl.sh"
Write-Host "(setup-wsl.sh's header says how to get the repository there first)."
