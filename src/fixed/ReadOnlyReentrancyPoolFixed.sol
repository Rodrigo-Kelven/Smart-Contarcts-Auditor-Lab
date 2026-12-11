// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title SharePoolFixed
/// @notice Correcao: checks-effects-interactions (cotas queimadas antes do envio)
///         e `price()` recusa leitura enquanto a pool esta no meio de um saque.
contract SharePoolFixed {
    mapping(address => uint256) public shares;
    uint256 public totalShares;
    bool private locked;

    function deposit() external payable {
        uint256 minted = totalShares == 0 ? msg.value : (msg.value * totalShares) / (address(this).balance - msg.value);
        shares[msg.sender] += minted;
        totalShares += minted;
    }

    function price() public view returns (uint256) {
        require(!locked, "pool em operacao");
        return totalShares == 0 ? 1e18 : (address(this).balance * 1e18) / totalShares;
    }

    function withdraw(uint256 amount) external {
        require(!locked, "reentrada");
        locked = true;
        uint256 eth = (amount * address(this).balance) / totalShares;
        shares[msg.sender] -= amount;
        totalShares -= amount;
        (bool ok,) = msg.sender.call{value: eth}("");
        require(ok, "falha no envio");
        locked = false;
    }
}
