#!/usr/bin/env bash
# Painel web ao vivo da rede local: blocos, transacoes, alertas de ataque, estado do
# protocolo e slots/epocas/validadores REAIS (Beacon API). Interativo (abas Pools e Ataques enviam tx com as contas PUBLICAS da mnemonica), so em 127.0.0.1.
# Rode em OUTRO terminal, com a rede no ar (./lab/chain-up.sh), e abra http://127.0.0.1:8787
#
# Variavel: DASH_PORT (8787). RPC, Beacon e chain id vem de ./lab/chain-up.sh (chain.env).
set -euo pipefail

source "$(dirname "$0")/chain-lib.sh"  # RPC_URL, BEACON_URL, CHAIN_ID
cd "$(dirname "$0")/../dashboard"
command -v node >/dev/null || { echo "[erro] node nao encontrado (precisa do Node.js 20+)."; exit 1; }
[ -d node_modules ] || { echo "==> Instalando dependencias do painel (npm ci)..."; npm install --silent --no-audit --no-fund; }

exec node server.js
