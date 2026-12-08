#!/usr/bin/env bash
# Financia um endereco qualquer (ex.: a wallet do seu celular) com ETH extra
# na chain local, sem precisar re-rodar o deploy inteiro. Util para dar mais
# saldo ao vivo, durante a palestra, se precisar.
#
# Uso: ./lab/fund-wallet.sh 0xEndereco [valor_em_ether]
set -euo pipefail

ADDRESS="${1:?Uso: ./lab/fund-wallet.sh 0xEndereco [valor_em_ether]}"
AMOUNT_ETH="${2:-25}"
RPC_URL="${RPC_URL:-http://127.0.0.1:8545}"

WEI=$(cast to-wei "$AMOUNT_ETH" ether)

echo "Financiando $ADDRESS com $AMOUNT_ETH ETH via anvil_setBalance..."
CURRENT=$(cast balance "$ADDRESS" --rpc-url "$RPC_URL")
# Saldos em wei facilmente passam de 2^63 -- nao da pra somar com aritmetica
# nativa do bash (int64). Usamos python3 para somar como inteiro arbitrario.
NEW_BALANCE=$(python3 -c "print($CURRENT + $WEI)")
cast rpc anvil_setBalance "$ADDRESS" "$(cast to-hex "$NEW_BALANCE")" --rpc-url "$RPC_URL" > /dev/null
# setBalance nao cria bloco; sem um bloco novo o MetaMask nao reconsulta o saldo.
cast rpc anvil_mine --rpc-url "$RPC_URL" > /dev/null

echo "Novo saldo: $(cast balance "$ADDRESS" --rpc-url "$RPC_URL" --ether) ETH"
