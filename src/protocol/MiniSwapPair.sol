// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title MiniSwapPair
/// @notice Par de liquidez de produto constante (x*y=k), no estilo Uniswap V2,
///         com taxa de 0,3 %, token LP e preço acumulado para TWAP.
///         Contrato "base" do protocolo de exemplo: as vulnerabilidades
///         didáticas ficam no roteador, no oráculo e no vault.
contract MiniSwapPair is ERC20, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MINIMUM_LIQUIDITY = 1000;

    IERC20 public immutable token0;
    IERC20 public immutable token1;

    uint256 public reserve0;
    uint256 public reserve1;
    uint256 public blockTimestampLast;
    // Soma de (preço * segundos). O preço é a reserva oposta / reserva, com 18 casas.
    uint256 public price0CumulativeLast; // preço do token0 em token1
    uint256 public price1CumulativeLast; // preço do token1 em token0

    event Mint(address indexed to, uint256 amount0, uint256 amount1, uint256 liquidity);
    event Burn(address indexed to, uint256 amount0, uint256 amount1);
    event Swap(address indexed to, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out);

    constructor(IERC20 _token0, IERC20 _token1) ERC20("MiniSwap LP", "MSLP") {
        token0 = _token0;
        token1 = _token1;
    }

    function getReserves() external view returns (uint256, uint256, uint256) {
        return (reserve0, reserve1, blockTimestampLast);
    }

    /// @dev Acumula o preço ANTIGO pelo tempo decorrido e só então grava as
    ///      novas reservas. Por isso uma manipulação feita no mesmo bloco
    ///      contribui com zero segundo ao preço acumulado (base do TWAP).
    function _update(uint256 balance0, uint256 balance1) private {
        uint256 dt = block.timestamp - blockTimestampLast;
        if (dt > 0 && reserve0 > 0 && reserve1 > 0) {
            price0CumulativeLast += ((reserve1 * 1e18) / reserve0) * dt;
            price1CumulativeLast += ((reserve0 * 1e18) / reserve1) * dt;
        }
        reserve0 = balance0;
        reserve1 = balance1;
        blockTimestampLast = block.timestamp;
    }

    /// @dev Raiz quadrada inteira (método babilônico), como no Uniswap V2.
    function _sqrt(uint256 y) private pure returns (uint256 z) {
        if (y > 3) {
            z = y;
            uint256 x = y / 2 + 1;
            while (x < z) {
                z = x;
                x = (y / x + x) / 2;
            }
        } else if (y != 0) {
            z = 1;
        }
    }

    /// @notice Cria cotas LP para quem acabou de transferir os dois tokens ao par.
    function mint(address to) external nonReentrant returns (uint256 liquidity) {
        uint256 balance0 = token0.balanceOf(address(this));
        uint256 balance1 = token1.balanceOf(address(this));
        uint256 amount0 = balance0 - reserve0;
        uint256 amount1 = balance1 - reserve1;
        uint256 supply = totalSupply();
        if (supply == 0) {
            liquidity = _sqrt(amount0 * amount1) - MINIMUM_LIQUIDITY;
            _mint(address(0xdead), MINIMUM_LIQUIDITY); // trava a liquidez mínima para sempre
        } else {
            uint256 l0 = (amount0 * supply) / reserve0;
            uint256 l1 = (amount1 * supply) / reserve1;
            liquidity = l0 < l1 ? l0 : l1;
        }
        require(liquidity > 0, "liquidez insuficiente");
        _mint(to, liquidity);
        _update(balance0, balance1);
        emit Mint(to, amount0, amount1, liquidity);
    }

    /// @notice Queima as cotas LP transferidas ao par e devolve os tokens.
    function burn(address to) external nonReentrant returns (uint256 amount0, uint256 amount1) {
        uint256 balance0 = token0.balanceOf(address(this));
        uint256 balance1 = token1.balanceOf(address(this));
        uint256 liquidity = balanceOf(address(this));
        uint256 supply = totalSupply();
        amount0 = (liquidity * balance0) / supply;
        amount1 = (liquidity * balance1) / supply;
        require(amount0 > 0 && amount1 > 0, "liquidez insuficiente");
        _burn(address(this), liquidity);
        token0.safeTransfer(to, amount0);
        token1.safeTransfer(to, amount1);
        _update(token0.balanceOf(address(this)), token1.balanceOf(address(this)));
        emit Burn(to, amount0, amount1);
    }

    /// @notice Envia os tokens de saída e exige que o produto k (já com a taxa) não diminua.
    function swap(uint256 amount0Out, uint256 amount1Out, address to) external nonReentrant {
        require(amount0Out > 0 || amount1Out > 0, "saida zero");
        require(amount0Out < reserve0 && amount1Out < reserve1, "liquidez insuficiente");
        if (amount0Out > 0) token0.safeTransfer(to, amount0Out);
        if (amount1Out > 0) token1.safeTransfer(to, amount1Out);
        uint256 balance0 = token0.balanceOf(address(this));
        uint256 balance1 = token1.balanceOf(address(this));
        uint256 amount0In = balance0 > reserve0 - amount0Out ? balance0 - (reserve0 - amount0Out) : 0;
        uint256 amount1In = balance1 > reserve1 - amount1Out ? balance1 - (reserve1 - amount1Out) : 0;
        require(amount0In > 0 || amount1In > 0, "entrada zero");
        // taxa de 0,3 %: so 99,7 % da entrada conta para o produto constante
        uint256 balance0Adj = balance0 * 1000 - amount0In * 3;
        uint256 balance1Adj = balance1 * 1000 - amount1In * 3;
        require(balance0Adj * balance1Adj >= reserve0 * reserve1 * 1_000_000, "K");
        _update(balance0, balance1);
        emit Swap(to, amount0In, amount1In, amount0Out, amount1Out);
    }
}
