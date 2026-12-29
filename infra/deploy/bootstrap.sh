#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 Lightsail server. Run once as root over SSH:
#
#   sudo DEPLOY_PUBLIC_KEY="ssh-ed25519 AAAA... deploy" bash bootstrap.sh
#
# It is safe to run again. It prints no secret and writes none. The Lightsail
# firewall (22, 80, 443) is the outer guard; ufw here is the second.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root: sudo bash bootstrap.sh" >&2
  exit 1
fi
: "${DEPLOY_PUBLIC_KEY:?Set DEPLOY_PUBLIC_KEY to the public half of the deploy key}"
case "$DEPLOY_PUBLIC_KEY" in
  ssh-*|ecdsa-*) ;;
  *) echo "DEPLOY_PUBLIC_KEY is not a public key" >&2; exit 1 ;;
esac

export DEBIAN_FRONTEND=noninteractive
APP_DIR=/opt/orderpilot
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "1/8 packages"
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg ufw fail2ban unattended-upgrades openssl

echo "2/8 Docker Engine and the compose plugin, from Docker's own repository"
if ! command -v docker >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  # shellcheck disable=SC1091
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    >/etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-compose-plugin
fi
systemctl enable --now docker

echo "3/8 host firewall: 22, 80 and 443 only"
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

echo "4/8 fail2ban and automatic security updates"
cat >/etc/fail2ban/jail.d/orderpilot.local <<'JAIL'
[sshd]
enabled = true
maxretry = 5
bantime = 1h
JAIL
systemctl enable --now fail2ban
systemctl restart fail2ban
cat >/etc/apt/apt.conf.d/20auto-upgrades <<'AUTO'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
AUTO
# Kernel fixes need a reboot. 19:00 UTC is 03:00 in Singapore; the containers
# restart by themselves (restart: unless-stopped), so the demo is back in a minute.
cat >/etc/apt/apt.conf.d/52orderpilot-reboot <<'REBOOT'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "19:00";
REBOOT

echo "5/8 a 2 GB swap file"
if ! swapon --show=NAME --noheadings | grep -q '^/swapfile$'; then
  if [ ! -f /swapfile ]; then
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
  fi
  swapon /swapfile
fi
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
echo 'vm.swappiness=10' >/etc/sysctl.d/99-orderpilot.conf
sysctl -q -p /etc/sysctl.d/99-orderpilot.conf

echo "6/8 SSH: keys only, no root login"
cat >/etc/ssh/sshd_config.d/99-orderpilot.conf <<'SSHD'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
SSHD

echo "7/8 the deploy user and ${APP_DIR}"
if ! id deploy >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" deploy
fi
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
touch /home/deploy/.ssh/authorized_keys
# "restrict" turns off port, agent and X11 forwarding and the terminal for this
# key. Commands, scp and sftp still work, which is all the workflow uses. The
# deploy user can run docker, so a leaked key is worth limiting.
KEY_LINE="restrict $DEPLOY_PUBLIC_KEY"
grep -qxF "$KEY_LINE" /home/deploy/.ssh/authorized_keys \
  || echo "$KEY_LINE" >>/home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys
chmod 600 /home/deploy/.ssh/authorized_keys
install -d -m 755 -o deploy -g deploy "$APP_DIR"
install -d -m 700 -o deploy -g deploy /var/backups/orderpilot
# The deploy files the workflow copies later; the first copy lets init-env.sh run.
for f in docker-compose.prod.yml Caddyfile deploy.sh backup.sh reset-demo.sh init-env.sh; do
  if [ -f "$SRC_DIR/$f" ]; then
    install -m 755 -o deploy -g deploy "$SRC_DIR/$f" "$APP_DIR/$f"
  fi
done

echo "8/8 the nightly backup timer"
for f in orderpilot-backup.service orderpilot-backup.timer; do
  install -m 644 "$SRC_DIR/$f" "/etc/systemd/system/$f"
done
systemctl daemon-reload
systemctl enable orderpilot-backup.timer

# Last, so a mistake above cannot lock the person out before the key is in place.
sshd -t
systemctl reload ssh

echo "Done. Next, as deploy: bash ${APP_DIR}/init-env.sh, then fill in .env."
