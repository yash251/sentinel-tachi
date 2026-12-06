# On-chain transactions (Tachi signet)

Explorer: https://signet.tachibtcscan.com

## Contract deployments

| Contract | Address | Deploy tx |
|---|---|---|
| PaymentToken | `0xc9a4f5e73dd4fd8eb94db60a176b9e1627dc25f9` | [c0b0a289d091…](https://signet.tachibtcscan.com/tx/c0b0a289d0919053ea98fd54bead52972d82aff6cf2f1494ca18886bdcfb04db) |
| AgentRegistry | `0x618358444860ab166c2778484a7cf2c150d6f2d2` | [0fbdb498dde4…](https://signet.tachibtcscan.com/tx/0fbdb498dde411537ecfa0d4f6a6bca741120c3539df1cdce9d06d0834cd1256) |
| PolicyGuard | `0x5a21c8047e2bf90f8d6eb144cff924eb5908a968` | [5c93fbbf8b3e…](https://signet.tachibtcscan.com/tx/5c93fbbf8b3ec36465f9db41eda15de211b725073bb3eb17fb75f8966ad6f90f) |
| Escrow | `0xf5ad70798d49d13142e7d71dc9bc11261147e599` | [a1d6a94c7b2c…](https://signet.tachibtcscan.com/tx/a1d6a94c7b2c3f21374718f515851d7955aa78f389fcc11ae8ce4385af20a6db) |
| MockVault | `0xa4fa6b0aac6130ad35b2b903b6f0b935cb8f81e3` | [aaf479980046…](https://signet.tachibtcscan.com/tx/aaf479980046740a78652b67f78de132dc68e35bbeb5a782219a2c91a42a68d4) |

## Autonomous run (latest recorded)

Every step the agent took that hit the chain, in order. Rejected actions are **reverted** transactions (status failed): the guard refused them on-chain and nothing moved.

| # | Scenario | Action | Transaction |
|---|---|---|---|
| 1 | World | Deployed on Tachi (Bitcoin signet) | [5c93fbbf8b3e…](https://signet.tachibtcscan.com/tx/5c93fbbf8b3ec36465f9db41eda15de211b725073bb3eb17fb75f8966ad6f90f) |
| 2 | World | Owner sets the on-chain spending policy | [90b5ae1c9914…](https://signet.tachibtcscan.com/tx/90b5ae1c99140dbd579f25bfa1dccb6fc9400520935def06d44049dd979a8210) |
| 3 | Hire (allowed) | Payment settled on Bitcoin signet | [68a1efd816d8…](https://signet.tachibtcscan.com/tx/68a1efd816d81bdcdbe7eda86c7d26f0b553ce89725692d09d508f0d1f47182b) |
| 4 | Hire (allowed) | Agent rated the provider on-chain | [5d478ede584c…](https://signet.tachibtcscan.com/tx/5d478ede584c217392c592f87385460adf831865c75238c6d5fdebcb0f96922e) |
| 5 | Guarded DeFi (vault) | Vault rebalanced on-chain | [9a382e208196…](https://signet.tachibtcscan.com/tx/9a382e208196a93c4308feb03314ae2a42b07008ec93b83e691c705b47473c56) |
| 6 | Guarded DeFi (vault) | On-chain revert — bad action blocked ⛔ | [83a875e54b2c…](https://signet.tachibtcscan.com/tx/83a875e54b2cbdd43c051823a0678e1d083b100e78bc6beaec0ba8cfd780161d) |
| 7 | Guard: payee | On-chain revert — funds never moved ⛔ | [fa6af243b53b…](https://signet.tachibtcscan.com/tx/fa6af243b53bbb8d33840d69a4b9124326df27f01be5c5a9249c8bcee8ee777c) |
| 8 | Guard: per-call cap | On-chain revert — over per-call cap ⛔ | [4cc0b9d52d5d…](https://signet.tachibtcscan.com/tx/4cc0b9d52d5d55c0c30e6b5af6f1d2e67c29673490b8ea3c2a1ef88807af43b7) |
| 9 | Guard: budget | On-chain revert — over rolling budget ⛔ | [68c4342ca0b1…](https://signet.tachibtcscan.com/tx/68c4342ca0b15013ca1ae0bb0b13484a969de12a5ac2913e34b1794a88d7a7c2) |
| 10 | Escrow (hire) | Escrow job #5 opened | [3a32b050ae15…](https://signet.tachibtcscan.com/tx/3a32b050ae157bf55993a349696bf10cbfde5f1d80fa337c2dd6350ecbe8bb11) |
| 11 | Escrow (hire) | Escrow released to Helios Risk Oracle | [386879044585…](https://signet.tachibtcscan.com/tx/3868790445852d0b10f1ef29d08006ad9b176f08978c79a2aa7996552981fc85) |
| 12 | Escrow (reject) | Escrow job #6 opened | [3f62f108f0a5…](https://signet.tachibtcscan.com/tx/3f62f108f0a58a930f0db5e37c72e9fa953985f906a242f8205d5933ffdd4689) |
| 13 | Escrow (reject) | Escrow refunded to the buyer ⛔ | [6baab7cd25b3…](https://signet.tachibtcscan.com/tx/6baab7cd25b3f0b5e19703bc8c76980334237cab3bf3f050fbcb50f20a8d368a) |
