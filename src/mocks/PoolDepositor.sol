// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IDepositable {
    function deposit() external payable;
}

/// @title PoolDepositor
/// @notice Representa um CONTRATO (nao uma EOA) depositando em um cofre em nome de terceiros --
///         ex.: a tesouraria de outro protocolo, um bot de staking, um cofre de DAO. Usado no
///         cenario de pool do ataque de reentrancia para mostrar que quem perde dinheiro na
///         reentrancia nao sao so pessoas: contratos de outros protocolos que confiaram no mesmo
///         cofre tambem entram na conta.
contract PoolDepositor {
    IDepositable public immutable vault;

    constructor(address _vault) {
        vault = IDepositable(_vault);
    }

    function depositFor() external payable {
        vault.deposit{value: msg.value}();
    }
}
