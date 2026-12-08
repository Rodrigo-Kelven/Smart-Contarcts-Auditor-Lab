// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockERC20} from "../../src/mocks/MockERC20.sol";
import {MiniSwapFactory} from "../../src/protocol/MiniSwapFactory.sol";
import {MiniSwapPair} from "../../src/protocol/MiniSwapPair.sol";
import {MiniSwapRouter, MiniSwapRouterVulnerable} from "../../src/protocol/MiniSwapRouter.sol";

/// @notice Cenário comum dos testes do protocolo: dois tokens, uma pool A/B com
///         100.000 de cada (preço 1:1) e os dois roteadores (corrigido e vulnerável).
abstract contract ProtocolFixture is Test {
    uint256 internal constant RESERVE = 100_000e18;

    MockERC20 internal tokenA;
    MockERC20 internal tokenB;
    MiniSwapFactory internal factory;
    MiniSwapPair internal pair;
    MiniSwapRouter internal routerFixed;
    MiniSwapRouterVulnerable internal routerVuln;

    address internal lp = makeAddr("lp");

    function setUpProtocol() internal {
        vm.warp(1_000_000);
        tokenA = new MockERC20("Token A", "TKA");
        tokenB = new MockERC20("Token B", "TKB");
        factory = new MiniSwapFactory();
        pair = factory.createPair(address(tokenA), address(tokenB));
        routerFixed = new MiniSwapRouter(factory);
        routerVuln = new MiniSwapRouterVulnerable(factory);

        tokenA.mint(lp, RESERVE);
        tokenB.mint(lp, RESERVE);
        vm.startPrank(lp);
        tokenA.approve(address(routerFixed), type(uint256).max);
        tokenB.approve(address(routerFixed), type(uint256).max);
        routerFixed.addLiquidity(address(tokenA), address(tokenB), RESERVE, RESERVE, lp);
        vm.stopPrank();
    }

    /// @dev Dá tokens a `who` e aprova os dois roteadores.
    function fund(address who, uint256 amountA, uint256 amountB) internal {
        if (amountA > 0) tokenA.mint(who, amountA);
        if (amountB > 0) tokenB.mint(who, amountB);
        vm.startPrank(who);
        tokenA.approve(address(routerFixed), type(uint256).max);
        tokenB.approve(address(routerFixed), type(uint256).max);
        tokenA.approve(address(routerVuln), type(uint256).max);
        tokenB.approve(address(routerVuln), type(uint256).max);
        vm.stopPrank();
    }

    function k() internal view returns (uint256) {
        (uint256 r0, uint256 r1,) = pair.getReserves();
        return r0 * r1;
    }
}
