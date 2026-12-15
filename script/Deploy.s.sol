// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {SimpleAMM} from "../src/mocks/SimpleAMM.sol";
import {SimpleFlashLender} from "../src/mocks/SimpleFlashLender.sol";
import {ExternalPriceOracle} from "../src/mocks/ExternalPriceOracle.sol";
import {ReentrancyVault} from "../src/vulnerable/ReentrancyVault.sol";
import {ReentrancyVaultFixed} from "../src/fixed/ReentrancyVaultFixed.sol";
import {TxOriginWallet} from "../src/vulnerable/TxOriginWallet.sol";
import {TxOriginWalletFixed} from "../src/fixed/TxOriginWalletFixed.sol";
import {UnprotectedTreasury} from "../src/vulnerable/UnprotectedTreasury.sol";
import {UnprotectedTreasuryFixed} from "../src/fixed/UnprotectedTreasuryFixed.sol";
import {LendingPoolVulnerable} from "../src/vulnerable/LendingPoolVulnerable.sol";
import {LendingPoolFixed} from "../src/fixed/LendingPoolFixed.sol";
import {UncheckedBatchToken} from "../src/vulnerable/UncheckedBatchToken.sol";
import {UncheckedBatchTokenFixed} from "../src/fixed/UncheckedBatchTokenFixed.sol";

/// @title Deploy
/// @notice Script de implantação do laboratório inteiro na chain local do laboratório.
///         Também "financia" (com ETH e tokens mock) o endereço informado em
///         WALLET_ADDRESS -- pensado para ser o endereço real da sua wallet
///         no celular, conectada à chain local via túnel (ver README).
///
/// Uso:
///   ./lab/chain-up.sh (rede multi-node, em outro terminal)
///   export WALLET_ADDRESS=0xSeuEnderecoAqui
///   forge script script/Deploy.s.sol --rpc-url $RPC_URL \
///       --private-key 0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 \
///       --broadcast
///
/// A chave privada acima é a CONTA #0 PADRÃO do Foundry (pública, conhecida,
/// documentada no próprio Foundry) -- serve só para a chain local de teste.
/// NUNCA importe essa chave em nada que toque uma rede real.
contract Deploy is Script {
    function run() external {
        uint256 deployerKey = vm.envOr(
            "DEPLOYER_PRIVATE_KEY", uint256(0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80)
        );
        address walletToFund = vm.envOr("WALLET_ADDRESS", address(0));

        vm.startBroadcast(deployerKey);

        // --- Tokens mock ---
        MockERC20 tokenA = new MockERC20("Lab Wrapped Ether", "WETH");
        MockERC20 tokenB = new MockERC20("Lab Monero", "XMR");
        console2.log("TokenA (WETH):", address(tokenA));
        console2.log("TokenB (XMR):", address(tokenB));

        // --- AMM com liquidez inicial 1:1 ---
        SimpleAMM amm = new SimpleAMM(tokenA, tokenB);
        tokenA.mint(msg.sender, 200_000e18);
        tokenB.mint(msg.sender, 200_000e18);
        tokenA.approve(address(amm), 200_000e18);
        tokenB.approve(address(amm), 200_000e18);
        amm.addLiquidity(100_000e18, 100_000e18);
        console2.log("SimpleAMM:", address(amm));

        // --- Flash lender ---
        SimpleFlashLender lender = new SimpleFlashLender(tokenA, 0);
        tokenA.mint(address(lender), 200_000e18);
        console2.log("SimpleFlashLender:", address(lender));

        // --- Oraculo externo (preco fixo 1:1) ---
        ExternalPriceOracle oracle = new ExternalPriceOracle(1e18);
        console2.log("ExternalPriceOracle:", address(oracle));

        // --- Lending pools (vulneravel + corrigido) ---
        LendingPoolVulnerable poolVuln = new LendingPoolVulnerable(tokenB, tokenA, amm);
        tokenA.mint(address(poolVuln), 50_000e18);
        console2.log("LendingPoolVulnerable:", address(poolVuln));

        LendingPoolFixed poolFixed = new LendingPoolFixed(tokenB, tokenA, oracle);
        tokenA.mint(address(poolFixed), 50_000e18);
        console2.log("LendingPoolFixed:", address(poolFixed));

        // --- Pools de reentrancia (3 vulneraveis + 1 corrigida de comparacao) ---
        ReentrancyVault poolAlfa = new ReentrancyVault();
        ReentrancyVault poolBeta = new ReentrancyVault();
        ReentrancyVault poolGama = new ReentrancyVault();
        ReentrancyVaultFixed vaultFixed = new ReentrancyVaultFixed();
        poolAlfa.deposit{value: 5 ether}();
        poolBeta.deposit{value: 8 ether}();
        poolGama.deposit{value: 3 ether}();
        vaultFixed.deposit{value: 5 ether}();
        console2.log("ReentrancyVault Pool Alfa:", address(poolAlfa));
        console2.log("ReentrancyVault Pool Beta:", address(poolBeta));
        console2.log("ReentrancyVault Pool Gama:", address(poolGama));
        console2.log("ReentrancyVaultFixed:", address(vaultFixed));

        // --- Carteiras tx.origin ---
        TxOriginWallet txWallet = new TxOriginWallet{value: 5 ether}();
        TxOriginWalletFixed txWalletFixed = new TxOriginWalletFixed{value: 5 ether}();
        console2.log("TxOriginWallet:", address(txWallet));
        console2.log("TxOriginWalletFixed:", address(txWalletFixed));

        // --- Tesourarias sem controle de acesso ---
        UnprotectedTreasury treasury = new UnprotectedTreasury{value: 5 ether}();
        UnprotectedTreasuryFixed treasuryFixed = new UnprotectedTreasuryFixed{value: 5 ether}();
        console2.log("UnprotectedTreasury:", address(treasury));
        console2.log("UnprotectedTreasuryFixed:", address(treasuryFixed));

        // --- Tokens com batchTransfer (overflow em unchecked), supply 0: o atacante nao tem saldo ---
        UncheckedBatchToken batchToken = new UncheckedBatchToken(0);
        UncheckedBatchTokenFixed batchTokenFixed = new UncheckedBatchTokenFixed(0);
        console2.log("UncheckedBatchToken:", address(batchToken));
        console2.log("UncheckedBatchTokenFixed:", address(batchTokenFixed));

        // --- Financia a wallet real (celular), se informada ---
        if (walletToFund != address(0)) {
            (bool ok,) = walletToFund.call{value: 50 ether}("");
            require(ok, "falha ao financiar a wallet");
            tokenA.mint(walletToFund, 10_000e18);
            tokenB.mint(walletToFund, 10_000e18);
            console2.log("Wallet financiada com 50 ETH + 10k WETH + 10k XMR:", walletToFund);
        } else {
            console2.log("WALLET_ADDRESS nao definido -- pulei o financiamento da wallet do celular.");
        }

        vm.stopBroadcast();
    }
}
