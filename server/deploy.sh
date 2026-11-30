#!/usr/bin/env bash
# 宠粉自动化服务端 · 一键部署（Ubuntu 22.04 / 24.04）
# 用法：sudo bash deploy.sh <你的域名>   （没有域名就先跑：sudo bash deploy.sh 47.93.143.106）
set -euo pipefail

DOMAIN="${1:-}"
APP_DIR=/opt/chongfen
SITE_DIR=/var/www/chongfen
PORT=8787

echo "==> 1/6 安装依赖"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ca-certificates nginx git
if ! command -v node >/dev/null 2>&1; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y -qq nodejs
fi
node -v

echo "==> 2/6 准备目录"
mkdir -p "$APP_DIR" /etc/chongfen
cp -f chongfen-server.mjs "$APP_DIR"/
if [ ! -f "$SITE_DIR/index.html" ]; then
  rm -rf "$SITE_DIR"
  git clone --depth 1 https://github.com/1echo2026/bakery-pro.git "$SITE_DIR" ||
    (apt-get install -y -qq git && git clone --depth 1 https://github.com/1echo2026/bakery-pro.git "$SITE_DIR")
fi
mkdir -p "$SITE_DIR"
if [ ! -f /etc/chongfen/env ]; then
  cat > /etc/chongfen/env <<'EOF'
# 服务端配置，改完 restart 生效：systemctl restart chongfen
DEEPSEEK_API_KEY=
UNLOCK_PASSWORD=
DEFAULT_MODEL=deepseek-chat
AUDIT_START=
AUDIT_END=
AUDIT_MIN_AMOUNT=999
AUDIT_PEAK_AMOUNT=20000
AUDIT_MAX_DRAWS=1
FEISHU_APP_ID=
FEISHU_APP_SECRET=
FEISHU_APP_TOKEN=
FEISHU_TABLE_ID=
EOF
fi
chmod 600 /etc/chongfen/env
chown root:root /etc/chongfen/env

echo "==> 3/6 systemd 服务"
cat > /etc/systemd/system/chongfen.service <<'EOF'
[Unit]
Description=Chongfen automation API
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/chongfen
ExecStart=/usr/bin/env node /opt/chongfen/chongfen-server.mjs
Restart=always
RestartSec=3
Environment=PORT=8787
Environment=HOST=127.0.0.1

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable chongfen
systemctl restart chongfen

echo "==> 4/6 Nginx 站点"
cat > /etc/nginx/sites-available/chongfen <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name ${DOMAIN:-_};

    root ${SITE_DIR};
    index index.html;

    location / {
        try_files \$uri \$uri/ /index.html;
    }

    location /api/ {
        proxy_pass http://127.0.0.1:${PORT}/api/;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_read_timeout 120s;
    }

    client_max_body_size 8m;
}
EOF
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/chongfen /etc/nginx/sites-enabled/chongfen
nginx -t
systemctl reload nginx

echo "==> 5/6 HTTPS（有域名才签证书）"
if [[ "$DOMAIN" == *.* && ! "$DOMAIN" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  apt-get install -y -qq certbot python3-certbot-nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN" --redirect || \
    echo "!! 证书签发失败，先用 http 访问，确认域名解析与 80 端口已放行"
fi

echo "==> 6/6 自检"
sleep 2
curl -s "http://127.0.0.1:${PORT}/api/health" || true
echo
echo "完成。健康检查：curl http://127.0.0.1:${PORT}/api/health"
echo "日志：journalctl -u chongfen -f"
echo "改配置：vim /etc/chongfen/env && systemctl restart chongfen"
