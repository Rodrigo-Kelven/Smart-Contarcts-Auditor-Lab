// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ReentrancyVault (VULNERÁVEL)
/// @notice Cofre simples de ETH, no estilo do bug clássico do The DAO (2016).
/// @dev BUG: `withdraw` manda o ETH (chamada externa) ANTES de zerar o saldo
///      do usuário. Isso viola o padrão Checks-Effects-Interactions e permite
///      reentrância: o contrato atacante recebe o ETH via `receive()`, chama
///      `withdraw` de novo antes do saldo ser zerado, e repete o saque várias
///      vezes na mesma transação.
contract ReentrancyVault {
    mapping(address => uint256) public balances;

    event Deposited(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);

    function deposit() external payable {
        balances[msg.sender] += msg.value;
        emit Deposited(msg.sender, msg.value);
    }

    /// @dev Ordem errada: Interaction (call) antes de Effect (zerar saldo).
    function withdraw() external {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "sem saldo");

        // INTERACTION primeiro -- aqui mora o bug.
        (bool success,) = msg.sender.call{value: amount}("");
        require(success, "transferencia falhou");

        // EFFECT depois -- tarde demais se o destinatário reentrar.
        balances[msg.sender] = 0;
        emit Withdrawn(msg.sender, amount);
    }

    function balanceOf(address user) external view returns (uint256) {
        return balances[user];
    }

    function totalHeld() external view returns (uint256) {
        return address(this).balance;
    }
}
