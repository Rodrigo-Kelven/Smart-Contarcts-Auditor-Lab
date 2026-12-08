#!/usr/bin/env bash
# Sobe a chain local (Anvil) para o laboratório.
# Rode isto num terminal e deixe aberto durante toda a palestra.
#
# Uso: ./lab/start-anvil.sh
set -euo pipefail

echo "Subindo Anvil em http://0.0.0.0:8545 (chain id 31337)..."
echo "Deixe este terminal aberto. Use Ctrl+C para encerrar no final da palestra."
echo

exec anvil \
  --host 0.0.0.0 \
  --port 8545 \
  --chain-id 31337
