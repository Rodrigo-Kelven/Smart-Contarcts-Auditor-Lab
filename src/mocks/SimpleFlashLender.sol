// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

interface IFlashBorrower {
    function onFlashLoan(address token, uint256 amount, uint256 fee) external;
}

/// @title SimpleFlashLender
/// @notice Flash loan minimalista (sem taxa, por padrão) para demonstrar, em
///         laboratório, como um flash loan permite desbalancear uma pool
///         dentro de uma única transação e desfazer a posição no final —
///         igual à mecânica usada em ataques reais a protocolos DeFi.
contract SimpleFlashLender {
    IERC20 public immutable token;
    uint256 public feeBps; // 0 = sem taxa, para deixar o PoC mais didático

    constructor(IERC20 _token, uint256 _feeBps) {
        token = _token;
        feeBps = _feeBps;
    }

    function liquidity() external view returns (uint256) {
        return token.balanceOf(address(this));
    }

    /// @notice Empresta `amount` ao chamador, executa o callback dele, e
    ///         exige que o valor (+ taxa) volte ainda na mesma transação.
    function flashLoan(uint256 amount) external {
        uint256 balanceBefore = token.balanceOf(address(this));
        require(amount <= balanceBefore, "liquidez insuficiente");

        uint256 fee = (amount * feeBps) / 10_000;
        token.transfer(msg.sender, amount);

        IFlashBorrower(msg.sender).onFlashLoan(address(token), amount, fee);

        uint256 balanceAfter = token.balanceOf(address(this));
        require(balanceAfter >= balanceBefore + fee, "flash loan nao devolvido");
    }
}
