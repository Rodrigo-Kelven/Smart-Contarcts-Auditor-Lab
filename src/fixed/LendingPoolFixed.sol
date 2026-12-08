// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ExternalPriceOracle} from "../mocks/ExternalPriceOracle.sol";

/// @title LendingPoolFixed (CORRIGIDO)
/// @notice Mesmo protocolo de empréstimo, mas consultando um oráculo externo
///         (`ExternalPriceOracle`) em vez do spot price de uma pool. Como o
///         preço não vem das reservas que o próprio atacante pode mover
///         dentro da transação, o ataque de flash loan + manipulação de
///         preço deixa de funcionar -- o preço usado para calcular o
///         colateral não muda, não importa quanto o atacante desbalanceie
///         qualquer pool.
/// @dev   Em produção, reforce isso com: múltiplas fontes de preço, checagem
///        de "staleness" do feed, e/ou um TWAP calculado sobre uma janela de
///        tempo (não de um único bloco).
contract LendingPoolFixed {
    IERC20 public immutable collateralToken;
    IERC20 public immutable borrowToken;
    ExternalPriceOracle public immutable priceSource;

    mapping(address => uint256) public collateralOf;
    mapping(address => uint256) public borrowedOf;

    constructor(IERC20 _collateralToken, IERC20 _borrowToken, ExternalPriceOracle _priceSource) {
        collateralToken = _collateralToken;
        borrowToken = _borrowToken;
        priceSource = _priceSource;
    }

    function depositCollateral(uint256 amount) external {
        collateralToken.transferFrom(msg.sender, address(this), amount);
        collateralOf[msg.sender] += amount;
    }

    function maxBorrowable(address user) public view returns (uint256) {
        uint256 priceAInB1e18 = priceSource.priceAInB1e18();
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
