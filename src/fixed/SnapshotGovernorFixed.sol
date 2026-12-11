// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Token com checkpoints de saldo por bloco (versao minima de).
contract GovTokenVotes is ERC20 {
    struct Checkpoint {
        uint256 blockNumber;
        uint256 balance;
    }

    mapping(address => Checkpoint[]) private _cp;

    constructor() ERC20("Gov", "GOV") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (from != address(0)) _write(from);
        if (to != address(0)) _write(to);
    }

    function _write(address a) private {
        Checkpoint[] storage c = _cp[a];
        if (c.length > 0 && c[c.length - 1].blockNumber == block.number) {
            c[c.length - 1].balance = balanceOf(a);
        } else {
            c.push(Checkpoint(block.number, balanceOf(a)));
        }
    }

    /// @notice Saldo de `a` ao final do bloco `blockNumber` (deve ser passado).
    function getPastVotes(address a, uint256 blockNumber) external view returns (uint256) {
        require(blockNumber < block.number, "bloco futuro");
        Checkpoint[] storage c = _cp[a];
        for (uint256 i = c.length; i > 0; i--) {
            if (c[i - 1].blockNumber <= blockNumber) return c[i - 1].balance;
        }
        return 0;
    }
}

/// @title SnapshotGovernorFixed
/// @notice Correcao: o poder de voto e lido no bloco do snapshot (criacao da
///         proposta), via `getPastVotes`; tokens emprestados depois nao contam.
contract SnapshotGovernorFixed {
    GovTokenVotes public immutable token;
    uint256 public immutable quorum;

    struct Proposal {
        address payable beneficiary;
        uint256 snapshot;
        uint256 votes;
        bool executed;
    }

    Proposal[] public proposals;
    mapping(uint256 => mapping(address => bool)) public voted;

    constructor(GovTokenVotes _token, uint256 _quorum) payable {
        token = _token;
        quorum = _quorum;
    }

    function propose(address payable beneficiary) external returns (uint256 id) {
        proposals.push(Proposal(beneficiary, block.number, 0, false));
        id = proposals.length - 1;
    }

    function vote(uint256 id) external {
        Proposal storage p = proposals[id];
        require(block.number > p.snapshot, "votacao ainda nao abriu");
        require(!voted[id][msg.sender], "ja votou");
        voted[id][msg.sender] = true;
        p.votes += token.getPastVotes(msg.sender, p.snapshot);
    }

    function execute(uint256 id) external {
        Proposal storage p = proposals[id];
        require(!p.executed && p.votes >= quorum, "sem quorum");
        p.executed = true;
        p.beneficiary.transfer(address(this).balance);
    }
}
