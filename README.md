# digsafe-cli

Unofficial command-line interface for [Dig Safe](https://www.digsafe.com/) (MA, ME, NH, RI, VT) and its [Exactix](https://exactix.digsafe.com/) ticketing platform.

This project is not affiliated with or endorsed by Dig Safe System, Inc.

## Requirements

- [Bun](https://bun.sh/) 1.0+

## Install

```bash
bun install
```

## Quick start

```bash
bun run src/index.ts login
bun run src/index.ts tickets list
bun run src/index.ts tickets views
```

## Commands

### Auth

| Command | Description |
|---------|-------------|
| `digsafe login` | Cognito username/password login |
| `digsafe logout` | Remove local session |
| `digsafe whoami` | Current user + token expiry |
| `digsafe token` | Print bearer JWT |

### Tickets

| Command | Description |
|---------|-------------|
| `digsafe tickets list` | Search and list tickets |
| `digsafe tickets views` | List presets (dashboard, expiring, pending, …) |
| `digsafe tickets columns` | Searchable/sortable columns from Exactix |
| `digsafe tickets counts` | Dashboard counts + account context |
| `digsafe tickets explain` | Print the API search payload (debug) |

### `tickets list` options

**Presets** (`--preset`): `dashboard` (default), `all`, `expiring`, `pending`, `incomplete`, `suspended`, `released`, `today`, `custom`

**Scope** (`--scope`): `my`, `office`, `company`

**Output** (`--format`): `table`, `json`, `csv`, `tsv`, `ndjson`

**Filters**: `--days`, `--status`, `--ticket-number`, `--address`, `--city`, `--work-type`, `--job-number`, `--company`, `--work-complete`, `--work-incomplete`

**Pagination**: `--page`, `--page-size`, `--all`

**Sort**: `--sort taken-end|work-start|expires|ticket-number|…`, `--asc`, `--desc`

**Columns**: `--columns ticket,address,city,work-type,job-number,expires,status,type,company`

### Examples

```bash
# Default dashboard view (matches Exactix "My Tickets")
digsafe tickets list

# Company-wide CSV export
digsafe tickets list --scope=company --all --format=csv > tickets.csv

# Expiring soon
digsafe tickets list --preset=expiring

# Search by ticket number prefix
digsafe tickets list -t 202626 --format=json

# Custom filters
digsafe tickets list --preset=custom --city=Bedford --work-type=stump

# Debug the Exactix payload
digsafe tickets explain --preset=dashboard --scope=office
```

## Environment

| Variable | Purpose |
|----------|---------|
| `DIGSAFE_USERNAME` | Email for login |
| `DIGSAFE_PASSWORD` | Password for login |

Session file: `~/.config/digsafe/session.json`

## How it works

1. **Login** — AWS Cognito `USER_PASSWORD_AUTH` (same as Exactix web app)
2. **Bearer token** — Cognito `IdToken`
3. **API calls** — RSA + AES-GCM encrypted payloads (`exactix-key` header), public key from `amplifyConfig.json`

## License

MIT
