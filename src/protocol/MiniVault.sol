// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title MiniVaultVulnerable (VULNERÁVEL)
/// @notice Vault de cotas no estilo ERC-4626. Duas falhas se combinam:
///         1) o valor das cotas usa `asset.balanceOf(this)`, que qualquer um
///            pode inflar com uma "doação" direta ao contrato;
///         2) `deposit` aceita receber 0 cotas (arredondamento para baixo).
///         Ataque do primeiro depositor: deposita 1 unidade, doa muito ao vault
///         e o depositor seguinte, ao arredondar para 0 cotas, perde o depósito.
contract MiniVaultVulnerable is ERC20 {
    using SafeERC20 for IERC20;

    IERC20 public immutable asset;

    constructor(IERC20 _asset) ERC20("Mini Vault (vulneravel)", "mvV") {
        asset = _asset;
    }

    function totalAssets() public view returns (uint256) {
        return asset.balanceOf(address(this)); // BUG: inflável por doação
    }

    function deposit(uint256 assets, address receiver) external returns (uint256 shares) {
        uint256 supply = totalSupply();
        shares = supply == 0 ? assets : (assets * supply) / totalAssets();
        // BUG: nao exige shares > 0
        asset.safeTransferFrom(msg.sender, address(this), assets);
        _mint(receiver, shares);
    }

    function redeem(uint256 shares, address receiver, address owner) external returns (uint256 assets) {
        require(msg.sender == owner, "so o dono resgata");
        assets = (shares * totalAssets()) / totalSupply();
        _burn(owner, shares);
        asset.safeTransfer(receiver, assets);
    }
}

/// @title MiniVaultFixed (CORRIGIDO)
/// @notice Mesma interface, com duas defesas: (1) "cotas virtuais": o cálculo
///         soma 10^6 cotas e 1 unidade de ativo imaginárias, o que impede
///         inflar o preço da cota de forma lucrativa (o atacante teria de doar
///         ~10^6 vezes mais do que consegue roubar); (2) exige receber ao
///         menos 1 cota. É a mesma técnica do ERC-4626 do OpenZeppelin.
contract MiniVaultFixed is ERC20 {
    using SafeERC20 for IERC20;

    uint256 private constant VIRTUAL_SHARES = 1e6;

    IERC20 public immutable asset;

    constructor(IERC20 _asset) ERC20("Mini Vault", "mvF") {
        asset = _asset;
    }

    function totalAssets() public view returns (uint256) {
        return asset.balanceOf(address(this));
    }

    function deposit(uint256 assets, address receiver) external returns (uint256 shares) {
        shares = (assets * (totalSupply() + VIRTUAL_SHARES)) / (totalAssets() + 1);
        require(shares > 0, "cotas zero");
        asset.safeTransferFrom(msg.sender, address(this), assets);
        _mint(receiver, shares);
    }

    function redeem(uint256 shares, address receiver, address owner) external returns (uint256 assets) {
        require(msg.sender == owner, "so o dono resgata");
        assets = (shares * (totalAssets() + 1)) / (totalSupply() + VIRTUAL_SHARES);
        _burn(owner, shares);
        asset.safeTransfer(receiver, assets);
    }
}
