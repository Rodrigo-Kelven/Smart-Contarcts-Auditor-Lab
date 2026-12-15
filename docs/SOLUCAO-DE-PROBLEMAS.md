# Solução de problemas

Procure pelo sintoma. Se não achar, veja o que está ligado com `./lab/manage.sh status`.

## Rede e Docker

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `[erro] rede nao encontrada. Rode antes: ./lab/chain-up.sh` | O `chain.env` não existe | `./lab/chain-up.sh` (ou `./lab/manage.sh start rede`) |
| `connection refused` na porta `32003` | Os contêineres foram removidos/parados (reinício do Docker, `docker system prune`, `kurtosis clean`) | Suba a rede de novo e refaça o deploy: `./lab/manage.sh start rede` e `start deploy` |
| `chain-up.sh` demora muito | Primeira vez: baixa as imagens | Aguarde ~3 min; acompanhe com `docker images` em outro terminal |
| `[erro] Docker nao esta rodando` | Daemon parado | `sudo systemctl start docker` |
| `kurtosis: command not found` | CLI fora do `PATH` | Instale em <https://docs.kurtosis.com/install> e inclua `~/.local/bin` no `PATH` |
| Porta `32003` já em uso | Outro processo | `ss -ltnp \| grep 32003`; ou mude `public_port_start` em `lab/network.yaml` |
| Finalização travada (o painel avisa) | VCs parados ou lentos | `kurtosis service logs lab-chain vc-1-geth-lighthouse`; reinicie o serviço |
| Painel sem dados de validadores | Beacon API fora | `curl -i 127.0.0.1:33001/eth/v1/node/health` e veja o log do `cl-1` |
| Contêineres somem sozinhos | Algo externo no Docker (prune, reinício) | Investigue o que limpa o Docker; o laboratório não remove enclaves sozinho |

## Contratos, deploy e serviços

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Contratos "sumiram" / Wallet Lab diz *sem código* ou *deploy obsoleto* | A cadeia reiniciou no bloco 0 e o `broadcast/` é de uma rede anterior (o chain id se repete) | `./lab/manage.sh start deploy` (detecta e refaz) |
| Painel, bots ou loja com endereços velhos | Só leem os endereços ao iniciar | O `start deploy` já reinicia os que estão no ar; senão `stop` e `start` do serviço |
| Um serviço "caiu ao iniciar" | Erro de dependência ou porta ocupada | `./lab/manage.sh logs <serviço>` |
| Tesouraria vazia depois do ataque 1 | O ataque funcionou e levou os 5 ETH | Refaça o deploy ou implante outra (veja [WALLET.md](WALLET.md#5-wallet-lab-atacar-com-a-sua-wallet)) |
| `forge build` falha baixando o compilador | `binaries.soliditylang.org` bloqueado | Baixe o `solc` estático e aponte `solc = "/caminho"` no `foundry.toml` |
| `forge: comando não encontrado` | Foundry fora do `PATH` | `foundryup` e adicione `~/.foundry/bin` ao `PATH` |
| "Stack too deep" no script de deploy | Muitos contratos num script | Já resolvido com `via_ir = true`; se adicionar mais, divida o script |

## MetaMask

| Sintoma | O que fazer |
|---|---|
| Não mostra saldo | Confirme Chain ID `3151908`, RPC `http://127.0.0.1:32003` e a conta ativa. Confira com `cast balance 0xSeuEndereco --ether --rpc-url http://127.0.0.1:32003` |
| Saldo certo na rede, mas a extensão não atualiza; erro de nonce | Configurações → Avançado → **Limpar dados da aba de atividade** (a cadeia voltou ao bloco 0) |
| Tokens WETH/XMR não aparecem | *Importar tokens* com o endereço do token (impresso no deploy) |
| Transação do ataque "falhou" | É o esperado na versão corrigida (revert com `OwnableUnauthorizedAccount`) |
| No celular não conecta | O RPC local não é acessível pela LAN: use o túnel do `lab.sh` (`cloudflared`/`ngrok`) |

## Mais detalhes

Tabela técnica de problemas da rede: [KURTOSIS-APROFUNDADO.md §12](KURTOSIS-APROFUNDADO.md#12-solução-de-problemas).
Como o Kurtosis funciona: [KURTOSIS.md](KURTOSIS.md).
