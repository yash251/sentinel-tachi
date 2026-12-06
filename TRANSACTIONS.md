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

Every step the agent took that hit the chain, in order. Rejected payments are **reverted** transactions (status failed): the guard refused them on-chain and no aUSD moved.

| # | Scenario | Action | Transaction |
|---|---|---|---|
| 1 | World | Deployed on Tachi (Bitcoin signet) | [5c93fbbf8b3e…](https://signet.tachibtcscan.com/tx/5c93fbbf8b3ec36465f9db41eda15de211b725073bb3eb17fb75f8966ad6f90f) |
| 2 | World | Owner sets the on-chain spending policy | [018f5fadf3be…](https://signet.tachibtcscan.com/tx/018f5fadf3bedc78950eeff5162935e81e91786a53110e920f291ffd78074e59) |
| 3 | Hire (allowed) | Payment settled on Bitcoin signet | [04faa0506ec0…](https://signet.tachibtcscan.com/tx/04faa0506ec05c66dd9bb3836d707070266b26f25f555c7fe2828f6886553fbc) |
| 4 | Hire (allowed) | Agent rated the provider on-chain | [2e346c2a9449…](https://signet.tachibtcscan.com/tx/2e346c2a94497008d067025d0d80985e701749f14c739b5456749792dfc8ffcc) |
| 5 | Guard: payee | On-chain revert — funds never moved ⛔ | [581be33ad8cb…](https://signet.tachibtcscan.com/tx/581be33ad8cbcbbf7df747c3395321898cbb9a420fc156ad51438e1d722e6559) |
| 6 | Guard: per-call cap | On-chain revert — over per-call cap ⛔ | [32a70b172aa5…](https://signet.tachibtcscan.com/tx/32a70b172aa564a784d772cb72694fd2795d2b4ecad306d78ad3e8eca6301840) |
| 7 | Guard: budget | On-chain revert — over rolling budget ⛔ | [794a9d166230…](https://signet.tachibtcscan.com/tx/794a9d166230f73e612e76350147565fe27c1c44fa7c5a790243791ed8cf376b) |
| 8 | Escrow (hire) | Escrow job #3 opened | [53b55492c723…](https://signet.tachibtcscan.com/tx/53b55492c7235eecc8883079fd091303eb45775e580010dc56a6fb5029da9551) |
| 9 | Escrow (hire) | Escrow released to Helios Risk Oracle | [ee8daa16f877…](https://signet.tachibtcscan.com/tx/ee8daa16f877c28bcb18e969c0e4ec1213469e0308939d8f6675fb46da651c3b) |
| 10 | Escrow (reject) | Escrow job #4 opened | [beda6737b339…](https://signet.tachibtcscan.com/tx/beda6737b3397ec0186efe8558b48ee25c28e57bdbf02ca101c99cecae9d08fc) |
| 11 | Escrow (reject) | Escrow refunded to the buyer ⛔ | [ee5bd4877565…](https://signet.tachibtcscan.com/tx/ee5bd4877565426a9af6e5e49e0020d6a83ebf5310ace22a15c42af78e8017bf) |
