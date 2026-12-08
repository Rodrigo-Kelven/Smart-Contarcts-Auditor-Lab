// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @title MockERC20
/// @notice Token ERC-20 "de brincadeira" para o laboratório. Qualquer um pode
///         mintar quantidade arbitrária — isto é PROPOSITAL e só serve para
///         popular saldos fake em contas de teste (incluindo a wallet do
///         celular conectada à chain local). NUNCA use isto em uma rede real.
contract MockERC20 is ERC20, ERC20Burnable {
    constructor(string memory name_, string memory symbol_) ERC20(name_, symbol_) {}

    /// @notice Minta tokens livremente. Função deliberadamente sem controle de
    ///         acesso — é um mock de laboratório, não um token de produção.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
