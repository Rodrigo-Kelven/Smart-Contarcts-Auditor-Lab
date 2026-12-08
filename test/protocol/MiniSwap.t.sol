// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ProtocolFixture} from "./Fixture.sol";

/// @notice Comportamento básico do swap + fuzz do invariante k.
///         Roda com: forge test --match-contract MiniSwapTest -vvv
contract MiniSwapTest is ProtocolFixture {
    address trader = makeAddr("trader");

    function setUp() public {
        setUpProtocol();
        fund(trader, 1_000_000e18, 1_000_000e18);
    }

    function test_SwapPaysQuotedAmountAndGrowsK() public {
        uint256 kBefore = k();
        uint256 expected = routerFixed.quote(address(tokenA), address(tokenB), 1_000e18);

        vm.prank(trader);
        uint256 out = routerFixed.swapExactTokensForTokens(
            1_000e18, expected, address(tokenA), address(tokenB), trader, block.timestamp
        );

        assertEq(out, expected);
        assertEq(tokenB.balanceOf(trader), 1_000_000e18 + expected);
        assertGt(k(), kBefore, "a taxa de 0,3% faz k crescer");
    }

    function test_RemoveLiquidityReturnsFunds() public {
        uint256 shares = pair.balanceOf(lp);
        vm.startPrank(lp);
        pair.approve(address(routerFixed), shares);
        routerFixed.removeLiquidity(address(tokenA), address(tokenB), shares, lp);
        vm.stopPrank();

        // so ficam presas as cotas minimas (1000 wei) travadas no deploy
        assertGt(tokenA.balanceOf(lp), RESERVE - 1e6);
        assertGt(tokenB.balanceOf(lp), RESERVE - 1e6);
    }

    function test_PairRevertsWhenKWouldDrop() public {
        // pedir mais saida do que o produto constante permite
        vm.prank(trader);
        tokenA.transfer(address(pair), 1e18);
        vm.expectRevert(bytes("K"));
        pair.swap(0, 2e18, trader);
    }

    /// @dev Fuzz: nenhuma troca, em qualquer direção e tamanho, diminui o produto k.
    function testFuzz_SwapKNeverDecreases(uint256 amountIn, bool aToB) public {
        amountIn = bound(amountIn, 1e6, 50_000e18);
        uint256 kBefore = k();
        (address tin, address tout) = aToB ? (address(tokenA), address(tokenB)) : (address(tokenB), address(tokenA));

        vm.prank(trader);
        routerFixed.swapExactTokensForTokens(amountIn, 0, tin, tout, trader, block.timestamp);

        assertGe(k(), kBefore, "k nunca pode diminuir");
    }
}
