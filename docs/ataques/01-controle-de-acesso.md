# Ataque 1: controle de acesso ausente

Nível: o mais simples. Não precisa de contrato atacante, só de uma chamada.

## Resumo
`UnprotectedTreasury` grava um `owner` no construtor, mas `withdrawAll()` nunca o consulta.
Qualquer endereço chama a função e recebe **todo** o saldo.

## Analogia
Imagine um cofre de banco com uma placa escrita "Propriedade do João", mas a porta não tem
fechadura. Qualquer pessoa que entrar na sala e apertar o botão "Sacar Tudo" leva o dinheiro,
porque ninguém confere o documento de quem apertou o botão.

Esta é a falha mais básica de segurança em contratos inteligentes: o **Controle de Acesso
Ausente** (*Missing Access Control*).

## O que é o problema
Quando o contrato é criado, o programador anota na memória quem é o dono (`owner`). Porém, ao
escrever a função que saca todo o dinheiro (`withdrawAll`), esqueceu a trava que pergunta:
"quem está pedindo esse saque é o dono?".

Como a função é pública (`external`), qualquer pessoa na internet pode "apertar o botão" e o
contrato obedece, transferindo todo o saldo (`address(this).balance`) para quem chamou
(`msg.sender`).

## Como o ataque acontece
É o ataque mais simples que existe: não exige nenhum código malicioso complexo.
1. O hacker (chamado de `eve` no exercício) lê o código público do contrato.
2. Ele vê o botão `withdrawAll()` aberto para qualquer um.
3. Conecta a própria carteira e chama essa função diretamente.
4. O contrato pega todo o dinheiro (no teste, 20 ETH) e envia para a carteira do hacker.

## Arquivos
| Papel | Arquivo |
|---|---|
| Vulnerável | `src/vulnerable/UnprotectedTreasury.sol` (bug na linha 27) |
| Corrigido | `src/fixed/UnprotectedTreasuryFixed.sol` (`onlyOwner`) |
| Teste | `test/exploits/UnprotectedTreasury.t.sol` |

## Causa raiz
```solidity
function withdrawAll() external {            // qualquer um pode chamar
    uint256 amount = address(this).balance;  // todo o saldo
    payable(msg.sender).call{value: amount}(""); 
    // Pega o endereço de quem executou a função (msg.sender) e o converte para o tipo payable (pagável)
    // autorizando-o a receber
}
```
Guardar o dono no construtor não protege nada: o construtor roda uma vez e só armazena o valor.
Proteger é **ler** esse valor dentro da função e reverter se `msg.sender` for outro.

## Replicar no Foundry
```bash
forge test --match-contract UnprotectedTreasuryTest -vvvv
```
- `test_AnyoneCanDrainVulnerableTreasury`: `eve`, sem privilégio, saca 20 ETH. Trace esperado:
  `eve::receive{value: 20000000000000000000}()` e `emit WithdrawnAll(to: eve, ...)`.
- `test_OnlyOwnerCanDrainFixedTreasury`: a mesma chamada da `eve` dá
  `Revert OwnableUnauthorizedAccount(eve)` e o dono real saca normalmente.

`[PASS]` no vulnerável = o ataque funcionou. `[PASS]` no corrigido = o ataque foi barrado.

## Replicar à mão (Wallet Lab)
```bash
./lab/wallet-lab.sh      # roteiro completo em docs/WALLET.md
```
1. Conecte o MetaMask com uma conta que **não** é a dona.
2. Chame `withdrawAll()` no contrato vulnerável: o saldo da tesouraria vai a 0.
3. Chame no corrigido: a transação falha com `OwnableUnauthorizedAccount`.

## Replicar à mão (terminal)
Sem MetaMask: informe sua wallet e o endereço do contrato, e o script chama
`withdrawAll()` por você, mostrando o saldo antes/depois.
```bash
./lab/exploit-manual.sh <chave-ou-endereco-da-sua-wallet> <endereco-do-UnprotectedTreasury>
```
- O 1º argumento aceita a **chave privada** direto, ou o **endereço** de uma das 20
  contas de teste do laboratório (a chave é resolvida sozinha — `key_of`, de
  `lab/chain-lib.sh`). Para um endereço de fora do laboratório isso não funciona: não
  existe forma de derivar a chave privada só a partir do endereço (é um cálculo
  criptográfico de via única; é exatamente por isso que uma wallet é segura).
- Contra o **vulnerável**: saldo do contrato vai a 0, saldo da sua wallet sobe (código 0).
- Contra o **`UnprotectedTreasuryFixed`**: reverte com `OwnableUnauthorizedAccount` (código 1).
- Sem argumentos, o script pergunta a chave/endereço e o endereço do contrato na hora;
  também é o comando
  usado pelo atalho `l) ao vivo` do menu (`./lab/menu.sh`, cenário `controle_acesso`).

## Correção
`Ownable` do OpenZeppelin + modifier `onlyOwner`. Ele compara `msg.sender` (quem chamou agora)
com `owner()` (o dono gravado) e reverte se forem diferentes.

## Caso real
Parity Multisig (2017): falta de proteção/inicialização em código de carteira levou a roubo de
cerca de US$ 30 milhões e, depois, ao bloqueio permanente de centenas de milhares de ETH.
Valores aproximados; confira o post-mortem antes de citar.

## Checklist de auditoria
Para **cada** função `external`/`public`, pergunte: *quem deveria poder chamar isto, e o código
impõe isso?* Atenção máxima a `withdraw*`, `initialize`, `mint`, `upgrade`, `set*`, `pause`.
`external` costuma ser necessário; o bug é a ausência da restrição, não a visibilidade.

## Fixação
1. Por que gravar o `owner` no construtor não protegeu o contrato? Porque nenhuma função lê esse valor para barrar quem chama.
2. O que o `onlyOwner` compara? `msg.sender` com `owner()`.
3. Que pergunta o auditor faz? "Quem deveria poder chamar esta função, e o código impõe isso?"
