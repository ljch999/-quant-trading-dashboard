# Gate Private API Backend

This folder is intentionally designed as a secure backend boundary for Gate private API access.

## Environment variables

Set these only on the server/runtime, never in browser JavaScript or GitHub Pages:

- `GATE_API_KEY`
- `GATE_API_SECRET`
- `GATE_BASE_URL=https://api.gateio.ws/api/v4`

## Security rules

- Never commit API keys or secrets.
- Never expose `GATE_API_SECRET` to the frontend.
- Keep withdrawals disabled on the API key.
- Keep live trading disabled until explicitly enabled.
- Prefer a server-side proxy for private account requests.

## Planned endpoints

- `GET /api/gate/account` — account/balance snapshot
- `GET /api/gate/positions` — futures positions
- `GET /api/gate/orders` — open orders
- `POST /api/gate/order` — disabled by default; requires an explicit live-trading feature flag

The frontend should call this backend rather than signing Gate requests in the browser.
