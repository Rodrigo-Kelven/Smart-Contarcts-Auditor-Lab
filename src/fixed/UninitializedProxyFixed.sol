// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title VaultLogicFixed
/// @notice Correcao: flag `initialized` (initialize roda uma unica vez).
contract VaultLogicFixed {
    address public owner;
    bool public initialized;

    function initialize(address newOwner) external {
        require(!initialized, "ja inicializado");
        initialized = true;
        owner = newOwner;
    }

    function sweep(address payable to) external {
        require(msg.sender == owner, "nao e o dono");
        to.transfer(address(this).balance);
    }
}

/// @title VaultProxyFixed
/// @notice Correcao: o proxy inicializa atomicamente no construtor (deploy + init
///         na mesma transacao), sem janela para front-run.
contract VaultProxyFixed {
    bytes32 private constant IMPL_SLOT = bytes32(uint256(keccak256("lab.proxy.impl")) - 1);

    constructor(address impl, bytes memory initData) {
        bytes32 s = IMPL_SLOT;
        assembly {
            sstore(s, impl)
        }
        (bool ok,) = impl.delegatecall(initData);
        require(ok, "init falhou");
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
