# Ataque 1: controle de acesso ausente

Nível: o mais simples. Não precisa de contrato atacante, só de uma chamada.

## Resumo
`UnprotectedTreasury` grava um `owner` no construtor, mas `withdrawAll()` nunca o consulta.
Qualquer endereço chama a função e recebe **todo** o saldo.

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
