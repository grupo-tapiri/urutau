#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# URUTAU ERP — LINUX VPS HARDENING (SSH + UFW + ANTI-BYPASS DOCKER + FAIL2BAN)
#
# Protege o host contra varreduras ZMAP, bots de Certificate Transparency,
# forca bruta SSH e bypass de firewall causado pela manipulacao direta de
# iptables pelo Docker daemon.
# ==============================================================================

if [ "$(id -u)" -ne 0 ]; then
  echo "[ERRO] Execute este script como root (sudo bash scripts/vps-hardening-ssh-ufw.sh)." >&2
  exit 1
fi

SSH_PORT="${SSH_PORT:-22}"
ADMIN_SSH_USER="${ADMIN_SSH_USER:-${SUDO_USER:-}}"
EXT_IF="${EXT_IF:-$(ip route show default 2>/dev/null | awk '/default/ {print $5; exit}')}"

if [ -z "${EXT_IF}" ]; then
  echo "[AVISO] Nao foi possivel detectar automaticamente a interface externa (EXT_IF). Defina EXT_IF=eth0 (ou ens3) se necessario." >&2
  EXT_IF="eth0"
fi

echo "=== [1/7] Validando chaves SSH publicas em authorized_keys (Prevencao de Lockout) ==="
key_file_has_pubkey() {
  local f="$1"
  [ -f "${f}" ] && [ -s "${f}" ] && grep -Eq '^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com)[[:space:]]+[A-Za-z0-9+/=]+' "${f}"
}

HAS_AUTH_KEYS=0
if key_file_has_pubkey "/root/.ssh/authorized_keys"; then
  HAS_AUTH_KEYS=1
fi
if [ -n "${ADMIN_SSH_USER}" ] && key_file_has_pubkey "/home/${ADMIN_SSH_USER}/.ssh/authorized_keys"; then
  HAS_AUTH_KEYS=1
fi
for kh in /home/*/.ssh/authorized_keys; do
  if key_file_has_pubkey "${kh}"; then
    HAS_AUTH_KEYS=1
  fi
done

if [ "${HAS_AUTH_KEYS}" -ne 1 ]; then
  echo "[BLOQUEADO] Nenhuma chave SSH publica valida encontrada em ~/.ssh/authorized_keys." >&2
  echo "Adicione sua chave publica (ex.: ssh-ed25519) em /root/.ssh/authorized_keys ou /home/<usuario>/.ssh/authorized_keys antes de rodar este script." >&2
  exit 2
fi
echo "[OK] Chave SSH publica valida confirmada. Prosseguindo com seguranca."

echo "=== [2/7] Auditoria e remocao de contas padrao de imagem ==="
SUSPICIOUS_DEFAULT_USERS=("alpine" "ubuntu-default" "guest" "test")
for usr in "${SUSPICIOUS_DEFAULT_USERS[@]}"; do
  if id "${usr}" >/dev/null 2>&1; then
    echo "[AUDITORIA] Bloqueando e removendo conta padrao detectada: ${usr}"
    passwd -l "${usr}" || true
    usermod -s /usr/sbin/nologin "${usr}" || true
    userdel -r "${usr}" 2>/dev/null || true
  fi
done

echo "=== [3/7] Atualizando e instalando pacotes de seguranca (OpenSSH, UFW, iptables, fail2ban) ==="
if command -v apt-get >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -y
  apt-get install -y openssh-server openssl ufw iptables fail2ban
elif command -v apk >/dev/null 2>&1; then
  apk update
  apk upgrade openssh openssl
  apk add iptables fail2ban || true
fi

echo "=== [4/7] Blindando /etc/ssh/sshd_config (PasswordAuthentication no, PermitRootLogin prohibit-password, PubkeyAuthentication yes) ==="
mkdir -p /etc/ssh/sshd_config.d

# Garante que /etc/ssh/sshd_config principal inclua o drop-in e nao mantenha diretivas permissivas
if [ -f /etc/ssh/sshd_config ]; then
  cp -a /etc/ssh/sshd_config "/etc/ssh/sshd_config.bak.$(date +%Y%m%d%H%M%S)"
  sed -i -E \
    -e 's/^[#[:space:]]*PasswordAuthentication[[:space:]].*/PasswordAuthentication no/' \
    -e 's/^[#[:space:]]*PermitRootLogin[[:space:]].*/PermitRootLogin prohibit-password/' \
    -e 's/^[#[:space:]]*PubkeyAuthentication[[:space:]].*/PubkeyAuthentication yes/' \
    /etc/ssh/sshd_config

  grep -Eq '^PasswordAuthentication[[:space:]]+no' /etc/ssh/sshd_config || echo 'PasswordAuthentication no' >> /etc/ssh/sshd_config
  grep -Eq '^PermitRootLogin[[:space:]]+prohibit-password' /etc/ssh/sshd_config || echo 'PermitRootLogin prohibit-password' >> /etc/ssh/sshd_config
  grep -Eq '^PubkeyAuthentication[[:space:]]+yes' /etc/ssh/sshd_config || echo 'PubkeyAuthentication yes' >> /etc/ssh/sshd_config
fi

cat > /etc/ssh/sshd_config.d/99-urutau-zero-trust.conf <<EOF
# Urutau ERP — Hardening SSH (Somente Chave Publica)
Port ${SSH_PORT}
Protocol 2
PermitRootLogin prohibit-password
PasswordAuthentication no
PermitEmptyPasswords no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PubkeyAuthentication yes
AuthenticationMethods publickey
UsePAM yes
MaxAuthTries 3
LoginGraceTime 25
X11Forwarding no
AllowTcpForwarding no
ClientAliveInterval 300
ClientAliveCountMax 2
EOF

sshd -t

if command -v systemctl >/dev/null 2>&1; then
  systemctl restart sshd 2>/dev/null || systemctl restart ssh
elif command -v rc-service >/dev/null 2>&1; then
  rc-service sshd restart
else
  service ssh restart
fi

echo "=== [5/7] Configurando UFW (default deny incoming, default allow outgoing; apenas 22, 80, 443) ==="
if command -v ufw >/dev/null 2>&1; then
  ufw --force reset
  ufw default deny incoming
  ufw default allow outgoing
  ufw limit "${SSH_PORT}/tcp" comment 'SSH rate-limited'
  ufw allow 80/tcp comment 'HTTP Reverse Proxy (Traefik/Easypanel)'
  ufw allow 443/tcp comment 'HTTPS Reverse Proxy (Traefik/Easypanel)'

  # Bloqueio explicito de portas internas de aplicacao, bancos e message brokers
  ufw deny 3000/tcp
  ufw deny 4001:4011/tcp
  ufw deny 5432/tcp
  ufw deny 5672/tcp
  ufw deny 6379/tcp
  ufw deny 15672/tcp
fi

echo "=== [6/7] Bloqueando bypass de firewall do Docker via chain DOCKER-USER (iptables + /etc/ufw/after.rules) ==="
# 6a. Persistencia no /etc/ufw/after.rules para sobreviver a reloads do UFW e reboots
if [ -f /etc/ufw/after.rules ]; then
  cp -a /etc/ufw/after.rules "/etc/ufw/after.rules.bak.$(date +%Y%m%d%H%M%S)"
  # Remove bloco anterior para manter idempotencia
  sed -i '/# BEGIN URUTAU DOCKER-USER HARDENING/,/# END URUTAU DOCKER-USER HARDENING/d' /etc/ufw/after.rules

  cat >> /etc/ufw/after.rules <<EOF

# BEGIN URUTAU DOCKER-USER HARDENING
*filter
:DOCKER-USER - [0:0]
-A DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
-A DOCKER-USER ! -i ${EXT_IF} -j RETURN
-A DOCKER-USER -i ${EXT_IF} -p tcp -m multiport --dports 80,443 -m conntrack --ctstate NEW,ESTABLISHED,RELATED -j RETURN
-A DOCKER-USER -i ${EXT_IF} -j DROP
COMMIT
# END URUTAU DOCKER-USER HARDENING
EOF
fi

# 6b. Aplicacao imediata na chain DOCKER-USER do iptables em memoria
if command -v iptables >/dev/null 2>&1; then
  iptables -N DOCKER-USER 2>/dev/null || true
  iptables -F DOCKER-USER
  iptables -A DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
  iptables -A DOCKER-USER ! -i "${EXT_IF}" -j RETURN
  iptables -A DOCKER-USER -i "${EXT_IF}" -p tcp -m multiport --dports 80,443 -m conntrack --ctstate NEW,ESTABLISHED,RELATED -j RETURN
  iptables -A DOCKER-USER -i "${EXT_IF}" -j DROP
  echo "[OK] Chain DOCKER-USER blindada na interface externa '${EXT_IF}' (somente 80/443 permitidos para containers)."
fi

if command -v ufw >/dev/null 2>&1; then
  ufw --force enable
  ufw reload
  ufw status verbose
fi

echo "=== [7/7] Configurando e ativando Fail2ban (SSH brute-force + varreduras HTTP /.env /.git) ==="
if command -v fail2ban-client >/dev/null 2>&1; then
  mkdir -p /etc/fail2ban/filter.d /etc/fail2ban/jail.d

  cat > /etc/fail2ban/filter.d/urutau-http-scan.conf <<'EOF'
# Filtro Fail2ban contra varreduras ZMAP e bots buscando .env, .git, .pfx e paineis
[Definition]
failregex = ^<HOST> .* "(GET|POST|HEAD) .*(/\.env|/\.git|/\.htaccess|/\.DS_Store|\.pfx|wp-login\.php|xmlrpc\.php|phpmyadmin).*" (400|403|404)
            ^<HOST> .* "(GET|POST|HEAD) /\..*" (403|404)
ignoreregex =
EOF

  HTTP_LOG_CANDIDATE=""
  for lp in /var/log/traefik/access.log /var/log/nginx/access.log /var/log/caddy/access.log; do
    if [ -f "${lp}" ]; then
      HTTP_LOG_CANDIDATE="${lp}"
      break
    fi
  done

  cat > /etc/fail2ban/jail.d/urutau-hardening.local <<EOF
[DEFAULT]
bantime = 1h
findtime = 10m
maxretry = 5
banaction = ufw
ignoreip = 127.0.0.1/8 ::1

[sshd]
enabled = true
port = ${SSH_PORT}
maxretry = 3
findtime = 10m
bantime = 2h
EOF

  if [ -n "${HTTP_LOG_CANDIDATE}" ]; then
    cat >> /etc/fail2ban/jail.d/urutau-hardening.local <<EOF

[urutau-http-scan]
enabled = true
port = http,https
filter = urutau-http-scan
logpath = ${HTTP_LOG_CANDIDATE}
maxretry = 3
findtime = 5m
bantime = 24h
EOF
    echo "[OK] Jail [urutau-http-scan] ativado monitorando ${HTTP_LOG_CANDIDATE}."
  else
    echo "[INFO] Filtro /etc/fail2ban/filter.d/urutau-http-scan.conf criado (ative logpath do Traefik/Nginx quando configurado)."
  fi

  if command -v systemctl >/dev/null 2>&1; then
    systemctl enable --now fail2ban
    systemctl restart fail2ban
  else
    service fail2ban restart || true
  fi

  fail2ban-client status || true
fi

echo "=== Auditoria pos-hardening concluida com sucesso ==="
echo "Contas com shell interativo ativas:"
awk -F: '($7 !~ /nologin|false|sync|shutdown|halt/) {print " - " $1 " (" $7 ")"}' /etc/passwd
