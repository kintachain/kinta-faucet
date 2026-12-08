# KintaChain testnet faucet

A small Node service that sends test KINTA on KintaChain Testnet (chain ID `71777`). The public faucet at [kinta.network/faucet](https://kinta.network/faucet) runs this logic.

By default it sends **1 KINTA per address every 24 hours**. It needs no database: claim times are kept in a JSON file.

## Run it

You need Node 20.12 or newer.

```bash
npm ci
cp .env.example .env
npm run keygen      # creates a wallet in .env and prints the address to fund
npm run build
npm start
```

Send test KINTA to the printed address, then:

```bash
curl http://127.0.0.1:8787/faucet/info
```

## API

| Method | Path | Does |
|---|---|---|
| GET | `/health` | `{"ok":true}` |
| GET | `/faucet/info` | Network, amount, cooldown, faucet address and balance |
| POST | `/faucet/claim` | Body `{"address":"0x..."}`. Returns `{ok, txHash, amount, recipient}` |

Errors look like `{"ok":false,"code":"cooldown","message":"...","retryAfterSeconds":123}`.

Claim codes: `invalid-address`, `busy`, `cooldown`, `ip-cooldown`, `rate-limited`, `recipient-funded`, `faucet-empty`, `send-failed`.

## Abuse limits

- One claim per address and per IP in each cooldown period. IPv6 addresses are grouped by their /64 network.
- An hourly cap across everyone.
- Addresses that already hold enough are refused.
- 30 requests per minute per IP, bodies capped at 2 KB.
- Browser requests are accepted only from `ALLOWED_ORIGINS`. This does not stop scripts, which is what the other limits are for.

Anyone with many IP addresses can still drain a faucet slowly, so keep only a modest balance in it.

## Behind a reverse proxy

Set `TRUST_PROXY=true` only if your proxy **overwrites** `X-Forwarded-For`. If it appends instead, visitors can forge their IP. For nginx:

```nginx
location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
}
```

## Development

```bash
npm test
npm run typecheck
```

## License

MIT
