# Wallet, MetaMask e moedas do laboratório

Como criar uma wallet, ligá-la à rede do laboratório, dar saldo a ela, criar moedas e usá-la
para atacar os contratos. Tudo numa rede **isolada e sem valor real**.

> **Regra de ouro:** use uma carteira/perfil de navegador **só para o laboratório**. As chaves
> das contas do laboratório são **públicas** (mnemônica padrão do Foundry): nunca as importe numa
> carteira com dinheiro real e nunca importe uma chave real aqui.

Pré-requisito: rede no ar e contratos implantados (`./lab/manage.sh up`, ou
`./lab/chain-up.sh` + `./lab/lab.sh`). Veja [COMANDOS.md](COMANDOS.md).

## 1. Criar a wallet no MetaMask

1. Instale a extensão (ou o app no celular) e crie uma carteira nova, de preferência num
   perfil de navegador separado.
2. Copie o seu endereço (`0x…`).

## 2. Adicionar a rede do laboratório

MetaMask → seletor de rede → **Adicionar rede manualmente**:

| Campo | Valor |
|---|---|
| Nome | `Lab Real` |
| URL RPC | `http://127.0.0.1:32003` |
| Chain ID | `3151908` |
| Símbolo | `ETH` |

(O [Wallet Lab](#5-wallet-lab-atacar-com-a-sua-wallet) faz isto por você.) No **celular**, o RPC
local não é acessível: use o túnel que o `lab.sh` abre (`cloudflared`/`ngrok`) e a URL dele.

## 3. Dar saldo à wallet

```bash
./lab/fund-wallet.sh 0xSeuEndereco 100     # transfere 100 ETH da conta #0
```

O saldo aparece em até 1 slot (3 s). Se o `lab.sh` pediu o seu endereço, ele já enviou
50 ETH + 10.000 WETH + 10.000 XMR.

## 4. Moedas (tokens)

Existem dois tokens de teste (`MockERC20`): **WETH** e **XMR**. A função `mint` não tem controle de
acesso **de propósito**, então qualquer conta cria saldo à vontade (nunca faça isso num token real).

- **Ver o saldo no MetaMask:** *Importar tokens* → cole o endereço do token (o `lab.sh` imprime
  `TokenA`/`TokenB`; o Wallet Lab mostra um botão "Mostrar no MetaMask").
- **Criar (mint) pela linha de comando:**

```bash
source lab/chain-lib.sh
cast send <endereco-do-token> "mint(address,uint256)" 0xSeuEndereco $(cast to-wei 1000) \
  --private-key $(account_key 0) --rpc-url $RPC_URL
```

- **Criar uma moeda nova com nome próprio:**

```bash
forge create src/mocks/MockERC20.sol:MockERC20 --constructor-args "Minha Moeda" "MMO" \
  --private-key $(account_key 0) --rpc-url $RPC_URL --broadcast
```

## 5. Wallet Lab: atacar com a sua wallet

```bash
./lab/wallet-lab.sh        # abra http://127.0.0.1:8788 no navegador com o MetaMask
```

A página tem quatro blocos:

1. **Conectar:** adiciona e troca para a rede do laboratório, e mostra o comando `fund-wallet.sh` com o seu endereço.
2. **Moedas:** `mint` de WETH/XMR para você e atalho para mostrar o token no MetaMask.
3. **Ataque 1 (controle de acesso ausente):** tabela com `UnprotectedTreasury` (vulnerável) e
   `UnprotectedTreasuryFixed` (corrigida), mostrando dono e saldo, e um botão **Atacar `withdrawAll()`**.
   O botão primeiro **simula** a chamada e depois envia a transação com gás fixo, para que, na
   versão corrigida, a transação seja minerada como **revertida** e você veja o fracasso.
4. **Registro:** cada passo, com resultado e bloco.

Roteiro sugerido: ataque primeiro a **corrigida** (revert com `OwnableUnauthorizedAccount`, saldo
intacto) e depois a **vulnerável** (sucesso: a tesouraria vai a 0 e a sua conta ganha o saldo).
Como a tesouraria só tem 5 ETH, depois do primeiro ataque bem-sucedido ela está vazia; para repetir,
implante outra só para você:

```bash
source lab/chain-lib.sh
forge create src/vulnerable/UnprotectedTreasury.sol:UnprotectedTreasury --value 5ether \
  --private-key $(account_key 0) --rpc-url $RPC_URL --broadcast
```

Preferir terminal a MetaMask? `./lab/exploit-manual.sh <chave> <novo-endereco>` faz a chamada
por você (mostra saldo antes/depois e decodifica o revert quando o alvo está protegido) — veja
[docs/ataques/01-controle-de-acesso.md](ataques/01-controle-de-acesso.md#replicar-à-mão-terminal).

**Onde ver o que aconteceu:** painel (`./lab/dashboard.sh`, `:8787`), que mostra a transação
decodificada; ou `cast receipt <hash> --rpc-url $RPC_URL`. O Dora (`:36000`) é do consenso e não
lista transações (veja [KURTOSIS.md](KURTOSIS.md#4-dora-o-que-é-e-para-que-serve)).

## 6. Usar as contas do laboratório no MetaMask

Qualquer conta do laboratório pode ser operada pelo MetaMask (útil, por exemplo, para ser a
**vítima** de um ataque de `tx.origin`, pois o dono da carteira vulnerável é a conta #0):

1. No menu do `lab.sh`, opção **6**, informe o número da conta. O script mostra endereço e chave
   privada, derivados na hora da mnemônica padrão do Foundry.
2. MetaMask → ícone da conta → **Adicionar conta → Importar conta** → cole a chave privada.
   (Ou importe a **mnemônica inteira** como carteira nova: traz todas as contas.)

São 20 contas com 1 milhão de ETH. As de número 10 em diante são usadas pelos bots.

## 7. Depois de derrubar e subir a rede

A cadeia recomeça no bloco 0 com o mesmo chain id, e o MetaMask pode reclamar de nonce ou
mostrar saldo velho: **Configurações → Avançado → Limpar dados da aba de atividade**.
Os contratos também somem: refaça o deploy (`./lab/manage.sh start deploy`).
Outros problemas: [SOLUCAO-DE-PROBLEMAS.md](SOLUCAO-DE-PROBLEMAS.md).

## Como os scripts assinam (e por que a sua wallet não assina pelo terminal)

Não há *impersonation*: cada transação do terminal é assinada com a chave de uma conta do
laboratório, derivada **em tempo de execução** da mnemônica pública. A **sua** wallet só recebe saldo
e assina pelo MetaMask (Wallet Lab ou envio manual).
