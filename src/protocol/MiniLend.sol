// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IPriceSource} from "./PriceSources.sol";

/// @title MiniLend
/// @notice Mercado de empréstimo simples (estilo Compound/Aave): provedores
///         depositam o token emprestável e ganham juros; tomadores depositam
///         colateral, pegam emprestado até 75 % do valor e podem ser
///         liquidados (com bônus de 5 %) se a dívida passar de 80 %.
///
///         A mesma contract serve às duas versões da demonstração; o que as
///         torna vulnerável ou corrigida é a configuração do construtor:
///           - VULNERÁVEL: `SpotPriceSource` (preço instantâneo da pool) e
///             `closeFactorBps = 10000` (liquida 100 % da dívida de uma vez);
///           - CORRIGIDA : `TwapPriceSource` (média no tempo) e
///             `closeFactorBps = 5000` (liquida no máximo metade por chamada).
contract MiniLend is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant BPS = 10_000;
    uint256 public constant LTV_BPS = 7500; // quanto se pode pegar emprestado do valor do colateral
    uint256 public constant LIQ_THRESHOLD_BPS = 8000; // acima disso, a posição é liquidável
    uint256 public constant LIQ_BONUS_BPS = 10_500; // liquidante recebe 105 % do valor pago
    uint256 public constant RATE_PER_BLOCK = 1e12; // juros por bloco (1e18 = 100 %)

    IERC20 public immutable collateralToken;
    IERC20 public immutable borrowToken;
    IPriceSource public immutable priceSource;
    uint256 public immutable closeFactorBps;

    // Provedores
    uint256 public totalShares;
    mapping(address => uint256) public sharesOf;

    // Tomadores
    mapping(address => uint256) public collateralOf;
    mapping(address => uint256) public scaledDebtOf; // dívida / borrowIndex
    uint256 public totalScaledDebt;
    uint256 public borrowIndex = 1e18;
    uint256 public lastAccrualBlock;

    event Supplied(address indexed user, uint256 amount, uint256 shares);
    event Withdrawn(address indexed user, uint256 amount, uint256 shares);
    event CollateralDeposited(address indexed user, uint256 amount);
    event CollateralWithdrawn(address indexed user, uint256 amount);
    event Borrowed(address indexed user, uint256 amount);
    event Repaid(address indexed user, uint256 amount);
    event Liquidated(address indexed liquidator, address indexed user, uint256 repaid, uint256 seized);

    constructor(IERC20 _collateral, IERC20 _borrow, IPriceSource _priceSource, uint256 _closeFactorBps) {
        collateralToken = _collateral;
        borrowToken = _borrow;
        priceSource = _priceSource;
        closeFactorBps = _closeFactorBps;
        lastAccrualBlock = block.number;
    }

    // ---------------------------------------------------------------- contabilidade

    function _accrue() internal {
        uint256 blocks = block.number - lastAccrualBlock;
        if (blocks > 0) {
            borrowIndex += (borrowIndex * RATE_PER_BLOCK * blocks) / 1e18;
            lastAccrualBlock = block.number;
        }
    }

    function cash() public view returns (uint256) {
        return borrowToken.balanceOf(address(this));
    }

    function totalBorrows() public view returns (uint256) {
        return (totalScaledDebt * borrowIndex) / 1e18;
    }

    function totalAssets() public view returns (uint256) {
        return cash() + totalBorrows();
    }

    function debtOf(address user) public view returns (uint256) {
        return (scaledDebtOf[user] * borrowIndex) / 1e18;
    }

    /// @notice Valor do colateral do usuário, em unidades do token emprestado.
    function collateralValue(address user) public view returns (uint256) {
        return (collateralOf[user] * priceSource.price()) / 1e18;
    }

    function maxBorrow(address user) public view returns (uint256) {
        uint256 limit = (collateralValue(user) * LTV_BPS) / BPS;
        uint256 debt = debtOf(user);
        return limit > debt ? limit - debt : 0;
    }

    function isLiquidatable(address user) public view returns (bool) {
        uint256 debt = debtOf(user);
        return debt > 0 && debt * BPS > collateralValue(user) * LIQ_THRESHOLD_BPS;
    }

    // ---------------------------------------------------------------- provedores

    function supply(uint256 amount) external nonReentrant returns (uint256 shares) {
        _accrue();
        uint256 assets = totalAssets();
        shares = totalShares == 0 || assets == 0 ? amount : (amount * totalShares) / assets;
        require(shares > 0, "cotas zero");
        borrowToken.safeTransferFrom(msg.sender, address(this), amount);
        totalShares += shares;
        sharesOf[msg.sender] += shares;
        emit Supplied(msg.sender, amount, shares);
    }

    function withdraw(uint256 shares) external nonReentrant returns (uint256 amount) {
        _accrue();
        amount = (shares * totalAssets()) / totalShares;
        require(amount <= cash(), "sem liquidez");
        sharesOf[msg.sender] -= shares;
        totalShares -= shares;
        borrowToken.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount, shares);
    }

    // ---------------------------------------------------------------- tomadores

    function depositCollateral(uint256 amount) external nonReentrant {
        collateralToken.safeTransferFrom(msg.sender, address(this), amount);
        collateralOf[msg.sender] += amount;
        emit CollateralDeposited(msg.sender, amount);
    }

    function withdrawCollateral(uint256 amount) external nonReentrant {
        _accrue();
        collateralOf[msg.sender] -= amount;
        require(debtOf(msg.sender) * BPS <= collateralValue(msg.sender) * LTV_BPS, "posicao ficaria insegura");
        collateralToken.safeTransfer(msg.sender, amount);
        emit CollateralWithdrawn(msg.sender, amount);
    }

    function borrow(uint256 amount) external nonReentrant {
        _accrue();
        require(amount <= cash(), "sem liquidez");
        require(amount <= maxBorrow(msg.sender), "excede colateral");
        uint256 scaled = (amount * 1e18) / borrowIndex;
        scaledDebtOf[msg.sender] += scaled;
        totalScaledDebt += scaled;
        borrowToken.safeTransfer(msg.sender, amount);
        emit Borrowed(msg.sender, amount);
    }

    function repay(uint256 amount) external nonReentrant {
        _accrue();
        uint256 debt = debtOf(msg.sender);
        uint256 pay = amount > debt ? debt : amount;
        _reduceDebt(msg.sender, pay, debt);
        borrowToken.safeTransferFrom(msg.sender, address(this), pay);
        emit Repaid(msg.sender, pay);
    }

    function _reduceDebt(address user, uint256 pay, uint256 debt) private {
        uint256 scaled = pay == debt ? scaledDebtOf[user] : (pay * 1e18) / borrowIndex;
        scaledDebtOf[user] -= scaled;
        totalScaledDebt -= scaled;
    }

    /// @notice Quita parte da dívida de uma posição insegura e recebe o colateral com bônus.
    function liquidate(address user, uint256 repayAmount) external nonReentrant returns (uint256 seized) {
        _accrue();
        require(isLiquidatable(user), "posicao saudavel");
        uint256 debt = debtOf(user);
        uint256 maxRepay = (debt * closeFactorBps) / BPS;
        uint256 pay = repayAmount > maxRepay ? maxRepay : repayAmount;
        seized = (((pay * 1e18) / priceSource.price()) * LIQ_BONUS_BPS) / BPS;
        if (seized > collateralOf[user]) seized = collateralOf[user];
        _reduceDebt(user, pay, debt);
        collateralOf[user] -= seized;
        borrowToken.safeTransferFrom(msg.sender, address(this), pay);
        collateralToken.safeTransfer(msg.sender, seized);
        emit Liquidated(msg.sender, user, pay, seized);
    }
}
