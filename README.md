# Hive Wallet History

A simple web application to analyze Hive blockchain wallet transfers for tax reporting purposes.

## Features

- 🔍 Query wallet transfers by Hive username
- 📅 Filter by custom date range
- 💰 Support for HIVE and HBD currencies
- 📊 Calculate total inflows and outflows
- 📅 Yearly breakdown for tax reporting
- 📜 View all individual transactions

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the server:**
   ```bash
   npm start
   ```

3. **Open your browser:**
   Navigate to `http://localhost:3000`

## Development

For auto-reload during development:
```bash
npm run dev
```

## How It Works

The application queries the Hive blockchain using the [dhive](https://github.com/openhive-network/dhive) library to fetch transfer operations for a given username. It then:

1. Filters transfers by the selected date range
2. Separates inflows (received) from outflows (sent)
3. Calculates totals and yearly breakdowns
4. Displays all transactions with details

## API Endpoint

### POST `/api/wallet-history`

Request body:
```json
{
  "username": "hiveusername",
  "startDate": "2024-01-01",
  "endDate": "2024-12-31",
  "currency": "HIVE"
}
```

Response:
```json
{
  "username": "hiveusername",
  "currency": "HIVE",
  "dateRange": {
    "start": "2024-01-01T00:00:00.000Z",
    "end": "2024-12-31T23:59:59.999Z"
  },
  "totals": {
    "totalInflow": 1000.5,
    "totalOutflow": 250.0,
    "netFlow": 750.5,
    "transactionCount": 45,
    "yearly": {
      "2024": {
        "inflow": 1000.5,
        "outflow": 250.0,
        "net": 750.5,
        "count": 45
      }
    }
  },
  "transfers": [...]
}
```

## Tech Stack

- **Backend:** Node.js + Express.js
- **Blockchain:** @hiveio/dhive
- **Frontend:** Vanilla HTML/CSS/JavaScript

## License

MIT
