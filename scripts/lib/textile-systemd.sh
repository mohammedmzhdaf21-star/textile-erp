# Helpers for the systemd-managed Vultr deployment (textile-bots.service).

# True when textile-bots.service owns the bots on this host and no repo PM2 is installed.
textile_systemd_host() {
  local root="$1"
  [[ ! -x "$root/node_modules/.bin/pm2" ]] &&
    command -v systemctl >/dev/null 2>&1 &&
    [[ -f /etc/systemd/system/textile-bots.service ]] &&
    grep -q "$root" /etc/systemd/system/textile-bots.service 2>/dev/null
}

# Run a long-lived command in its own transient systemd unit, so restarting
# textile-bots (KillMode=control-group) does not kill it.
# Usage: textile_detached <unit> <logfile> <cmd...>
textile_detached() {
  local unit="$1" logfile="$2"
  shift 2
  systemctl stop "$unit.service" >/dev/null 2>&1 || true
  systemctl reset-failed "$unit.service" >/dev/null 2>&1 || true
  systemd-run --quiet --collect --unit="$unit" \
    --property="StandardOutput=append:$logfile" \
    --property="StandardError=append:$logfile" \
    --setenv="HOME=${HOME:-/root}" \
    --setenv="PATH=$PATH" \
    --setenv="CAMERA_PORT=${CAMERA_PORT:-3099}" \
    --setenv="CAMERA_HTTPS_SKIP_BOT_RESTART=1" \
    -- "$@" 9>&-
}

# Start the camera HTTPS repair without blocking the caller.
textile_start_camera_repair() {
  local root="$1"
  if pgrep -f "$root/scripts/ensure-camera-https.sh" >/dev/null 2>&1; then
    return 0
  fi
  if textile_systemd_host "$root" && command -v systemd-run >/dev/null 2>&1; then
    textile_detached textile-camera-repair "$root/deploy/ensure-camera-https.log" \
      /bin/bash "$root/scripts/ensure-camera-https.sh" && return 0
  fi
  CAMERA_HTTPS_SKIP_BOT_RESTART=1 nohup bash "$root/scripts/ensure-camera-https.sh" \
    >>"$root/deploy/ensure-camera-https.log" 2>&1 &
}
