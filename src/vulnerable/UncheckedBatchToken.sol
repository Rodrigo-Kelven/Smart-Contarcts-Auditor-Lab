// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title UncheckedBatchToken (VULNERAVEL)
/// @notice Token minimo com `batchTransfer`.
/// @dev BUG: `unchecked` desliga a protecao de overflow do 0.8 em
///      `receivers.length * value`. Com value = 2**255 e 2 destinatarios o
///      total vira 0, a checagem de saldo passa e cada destinatario recebe 2**255.
contract UncheckedBatchToken {
    mapping(address => uint256) public balanceOf;

    constructor(uint256 supply) {
        balanceOf[msg.sender] = supply;
    }

    function batchTransfer(address[] calldata receivers, uint256 value) external {
        uint256 total;
        unchecked {
            total = receivers.length * value; // BUG: overflow silencioso
        }
        require(balanceOf[msg.sender] >= total, "saldo insuficiente");
        balanceOf[msg.sender] -= total;
        for (uint256 i; i < receivers.length; i++) {
            balanceOf[receivers[i]] += value;
        }
    }
}
