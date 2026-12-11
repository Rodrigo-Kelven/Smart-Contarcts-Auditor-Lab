// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title UncheckedBatchTokenFixed
/// @notice Correcao: aritmetica checada (sem `unchecked`) no calculo do total.
contract UncheckedBatchTokenFixed {
    mapping(address => uint256) public balanceOf;

    constructor(uint256 supply) {
        balanceOf[msg.sender] = supply;
    }

    function batchTransfer(address[] calldata receivers, uint256 value) external {
        uint256 total = receivers.length * value; // reverte em overflow
        require(balanceOf[msg.sender] >= total, "saldo insuficiente");
        balanceOf[msg.sender] -= total;
        for (uint256 i; i < receivers.length; i++) {
            balanceOf[receivers[i]] += value;
        }
    }
}
