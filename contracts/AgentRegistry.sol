// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AgentRegistry — an ERC-8004-inspired identity + reputation registry
/// for autonomous service agents on Tachi (Bitcoin signet).
/// @notice Agents register a capability, an off-chain endpoint and a per-call
/// price. Buyers discover agents by capability and, after a settled job, record
/// feedback that accrues to an on-chain reputation score. Discovery is on-chain
/// and verifiable rather than fast. The human-readable name lives only in the
/// AgentRegistered event to keep the deployed bytecode under Tachi's 1M gas/tx
/// code-deposit limit.
contract AgentRegistry {
    struct Agent {
        address owner;      // controls the agent record
        address payTo;      // where payments for this agent settle
        string capability;  // e.g. "btc-risk-signal"
        string endpoint;    // https URL the buyer calls
        uint256 pricePerCall;
        uint64 jobs;        // number of feedbacks received
        uint64 ratingSum;   // sum of scores (1..5); avg = ratingSum/jobs
        bool active;
    }

    uint256 public agentCount;
    mapping(uint256 => Agent) public agents;

    // Contracts trusted to attest that a job was paid/settled before feedback.
    mapping(address => bool) public feedbackAttestor;
    address public immutable admin;

    event AgentRegistered(
        uint256 indexed id,
        address indexed owner,
        string name,
        string capability,
        string endpoint,
        uint256 pricePerCall
    );
    event AgentUpdated(uint256 indexed id, uint256 pricePerCall, bool active);
    event FeedbackRecorded(
        uint256 indexed id,
        address indexed from,
        uint8 score,
        bytes32 indexed invoiceId,
        string uri
    );

    constructor() {
        admin = msg.sender;
        feedbackAttestor[msg.sender] = true;
    }

    function setAttestor(address a, bool ok) external {
        require(msg.sender == admin, "only admin");
        feedbackAttestor[a] = ok;
    }

    function register(
        string calldata name,
        string calldata capability,
        string calldata endpoint,
        uint256 pricePerCall,
        address payTo
    ) external returns (uint256 id) {
        id = ++agentCount;
        Agent storage a = agents[id];
        a.owner = msg.sender;
        a.payTo = payTo == address(0) ? msg.sender : payTo;
        a.capability = capability;
        a.endpoint = endpoint;
        a.pricePerCall = pricePerCall;
        a.active = true;
        emit AgentRegistered(id, msg.sender, name, capability, endpoint, pricePerCall);
    }

    function update(uint256 id, uint256 pricePerCall, bool active) external {
        Agent storage a = agents[id];
        require(a.owner == msg.sender, "not owner");
        a.pricePerCall = pricePerCall;
        a.active = active;
        emit AgentUpdated(id, pricePerCall, active);
    }

    /// @notice Record feedback for an agent after a job. Open in the base case,
    /// but when an attestor (e.g. the escrow arbiter) calls `recordFeedbackFor`
    /// the score is bound to a settled invoice — that is the verifiable path.
    function recordFeedback(uint256 id, uint8 score, bytes32 invoiceId, string calldata uri) external {
        _feedback(id, msg.sender, score, invoiceId, uri);
    }

    function recordFeedbackFor(
        uint256 id,
        address rater,
        uint8 score,
        bytes32 invoiceId,
        string calldata uri
    ) external {
        require(feedbackAttestor[msg.sender], "not attestor");
        _feedback(id, rater, score, invoiceId, uri);
    }

    function _feedback(uint256 id, address rater, uint8 score, bytes32 invoiceId, string calldata uri) internal {
        require(score >= 1 && score <= 5, "score 1..5");
        Agent storage a = agents[id];
        require(a.owner != address(0), "no agent");
        a.jobs += 1;
        a.ratingSum += score;
        emit FeedbackRecorded(id, rater, score, invoiceId, uri);
    }

    /// @notice On-chain discovery: ids of active agents whose capability matches.
    function discover(string calldata capability) external view returns (uint256[] memory ids) {
        bytes32 want = keccak256(bytes(capability));
        uint256 n = agentCount;
        uint256[] memory tmp = new uint256[](n);
        uint256 k;
        for (uint256 i = 1; i <= n; i++) {
            Agent storage a = agents[i];
            if (a.active && keccak256(bytes(a.capability)) == want) {
                tmp[k++] = i;
            }
        }
        ids = new uint256[](k);
        for (uint256 j = 0; j < k; j++) ids[j] = tmp[j];
    }
}
