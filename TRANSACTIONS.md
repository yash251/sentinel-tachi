# On-chain transactions (Tachi signet)

Explorer: https://signet.tachibtcscan.com

## Contract deployments

| Contract | Address | Deploy tx |
|---|---|---|
| PaymentToken | `0xc9a4f5e73dd4fd8eb94db60a176b9e1627dc25f9` | [c0b0a289d091…](https://signet.tachibtcscan.com/tx/c0b0a289d0919053ea98fd54bead52972d82aff6cf2f1494ca18886bdcfb04db) |
| AgentRegistry | `0x618358444860ab166c2778484a7cf2c150d6f2d2` | [0fbdb498dde4…](https://signet.tachibtcscan.com/tx/0fbdb498dde411537ecfa0d4f6a6bca741120c3539df1cdce9d06d0834cd1256) |
| PolicyGuard | `0x5a21c8047e2bf90f8d6eb144cff924eb5908a968` | [5c93fbbf8b3e…](https://signet.tachibtcscan.com/tx/5c93fbbf8b3ec36465f9db41eda15de211b725073bb3eb17fb75f8966ad6f90f) |
| Escrow | `0xf5ad70798d49d13142e7d71dc9bc11261147e599` | [a1d6a94c7b2c…](https://signet.tachibtcscan.com/tx/a1d6a94c7b2c3f21374718f515851d7955aa78f389fcc11ae8ce4385af20a6db) |

## Autonomous run (latest recorded)

Each step the agent took that hit the chain, in order:

| # | Scenario | Action | Transaction |
|---|---|---|---|
| 1 | World | Deployed on Tachi (Bitcoin signet) | [5c93fbbf8b3e…](https://signet.tachibtcscan.com/tx/5c93fbbf8b3ec36465f9db41eda15de211b725073bb3eb17fb75f8966ad6f90f) |
| 2 | Hire (allowed) | Payment settled on Bitcoin signet | [3ded79606eca…](https://signet.tachibtcscan.com/tx/3ded79606eca727907bbb157606e9883dc660c7368f1afee048d58356c1bc39a) |
| 3 | Hire (allowed) | Agent rated the provider on-chain | [d11cdf287666…](https://signet.tachibtcscan.com/tx/d11cdf28766673bbeacd549a59ea34f2dc9d44602ceccbe9dde8feee05114d72) |
| 4 | Guard: payee | On-chain revert — funds never moved | [ac43a03ab89e…](https://signet.tachibtcscan.com/tx/ac43a03ab89eefee08f2386850dbefd819a3ac31b2c8c90ac7f95c66251e202a) |
| 5 | Guard: per-call cap | On-chain revert — over per-call cap | [3993c17189b4…](https://signet.tachibtcscan.com/tx/3993c17189b4c43927697f9adc61dffb8bb6a932d6edc12566ff0b69b6e8a691) |
| 6 | Guard: budget | On-chain revert — over rolling budget | [6adfe9378a9c…](https://signet.tachibtcscan.com/tx/6adfe9378a9cf720bce541680280e1a72425bdd7c5223dac0fd75f6590f3c4b3) |
| 7 | Escrow (hire) | Escrow job #1 opened | [769a48cf4bbe…](https://signet.tachibtcscan.com/tx/769a48cf4bbe90e57aeb324df0a36d6406f0d786c85b0c0cef33a2e410b411ca) |
| 8 | Escrow (hire) | Escrow released to Helios Risk Oracle | [01f3e91b5416…](https://signet.tachibtcscan.com/tx/01f3e91b5416b1c006b4f6139eef2655fc1c4dc522417510b8660bcd6b01d9b0) |
| 9 | Escrow (reject) | Escrow job #2 opened | [31a392d7d7bc…](https://signet.tachibtcscan.com/tx/31a392d7d7bc437d71b0e71beba5415a9ca8136812d742be5d2033a7fb43b4c9) |
| 10 | Escrow (reject) | Escrow refunded to the buyer | [e5aa5ec6aa3d…](https://signet.tachibtcscan.com/tx/e5aa5ec6aa3d7f8751cf53d72f66d4cf515e1c66950b6d198d548df012843b4c) |

> Rejected payments appear as **reverted** transactions on the explorer (status failed): the guard refused them on-chain and no aUSD moved.
