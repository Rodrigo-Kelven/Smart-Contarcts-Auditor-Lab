#!/usr/bin/env bash
# Painel unico do laboratorio: rede, deploy, servicos, wallets, fundos, contratos, testes e ataques.
# Cada servico roda em segundo plano (PID e log em ~/.cache/blockchain-security-lab/run/).
#
# Uso:  ./lab/manage.sh                 menu interativo
#       ./lab/manage.sh status          estado de tudo
#       ./lab/manage.sh start|stop <servico>   servicos: rede deploy dashboard bots bots-transfers loja-vulneravel loja-corrigida wallet-lab
#       ./lab/manage.sh up | down       sobe tudo | derruba tudo e REMOVE a rede
#       ./lab/manage.sh logs <servico>  ultimas linhas do log
#       ./lab/manage.sh wallets [i]     lista as 20 contas e saldos (com i: mostra tambem a chave da conta i)
#       ./lab/manage.sh contracts       lista os contratos implantados
#       ./lab/manage.sh fund 0xEnd [ETH]  envia ETH da conta #0 (padrao 25)
#       ./lab/manage.sh test [contrato] forge test (com nome: --match-contract)
#       ./lab/manage.sh scenarios       menu de cenarios de teste/ataque (menu.sh)
#       ./lab/manage.sh campaign | mev | chaos <args>
set -uo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin:$HOME/.local/bin"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/blockchain-security-lab"
RUN="$CACHE/run"; mkdir -p "$RUN"
# Conta #0 do laboratorio (chave PUBLICA da mnemonica Foundry; so serve nesta chain local).
DEPLOYER_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
SERVICES=(rede deploy dashboard bots bots-transfers loja-vulneravel loja-corrigida wallet-lab)
DASH_URL="http://127.0.0.1:${DASH_PORT:-8787}"

die() { echo "  [erro] $*"; return 1; }
env_get() { [ -f "$CACHE/chain.env" ] && grep -m1 "^$1=" "$CACHE/chain.env" | cut -d= -f2-; }
net_up() { local u; u="$(env_get RPC_URL)"; [ -n "$u" ] && cast chain-id --rpc-url "$u" >/dev/null 2>&1; }
broadcast() { echo "broadcast/DeployProtocol.s.sol/$(env_get CHAIN_ID)/run-latest.json"; }
# "Implantado" = o router do broadcast TEM codigo nesta chain (a Kurtosis reaproveita o chain id,
# entao um broadcast de uma rede anterior existe como arquivo mas aponta para enderecos vazios).
deployed() {
  local f r; f="$(broadcast)"
  net_up && [ -f "$f" ] || return 1
  r="$(jq -r '[.transactions[]|select(.contractName=="MiniSwapRouter")][0].contractAddress // empty' "$f")"
  [ -n "$r" ] && [ "$(cast code "$r" --rpc-url "$(env_get RPC_URL)" 2>/dev/null)" != 0x ]
}

# ---- processos em segundo plano -------------------------------------------------
pid_of() { local f="$RUN/$1.pid"; [ -f "$f" ] && kill -0 "$(cat "$f")" 2>/dev/null && cat "$f"; }
bg_start() { # $1 nome, $2 comando (bash -c, na raiz do repo)
  pid_of "$1" >/dev/null && { echo "  $1 ja esta rodando (pid $(pid_of "$1"))."; return 0; }
  setsid nohup bash -c "$2" >"$RUN/$1.log" 2>&1 </dev/null &
  echo $! >"$RUN/$1.pid"; sleep 1
  pid_of "$1" >/dev/null && echo "  $1 no ar (pid $(cat "$RUN/$1.pid"), log: $RUN/$1.log)" \
    || { echo "  [erro] $1 caiu ao iniciar:"; tail -5 "$RUN/$1.log" | sed 's/^/    /'; rm -f "$RUN/$1.pid"; return 1; }
}
bg_stop() {
  local p; p="$(pid_of "$1")" || { echo "  $1 ja esta parado."; return 0; }
  kill -- "-$p" 2>/dev/null || kill "$p" 2>/dev/null; rm -f "$RUN/$1.pid" "$RUN/$1.pay"; echo "  $1 parado."
}

npm_ready() { [ -d "$1/node_modules" ] || (cd "$1" && echo "  instalando dependencias de $1..." && npm ci --silent --no-audit --no-fund); }
LOAD='source lab/chain-lib.sh;'

start_svc() {
  case "$1" in
    rede)
      net_up && { echo "  rede ja esta no ar."; return 0; }
      ./lab/chain-up.sh || return 1
      rm -rf broadcast/*/"$(env_get CHAIN_ID)" ;; # rede nova: enderecos de deploys anteriores nao valem
    deploy)
      net_up || die "suba a rede antes (opcao rede)." || return 1
      deployed && { echo "  deploy ja feito."; return 0; }
      # shellcheck disable=SC1091
      ( source lab/chain-lib.sh
        echo "  implantando tokens e protocolo..."
        log="$(mktemp)"; trap 'rm -f "$log"' EXIT
        forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --private-key "$DEPLOYER_KEY" --broadcast --start-fresh >"$log" 2>&1 || { tail -15 "$log"; exit 1; }
        ta="$(grep -o 'TokenA (LTA): *0x[0-9a-fA-F]*' "$log" | grep -o '0x.*')"; tb="$(grep -o 'TokenB (LTB): *0x[0-9a-fA-F]*' "$log" | grep -o '0x.*')"
        TOKEN_A="$ta" TOKEN_B="$tb" forge script script/DeployProtocol.s.sol --rpc-url "$RPC_URL" --private-key "$DEPLOYER_KEY" --broadcast --start-fresh >"$log" 2>&1 || { tail -15 "$log"; exit 1; }
        echo "  deploy concluido (TokenA $ta)." ) || return 1
      # painel, bots e loja leem os enderecos so ao iniciar: reinicia os que estavam no ar
      for s in dashboard bots bots-transfers loja-vulneravel loja-corrigida wallet-lab; do
        pid_of "$s" >/dev/null && { echo "  reiniciando $s com os novos enderecos"; bg_stop "$s" >/dev/null; start_svc "$s"; }
      done ;;
    dashboard)
      net_up || die "suba a rede antes." || return 1
      npm_ready dashboard && bg_start dashboard "$LOAD cd dashboard && exec node server.js" && echo "  painel: $DASH_URL" ;;
    bots|bots-transfers)
      deployed || die "precisa da rede e do deploy." || return 1
      npm_ready bots || return 1
      local prof="" shop=""
      [ "$1" = bots-transfers ] && prof="PROFILE=transfers"
      for m in corrigida:3002 vulneravel:3001; do # bots compram na loja que estiver com pagamento on-chain
        [ "$(cat "$RUN/loja-${m%%:*}.pay" 2>/dev/null)" = chain ] && pid_of "loja-${m%%:*}" >/dev/null && { shop="SHOP_URL=http://127.0.0.1:${m##*:}"; break; }
      done
      bg_start "$1" "$LOAD cd bots && $prof $shop QUIET=1 exec node index.js" ;;
    loja-vulneravel|loja-corrigida)
      local mode=vulnerable pay=mock; [ "$1" = loja-corrigida ] && mode=fixed
      npm_ready shop || return 1
      deployed && pay=chain
      [ "$pay" = mock ] && echo "  (sem rede/deploy: pagamento simulado, so para as provas offline)"
      echo "$pay" >"$RUN/$1.pay"
      if [ "$pay" = chain ]; then
        bg_start "$1" "$LOAD cd shop && SHOP_MODE=$mode SHOP_PAYMENT=chain DASHBOARD_URL=$DASH_URL exec node server.js"
      else
        bg_start "$1" "cd shop && SHOP_MODE=$mode SHOP_PAYMENT=mock exec node server.js"
      fi && echo "  loja $mode: http://127.0.0.1:$([ $mode = fixed ] && echo 3002 || echo 3001)" ;;
    wallet-lab)
      deployed || die "precisa da rede e do deploy." || return 1
      bg_start wallet-lab "exec ./lab/wallet-lab.sh" && echo "  wallet lab: http://127.0.0.1:${WALLET_PORT:-8788}" ;;
    *) die "servico desconhecido: $1 (use: ${SERVICES[*]})" ;;
  esac
}

stop_svc() {
  case "$1" in
    rede)
      for s in "${SERVICES[@]:2}"; do pid_of "$s" >/dev/null && bg_stop "$s"; done
      local cid; cid="$(env_get CHAIN_ID)"
      ./lab/chain-down.sh && rm -f "$CACHE/chain.env" "$MINE"
      [ -n "$cid" ] && rm -rf broadcast/*/"$cid" && echo "  rede removida (enclave e enderecos do deploy apagados)." ;;
    deploy) die "o deploy vive na chain: para refazer, remova a rede (stop rede) e suba de novo." ;;
    dashboard|bots|bots-transfers|loja-vulneravel|loja-corrigida|wallet-lab) bg_stop "$1" ;;
    *) die "servico desconhecido: $1 (use: ${SERVICES[*]})" ;;
  esac
}

state() {
  case "$1" in
    rede) net_up && echo "ON  $(env_get RPC_URL) (chain $(env_get CHAIN_ID), bloco $(cast block-number --rpc-url "$(env_get RPC_URL)" 2>/dev/null))" || echo "off" ;;
    deploy) deployed && echo "ON  contratos implantados" || echo "off" ;;
    *) pid_of "$1" >/dev/null && echo "ON  pid $(pid_of "$1")$([ -f "$RUN/$1.pay" ] && echo "  pagamento $(cat "$RUN/$1.pay")")" || echo "off" ;;
  esac
}

show_status() {
  printf '\n  %-3s %-17s %s\n' "#" "servico" "estado"
  local i=1 s; for s in "${SERVICES[@]}"; do printf '  %-3s %-17s %s\n' "$i" "$s" "$(state "$s")"; i=$((i + 1)); done; echo
  show_mine
}
# Wallets cadastradas por voce (opcao n, ou automaticamente ao enviar fundos): endereco e saldo AO VIVO.
MINE="$CACHE/minhas-wallets.txt"
show_mine() {
  [ -s "$MINE" ] && net_up || return 0
  local a; echo "  suas wallets:"
  while read -r a; do printf '    %-44s %s ETH\n' "$a" "$(cast balance "$a" --rpc-url "$(env_get RPC_URL)" --ether 2>/dev/null || echo '?')"; done <"$MINE"; echo
}
add_mine() { # grava o endereco (sem duplicar, ignorando maiusculas)
  grep -qix "$1" "$MINE" 2>/dev/null || echo "$1" >>"$MINE"
}

up_all() { for s in rede deploy dashboard bots loja-corrigida wallet-lab; do echo "==> $s"; start_svc "$s" || { echo "  interrompido em $s."; return 1; }; done; show_status; }
down_all() { echo "==> removendo tudo"; stop_svc rede; for s in "${SERVICES[@]:2}"; do bg_stop "$s" >/dev/null; done; show_status; }

# ---- carteiras, fundos, contratos, testes ---------------------------------------
need_net() { net_up || { echo "  precisa da rede no ar."; return 1; }; }
# Contas do lab: mnemonica PUBLICA do Foundry, so valem nesta chain local.
wallets() { # [indice]: lista as 20 contas com saldo; com indice, mostra tambem a chave privada
  need_net || return 1
  ( source lab/chain-lib.sh
    printf '  %-3s %-44s %s\n' "#" "endereco" "saldo (ETH)"
    for i in $(seq 0 $((N_ACCOUNTS - 1))); do
      a="$(account_addr "$i")"
      printf '  %-3s %-44s %s\n' "$i" "$a" "$(cast balance "$a" --rpc-url "$RPC_URL" --ether)"
    done
    echo; show_mine
    if [[ "${1:-}" =~ ^[0-9]+$ ]] && [ "$1" -lt "$N_ACCOUNTS" ]; then
      echo; echo "  conta $1  chave privada (SO deste laboratorio, nunca use em carteira real):"; echo "  $(account_key "$1")"
    fi )
}
contracts() { # contratos dos broadcasts desta rede, com aviso se nao ha codigo on-chain
  need_net || return 1
  local cid f n a rpc; cid="$(env_get CHAIN_ID)"; rpc="$(env_get RPC_URL)"
  printf '  %-26s %-44s %s\n' "contrato" "endereco" "script"
  for f in broadcast/*/"$cid"/run-latest.json; do
    [ -f "$f" ] || continue
    jq -r '[.transactions[] | select(.transactionType == "CREATE" and .contractName != null)] | unique_by(.contractAddress)[] | [.contractName, .contractAddress] | @tsv' "$f" |
    while IFS=$'\t' read -r n a; do
      printf '  %-26s %-44s %s%s\n' "$n" "$a" "$(basename "$(dirname "$(dirname "$f")")")" \
        "$([ "$(cast code "$a" --rpc-url "$rpc" 2>/dev/null)" = 0x ] && echo '  (sem codigo!)')"
    done
  done
}
fund() { # <endereco> [ETH]
  need_net || return 1
  [[ "${1:-}" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "  endereco invalido (0x + 40 hex)."; return 1; }
  [[ "${2:-25}" =~ ^[0-9]+(\.[0-9]+)?$ ]] || { echo "  valor invalido."; return 1; }
  ./lab/fund-wallet.sh "$1" "${2:-25}" && add_mine "$1"
}
mine_add() { # <endereco>: cadastra a wallet para aparecer no painel com o saldo
  [[ "${1:-}" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "  endereco invalido (0x + 40 hex)."; return 1; }
  add_mine "$1"; echo "  cadastrada."
}
run_tests() { # [contrato]: sem argumento roda tudo
  command -v forge >/dev/null || { echo "  forge nao encontrado."; return 1; }
  if [ -n "${1:-}" ]; then forge test --match-contract "$1" -vv; else forge test; fi
}
# Chama um comando do lab sem encerrar o painel se ele falhar.
sub() { "$@" || echo "  [aviso] '$*' terminou com erro."; }

# ---- interface ------------------------------------------------------------------
case "${1:-menu}" in
  status) show_status; exit 0 ;;
  start) start_svc "${2:?servico}"; exit $? ;;
  stop) stop_svc "${2:?servico}"; exit $? ;;
  up) up_all; exit $? ;;
  down) down_all; exit $? ;;
  logs) tail -n "${3:-40}" "$RUN/${2:?servico}.log"; exit $? ;;
  wallets) wallets "${2:-}"; exit $? ;;
  contracts) contracts; exit $? ;;
  fund) fund "${2:?endereco}" "${3:-}"; exit $? ;;
  mine) mine_add "${2:?endereco}"; exit $? ;;
  test) run_tests "${2:-}"; exit $? ;;
  scenarios) exec ./lab/menu.sh ;;
  campaign) exec ./lab/campaign.sh ;;
  mev) deployed || { echo "  precisa da rede e do deploy."; exit 1; }; exec ./lab/mev.sh ;;
  chaos) shift; exec ./lab/chaos.sh "$@" ;;
  menu) ;;
  *) sed -n '2,16p' "$0"; exit 2 ;;
esac

# ---- menu interativo: so numeros (0 = voltar), sem letras para decorar ------------
B=$'\033[1m'; C=$'\033[36m'; Z=$'\033[0m'; [ -t 1 ] || { B=; C=; Z=; }
CH=""; PICK=""
# menu <titulo> <opcao>...: mostra as opcoes numeradas e deixa a escolha em CH.
# CH=0 voltar (rotulo em BACK); CH="-" entrada vazia/invalida (o chamador so redesenha). Retorna 1 no fim da entrada.
menu() {
  local t="$1" i=1 o; shift
  printf '\n%s== %s ==%s\n' "$B$C" "$t" "$Z"
  for o in "$@"; do printf '  %s%2d%s) %s\n' "$B" "$i" "$Z" "$o"; i=$((i + 1)); done
  printf '  %s 0%s) %s\n' "$B" "$Z" "${BACK:-Voltar}"
  read -r -p "Escolha: " CH || return 1
  if [[ ! "$CH" =~ ^[0-9]+$ ]] || [ "$CH" -gt "$#" ]; then [ -z "$CH" ] || echo "  Opcao invalida."; CH="-"; fi
  CH=${CH#0}; [ "$CH" = "" ] && CH=0; return 0
}
# pick <titulo> <item>...: lista numerada; devolve o item escolhido em PICK (retorno 1 = cancelou).
pick() {
  local t="$1" i=1 o c; shift; local items=("$@")
  echo; echo "  $t"
  for o in "${items[@]}"; do printf '   %2d) %s\n' "$i" "$o"; i=$((i + 1)); done
  echo "    0) cancelar"
  read -r -p "  Escolha: " c || return 1
  [[ "$c" =~ ^[1-9][0-9]*$ ]] && [ "$c" -le "${#items[@]}" ] || return 1
  PICK="${items[$((c - 1))]}"
}
ask() { read -r -p "  $1" "$2"; } # ask <prompt> <variavel>
pause() { read -r -p "  (Enter para continuar) " _ || true; }

toggle_svc() {
  local s="$1" c
  if pid_of "$s" >/dev/null || { [ "$s" = rede ] && net_up; }; then
    if [ "$s" = rede ]; then ask "Isto REMOVE a rede e o estado da chain. Confirma (s/N)? " c; [ "$c" = s ] || return 0; fi
    stop_svc "$s"
  else start_svc "$s"; fi
}

urls() {
  echo; echo "  Enderecos (abra no navegador):"
  printf '    %-16s %s\n' "painel" "$DASH_URL" "loja vulneravel" "http://127.0.0.1:3001" "loja corrigida" "http://127.0.0.1:3002" "wallet lab" "http://127.0.0.1:${WALLET_PORT:-8788}"
  [ -n "$(env_get DORA_URL)" ] && printf '    %-16s %s  (so consenso: slots/epocas)\n' "dora" "$(env_get DORA_URL)"
  [ -n "$(env_get RPC_URL)" ] && printf '    %-16s %s  (MetaMask: chain id %s)\n' "rpc" "$(env_get RPC_URL)" "$(env_get CHAIN_ID)"
}

menu_servicos() {
  local ops s c
  while true; do
    ops=(); for s in "${SERVICES[@]}"; do ops+=("$(printf '%-16s %s' "$s" "$(state "$s")")  <- ligar/desligar"); done
    ops+=("Subir TUDO (rede, deploy, painel, bots, loja, wallet lab)" "Derrubar TUDO (remove a rede)" "Ver o log de um servico" "Mostrar enderecos (URLs)")
    menu "SERVICOS" "${ops[@]}" || return 1
    case "$CH" in
      0) return 0 ;; -) ;;
      9) up_all ;;
      10) ask "Derrubar tudo e remover a rede. Confirma (s/N)? " c; [ "$c" = s ] && down_all ;;
      11) pick "Log de qual servico?" "${SERVICES[@]}" && { [ -f "$RUN/$PICK.log" ] && tail -n 30 "$RUN/$PICK.log" || echo "  sem log para '$PICK'."; pause; } ;;
      12) urls; pause ;;
      *) toggle_svc "${SERVICES[$((CH - 1))]}" ;;
    esac
  done
}

# Escolhe um endereco: das suas wallets cadastradas ou digitado. Resultado em ADDR.
choose_addr() {
  local mine=() a; [ -s "$MINE" ] && mapfile -t mine <"$MINE"
  ADDR=""
  if [ "${#mine[@]}" -gt 0 ]; then
    pick "Para qual wallet?" "${mine[@]}" "Digitar outro endereco" || return 1
    [ "$PICK" != "Digitar outro endereco" ] && { ADDR="$PICK"; return 0; }
  fi
  ask "Endereco (0x...): " a || return 1; ADDR="$a"
}

menu_contas() {
  local v i
  while true; do
    show_mine
    menu "CONTAS E FUNDOS" "Listar as 20 wallets do lab e suas wallets (saldos)" "Enviar fundos (ETH) a uma wallet" "Cadastrar minha wallet (aparece no painel)" "Ver a chave privada de uma conta do lab" "Esquecer as wallets cadastradas" || return 1
    case "$CH" in
      0) return 0 ;; -) ;;
      1) sub wallets; pause ;;
      2) if choose_addr; then ask "Quantos ETH? [25] " v; sub fund "$ADDR" "${v:-25}"; fi ;;
      3) ask "Endereco da sua wallet (0x...): " v; sub mine_add "$v" ;;
      4) ask "Indice da conta (0-19) [0]: " i; sub wallets "${i:-0}" | tail -3; pause ;;
      5) rm -f "$MINE"; echo "  wallets cadastradas removidas." ;;
    esac
  done
}

menu_contratos() {
  local t
  while true; do
    menu "CONTRATOS E TESTES" "Listar contratos implantados" "Rodar TODOS os testes (forge test)" "Rodar os testes de um contrato" || return 1
    case "$CH" in
      0) return 0 ;; -) ;;
      1) sub contracts; pause ;;
      2) sub run_tests; pause ;;
      3) mapfile -t t < <(grep -rhoE '^contract +[A-Za-z0-9_]+' test | awk '{print $2}' | sort -u)
         [ "${#t[@]}" -gt 0 ] && pick "Qual contrato de teste?" "${t[@]}" && { sub run_tests "$PICK"; pause; } ;;
    esac
  done
}

menu_caos() {
  local n v nodes=()
  while true; do
    menu "CAOS (resiliencia da rede)" "Status da chain (bloco, slot, epoca)" "Verificar que a chain avanca" "Parar um no" "Religar um no" "Spam no mempool" || return 1
    case "$CH" in
      0) return 0 ;; -) ;;
      1) sub ./lab/chaos.sh status ;;
      2) sub ./lab/chaos.sh verify-progress ;;
      3|4) net_up || { echo "  precisa da rede no ar."; continue; }
         mapfile -t nodes < <(kurtosis enclave inspect lab-chain 2>/dev/null | awk '{print $2}' | grep -E '^(el|cl|vc)-[2-9]-')
         [ "${#nodes[@]}" -gt 0 ] || { echo "  nenhum no (2+) encontrado."; continue; }
         if pick "Qual no?" "${nodes[@]}"; then sub ./lab/chaos.sh "$([ "$CH" = 3 ] && echo stop-node || echo start-node)" "$PICK"; fi ;;
      5) ask "Quantas transacoes? [20] " n; sub ./lab/chaos.sh mempool-spam "${n:-20}" ;;
    esac
  done
}

menu_ataques() {
  while true; do
    menu "ATAQUES E SIMULACOES" "Cenarios de teste/ataque (atacar, corrigir, retestar)" "Campanha antes/depois (todos os ataques, em numeros)" "MEV ao vivo (sanduiche na rede)" "Caos na rede (parar no, spam)" || return 1
    case "$CH" in
      0) return 0 ;; -) ;;
      1) sub ./lab/menu.sh ;;
      2) sub ./lab/campaign.sh; pause ;;
      3) if deployed; then sub ./lab/mev.sh; else echo "  precisa da rede e do deploy."; fi ;;
      4) menu_caos || return 1 ;;
    esac
  done
}

while true; do
  show_status
  BACK="Sair (os servicos continuam rodando)" menu "LABORATORIO DE SEGURANCA BLOCKCHAIN" \
    "Servicos (rede, deploy, painel, bots, lojas, wallet lab)" "Contas e fundos" "Contratos e testes" "Ataques e simulacoes" "Atualizar status" || break
  case "$CH" in
    0) break ;; -|5) ;;
    1) menu_servicos || break ;;
    2) menu_contas || break ;;
    3) menu_contratos || break ;;
    4) menu_ataques || break ;;
  esac
done
