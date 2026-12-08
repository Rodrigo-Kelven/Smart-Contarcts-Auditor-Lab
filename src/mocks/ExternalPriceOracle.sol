// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title ExternalPriceOracle
/// @notice Mock de um oráculo de preço externo e confiável (o papel que, em
///         produção, seria preenchido por algo como Chainlink Price Feeds ou
///         um TWAP agregado de múltiplas pools). O ponto didático: o preço
///         aqui NÃO é lido das reservas de uma única pool no mesmo bloco --
///         ele vem de uma fonte separada, atualizada por um processo
///         confiável, e por isso não pode ser movido por um flash loan
///         dentro de uma única transação.
contract ExternalPriceOracle is Ownable {
    uint256 public priceAInB1e18;

    constructor(uint256 initialPrice) Ownable(msg.sender) {
        priceAInB1e18 = initialPrice;
    }

    /// @notice Em produção isso seria atualizado pela rede de nós do oráculo,
    ///         não por uma única conta -- aqui simplificamos para o dono.
    function setPrice(uint256 newPrice) external onlyOwner {
        priceAInB1e18 = newPrice;
    }
}
