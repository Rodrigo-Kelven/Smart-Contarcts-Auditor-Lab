// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title VaultLogic (VULNERAVEL)
/// @dev BUG: `initialize` sem guarda de "ja inicializado".
contract VaultLogic {
    address public owner;

    function initialize(address newOwner) external {
        owner = newOwner; // BUG: qualquer um, quantas vezes quiser
    }

    function sweep(address payable to) external {
        require(msg.sender == owner, "nao e o dono");
        to.transfer(address(this).balance);
    }
}

/// @title VaultProxy (VULNERAVEL)
/// @dev BUG: o proxy e implantado SEM chamar `initialize` no construtor;
///      entre o deploy e a init, qualquer um pode se tornar dono (front-run).
///      O slot `owner` do logic vive no storage do proxy (delegatecall), por
///      isso o endereco da implementacao fica em slot fixo (estilo EIP-1967).
contract VaultProxy {
    bytes32 private constant IMPL_SLOT = bytes32(uint256(keccak256("lab.proxy.impl")) - 1);

    constructor(address impl) payable {
        bytes32 s = IMPL_SLOT;
        assembly {
            sstore(s, impl)
        }
    }

    fallback() external payable {
        bytes32 s = IMPL_SLOT;
        address impl;
        assembly {
            impl := sload(s)
        }
        (bool ok, bytes memory ret) = impl.delegatecall(msg.data);
        assembly {
            if iszero(ok) { revert(add(ret, 32), mload(ret)) }
            return(add(ret, 32), mload(ret))
        }
    }

    receive() external payable {}
}
