// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title TxOriginWalletFixed (CORRIGIDO)
/// @notice Mesma carteira, mas autenticando com `msg.sender` -- o chamador
///         IMEDIATO da função, não quem assinou a transação lá na raiz.
///         Isso fecha o vetor de phishing: um contrato intermediário
///         malicioso chamando `transfer()` vai aparecer como `msg.sender`,
///         não como o dono, e a checagem falha.
contract TxOriginWalletFixed {
    address public owner;

    constructor() payable {
        owner = msg.sender;
    }

    function transfer(address payable to, uint256 amount) external {
        require(msg.sender == owner, "nao autorizado");
        to.transfer(amount);
    }

    receive() external payable {}
}
