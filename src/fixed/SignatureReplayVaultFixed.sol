// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title SignatureReplayVaultFixed
/// @notice Correcao: o digest inclui chainId, endereco do contrato e um nonce
///         consumido a cada saque.
contract SignatureReplayVaultFixed {
    address public immutable signer;
    uint256 public nonce;

    constructor(address _signer) payable {
        signer = _signer;
    }

    function digest(address to, uint256 amount, uint256 _nonce) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), to, amount, _nonce));
    }

    function withdraw(address payable to, uint256 amount, bytes calldata sig) external {
        require(ECDSA.recover(digest(to, amount, nonce), sig) == signer, "assinatura invalida");
        nonce++;
        to.transfer(amount);
    }
}
