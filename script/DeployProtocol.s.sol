// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {SimpleFlashLender} from "../src/mocks/SimpleFlashLender.sol";
import {MiniSwapFactory} from "../src/protocol/MiniSwapFactory.sol";
import {MiniSwapPair} from "../src/protocol/MiniSwapPair.sol";
import {MiniSwapRouter, MiniSwapRouterVulnerable} from "../src/protocol/MiniSwapRouter.sol";
import {SpotPriceSource, TwapPriceSource} from "../src/protocol/PriceSources.sol";
import {MiniLend} from "../src/protocol/MiniLend.sol";
import {MiniVaultVulnerable, MiniVaultFixed} from "../src/protocol/MiniVault.sol";

/// @title DeployProtocol
/// @notice Implanta o protocolo de exemplo (MiniSwap + MiniLend + vaults) na Anvil
///         local, reaproveitando os tokens LTA/LTB do Deploy.s.sol (TOKEN_A/TOKEN_B).
///         Sem essas variáveis, cria tokens novos (útil para rodar isolado).
///
/// Uso (o lab.sh já faz isso):
///   TOKEN_A=0x... TOKEN_B=0x... forge script script/DeployProtocol.s.sol \
///       --rpc-url http://127.0.0.1:8545 --private-key <conta #0 da Anvil> --broadcast
contract DeployProtocol is Script {
    uint256 constant LIQUIDITY = 200_000e18; // cada lado da pool
    uint256 constant LEND_CASH = 300_000e18; // tokenA em cada mercado de empréstimo
    uint256 constant TWAP_PERIOD = 5 minutes;

    function run() external {
        uint256 deployerKey = vm.envOr(
            "DEPLOYER_PRIVATE_KEY", uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80)
        );
        address deployer = vm.addr(deployerKey);

        vm.startBroadcast(deployerKey);

        MockERC20 tokenA;
        MockERC20 tokenB;
        address envA = vm.envOr("TOKEN_A", address(0));
        address envB = vm.envOr("TOKEN_B", address(0));
        if (envA != address(0) && envB != address(0)) {
            tokenA = MockERC20(envA);
            tokenB = MockERC20(envB);
        } else {
            tokenA = new MockERC20("Lab Token A", "LTA");
            tokenB = new MockERC20("Lab Token B", "LTB");
        }

        // --- MiniSwap: fábrica, par A/B, roteadores (corrigido e vulnerável) ---
        MiniSwapFactory factory = new MiniSwapFactory();
        MiniSwapPair pair = factory.createPair(address(tokenA), address(tokenB));
        MiniSwapRouter router = new MiniSwapRouter(factory);
        MiniSwapRouterVulnerable routerVuln = new MiniSwapRouterVulnerable(factory);

        tokenA.mint(deployer, LIQUIDITY + 2 * LEND_CASH + 1_000_000e18);
        tokenB.mint(deployer, LIQUIDITY);
        tokenA.approve(address(router), LIQUIDITY);
        tokenB.approve(address(router), LIQUIDITY);
        router.addLiquidity(address(tokenA), address(tokenB), LIQUIDITY, LIQUIDITY, deployer);

        // --- Mercados de empréstimo: preço spot (vulnerável) e TWAP (corrigido) ---
        SpotPriceSource spot = new SpotPriceSource(pair, address(tokenB));
        TwapPriceSource twap = new TwapPriceSource(pair, address(tokenB), TWAP_PERIOD);
        MiniLend lendVuln = new MiniLend(tokenB, tokenA, spot, 10_000);
        MiniLend lendFixed = new MiniLend(tokenB, tokenA, twap, 5_000);
        tokenA.approve(address(lendVuln), LEND_CASH);
        tokenA.approve(address(lendFixed), LEND_CASH);
        lendVuln.supply(LEND_CASH);
        lendFixed.supply(LEND_CASH);

        // --- Flash loan para os ataques de oráculo ---
        SimpleFlashLender flash = new SimpleFlashLender(tokenA, 0);
        tokenA.transfer(address(flash), 1_000_000e18);

        // --- Vaults (ERC-4626 simplificado), em tokenA ---
        MiniVaultVulnerable vaultVuln = new MiniVaultVulnerable(tokenA);
        MiniVaultFixed vaultFixed = new MiniVaultFixed(tokenA);

        vm.stopBroadcast();

        console2.log("MiniSwapFactory:", address(factory));
        console2.log("MiniSwapPair (LTA/LTB):", address(pair));
        console2.log("MiniSwapRouter:", address(router));
        console2.log("MiniSwapRouterVulnerable:", address(routerVuln));
        console2.log("SpotPriceSource:", address(spot));
        console2.log("TwapPriceSource:", address(twap));
        console2.log("MiniLend (vulneravel, spot):", address(lendVuln));
        console2.log("MiniLend (corrigido, TWAP):", address(lendFixed));
        console2.log("ProtocolFlashLender:", address(flash));
        console2.log("MiniVaultVulnerable:", address(vaultVuln));
        console2.log("MiniVaultFixed:", address(vaultFixed));
    }
}
