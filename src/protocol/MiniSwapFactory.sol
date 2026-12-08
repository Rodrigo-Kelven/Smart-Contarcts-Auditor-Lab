// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MiniSwapPair} from "./MiniSwapPair.sol";

/// @title MiniSwapFactory
/// @notice Cria e registra um par por combinação de tokens (ordem canônica por endereço).
contract MiniSwapFactory {
    mapping(address => mapping(address => MiniSwapPair)) public getPair;
    MiniSwapPair[] public allPairs;

    event PairCreated(address indexed token0, address indexed token1, address pair);

    function allPairsLength() external view returns (uint256) {
        return allPairs.length;
    }

    function createPair(address tokenA, address tokenB) external returns (MiniSwapPair pair) {
        require(tokenA != tokenB, "tokens iguais");
        (address t0, address t1) = tokenA < tokenB ? (tokenA, tokenB) : (tokenB, tokenA);
        require(t0 != address(0), "endereco zero");
        require(address(getPair[t0][t1]) == address(0), "par ja existe");
        pair = new MiniSwapPair(IERC20(t0), IERC20(t1));
        getPair[t0][t1] = pair;
        getPair[t1][t0] = pair;
        allPairs.push(pair);
        emit PairCreated(t0, t1, address(pair));
    }
}
