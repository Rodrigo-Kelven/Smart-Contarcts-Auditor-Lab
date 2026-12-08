#!/usr/bin/env bash
# Faz o deploy de todo o laboratório na Anvil local e, se WALLET_ADDRESS
# estiver definido, financia essa conta com ETH e tokens mock.
#
# Uso:
#   export WALLET_ADDRESS=0xSeuEnderecoDaWalletDoCelular
#   ./lab/deploy.sh
set -euo pipefail

cd "$(dirname "$0")/.."

RPC_URL="${RPC_URL:-http://127.0.0.1:8545}"
# Conta #0 padrao da Anvil -- conhecida publicamente, so serve para a chain local.
DEPLOYER_PRIVATE_KEY="${DEPLOYER_PRIVATE_KEY:-0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80}"

if [ -z "${WALLET_ADDRESS:-}" ]; then
  echo "[aviso] WALLET_ADDRESS nao definido -- a wallet do celular NAO sera financiada."
  echo "        Defina com: export WALLET_ADDRESS=0xSeuEndereco"
  echo
fi

echo "Fazendo deploy em $RPC_URL ..."
forge script script/Deploy.s.sol \
  --rpc-url "$RPC_URL" \
  --private-key "$DEPLOYER_PRIVATE_KEY" \
  --broadcast

echo
echo "Deploy concluido. Enderecos dos contratos acima (tambem salvos em"
echo "broadcast/Deploy.s.sol/31337/run-latest.json)."
