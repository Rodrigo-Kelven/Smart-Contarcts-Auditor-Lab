// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title UnprotectedTreasuryFixed (CORRIGIDO)
/// @notice Mesma tesouraria, agora usando o padrão `Ownable` do OpenZeppelin
///         (testado em batalha, usado por milhares de projetos) para
///         restringir `withdrawAll` ao dono.
contract UnprotectedTreasuryFixed is Ownable {
    event Deposited(address indexed from, uint256 amount);
    event WithdrawnAll(address indexed to, uint256 amount);

    constructor() payable Ownable(msg.sender) {}

    function deposit() external payable {
        emit Deposited(msg.sender, msg.value);
    }

    // aqui nego se arrombou, somente o dono pode chamar a funcao retirar saldo do contarto
    function withdrawAll() external onlyOwner {
        uint256 amount = address(this).balance;
        (bool success,) = payable(msg.sender).call{value: amount}("");
        require(success, "transferencia falhou");
        emit WithdrawnAll(msg.sender, amount);
    }

    receive() external payable {}
}
