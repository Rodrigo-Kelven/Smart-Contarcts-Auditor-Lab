#!/usr/bin/env bash
# Expoe o RPC local (Anvil, porta 8545) na internet via HTTPS, para que a
# wallet do seu celular consiga alcancar a chain local.
#
# Use ngrok OU cloudflared (o que voce ja tiver instalado). O script tenta
# ngrok primeiro.
#
# Uso: ./lab/tunnel.sh
set -euo pipefail

if command -v ngrok >/dev/null 2>&1; then
  echo "Abrindo tunel com ngrok..."
  echo "Copie a URL 'https://....ngrok-free.app' que aparecer e use como RPC"
  echo "URL no MetaMask Mobile (Settings > Networks > Add Network)."
  echo
  exec ngrok http 8545
elif command -v cloudflared >/dev/null 2>&1; then
  echo "Abrindo tunel com cloudflared..."
  echo "Copie a URL 'https://*.trycloudflare.com' que aparecer e use como"
  echo "RPC URL no MetaMask Mobile (Settings > Networks > Add Network)."
  echo
  exec cloudflared tunnel --url http://localhost:8545
else
  cat <<'EOF'
Nenhum dos dois foi encontrado: ngrok ou cloudflared.

Instale um deles:
  - ngrok:       https://ngrok.com/download
  - cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/

Depois rode este script de novo.

Alternativa sem instalar nada: se o celular estiver na MESMA rede Wi-Fi do
notebook, voce pode pular o tunel e usar o IP local do notebook direto
(ex.: http://192.168.0.42:8545) como RPC URL no MetaMask -- va em
`ip addr` / `ifconfig` para descobrir o IP, e garanta que o Anvil subiu com
--host 0.0.0.0 (o start-anvil.sh ja faz isso).
EOF
  exit 1
fi
