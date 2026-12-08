#!/usr/bin/env bash
# Demonstracoes ao vivo dos ataques. Rode em OUTRO terminal, com ./lab/lab.sh
# ja no ar (ele sobe a Anvil e faz o deploy).
#
# Para cada ataque ha tres passos independentes:
#   1) Preparar vitima : a wallet que voce escolher financia um contrato
#                        vulneravel novo (so existe para ela);
#   2) Atacar          : ataca o alvo atual e mostra os saldos antes/depois;
#   3) Corrigir        : contratos sao imutaveis, entao "corrigir" = implantar a
#                        versao corrigida e migrar os fundos. Depois, ataque de
#                        novo (passo 2) e veja o ataque falhar.
# Sem preparar nada, o alvo e o contrato vulneravel implantado pelo lab.sh.
# O flash loan nao tem wallet vitima: o alvo e o pool do protocolo.
#
# Uso: ./lab/demo.sh        (variaveis opcionais: PORT=8545, CHAIN_ID=31337)
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin"
export LC_NUMERIC=C

PORT="${PORT:-8545}"
CHAIN_ID="${CHAIN_ID:-31337}"
RPC_URL="http://127.0.0.1:$PORT"
BROADCAST="broadcast/Deploy.s.sol/$CHAIN_ID/run-latest.json"
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/blockchain-security-lab"
# Contas #0 (dona dos contratos do deploy) e #1 (atacante) padrao da Anvil:
# chaves publicas, so servem para a chain local.
OWNER_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
ATTACKER_KEY="0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"

for bin in cast forge jq; do
  command -v "$bin" >/dev/null || { echo "[erro] '$bin' nao encontrado."; exit 1; }
done
cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1 || { echo "[erro] nenhuma Anvil em $RPC_URL. Suba o laboratorio antes: ./lab/lab.sh (outro terminal)."; exit 1; }
[ -f "$BROADCAST" ] || { echo "[erro] $BROADCAST nao existe. O lab.sh ja terminou o deploy?"; exit 1; }
# Qualquer wallet da lista pode assinar sem chave privada (so nesta chain local).
cast rpc anvil_autoImpersonateAccount true --rpc-url "$RPC_URL" >/dev/null

ATTACKER="$(cast wallet address --private-key "$ATTACKER_KEY")"
OWNER="$(cast wallet address --private-key "$OWNER_KEY")"

# addr <Contrato> [indice]: endereco no ultimo deploy (MockERC20: 0=LTA, 1=LTB).
addr() { jq -r --arg n "$1" --argjson i "${2:-0}" '[.transactions[] | select(.transactionType=="CREATE" and .contractName==$n)][$i].contractAddress' "$BROADCAST"; }

[ "$(cast code "$(addr ReentrancyVault)" --rpc-url "$RPC_URL")" != 0x ] || { echo "[erro] contratos nao encontrados na Anvil (deploy antigo?). Reinicie o ./lab/lab.sh."; exit 1; }

eth() { printf '%.4f ETH' "$(cast balance "$1" --ether --rpc-url "$RPC_URL")"; }
tok() { printf '%.2f LTA' "$(cast format-units "$(cast call "$1" 'balanceOf(address)(uint256)' "$2" --rpc-url "$RPC_URL" | awk '{print $1}')" 18)"; }
pool_liq() { printf '%.2f LTA' "$(cast format-units "$(cast call "$1" 'poolBalance()(uint256)' --rpc-url "$RPC_URL" | awk '{print $1}')" 18)"; }

# signer <chave-privada(66 chars) | endereco(42 chars)> -> flags em SIGNER.
signer() { if [ "${#1}" -eq 66 ]; then SIGNER=(--private-key "$1"); else SIGNER=(--unlocked --from "$1"); fi; }

# deploy <Arquivo:Contrato> <signer> <valor_wei> [args do construtor...] -> imprime o endereco.
deploy() {
  local contract="$1" value="$3" out; signer "$2"; shift 3
  local args=(); [ $# -gt 0 ] && args=(--constructor-args "$@")
  if ! out="$(forge create "$contract" --rpc-url "$RPC_URL" "${SIGNER[@]}" --value "$value" --broadcast "${args[@]}" 2>&1)"; then
    echo "  FALHOU o deploy: $(echo "$out" | tail -2)" >&2; return 1
  fi
  echo "$out" | grep -o 'Deployed to: 0x[0-9a-fA-F]*' | awk '{print $3}'
}

# send <signer> <alvo> <assinatura> [args]: retorna 0 se confirmou, 1 se reverteu (e explica).
send() {
  local out reason; signer "$1"; shift
  if out="$(cast send "${SIGNER[@]}" "$@" --rpc-url "$RPC_URL" 2>&1)"; then
    echo "  -> transacao CONFIRMADA (veja os saldos)"; return 0
  fi
  reason="$(echo "$out" | grep -oiE 'revert(ed)?:? *[^"]*' | head -1)"
  # 0x118cdaa7 = OwnableUnauthorizedAccount(address), do onlyOwner do OpenZeppelin
  [[ "$reason" == *0x118cdaa7* ]] && reason="acesso negado (onlyOwner: so o dono pode)"
  echo "  -> transacao REVERTIDA: ${reason:-$(echo "$out" | tail -1)}"; return 1
}

mine() { cast rpc anvil_mine 2 --rpc-url "$RPC_URL" >/dev/null; } # MetaMask so atualiza com bloco novo
snapshot() { SNAP="$(cast rpc evm_snapshot --rpc-url "$RPC_URL" | tr -d '"')"; }

# --- Escolha de wallet e valor -------------------------------------------------
# pick_wallet -> PICKED (retorna 1 se a entrada acabou). A conta do atacante fica fora.
pick_wallet() {
  local ws=() lb=() n=0 a i c
  if [ -s "$CACHE_DIR/wallet" ]; then ws+=("$(cat "$CACHE_DIR/wallet")"); lb+=("sua wallet"); fi
  while read -r a; do
    if [ "${a,,}" != "${ATTACKER,,}" ]; then ws+=("$a"); lb+=("Anvil #$n"); fi
    n=$((n + 1))
  done < <(cast rpc eth_accounts --rpc-url "$RPC_URL" | grep -o '0x[0-9a-fA-F]\{40\}')
  printf '\n %-3s %-11s %-44s %s\n' "#" "origem" "endereco" "saldo"
  for i in "${!ws[@]}"; do printf ' %-3s %-11s %-44s %s\n' "$((i + 1))" "${lb[$i]}" "${ws[$i]}" "$(eth "${ws[$i]}")"; done
  while true; do
    read -r -p "Wallet vitima (1-${#ws[@]}): " c || return 1
    if [[ "$c" =~ ^[0-9]+$ ]] && [ "$c" -ge 1 ] && [ "$c" -le "${#ws[@]}" ]; then PICKED="${ws[$((c - 1))]}"; return 0; fi
    echo "  Numero invalido."
  done
}
# ask_eth -> ASKED. Inteiro: a reentrancia do PoC saca em pedacos de 1 ETH.
ask_eth() {
  local a
  while true; do
    read -r -p "ETH a colocar no contrato vulneravel (inteiro, ex.: 3): " a || return 1
    if [[ "$a" =~ ^[1-9][0-9]*$ ]]; then ASKED="$a"; return 0; fi
    echo "  Use um numero inteiro maior que zero."
  done
}

# --- Estado: alvo atual de cada ataque -----------------------------------------
declare -A TARGET VICTIM KIND
init_targets() {
  TARGET[reentrancy]="$(addr ReentrancyVault)"
  TARGET[txorigin]="$(addr TxOriginWallet)"
  TARGET[treasury]="$(addr UnprotectedTreasury)"
  TARGET[flash]="$(addr LendingPoolVulnerable)"
  local k; for k in reentrancy txorigin treasury flash; do VICTIM[$k]="$OWNER"; KIND[$k]=vulneravel; done
}

# --- 1) Preparar vitima --------------------------------------------------------
prepare() {
  local k="$1" w x v t
  pick_wallet || return 0; w="$PICKED"
  ask_eth || return 0; x="$ASKED"; v="$(cast to-wei "$x")"
  case "$k" in
    reentrancy)
      t="$(deploy src/vulnerable/ReentrancyVault.sol:ReentrancyVault "$w" 0)" || return 0
      send "$w" "$t" 'deposit()' --value "$v" || return 0 ;;
    txorigin) t="$(deploy src/vulnerable/TxOriginWallet.sol:TxOriginWallet "$w" "$v")" || return 0 ;;
    treasury) t="$(deploy src/vulnerable/UnprotectedTreasury.sol:UnprotectedTreasury "$w" "$v")" || return 0 ;;
  esac
  TARGET[$k]="$t"; VICTIM[$k]="$w"; KIND[$k]=vulneravel
  echo "  Vitima pronta: contrato $t com $x ETH de $w (saldo da wallet agora: $(eth "$w"))"
  mine
}

# Marca o evento no painel (./lab/dashboard.sh), se estiver rodando. Falha em silencio.
mark() {
  curl -s -m 1 -X POST "http://127.0.0.1:${DASH_PORT:-8787}/event" -H 'Content-Type: application/json' \
    -d "{\"severity\":\"$1\",\"title\":\"$2\",\"detail\":\"$3\"}" >/dev/null 2>&1 || true
}

# --- 2) Atacar -----------------------------------------------------------------
atk_reentrancy() {
  mark critica "Ataque: reentrancia" "iniciado pelo demo.sh"
  local vault="${TARGET[reentrancy]}" atk
  echo "  Alvo (${KIND[reentrancy]}): $vault | vitima: ${VICTIM[reentrancy]}"
  echo "  Saldo do cofre ANTES : $(eth "$vault")"
  atk="$(deploy src/exploits/ReentrancyAttacker.sol:ReentrancyAttacker "$ATTACKER_KEY" 0 "$vault")" || return 0
  echo "  Atacante deposita 1 ETH e chama withdraw() (contrato $atk)..."
  send "$ATTACKER_KEY" "$atk" 'attack()' --value 1ether || true
  echo "  Saldo do cofre DEPOIS: $(eth "$vault")"
  echo "  Contrato atacante    : $(eth "$atk")  (entrou com 1 ETH)"
}

atk_txorigin() {
  mark critica "Ataque: phishing tx.origin" "iniciado pelo demo.sh"
  local wallet="${TARGET[txorigin]}" victim="${VICTIM[txorigin]}" isca
  echo "  Alvo (${KIND[txorigin]}): $wallet | dona (vitima): $victim"
  echo "  Carteira ANTES : $(eth "$wallet")   | atacante: $(eth "$ATTACKER")"
  isca="$(deploy src/exploits/PhishingAttacker.sol:PhishingAttacker "$ATTACKER_KEY" 0 "$wallet" "$ATTACKER")" || return 0
  echo "  A VITIMA chama claimReward() na isca $isca (achando que e um airdrop)..."
  send "$victim" "$isca" 'claimReward()' || true
  echo "  Carteira DEPOIS: $(eth "$wallet")   | atacante: $(eth "$ATTACKER")"
}

atk_treasury() {
  mark critica "Ataque: controle de acesso" "iniciado pelo demo.sh"
  local t="${TARGET[treasury]}"
  echo "  Alvo (${KIND[treasury]}): $t | dono (vitima): ${VICTIM[treasury]}"
  echo "  Tesouraria ANTES : $(eth "$t")   | atacante: $(eth "$ATTACKER")"
  echo "  Atacante (NAO e o dono) chama withdrawAll()..."
  send "$ATTACKER_KEY" "$t" 'withdrawAll()' || true
  echo "  Tesouraria DEPOIS: $(eth "$t")   | atacante: $(eth "$ATTACKER")"
}

atk_flash() {
  mark critica "Ataque: flash loan + oraculo" "iniciado pelo demo.sh"
  local pool="${TARGET[flash]}" tka tkb amm lender atk
  tka="$(addr MockERC20 0)"; tkb="$(addr MockERC20 1)"; amm="$(addr SimpleAMM)"; lender="$(addr SimpleFlashLender)"
  echo "  Alvo (${KIND[flash]}): $pool"
  echo "  Liquidez do pool ANTES: $(pool_liq "$pool")   | lucro do atacante: $(tok "$tka" "$ATTACKER")"
  atk="$(deploy src/exploits/FlashLoanOracleAttacker.sol:FlashLoanOracleAttacker "$ATTACKER_KEY" 0 "$tka" "$tkb" "$amm" "$lender" "$pool" "$ATTACKER")" || return 0
  echo "  Atacante (sem capital) pega flash loan de 20000 LTA, manipula a AMM e empresta do pool..."
  send "$ATTACKER_KEY" "$atk" 'attack(uint256)' "$(cast to-wei 20000)" || true
  echo "  Liquidez do pool DEPOIS: $(pool_liq "$pool")   | lucro do atacante: $(tok "$tka" "$ATTACKER")"
}

# --- 3) Corrigir: implantar a versao corrigida e migrar os fundos ---------------
fix() {
  mark info "Correcao aplicada" "versao corrigida implantada pelo demo.sh"
  local k="$1" w="${VICTIM[$1]}" old="${TARGET[$1]}" v new
  if [ "${KIND[$k]}" != vulneravel ]; then echo "  O alvo atual ja e a versao corrigida."; return 0; fi
  echo "  Contratos sao imutaveis: nao da para dar patch. A correcao e implantar a versao nova e migrar os fundos."
  case "$k" in
    reentrancy)
      v="$(cast call "$old" 'balanceOf(address)(uint256)' "$w" --rpc-url "$RPC_URL" | awk '{print $1}')"
      echo "  1) A vitima saca seu saldo do cofre vulneravel ($(cast format-units "$v" 18) ETH)..."
      if [ "$v" = 0 ] || ! send "$w" "$old" 'withdraw()'; then v=0; echo "     Nada recuperado (tarde demais: o cofre ja foi drenado)."; fi
      echo "  2) Implanta o cofre corrigido e deposita de volta o que foi recuperado..."
      new="$(deploy src/fixed/ReentrancyVaultFixed.sol:ReentrancyVaultFixed "$w" 0)" || return 0
      if [ "$v" != 0 ]; then send "$w" "$new" 'deposit()' --value "$v" || true; fi ;;
    txorigin)
      v="$(cast balance "$old" --rpc-url "$RPC_URL")"
      echo "  1) A dona retira os fundos da carteira vulneravel ($(cast format-units "$v" 18) ETH)..."
      if [ "$v" = 0 ] || ! send "$w" "$old" 'transfer(address,uint256)' "$w" "$v"; then v=0; echo "     Nada recuperado (tarde demais?)."; fi
      echo "  2) Implanta a carteira corrigida (msg.sender em vez de tx.origin) com os fundos..."
      new="$(deploy src/fixed/TxOriginWalletFixed.sol:TxOriginWalletFixed "$w" "$v")" || return 0 ;;
    treasury)
      v="$(cast balance "$old" --rpc-url "$RPC_URL")"
      echo "  1) A dona retira os fundos da tesouraria vulneravel ($(cast format-units "$v" 18) ETH)..."
      if [ "$v" = 0 ] || ! send "$w" "$old" 'withdrawAll()'; then v=0; echo "     Nada recuperado (tarde demais?)."; fi
      echo "  2) Implanta a tesouraria corrigida (onlyOwner) com os fundos..."
      new="$(deploy src/fixed/UnprotectedTreasuryFixed.sol:UnprotectedTreasuryFixed "$w" "$v")" || return 0 ;;
    flash)
      new="$(addr LendingPoolFixed)"
      echo "  O protocolo passa a usar o pool com oraculo externo (ja implantado pelo lab.sh)." ;;
  esac
  TARGET[$k]="$new"; KIND[$k]=corrigido
  echo "  Alvo atual agora: $new (corrigido). Ataque de novo (opcao 2) para ver falhar."
  mine
}

# --- Menus ---------------------------------------------------------------------
submenu() { # <chave> <titulo> <funcao-de-ataque>
  local k="$1" opt
  while true; do
    printf '\n---- %s ----\n alvo atual: %s (%s) | vitima: %s\n' "$2" "${TARGET[$k]}" "${KIND[$k]}" "${VICTIM[$k]}"
    echo " 1) Preparar vitima (escolher wallet e valor)"
    echo " 2) Atacar o alvo atual"
    echo " 3) Corrigir (implantar a versao corrigida e migrar os fundos)"
    echo " 4) Voltar"
    read -r -p "Opcao: " opt || return 0
    case "$opt" in
      1)
        if [ "$k" = flash ]; then echo "  Sem wallet vitima aqui: o alvo e o pool do protocolo."; else prepare "$k"; fi ;;
      2) "$3"; mine ;;
      3) fix "$k" ;;
      4) return 0 ;;
      *) echo "Opcao invalida." ;;
    esac
  done
}

restore() {
  local before now; before="$(cast block-number --rpc-url "$RPC_URL")"
  if [ "$(cast rpc evm_revert "$SNAP" --rpc-url "$RPC_URL")" = true ]; then
    snapshot
    # o revert faz a altura voltar; o MetaMask ignora blocos menores que o ultimo visto
    now="$(cast block-number --rpc-url "$RPC_URL")"
    cast rpc anvil_mine "$((before - now + 2))" --rpc-url "$RPC_URL" >/dev/null
    init_targets
    echo "  Estado restaurado (alvos voltam aos contratos do lab.sh). Se o MetaMask reclamar de nonce: Configuracoes > Avancado > Limpar dados da aba de atividade."
  else
    echo "  Nao consegui restaurar (a Anvil foi reiniciada?). Reinicie o demo.sh."
  fi
}

snapshot # estado limpo, logo apos o deploy: "Restaurar" volta para ele
init_targets
echo "Demonstracoes prontas (Anvil em $RPC_URL). Atacante = Anvil #1 ($ATTACKER)."
while true; do
  cat <<'EOF'

------------ DEMONSTRACOES ------------
 1) Reentrancia            (cofre drenado)
 2) tx.origin / phishing   (carteira esvaziada pela vitima)
 3) Sem controle de acesso (tesouraria esvaziada por qualquer um)
 4) Flash loan + oraculo   (pool de emprestimo drenado)
 5) Restaurar estado inicial (repetir as demos)
 6) Sair
---------------------------------------
EOF
  read -r -p "Opcao: " opt || break
  case "$opt" in
    1) submenu reentrancy "REENTRANCIA" atk_reentrancy ;;
    2) submenu txorigin "TX.ORIGIN / PHISHING" atk_txorigin ;;
    3) submenu treasury "SEM CONTROLE DE ACESSO" atk_treasury ;;
    4) submenu flash "FLASH LOAN + ORACULO" atk_flash ;;
    5) restore ;;
    6) break ;;
    *) echo "Opcao invalida." ;;
  esac
done
