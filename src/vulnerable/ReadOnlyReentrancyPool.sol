// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SharePool (VULNERAVEL a reentrancia somente-leitura)
/// @notice Pool de ETH com cotas; `price()` = ETH por cota (1e18).
/// @dev BUG: `withdraw` envia o ETH ANTES de queimar as cotas. Durante o callback
///      o saldo ja caiu mas `totalShares` nao: `price()` (view) retorna valor
///      inconsistente para quem a consulta no meio (ex.: o `ShareLender`).
///      Nao ha reentrada NESTE contrato, e sim em quem confia na view.
contract SharePool {
    mapping(address => uint256) public shares;
    uint256 public totalShares;

    function deposit() external payable {
        uint256 minted = totalShares == 0 ? msg.value : (msg.value * totalShares) / (address(this).balance - msg.value);
        shares[msg.sender] += minted;
        totalShares += minted;
    }

    function price() public view returns (uint256) {
        return totalShares == 0 ? 1e18 : (address(this).balance * 1e18) / totalShares;
    }

    function withdraw(uint256 amount) external {
        uint256 eth = (amount * address(this).balance) / totalShares;
        (bool ok,) = msg.sender.call{value: eth}(""); // BUG: interacao antes do efeito
        require(ok, "falha no envio");
        shares[msg.sender] -= amount;
        totalShares -= amount;
    }
}

/// @title ShareLender
/// @notice Consumidor que avalia colateral em cotas pelo `price()` da pool e
///         permite liquidar posicoes subcolateralizadas.
contract ShareLender {
    SharePool public immutable pool;
    mapping(address => uint256) public debt; // em wei
    mapping(address => bool) public liquidated;

    constructor(SharePool _pool) {
        pool = _pool;
    }

    function registerDebt(uint256 amount) external {
        debt[msg.sender] = amount;
    }

    function collateralValue(address user) public view returns (uint256) {
        return (pool.shares(user) * pool.price()) / 1e18;
    }

    function liquidate(address user) external {
        require(collateralValue(user) < debt[user], "posicao saudavel");
        liquidated[user] = true;
    }
}
