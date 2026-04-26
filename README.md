# Trade CSV Parser

---

## What's inside

| Folder      | What it does                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------- |
| `Backend/`  | Express API — accepts a CSV upload, detects the broker, parses and validates every trade row |
| `Frontend/` | Frontend — upload UI that shows parsed trades, skipped rows, and errors                      |

---

## Prerequisites

Make sure you have these installed before anything else:

- [Node.js](https://nodejs.org/) v18+
- npm v9+

Check with:

```bash
node -v
npm -v
```

---

## How to run this locally :

### 1. Clone

```bash
git clone https://github.com/your-username/trade-csv-parser.git
cd trade-csv-parser
```

### 2. Start the server

```bash
cd Backend
npm install
npm run dev
```

Server runs at `http://localhost:3000`

### 3. Start the client (new terminal tab)

```bash
cd frontend
npm install
npm run dev
```

Client runs at `http://localhost:5173`

**That's it. Open `http://localhost:5173` and upload a CSV.**

---

## Run the tests

```bash
cd server
npm test
```

---

## API

### `POST /api/parse`

Upload a CSV file and get back parsed trades.

**Request:** `multipart/form-data` with a `file` field.

**Response:**

```json
{
  "broker": "zerodha",
  "summary": { "total": 10, "valid": 8, "skipped": 2 },
  "trades": ["..."],
  "errors": [
    { "row": 6, "reason": "Invalid date: 'invalid_date'" },
    { "row": 7, "reason": "Quantity must be positive, got -5" }
  ]
}
```

### Supported brokers

| Broker    | Detected by                                                            |
| --------- | ---------------------------------------------------------------------- |
| Zerodha   | `trade_date` + `tradingsymbol` + `trade_type` + `order_execution_time` |
| Upstox    | `transaction_type` + `trade_date` + `trade_time` + `isin`              |
| Angel One | `tradingsymbol` + `symboltoken` + `transactiontype`                    |
| Groww     | `Stock Name` + `Transaction Type` + `Trade Date` + `ISIN`              |
| Fyers     | `orderSide` + `tradedPrice` + `tradeNumber`                            |

---

## Environment variables

Create a `.env` file inside `server/`:

```env
PORT=3000
UPLOAD_DIR=uploads/
```

No secrets required. No external services. Works fully offline.

---

## Design decisions

**Broker detection by header fingerprinting**
Each broker's CSV export has a unique combination of column names. Instead of asking the user to select their broker, we inspect the headers of the first row and match against known patterns. Multiple columns must match — not just one — to avoid false positives.

**One parser per broker**
Every broker gets its own `parseXxxRow()` function. This keeps the logic isolated — changing how Zerodha dates are parsed doesn't risk breaking Groww. Adding a new broker is just adding a new function and registering it in `BROKER_PARSERS`.

**Validation with Zod**
After each row is mapped to a candidate object, it goes through a shared `TradeSchema` Zod validation. This means field-level errors (wrong type, missing value, out-of-range number) are caught consistently across all brokers with readable messages.

**Errors never crash the parse**
A bad row is pushed to the `errors` array with its row number and reason. The rest of the file continues parsing. You always get back whatever could be salvaged.

**Controller stays thin**
The Express controller does exactly three things: read the file, call `parseCSV()`, return the result. All logic lives in the service layer, making it easy to test without spinning up HTTP.

**Windows CSV handling**
CSV files exported on Windows have `\r\n` line endings. PapaParse's `transformHeader` option strips `\r` from every header key so detections don't silently fail on Windows-exported files.
