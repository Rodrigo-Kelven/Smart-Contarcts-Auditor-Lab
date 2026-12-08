// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title SimpleAMM
/// @notice Pool de liquidez estilo Uniswap V2 (x * y = k), simplificado para
///         fins didáticos. Serve de "protocolo DeFi" local no laboratório —
///         é aqui que vamos demonstrar manipulação de preço via spot price
///         dentro de uma única transação (o tipo de ataque usado em hacks
///         como o do Harvest Finance e o do Cheese Bank).
/// @dev    Sem proteção de slippage, sem taxas, sem checagens de reentrância —
///         deliberadamente mínimo para deixar o mecanismo de preço visível.
contract SimpleAMM {
    IERC20 public immutable tokenA;
    IERC20 public immutable tokenB;

    uint256 public reserveA;
    uint256 public reserveB;

    event LiquidityAdded(uint256 amountA, uint256 amountB);
    event Swap(address indexed trader, bool aToB, uint256 amountIn, uint256 amountOut);

    constructor(IERC20 _tokenA, IERC20 _tokenB) {
        tokenA = _tokenA;
        tokenB = _tokenB;
    }

    /// @notice Adiciona liquidez na proporção enviada (sem mint de LP token —
    ///         fora do escopo da demo, o foco aqui é o mecanismo de preço).
    function addLiquidity(uint256 amountA, uint256 amountB) external {
        tokenA.transferFrom(msg.sender, address(this), amountA);
        tokenB.transferFrom(msg.sender, address(this), amountB);
        reserveA += amountA;
        reserveB += amountB;
        emit LiquidityAdded(amountA, amountB);
    }

    /// @notice Troca tokenA por tokenB usando a fórmula de produto constante.
    function swapAToB(uint256 amountIn) external returns (uint256 amountOut) {
        tokenA.transferFrom(msg.sender, address(this), amountIn);
        amountOut = _getAmountOut(amountIn, reserveA, reserveB);
        reserveA += amountIn;
        reserveB -= amountOut;
        tokenB.transfer(msg.sender, amountOut);
        emit Swap(msg.sender, true, amountIn, amountOut);
    }

    /// @notice Troca tokenB por tokenA usando a fórmula de produto constante.
    function swapBToA(uint256 amountIn) external returns (uint256 amountOut) {
        tokenB.transferFrom(msg.sender, address(this), amountIn);
        amountOut = _getAmountOut(amountIn, reserveB, reserveA);
        reserveB += amountIn;
        reserveA -= amountOut;
        tokenA.transfer(msg.sender, amountOut);
        emit Swap(msg.sender, false, amountIn, amountOut);
    }

    function _getAmountOut(uint256 amountIn, uint256 reserveIn, uint256 reserveOut)
        internal
        pure
        returns (uint256)
    {
        // Fórmula sem taxa, de propósito: x * y = k
        uint256 numerator = amountIn * reserveOut;
        uint256 denominator = reserveIn + amountIn;
        return numerator / denominator;
    }

    /// @notice "Preço" de tokenA em termos de tokenB, lido diretamente das
    ///         reservas no bloco atual (spot price). Usar isso como oráculo
    ///         é o bug: dentro de uma única transação (ex.: via flash loan)
    ///         é possível desbalancear as reservas, ler o preço manipulado,
    ///         e desfazer o swap no fim da mesma transação.
    function getSpotPrice() public view returns (uint256 priceAInB1e18) {
        require(reserveA > 0, "sem liquidez");
        priceAInB1e18 = (reserveB * 1e18) / reserveA;
    }
}
