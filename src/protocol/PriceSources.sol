// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MiniSwapPair} from "./MiniSwapPair.sol";

/// @notice Fonte de preço usada pelo MiniLend: preço de 1 token de colateral
///         em unidades do token emprestado, com 18 casas.
interface IPriceSource {
    function price() external view returns (uint256);
}

/// @title SpotPriceSource (VULNERÁVEL)
/// @notice Lê o preço instantâneo das reservas da pool. Quem move a pool dentro
///         da própria transação (ex.: com um flash loan) controla este preço.
contract SpotPriceSource is IPriceSource {
    MiniSwapPair public immutable pair;
    address public immutable collateral;

    constructor(MiniSwapPair _pair, address _collateral) {
        pair = _pair;
        collateral = _collateral;
    }

    function price() external view returns (uint256) {
        (uint256 r0, uint256 r1,) = pair.getReserves();
        return collateral == address(pair.token0()) ? (r1 * 1e18) / r0 : (r0 * 1e18) / r1;
    }
}

/// @title TwapPriceSource (CORRIGIDO)
/// @notice Preço médio no tempo (TWAP) a partir do acumulador do par. Como o par
///         acumula o preço antigo antes de aplicar um swap, mover a pool dentro
///         de um bloco não altera a média: manipular exige sustentar o preço
///         errado por vários blocos, o que custa capital real e é arbitrado.
///         `update()` é livre para qualquer um, mas só após `period` segundos,
///         e guarda a MÉDIA (nunca o spot) como último preço confiável.
contract TwapPriceSource is IPriceSource {
    MiniSwapPair public immutable pair;
    address public immutable collateral;
    uint256 public immutable period;

    uint256 public snapCumulative;
    uint256 public snapTime;
    uint256 public lastPrice;

    constructor(MiniSwapPair _pair, address _collateral, uint256 _period) {
        pair = _pair;
        collateral = _collateral;
        period = _period;
        (uint256 r0, uint256 r1,) = _pair.getReserves();
        bool isToken0 = _collateral == address(_pair.token0());
        lastPrice = isToken0 ? (r1 * 1e18) / r0 : (r0 * 1e18) / r1; // preço inicial de confiança (deploy)
        snapCumulative = _cumulativeNow();
        snapTime = block.timestamp;
    }

    function _isToken0() private view returns (bool) {
        return collateral == address(pair.token0());
    }

    function _cumulativeNow() private view returns (uint256 cum) {
        (uint256 r0, uint256 r1, uint256 last) = pair.getReserves();
        bool isToken0 = _isToken0();
        cum = isToken0 ? pair.price0CumulativeLast() : pair.price1CumulativeLast();
        uint256 dt = block.timestamp - last;
        if (dt > 0 && r0 > 0 && r1 > 0) {
            cum += (isToken0 ? (r1 * 1e18) / r0 : (r0 * 1e18) / r1) * dt;
        }
    }

    function price() public view returns (uint256) {
        uint256 elapsed = block.timestamp - snapTime;
        if (elapsed == 0) return lastPrice;
        return (_cumulativeNow() - snapCumulative) / elapsed;
    }

    function update() external {
        require(block.timestamp - snapTime >= period, "periodo nao completou");
        lastPrice = price();
        snapCumulative = _cumulativeNow();
        snapTime = block.timestamp;
    }
}
