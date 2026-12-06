// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IERC20 {
    function transferFrom(address from, address to, uint256 value) external returns (bool);
    function transfer(address to, uint256 value) external returns (bool);
}

interface IAgentRegistry {
    function recordFeedbackFor(uint256 id, address rater, uint8 score, bytes32 invoiceId, string calldata uri) external;
}

/// @title Escrow — an ERC-8183-inspired test-token escrow with a designated
/// evaluator, on Tachi (Bitcoin signet).
/// @notice A buyer funds a job for a service agent and names an evaluator. The
/// evaluator (which may itself be an AI agent) approves or rejects the work.
/// Approve releases the escrow to the service and records bound, verifiable
/// feedback in the AgentRegistry; reject refunds the buyer. This is the
/// "discover, hire, evaluate" path with on-chain settlement either way.
contract Escrow {
    IERC20 public immutable token;
    IAgentRegistry public immutable registry;

    enum Status { None, Open, Approved, Rejected }

    struct Job {
        address buyer;
        address service;
        address evaluator;
        uint256 agentId;
        uint256 amount;
        bytes32 invoiceId;
        Status status;
    }

    uint256 public jobCount;
    mapping(uint256 => Job) public jobs;

    event JobOpened(uint256 indexed jobId, address indexed buyer, address indexed service, uint256 agentId, uint256 amount, bytes32 invoiceId, address evaluator);
    event JobApproved(uint256 indexed jobId, address indexed evaluator, uint8 score, uint256 amount);
    event JobRejected(uint256 indexed jobId, address indexed evaluator, string reason, uint256 refund);

    constructor(address token_, address registry_) {
        token = IERC20(token_);
        registry = IAgentRegistry(registry_);
    }

    /// @notice Buyer locks `amount` for a job and designates an evaluator.
    function openJob(address service, uint256 agentId, address evaluator, uint256 amount, bytes32 invoiceId)
        external
        returns (uint256 jobId)
    {
        require(amount > 0, "amount");
        require(evaluator != address(0), "evaluator");
        require(token.transferFrom(msg.sender, address(this), amount), "fund failed");
        jobId = ++jobCount;
        jobs[jobId] = Job({
            buyer: msg.sender,
            service: service,
            evaluator: evaluator,
            agentId: agentId,
            amount: amount,
            invoiceId: invoiceId,
            status: Status.Open
        });
        emit JobOpened(jobId, msg.sender, service, agentId, amount, invoiceId, evaluator);
    }

    /// @notice Designated evaluator approves: funds go to the service and a
    /// settlement-bound feedback score is written to the registry.
    function approve(uint256 jobId, uint8 score, string calldata uri) external {
        Job storage j = jobs[jobId];
        require(j.status == Status.Open, "not open");
        require(msg.sender == j.evaluator, "not evaluator");
        j.status = Status.Approved;
        require(token.transfer(j.service, j.amount), "release failed");
        emit JobApproved(jobId, msg.sender, score, j.amount);
        if (j.agentId != 0) {
            // best-effort: registry must trust this escrow as an attestor
            try registry.recordFeedbackFor(j.agentId, j.buyer, score, j.invoiceId, uri) {} catch {}
        }
    }

    /// @notice Designated evaluator rejects: the buyer is refunded.
    function reject(uint256 jobId, string calldata reason) external {
        Job storage j = jobs[jobId];
        require(j.status == Status.Open, "not open");
        require(msg.sender == j.evaluator, "not evaluator");
        j.status = Status.Rejected;
        require(token.transfer(j.buyer, j.amount), "refund failed");
        emit JobRejected(jobId, msg.sender, reason, j.amount);
    }

    function getJob(uint256 jobId)
        external
        view
        returns (address buyer, address service, address evaluator, uint256 agentId, uint256 amount, bytes32 invoiceId, uint8 status)
    {
        Job storage j = jobs[jobId];
        return (j.buyer, j.service, j.evaluator, j.agentId, j.amount, j.invoiceId, uint8(j.status));
    }
}
