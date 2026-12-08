// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title ReentrancyVaultFixed (CORRIGIDO)
/// @notice Mesma lógica de negócio do ReentrancyVault, mas com duas camadas
///         de defesa contra reentrância:
///         1) Checks-Effects-Interactions: o saldo é zerado ANTES da
///            chamada externa.
///         2) `nonReentrant` (OpenZeppelin ReentrancyGuard) como defesa em
///            profundidade, caso alguma função futura quebre a ordem CEI.
contract ReentrancyVaultFixed is ReentrancyGuard {
    mapping(address => uint256) public balances;

    event Deposited(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);

    function deposit() external payable {
        balances[msg.sender] += msg.value;
        emit Deposited(msg.sender, msg.value);
    }

    function withdraw() external nonReentrant {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "sem saldo");

        // EFFECT primeiro: zera o saldo antes de qualquer chamada externa.
        balances[msg.sender] = 0;

        // INTERACTION depois: mesmo que o destinatário reentre, o saldo
        // já está zerado e o `nonReentrant` bloqueia a reentrada de qualquer forma.
        (bool success,) = msg.sender.call{value: amount}("");
        require(success, "transferencia falhou");

        emit Withdrawn(msg.sender, amount);
    }

    function balanceOf(address user) external view returns (uint256) {
        return balances[user];
    }

    function totalHeld() external view returns (uint256) {
        return address(this).balance;
    }
}
