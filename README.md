# Fintech Backend Node.js

An Express and PostgreSQL fintech API for JWT authentication, account management, deposits, and ACID-safe wallet transfers. Prisma provides the database schema and type-safe data access, while Swagger provides interactive API documentation.

## Features

- User registration and login with bcrypt password hashing
- Short-lived JWT bearer authentication
- One or more bank accounts per user
- Fixed-precision `Decimal(18,4)` balances
- PostgreSQL-enforced non-negative balance constraint
- Atomic deposits and wallet transfers
- Conditional account debits that prevent negative balances
- Idempotency keys for deposits and transfers
- Securely generated account numbers
- Helmet security headers and API/authentication rate limits
- Swagger/OpenAPI documentation
- Docker and Docker Compose support

## Project Tree

```text
fintech-backend-nodejs/
├── docs/
│   └── swagger_ui.png
├── prisma/
│   ├── migrations/
│   │   ├── 20261002152713_init/
│   │   ├── 20261004054818_add_balance_check_constraint/
│   │   └── 20270101142500_add_transaction_idempotency/
│   └── schema.prisma
├── src/
│   ├── controllers/
│   │   ├── auth.controller.js
│   │   └── wallet.controller.js
│   ├── middleware/
│   │   ├── auth.js
│   │   └── rateLimiter.js
│   ├── routes/
│   │   └── api.js
│   ├── db.js
│   ├── index.js
│   └── swagger.js
├── tests/
│   └── api.test.js
├── .dockerignore
├── Dockerfile
├── docker-compose.yml
├── entrypoint.sh
├── openapi.json
├── package.json
└── package-lock.json
```

## Requirements

- Node.js 18 or newer
- npm
- PostgreSQL 15 or newer
- Docker and Docker Compose (optional)

## Environment Variables

Create a `.env` file in the repository root:

```dotenv
DATABASE_URL=postgresql://postgres:postgrespassword@localhost:5433/fintech_nodejs_db?schema=public
JWT_SECRET=replace-with-a-long-random-secret
PORT=5001
NODE_ENV=development

# Docker Compose PostgreSQL settings
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgrespassword
POSTGRES_DB=fintech_nodejs_db
```

Use a different, strong `JWT_SECRET` in every deployed environment.

## Local Setup

```bash
npm install
npx prisma generate
npx prisma migrate deploy
npm run dev
```

The API will be available at `http://localhost:5001`.

## Docker Setup

```bash
docker compose up --build
```

Docker Compose exposes PostgreSQL at host port `5433` and the API at port `5001`. The API uses port `5432` internally, so a container `DATABASE_URL` may use:

```dotenv
DATABASE_URL=postgresql://postgres:postgrespassword@postgres:5432/fintech_nodejs_db?schema=public
```

Stop containers while preserving database data:

```bash
docker compose down
```

Remove containers and the database volume:

```bash
docker compose down -v
```

## Scripts

| Command | Purpose |
| --- | --- |
| `npm start` | Start the API in production mode |
| `npm run dev` | Start the API with Nodemon |
| `npm test` | Run Jest integration tests |
| `npm run db:migrate` | Create and apply a development migration |
| `npm run db:generate` | Regenerate the Prisma Client |
| `npm run db:studio` | Open Prisma Studio |

## API Overview

### Authentication

| Method | Endpoint | Authentication |
| --- | --- | --- |
| `POST` | `/api/auth/register` | None |
| `POST` | `/api/auth/login` | None |

Registration requires a valid email and a password from 8 to 128 characters.

### Wallet

| Method | Endpoint | Authentication |
| --- | --- | --- |
| `GET` | `/api/wallet/accounts` | Bearer token |
| `POST` | `/api/wallet/deposit` | Bearer token |
| `POST` | `/api/wallet/transfer` | Bearer token |

Money amounts must be decimal strings or numbers with no more than four decimal places. Example:

```json
{
  "accountId": "account-uuid",
  "amount": "125.5000"
}
```

Deposit and transfer requests require an `Idempotency-Key` header containing a unique value of at least one character and no more than 128 characters. Reusing a key returns the original operation result without moving money a second time.

Example transfer:

```json
{
  "senderAccountId": "sender-account-uuid",
  "receiverAccountNum": "1234567890",
  "amount": "25.00"
}
```

## API Documentation

- Swagger UI: `http://localhost:5001/api-docs`
- Raw OpenAPI JSON: `http://localhost:5001/api-docs-json`
- Health check: `http://localhost:5001/health`

The Swagger UI image is stored at [docs/swagger_ui.png](docs/swagger_ui.png).

## Money and Concurrency

Balances use Prisma `Decimal(18,4)` values rather than JavaScript floating-point values. Account updates and ledger entries are committed inside Prisma/PostgreSQL transactions. Sender debits use an atomic conditional update with `balance >= amount`, and PostgreSQL also enforces `balance >= 0`.

Idempotency keys are unique in the `Transaction` table. Concurrent retries for the same key cannot create duplicate ledger entries or balances.

## Testing

Configure `DATABASE_URL` for a dedicated test database before running:

```bash
npm test
```

Tests exercise application behavior through Supertest without starting an additional network listener.

## Error Responses

Errors use a stable JSON shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "A valid sender, receiver, and amount are required"
  }
}
```
