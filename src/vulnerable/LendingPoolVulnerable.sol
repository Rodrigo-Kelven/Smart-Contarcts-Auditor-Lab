// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SimpleAMM} from "../mocks/SimpleAMM.sol";

/// @title LendingPoolVulnerable (VULNERÁVEL)
/// @notice Protocolo de empréstimo simplificado: deposita tokenB como
///         colateral, saca tokenA emprestado contra esse colateral.
/// @dev BUG: usa `SimpleAMM.getSpotPrice()` -- o preço instantâneo das
///      reservas de UMA pool -- como oráculo de preço. Isso é exatamente o
///      padrão usado em hacks reais (Harvest Finance, Cheese Bank, Warp
///      Finance e outros): um atacante pega um flash loan, desbalanceia a
///      pool numa ponta da transação, usa o preço manipulado para emprestar
///      muito mais do que deveria, e desfaz o swap na outra ponta -- tudo
///      dentro do mesmo bloco, sem nunca ficar exposto ao risco de preço.
contract LendingPoolVulnerable {
    IERC20 public immutable collateralToken; // tokenB
    IERC20 public immutable borrowToken; // tokenA
    SimpleAMM public immutable priceSource;

    mapping(address => uint256) public collateralOf;
    mapping(address => uint256) public borrowedOf;

    constructor(IERC20 _collateralToken, IERC20 _borrowToken, SimpleAMM _priceSource) {
        collateralToken = _collateralToken;
        borrowToken = _borrowToken;
        priceSource = _priceSource;
    }

    function depositCollateral(uint256 amount) external {
        collateralToken.transferFrom(msg.sender, address(this), amount);
        collateralOf[msg.sender] += amount;
    }

    /// @dev Preço lido ao vivo da pool, no mesmo bloco/transação do borrow --
    ///      isso é o oráculo manipulável.
    function maxBorrowable(address user) public view returns (uint256) {
        uint256 priceAInB1e18 = priceSource.getSpotPrice();
        return (collateralOf[user] * 1e18) / priceAInB1e18;
    }

    function borrow(uint256 amount) external {
        uint256 capacity = maxBorrowable(msg.sender);
        require(borrowedOf[msg.sender] + amount <= capacity, "excede colateral");
        borrowedOf[msg.sender] += amount;
        borrowToken.transfer(msg.sender, amount);
    }

    function poolBalance() external view returns (uint256) {
        return borrowToken.balanceOf(address(this));
    }
}
