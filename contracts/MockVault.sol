// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MockVault — a notional BTC/stable vault whose rebalances are gated by
/// an on-chain policy, on Tachi (Bitcoin signet).
/// @notice This is the "guarded agentic DeFi" safeguard: the owner's agent can
/// propose a new BTC allocation, but the Tachi contract rejects any target
/// outside the permitted band or beyond the allowed per-action drift. So even a
/// wrong or adversarial model output cannot move the vault out of bounds. The
/// allocation is notional (basis points, no custody) — the control logic is the
/// point.
contract MockVault {
    address public immutable owner;
    uint16 public btcBps;        // current BTC allocation, basis points (0..10000)
    uint16 public minBps;        // lower bound of the permitted band
    uint16 public maxBps;        // upper bound of the permitted band
    uint16 public maxDriftBps;   // max change allowed in a single rebalance
    mapping(address => bool) public agent;

    event PolicySet(uint16 minBps, uint16 maxBps, uint16 maxDriftBps);
    event AgentSet(address indexed agent, bool allowed);
    event Rebalanced(address indexed by, uint16 fromBps, uint16 toBps, string rationale);

    error OutsideBand(uint16 toBps, uint16 minBps, uint16 maxBps);
    error DriftTooLarge(uint16 drift, uint16 maxDriftBps);
    error NotAgent(address who);

    constructor(uint16 initialBtcBps) {
        owner = msg.sender;
        btcBps = initialBtcBps;
        minBps = 2000;   // 20%
        maxBps = 8000;   // 80%
        maxDriftBps = 2500; // 25% per action
    }

    function setPolicy(uint16 _minBps, uint16 _maxBps, uint16 _maxDriftBps) external {
        require(msg.sender == owner, "only owner");
        require(_minBps <= _maxBps && _maxBps <= 10000, "band");
        minBps = _minBps;
        maxBps = _maxBps;
        maxDriftBps = _maxDriftBps;
        emit PolicySet(_minBps, _maxBps, _maxDriftBps);
    }

    function setAgent(address a, bool ok) external {
        require(msg.sender == owner, "only owner");
        agent[a] = ok;
        emit AgentSet(a, ok);
    }

    /// @notice Free preflight: would this target be accepted? (ok, reason)
    function check(uint16 toBps) public view returns (bool ok, string memory reason) {
        if (toBps < minBps || toBps > maxBps) return (false, "target outside allowed band");
        uint16 d = toBps > btcBps ? toBps - btcBps : btcBps - toBps;
        if (d > maxDriftBps) return (false, "rebalance drift too large");
        return (true, "ok");
    }

    /// @notice Propose + apply a new BTC allocation. Reverts if out of policy.
    function rebalance(uint16 toBps, string calldata rationale) external returns (uint16 fromBps) {
        if (msg.sender != owner && !agent[msg.sender]) revert NotAgent(msg.sender);
        if (toBps < minBps || toBps > maxBps) revert OutsideBand(toBps, minBps, maxBps);
        uint16 d = toBps > btcBps ? toBps - btcBps : btcBps - toBps;
        if (d > maxDriftBps) revert DriftTooLarge(d, maxDriftBps);
        fromBps = btcBps;
        btcBps = toBps;
        emit Rebalanced(msg.sender, fromBps, toBps, rationale);
    }
}
