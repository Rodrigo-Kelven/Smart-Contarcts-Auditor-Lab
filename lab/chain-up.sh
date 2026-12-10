#!/usr/bin/env bash
# Sobe a rede Ethereum local multi-node (PoS) definida em lab/network.yaml e grava
# os enderecos em ~/.cache/blockchain-security-lab/chain.env (lido pelos demais
# scripts). Requer Docker e Kurtosis (https://docs.kurtosis.com/install).
#
# Uso: ./lab/chain-up.sh      Para derrubar: ./lab/chain-down.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin:$HOME/.local/bin"
ENCLAVE="${ENCLAVE:-lab-chain}"
ENV_FILE="${XDG_CACHE_HOME:-$HOME/.cache}/blockchain-security-lab/chain.env"

command -v kurtosis >/dev/null || { echo "[erro] 'kurtosis' nao encontrado. Instale: https://docs.kurtosis.com/install"; exit 1; }
docker info >/dev/null 2>&1 || { echo "[erro] Docker nao esta rodando."; exit 1; }

kurtosis engine start >/dev/null
kurtosis run github.com/ethpandaops/ethereum-package --enclave "$ENCLAVE" --args-file lab/network.yaml >/dev/null

# Descobre as portas publicadas no host (a Kurtosis as sorteia a cada subida).
INSPECT="$(kurtosis enclave inspect "$ENCLAVE")"   # em variavel: awk+exit num pipe derruba o pipefail
svc() { awk -v p="$1" '$2 ~ p {print $2; exit}' <<<"$INSPECT"; }
port() { kurtosis port print "$ENCLAVE" "$1" "$2" 2>/dev/null | sed 's#^http://##' || true; }
EL="$(svc '^el-1-')"; CL="$(svc '^cl-1-')"
RPC="http://$(port "$EL" rpc)"
BEACON="http://$(port "$CL" http)"
DORA="$(port dora http)"

for _ in $(seq 1 60); do cast block-number --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 1; done
CHAIN_ID="$(cast chain-id --rpc-url "$RPC")"

mkdir -p "$(dirname "$ENV_FILE")"
cat >"$ENV_FILE" <<EOF
RPC_URL=$RPC
BEACON_URL=$BEACON
CHAIN_ID=$CHAIN_ID
DORA_URL=${DORA:+http://$DORA}
EOF

echo "Rede no ar (enclave $ENCLAVE)"
echo "  RPC (no 1)  : $RPC   chain id $CHAIN_ID   bloco $(cast block-number --rpc-url "$RPC")"
echo "  Beacon API  : $BEACON"
echo "  Dora        : ${DORA:+http://$DORA}   (slots, epocas, validadores)"
echo "  Painel      : ./lab/dashboard.sh   (blocos, txs, alertas e validadores reais)"
echo
echo "Proximo passo:  ./lab/lab.sh   (deploy + menu)   e, em outros terminais, demo/bots/dashboard/mev.sh"
