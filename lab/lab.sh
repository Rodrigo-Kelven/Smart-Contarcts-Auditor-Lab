#!/usr/bin/env bash
# Script unico do laboratorio: usa a rede multi-node (Kurtosis, ./lab/chain-up.sh),
# expoe o RPC (tunel opcional), mostra os dados da rede para o MetaMask, pede o endereco
# da wallet e faz o deploy + financiamento (50 ETH + 10k WETH + 10k XMR).
#
# Uso: ./lab/chain-up.sh   (uma vez)   e depois   ./lab/lab.sh
# Ctrl+C encerra o menu e o tunel (a rede continua; ./lab/chain-down.sh a derruba).
#
# Variavel opcional: NO_TUNNEL=1 (nao abrir tunel). As txs sao assinadas com as chaves
# publicas das contas do laboratorio; sua wallet do MetaMask so recebe saldo.
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin"
export LC_NUMERIC=C  # printf com ponto decimal, como o cast imprime (locale pt_BR usa virgula)
source "$(dirname "$0")/chain-lib.sh"  # RPC_URL, CHAIN_ID, MNEMONIC, list_accounts, key_of

# Conta #0 do laboratorio -- publica, so serve para a chain local.
DEPLOYER_PRIVATE_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
LOG_DIR="$(mktemp -d)"

for bin in forge cast; do
  command -v "$bin" >/dev/null || { echo "[erro] '$bin' nao encontrado. Instale o Foundry: https://getfoundry.sh"; exit 1; }
done
if [ -z "$(ls -A lib 2>/dev/null)" ]; then
  echo "[erro] pasta lib/ vazia. Rode:"
  echo "  forge install foundry-rs/forge-std --no-git"
  echo "  forge install OpenZeppelin/openzeppelin-contracts --no-git"
  exit 1
fi
PIDS=()
cleanup() {
  echo; echo "Encerrando..."
  for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
  rm -rf "$LOG_DIR"
}
trap cleanup EXIT INT TERM

# 1) Rede multi-node -------------------------------------------------------
cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1 || { echo "[erro] a rede nao responde em $RPC_URL. Rode ./lab/chain-up.sh"; exit 1; }
echo "==> Usando a rede multi-node em $RPC_URL (chain id $CHAIN_ID, bloco $(cast block-number --rpc-url "$RPC_URL"))"

# 2) Tunel (opcional) -------------------------------------------------------
PUBLIC_URL=""
if [ "${NO_TUNNEL:-0}" != "1" ]; then
  if command -v cloudflared >/dev/null; then
    echo "==> Abrindo tunel (cloudflared)..."
    cloudflared tunnel --url "$RPC_URL" >"$LOG_DIR/tunnel.log" 2>&1 &
    PIDS+=($!)
    for _ in $(seq 1 40); do
      PUBLIC_URL="$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$LOG_DIR/tunnel.log" | head -1 || true)"
      [ -n "$PUBLIC_URL" ] && break
      sleep 0.5
    done
  elif command -v ngrok >/dev/null; then
    echo "==> Abrindo tunel (ngrok)..."
    ngrok http "$PORT" >/dev/null 2>&1 &
    PIDS+=($!)
    for _ in $(seq 1 40); do
      PUBLIC_URL="$(curl -s http://127.0.0.1:4040/api/tunnels 2>/dev/null | grep -o 'https://[a-z0-9.-]*ngrok[a-z.-]*' | head -1 || true)"
      [ -n "$PUBLIC_URL" ] && break
      sleep 0.5
    done
  else
    echo "[aviso] nem cloudflared nem ngrok instalados: sem tunel (so RPC local)."
  fi
  [ -n "$PUBLIC_URL" ] || echo "[aviso] nao consegui obter a URL do tunel; usando so o RPC local."
fi

# 3) Dados da rede para o MetaMask -----------------------------------------
cat <<EOF

================ ADICIONAR REDE NO METAMASK ================
 Nome da rede : Lab Local
 URL RPC      : $RPC_URL        (MetaMask no proprio notebook)
EOF
[ -n "$PUBLIC_URL" ] && echo " URL RPC (celular / fora da rede): $PUBLIC_URL"
cat <<EOF
 ID da cadeia : $CHAIN_ID
 Simbolo      : ETH
 (MetaMask: seletor de rede > Adicionar rede > Adicionar manualmente)
=============================================================

EOF

# 4) Endereco da wallet -----------------------------------------------------
while true; do
  read -r -p "Depois de adicionar a rede, cole o endereco da sua wallet (0x..., Enter para pular): " WALLET_ADDRESS
  if [ -z "$WALLET_ADDRESS" ] || [[ "$WALLET_ADDRESS" =~ ^0x[0-9a-fA-F]{40}$ ]]; then break; fi
  echo "  Endereco invalido: precisa ter '0x' + 40 caracteres hexadecimais (42 no total)."
done
export WALLET_ADDRESS
# O demo.sh (outro terminal) le este arquivo para oferecer sua wallet como vitima.
mkdir -p "$CACHE_DIR"
if [ -n "$WALLET_ADDRESS" ]; then echo "$WALLET_ADDRESS" >"$CACHE_DIR/wallet"; else rm -f "$CACHE_DIR/wallet"; fi

# 5) Deploy + financiamento -------------------------------------------------
echo
echo "==> Fazendo deploy do laboratorio..."
if ! forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --private-key "$DEPLOYER_PRIVATE_KEY" --broadcast >"$LOG_DIR/deploy.log" 2>&1; then
  cat "$LOG_DIR/deploy.log"; exit 1
fi
grep -E "^\s+\S.*: +0x[0-9a-fA-F]{40}" "$LOG_DIR/deploy.log" | head -30 || true

TOKEN_A="$(grep -o 'TokenA (WETH): *0x[0-9a-fA-F]*' "$LOG_DIR/deploy.log" | grep -o '0x.*')"
TOKEN_B="$(grep -o 'TokenB (XMR): *0x[0-9a-fA-F]*' "$LOG_DIR/deploy.log" | grep -o '0x.*')"
echo
echo "==> Implantando o protocolo de exemplo (MiniSwap + MiniLend + vaults)..."
if ! TOKEN_A="$TOKEN_A" TOKEN_B="$TOKEN_B" forge script script/DeployProtocol.s.sol --rpc-url "$RPC_URL" --private-key "$DEPLOYER_PRIVATE_KEY" --broadcast >"$LOG_DIR/protocol.log" 2>&1; then
  cat "$LOG_DIR/protocol.log"; exit 1
fi
grep -E "^\s+\S.*: +0x[0-9a-fA-F]{40}" "$LOG_DIR/protocol.log" | head -20 || true

echo
if [ -n "$WALLET_ADDRESS" ]; then
  echo "Saldo de $WALLET_ADDRESS: $(cast balance "$WALLET_ADDRESS" --ether --rpc-url "$RPC_URL") ETH"
  echo "Tokens WETH/XMR: importe no MetaMask (Importar tokens) usando os enderecos TokenA/TokenB acima."
fi
echo "Enderecos completos: broadcast/Deploy.s.sol/$CHAIN_ID/run-latest.json"
echo "Mais saldo ao vivo: ./lab/fund-wallet.sh <endereco> <ETH>"
echo
# 6) Menu interativo --------------------------------------------------------
# Origem de transacao: so contas com chave conhecida (as do laboratorio) assinam daqui.
DEPLOYER="$(cast wallet address --private-key "$DEPLOYER_PRIVATE_KEY")"

WALLETS=(); LABELS=()
if [ -n "$WALLET_ADDRESS" ]; then WALLETS+=("$WALLET_ADDRESS"); LABELS+=("sua wallet"); fi
n=0
while read -r a; do
  if [ "${a,,}" != "${WALLET_ADDRESS,,}" ]; then WALLETS+=("$a"); LABELS+=("Conta #$n"); fi
  n=$((n + 1))
done < <(list_accounts)

tok_bal() { cast format-units "$(cast call "$1" 'balanceOf(address)(uint256)' "$2" --rpc-url "$RPC_URL" | awk '{print $1}')" 18; }

list_wallets() {
  printf '\n %-3s %-11s %-44s %-14s %-14s %-14s\n' "#" "origem" "endereco" "ETH" "WETH" "XMR"
  for i in "${!WALLETS[@]}"; do
    w="${WALLETS[$i]}"
    printf ' %-3s %-11s %-44s %-14.4f %-14.4f %-14.4f\n' "$((i + 1))" "${LABELS[$i]}" "$w" \
      "$(cast balance "$w" --ether --rpc-url "$RPC_URL")" "$(tok_bal "$TOKEN_A" "$w")" "$(tok_bal "$TOKEN_B" "$w")"
  done
  echo
}

# Cada ask_* devolve o valor em ASK_* ou retorna 1 se a entrada acabou (EOF).
ask_wallet() { # $1 = rotulo
  local n
  while true; do
    read -r -p "$1 (numero 1-${#WALLETS[@]}): " n || return 1
    if [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le "${#WALLETS[@]}" ]; then ASK_WALLET="${WALLETS[$((n - 1))]}"; return 0; fi
    echo "  Numero invalido."
  done
}
ask_asset() { # $1 = incluir ETH? (1/0)
  local c
  while true; do
    if [ "$1" = 1 ]; then read -r -p "Moeda [1=ETH 2=WETH 3=XMR]: " c || return 1; else read -r -p "Token [2=WETH 3=XMR]: " c || return 1; fi
    case "$c" in
      1) [ "$1" = 1 ] && { ASK_SYMBOL=ETH; ASK_TOKEN=""; return 0; } ;;
      2) ASK_SYMBOL=WETH; ASK_TOKEN="$TOKEN_A"; return 0 ;;
      3) ASK_SYMBOL=XMR; ASK_TOKEN="$TOKEN_B"; return 0 ;;
    esac
    echo "  Opcao invalida."
  done
}
ask_amount() {
  local a
  while true; do
    read -r -p "Quantidade (ex.: 100 ou 2.5): " a || return 1
    if [[ "$a" =~ ^[0-9]+(\.[0-9]{1,18})?$ ]] && [ "$(cast to-wei "$a")" != 0 ]; then ASK_AMOUNT="$a"; return 0; fi
    echo "  Quantidade invalida (use numero maior que zero)."
  done
}
# Executa a transacao e mostra o erro (ex.: saldo insuficiente) sem derrubar o menu.
tx() { # $1 = from, resto = args do cast send
  local from="$1" out key; shift
  key="$(key_of "$from")" || { echo "  FALHOU: sem chave para $from (so as contas do laboratorio assinam daqui; importe a chave no MetaMask para usar sua wallet la)."; return 0; }
  out="$(cast send --private-key "$key" "$@" --rpc-url "$RPC_URL" 2>&1)" && { echo "  OK."; return 0; }
  if [[ "${out,,}" == *erc20insufficientbalance* || "${out,,}" == *insufficient\ funds* ]]; then echo "  FALHOU: saldo insuficiente na wallet de origem."
  else echo "  FALHOU:"; echo "$out" | tail -3; fi
}

echo "Laboratorio no ar. Ctrl+C encerra tudo."
list_wallets
while true; do
  cat <<'EOF'
------------ MENU ------------
 1) Listar wallets e saldos
 2) Criar moeda (mint de ETH ou tokens) para uma wallet
 3) Transferir entre wallets
 4) Queimar tokens
 5) Status da rede (bloco, slot, finalizacao)
 6) Mostrar chaves das contas do laboratorio (para importar no MetaMask)
 7) Sair (encerra o laboratorio)
------------------------------
EOF
  read -r -p "Opcao: " opt || break
  case "$opt" in
    1) list_wallets ;;
    2)
      ask_asset 1 && ask_wallet "Destino" && ask_amount || break
      if [ "$ASK_SYMBOL" = ETH ]; then
        ./lab/fund-wallet.sh "$ASK_WALLET" "$ASK_AMOUNT" | tail -1
      else
        tx "$DEPLOYER" "$ASK_TOKEN" 'mint(address,uint256)' "$ASK_WALLET" "$(cast to-wei "$ASK_AMOUNT")"
      fi ;;
    3)
      ask_asset 1 && ask_wallet "Origem" || break; FROM="$ASK_WALLET"
      ask_wallet "Destino" && ask_amount || break
      if [ "$ASK_SYMBOL" = ETH ]; then
        tx "$FROM" "$ASK_WALLET" --value "$(cast to-wei "$ASK_AMOUNT")"
      else
        tx "$FROM" "$ASK_TOKEN" 'transfer(address,uint256)' "$ASK_WALLET" "$(cast to-wei "$ASK_AMOUNT")"
      fi ;;
    4)
      ask_asset 0 && ask_wallet "Queimar da wallet" && ask_amount || break
      tx "$ASK_WALLET" "$ASK_TOKEN" 'burn(uint256)' "$(cast to-wei "$ASK_AMOUNT")" ;;
    5)
      echo "  bloco $(cast block-number --rpc-url "$RPC_URL") | chain id $CHAIN_ID | os blocos saem sozinhos a cada slot (nao ha o que forcar)"
      curl -s -m 3 "$BEACON_URL/eth/v1/beacon/headers/head" | jq -r '"  slot \(.data.header.message.slot) | proponente: validador #\(.data.header.message.proposer_index)"' 2>/dev/null || true
      curl -s -m 3 "$BEACON_URL/eth/v1/beacon/states/head/finality_checkpoints" | jq -r '"  epoca justificada \(.data.current_justified.epoch) | finalizada \(.data.finalized.epoch)"' 2>/dev/null || true
      [ -z "${DORA_URL:-}" ] || echo "  explorador (validadores, slots): $DORA_URL" ;;
    6)
      # Chaves derivadas agora da mnemonica publica; nada fica gravado em arquivo.
      read -r -p "Conta (0-$((N_ACCOUNTS - 1)); Enter = de 0 a 9): " n || break
      if [ -z "$n" ]; then first=0; last=$((N_ACCOUNTS < 10 ? N_ACCOUNTS - 1 : 9))
      elif [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -lt "$N_ACCOUNTS" ]; then first="$n"; last="$n"
      else echo "  Conta invalida."; continue; fi
      echo "  ATENCAO: chaves PUBLICAS (todo mundo as conhece). Use so nesta chain local; nunca em rede real."
      echo "  Mnemonica: $MNEMONIC"
      for i in $(seq "$first" "$last"); do
        printf '  Conta #%-2s %s  %s\n' "$i" "$(cast wallet address --mnemonic "$MNEMONIC" --mnemonic-index "$i")" \
          "$(cast wallet private-key --mnemonic "$MNEMONIC" --mnemonic-index "$i")"
      done
      echo "  MetaMask: icone da conta > Adicionar conta > Importar conta > cole a chave privada"
      echo "  (ou importe a mnemonica inteira como nova carteira para ter todas as contas de uma vez)." ;;
    7) break ;;
    *) echo "Opcao invalida." ;;
  esac
done
