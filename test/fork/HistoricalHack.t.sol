// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title HistoricalHackTest
/// @notice Template de "replay" de um hack DeFi real, contra um fork do
///         mainnet pouco antes do ataque acontecer. ESTE TESTE NAO RODA NO
///         SANDBOX do laboratório (o ambiente que gerou este repositório não
///         tem saída de rede para RPCs de mainnet) -- ele é para você rodar
///         na SUA máquina, com uma chave de RPC de arquivo histórico
///         (Alchemy, Infura, QuickNode etc. no plano gratuito já servem).
///
///         Por que isso é valioso para a palestra: você mostra, ao vivo, os
///         contratos REAIS e os saldos REAIS de um protocolo no exato bloco
///         antes de um hack famoso acontecer -- sem gastar um real e sem
///         nenhum risco, porque é só leitura/simulação local.
///
/// Como usar:
///   1) Pegue uma chave de RPC de arquivo (archive node) -- ex.: Alchemy
///      "Growth" free tier já cobre isso.
///   2) export MAINNET_RPC_URL="https://eth-mainnet.g.alchemy.com/v2/SUA_CHAVE"
///   3) Escolha o hack que vai apresentar e confirme no Etherscan:
///        - o endereço do contrato vulnerável
///        - o número do bloco IMEDIATAMENTE ANTES da transação de ataque
///          (normalmente post-mortems e o Etherscan trazem o hash da tx de
///          ataque -- o bloco anterior a ela é o que você quer forkar)
///   4) Preencha as constantes abaixo com esses valores.
///   5) forge test --match-contract HistoricalHackTest -vvvv --fork-url $MAINNET_RPC_URL
///
/// Candidatos bons para a palestra (todos com post-mortems públicos e bem
/// documentados -- confirme endereços/blocos no Etherscan antes de usar em
/// público, contratos podem ter sido migrados/pausados desde então):
///   - Harvest Finance (Out/2020): mesma classe de bug do nosso
///     FlashLoanOracleAttacker -- manipulação de spot price de uma pool
///     Curve/Uniswap para inflar o valor de um vault.
///   - bZx/Fulcrum (Fev/2020): dois incidentes seguidos de manipulação de
///     preço via flash loan, um dos primeiros exemplos documentados da
///     técnica.
///   - Cream Finance (varias vezes em 2021): reentrância cross-contract e
///     manipulação de oráculo.
contract HistoricalHackTest is Test {
    // --- PREENCHA ANTES DE RODAR (ver Etherscan / post-mortem do hack escolhido) ---
    uint256 constant FORK_BLOCK = 0; // bloco imediatamente ANTES do ataque
    address constant VULNERABLE_PROTOCOL = address(0); // contrato alvo real
    address constant TOKEN_OF_INTEREST = address(0); // ex.: o token drenado

    function setUp() public {
        string memory rpcUrl = vm.envOr("MAINNET_RPC_URL", string(""));
        if (bytes(rpcUrl).length == 0) {
            vm.skip(true); // sem RPC de mainnet configurado: ignora em vez de falhar
        }
        if (FORK_BLOCK == 0) {
            vm.createSelectFork(rpcUrl);
        } else {
            vm.createSelectFork(rpcUrl, FORK_BLOCK);
        }
    }

    /// @notice Sanity check: confirma que o fork subiu e está no bloco certo.
    ///         Rode este primeiro para validar a conexão com o RPC antes de
    ///         escrever a lógica do exploit em si.
    function test_ForkIsLive() public {
        console2.log("Bloco atual do fork:", block.number);
        console2.log("Timestamp do bloco: ", block.timestamp);
        assertGt(block.number, 0, "fork deveria estar ativo");
    }

    /// @notice Depois de preencher VULNERABLE_PROTOCOL e TOKEN_OF_INTEREST,
    ///         isso mostra o estado real do protocolo no bloco escolhido --
    ///         ótimo para abrir a demo ao vivo ("aqui está o saldo real do
    ///         protocolo, segundos antes do ataque").
    function test_InspectRealProtocolState() public {
        if (VULNERABLE_PROTOCOL == address(0) || TOKEN_OF_INTEREST == address(0)) {
            console2.log("Preencha VULNERABLE_PROTOCOL e TOKEN_OF_INTEREST antes de rodar este teste.");
            return;
        }
        uint256 bal = IERC20(TOKEN_OF_INTEREST).balanceOf(VULNERABLE_PROTOCOL);
        console2.log("Saldo real do protocolo no bloco do fork:", bal);
    }

    /// @notice Esqueleto para a reprodução do exploit em si. A sequência
    ///         exata (quais funções chamar, com quais parâmetros) depende do
    ///         protocolo escolhido -- consulte o post-mortem e, se possível,
    ///         decodifique a transação de ataque original no Etherscan (aba
    ///         "Input Data" -> "Decode Input Data") para replicar os passos.
    function test_ReplayAttackSequence() public {
        vm.skip(true); // remova esta linha quando preencher a logica abaixo

        // Passos tipicos de um replay:
        // 1) vm.deal / mint o capital inicial que o atacante usou (ou pegue
        //    via flash loan de um provedor real, como fazia o ataque original)
        // 2) Chame as mesmas funcoes do protocolo vulneravel, na mesma ordem
        // 3) Compare o saldo do atacante antes/depois para quantificar o
        //    lucro exatamente como na transacao real
    }
}
