// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title TxOriginWallet (VULNERÁVEL)
/// @notice Carteira simples que só deveria permitir que o dono saque fundos.
/// @dev BUG: usa `tx.origin` para autenticar em vez de `msg.sender`. Isso
///      permite um ataque clássico de phishing: o dono interage com um
///      contrato malicioso qualquer (ex.: um site/dApp enganoso); esse
///      contrato, no meio da execução, chama `transfer()` nesta carteira.
///      Como `tx.origin` ainda é o dono (ele iniciou a transação original),
///      a checagem passa e os fundos vão para o endereço que o atacante
///      quiser -- mesmo que o dono NUNCA tenha chamado esta carteira diretamente.
contract TxOriginWallet {
    address public owner;

    constructor() payable {
        owner = msg.sender;
    }

    function transfer(address payable to, uint256 amount) external {
        // BUG: tx.origin é quem assinou a transação original, não
        // necessariamente quem chamou esta função diretamente.
        require(tx.origin == owner, "nao autorizado");
        to.transfer(amount);
    }

    receive() external payable {}
}
