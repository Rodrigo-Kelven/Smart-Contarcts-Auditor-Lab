#!/usr/bin/env bash
# Painel web ao vivo da chain local: blocos, transacoes, alertas de ataque,
# estado do protocolo e (simulados) validadores. Somente leitura, so em 127.0.0.1.
# Rode em OUTRO terminal, com ./lab/lab.sh ja no ar, e abra http://127.0.0.1:8787
#
# Variaveis: PORT (8545, RPC da Anvil), CHAIN_ID (31337), DASH_PORT (8787).
set -euo pipefail

cd "$(dirname "$0")/../dashboard"
command -v node >/dev/null || { echo "[erro] node nao encontrado (precisa do Node.js 20+)."; exit 1; }
[ -d node_modules ] || { echo "==> Instalando dependencias do painel (npm ci)..."; npm install --silent --no-audit --no-fund; }

export RPC_URL="${RPC_URL:-http://127.0.0.1:${PORT:-8545}}"
exec node server.js
