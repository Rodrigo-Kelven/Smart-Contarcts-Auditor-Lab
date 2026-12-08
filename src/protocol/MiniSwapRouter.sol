// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {MiniSwapFactory} from "./MiniSwapFactory.sol";
import {MiniSwapPair} from "./MiniSwapPair.sol";

/// @notice Lógica comum: liquidez e a troca em si. As duas versões do roteador
///         diferem apenas nas proteções de quem troca (slippage e prazo).
abstract contract MiniSwapRouterBase {
    using SafeERC20 for IERC20;

    MiniSwapFactory public immutable factory;

    constructor(MiniSwapFactory _factory) {
        factory = _factory;
    }

    function _pair(address a, address b) internal view returns (MiniSwapPair p) {
        p = factory.getPair(a, b);
        require(address(p) != address(0), "par inexistente");
    }

    /// @notice Quanto sai ao entrar `amountIn`, já descontada a taxa de 0,3 %.
    function getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut) public pure returns (uint256) {
        uint256 amountInWithFee = amountIn * 997;
        return (amountInWithFee * reserveOut) / (reserveIn * 1000 + amountInWithFee);
    }

    function quote(address tokenIn, address tokenOut, uint256 amountIn) external view returns (uint256) {
        MiniSwapPair p = _pair(tokenIn, tokenOut);
        (uint256 r0, uint256 r1,) = p.getReserves();
        (uint256 rIn, uint256 rOut) = tokenIn == address(p.token0()) ? (r0, r1) : (r1, r0);
        return getAmountOut(amountIn, rIn, rOut);
    }

    function _swapExact(address tokenIn, address tokenOut, uint256 amountIn, address to)
        internal
        returns (uint256 amountOut)
    {
        MiniSwapPair p = _pair(tokenIn, tokenOut);
        (uint256 r0, uint256 r1,) = p.getReserves();
        bool inIsToken0 = tokenIn == address(p.token0());
        amountOut = inIsToken0 ? getAmountOut(amountIn, r0, r1) : getAmountOut(amountIn, r1, r0);
        IERC20(tokenIn).safeTransferFrom(msg.sender, address(p), amountIn);
        if (inIsToken0) p.swap(0, amountOut, to);
        else p.swap(amountOut, 0, to);
    }

    function addLiquidity(address tokenA, address tokenB, uint256 amountA, uint256 amountB, address to)
        external
        returns (uint256 liquidity)
    {
        MiniSwapPair p = _pair(tokenA, tokenB);
        IERC20(tokenA).safeTransferFrom(msg.sender, address(p), amountA);
        IERC20(tokenB).safeTransferFrom(msg.sender, address(p), amountB);
        liquidity = p.mint(to);
    }

    /// @return amount0 amount1 Quantidades na ordem canônica do par (token0, token1).
    function removeLiquidity(address tokenA, address tokenB, uint256 liquidity, address to)
        external
        returns (uint256 amount0, uint256 amount1)
    {
        MiniSwapPair p = _pair(tokenA, tokenB);
        IERC20(address(p)).safeTransferFrom(msg.sender, address(p), liquidity);
        (amount0, amount1) = p.burn(to);
    }
}

/// @title MiniSwapRouter (CORRIGIDO)
/// @notice Respeita o limite de slippage (`amountOutMin`) e o prazo (`deadline`)
///         escolhidos por quem troca: se um sanduíche piorar o preço além do
///         tolerado, a transação reverte e o usuário não perde nada.
contract MiniSwapRouter is MiniSwapRouterBase {
    constructor(MiniSwapFactory _factory) MiniSwapRouterBase(_factory) {}

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address tokenIn,
        address tokenOut,
        address to,
        uint256 deadline
    ) external returns (uint256 amountOut) {
        require(block.timestamp <= deadline, "deadline expirado");
        amountOut = _swapExact(tokenIn, tokenOut, amountIn, to);
        require(amountOut >= amountOutMin, "slippage excedido");
    }
}

/// @title MiniSwapRouterVulnerable (VULNERÁVEL)
/// @notice Aceita `amountOutMin` e `deadline` na assinatura, mas NUNCA os
///         confere. Qualquer um que veja a troca pendente pode "sanduichá-la":
///         comprar antes (subindo o preço), deixar a vítima comprar caro e
///         vender depois, ficando com a diferença.
contract MiniSwapRouterVulnerable is MiniSwapRouterBase {
    constructor(MiniSwapFactory _factory) MiniSwapRouterBase(_factory) {}

    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256, /* amountOutMin: ignorado (BUG) */
        address tokenIn,
        address tokenOut,
        address to,
        uint256 /* deadline: ignorado (BUG) */
    )
        external
        returns (uint256 amountOut)
    {
        amountOut = _swapExact(tokenIn, tokenOut, amountIn, to);
    }
}
