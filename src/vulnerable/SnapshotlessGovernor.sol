// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title SnapshotlessGovernor (VULNERAVEL)
/// @notice Governanca minima: propostas com quorum de votos; ao passar, `treasury`
///         e enviado ao beneficiario da proposta.
/// @dev BUG: o peso do voto e `balanceOf` NO MOMENTO do voto, sem snapshot. Quem
///      toma tokens emprestados num flash loan vota com poder temporario e devolve.
contract SnapshotlessGovernor {
    IERC20 public immutable token;
    uint256 public immutable quorum;

    struct Proposal {
        address payable beneficiary;
        uint256 votes;
        bool executed;
    }

    Proposal[] public proposals;
    mapping(uint256 => mapping(address => bool)) public voted;

    constructor(IERC20 _token, uint256 _quorum) payable {
        token = _token;
        quorum = _quorum;
    }

    function propose(address payable beneficiary) external returns (uint256 id) {
        proposals.push(Proposal(beneficiary, 0, false));
        id = proposals.length - 1;
    }

    function vote(uint256 id) external {
        require(!voted[id][msg.sender], "ja votou");
        voted[id][msg.sender] = true;
        proposals[id].votes += token.balanceOf(msg.sender); // BUG: saldo atual
    }

    function execute(uint256 id) external {
        Proposal storage p = proposals[id];
        require(!p.executed && p.votes >= quorum, "sem quorum");
        p.executed = true;
        p.beneficiary.transfer(address(this).balance);
    }
}
