// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @title SignatureReplayVault (VULNERAVEL)
/// @notice O `signer` autoriza saques off-chain assinando (to, amount).
/// @dev BUG: a mensagem assinada nao inclui nonce, chainId nem endereco do
///      contrato; a mesma assinatura pode ser reapresentada ate esvaziar o cofre
///      (e valer em outro deploy/chain com o mesmo signer).
contract SignatureReplayVault {
    address public immutable signer;

    constructor(address _signer) payable {
        signer = _signer;
    }

    function withdraw(address payable to, uint256 amount, bytes calldata sig) external {
        bytes32 digest = keccak256(abi.encodePacked(to, amount)); // BUG: sem nonce/chainId
        require(ECDSA.recover(digest, sig) == signer, "assinatura invalida");
        to.transfer(amount);
    }
}
