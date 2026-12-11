#!/usr/bin/env bash
# Gerenciador do laboratorio: sobe e derruba rede, deploy, painel, bots e loja num so lugar.
# Cada servico roda em segundo plano (PID e log em ~/.cache/blockchain-security-lab/run/).
#
# Uso:  ./lab/manage.sh                 menu interativo (liga/desliga cada item)
#       ./lab/manage.sh status          estado de tudo
#       ./lab/manage.sh start|stop <servico>    servicos: rede deploy dashboard bots bots-transfers loja-vulneravel loja-corrigida
#       ./lab/manage.sh up              sobe tudo (rede, deploy, painel, bots, loja corrigida)
#       ./lab/manage.sh down            derruba tudo e REMOVE a rede (as contas/estado da chain somem)
#       ./lab/manage.sh logs <servico>  ultimas linhas do log
# Os cenarios de teste/ataque ficam em ./lab/menu.sh (a opcao 'a' abre).
set -uo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin:$HOME/.local/bin"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/blockchain-security-lab"
RUN="$CACHE/run"; mkdir -p "$RUN"
# Conta #0 do laboratorio (chave PUBLICA da mnemonica Foundry; so serve nesta chain local).
DEPLOYER_KEY="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
SERVICES=(rede deploy dashboard bots bots-transfers loja-vulneravel loja-corrigida)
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
        forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --private-key "$DEPLOYER_KEY" --broadcast >"$log" 2>&1 || { tail -15 "$log"; exit 1; }
        ta="$(grep -o 'TokenA (LTA): *0x[0-9a-fA-F]*' "$log" | grep -o '0x.*')"; tb="$(grep -o 'TokenB (LTB): *0x[0-9a-fA-F]*' "$log" | grep -o '0x.*')"
        TOKEN_A="$ta" TOKEN_B="$tb" forge script script/DeployProtocol.s.sol --rpc-url "$RPC_URL" --private-key "$DEPLOYER_KEY" --broadcast >"$log" 2>&1 || { tail -15 "$log"; exit 1; }
        echo "  deploy concluido (TokenA $ta)." ) || return 1
      # painel, bots e loja leem os enderecos so ao iniciar: reinicia os que estavam no ar
      for s in dashboard bots bots-transfers loja-vulneravel loja-corrigida; do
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
    *) die "servico desconhecido: $1 (use: ${SERVICES[*]})" ;;
  esac
}

stop_svc() {
  case "$1" in
    rede)
      for s in "${SERVICES[@]:2}"; do pid_of "$s" >/dev/null && bg_stop "$s"; done
      local cid; cid="$(env_get CHAIN_ID)"
      ./lab/chain-down.sh && rm -f "$CACHE/chain.env"
      [ -n "$cid" ] && rm -rf broadcast/*/"$cid" && echo "  rede removida (enclave e enderecos do deploy apagados)." ;;
    deploy) die "o deploy vive na chain: para refazer, remova a rede (stop rede) e suba de novo." ;;
    dashboard|bots|bots-transfers|loja-vulneravel|loja-corrigida) bg_stop "$1" ;;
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
}

up_all() { for s in rede deploy dashboard bots loja-corrigida; do echo "==> $s"; start_svc "$s" || { echo "  interrompido em $s."; return 1; }; done; show_status; }
down_all() { echo "==> removendo tudo"; stop_svc rede; for s in "${SERVICES[@]:2}"; do bg_stop "$s" >/dev/null; done; show_status; }

# ---- interface ------------------------------------------------------------------
case "${1:-menu}" in
  status) show_status; exit 0 ;;
  start) start_svc "${2:?servico}"; exit $? ;;
  stop) stop_svc "${2:?servico}"; exit $? ;;
  up) up_all; exit $? ;;
  down) down_all; exit $? ;;
  logs) tail -n "${3:-40}" "$RUN/${2:?servico}.log"; exit $? ;;
  menu) ;;
  *) sed -n '2,11p' "$0"; exit 2 ;;
esac

while true; do
  show_status
  cat <<'EOF'
 1-7) liga/desliga o servico numerado      u) subir TUDO        d) derrubar TUDO (remove a rede)
 a) cenarios de teste/ataque (menu.sh)     m) MEV ao vivo       l) ver log de um servico
 r) atualizar                              q) sair (os servicos continuam rodando)
EOF
  read -r -p "Opcao: " o || break
  case "$o" in
    [1-7]) s="${SERVICES[$((o - 1))]}"
      if pid_of "$s" >/dev/null || { [ "$s" = rede ] && net_up; }; then
        if [ "$s" = rede ]; then read -r -p "  Isto REMOVE a rede e o estado da chain. Confirma (s/N)? " c || break; [ "$c" = s ] || continue; fi
        stop_svc "$s"
      else start_svc "$s"; fi ;;
    u) up_all ;;
    d) read -r -p "  Derrubar tudo e remover a rede. Confirma (s/N)? " c || break; [ "$c" = s ] && down_all ;;
    a) ./lab/menu.sh ;;
    m) deployed && ./lab/mev.sh || echo "  precisa da rede e do deploy." ;;
    l) read -r -p "  Servico: " s || break; [ -f "$RUN/$s.log" ] && tail -n 30 "$RUN/$s.log" || echo "  sem log para '$s'." ;;
    r|"") ;;
    q) break ;;
    *) echo "  Opcao invalida." ;;
  esac
done
