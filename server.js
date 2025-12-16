const express = require('express');
const { Client } = require('@hiveio/dhive');

const app = express();
const PORT = process.env.PORT || 3000;

// Hive nodes to connect to
const client = new Client([
    'https://api.hive.blog',
    'https://api.deathwing.me',
    'https://hive-api.arcange.eu'
]);

app.use(express.json());
app.use(express.static('public'));
app.use('/assets', express.static('assets'));

/**
 * Get wallet transfer history for a user
 * @param {string} username - Hive username
 * @param {Date} startDate - Start of date range
 * @param {Date} endDate - End of date range
 * @param {string} currency - 'HIVE' or 'HBD'
 * @param {function} onProgress - Callback for progress updates
 */
async function getTransferHistory(username, startDate, endDate, currency, onProgress = null) {
    const transfers = [];
    let lastId = -1;
    let hasMore = true;
    const batchSize = 1000;
    let operationsScanned = 0;
    let batchCount = 0;

    // Normalize currency names (handle old STEEM/SBD naming)
    const currencyVariants = currency === 'HIVE' 
        ? ['HIVE', 'STEEM'] 
        : ['HBD', 'SBD'];

    while (hasMore) {
        try {
            const history = await client.database.getAccountHistory(username, lastId, batchSize);
            
            if (history.length === 0) {
                hasMore = false;
                break;
            }

            for (const [index, operation] of history) {
                const op = operation.op;
                const timestamp = new Date(operation.timestamp + 'Z');

                // Check if we've gone past our date range
                if (timestamp < startDate) {
                    hasMore = false;
                    break;
                }

                // Only process transfers within our date range
                if (timestamp >= startDate && timestamp <= endDate) {
                    if (op[0] === 'transfer') {
                        const transfer = op[1];
                        const [amount, curr] = transfer.amount.split(' ');

                        if (currencyVariants.includes(curr)) {
                            transfers.push({
                                timestamp: timestamp.toISOString(),
                                from: transfer.from,
                                to: transfer.to,
                                amount: parseFloat(amount),
                                currency: currency,
                                memo: transfer.memo,
                                type: transfer.to === username ? 'inflow' : 'outflow'
                            });
                        }
                    }
                }

                // Update lastId for pagination
                if (lastId === -1 || index < lastId) {
                    lastId = index - 1;
                }
            }

            // Send progress update
            operationsScanned += history.length;
            batchCount++;
            if (onProgress) {
                onProgress({
                    operationsScanned,
                    transfersFound: transfers.length,
                    batchCount,
                    status: 'scanning'
                });
            }

            // If we got fewer results than requested, we've reached the end
            if (history.length < batchSize) {
                hasMore = false;
            }

            // Prevent getting stuck
            if (lastId <= 0) {
                hasMore = false;
            }

        } catch (error) {
            console.error('Error fetching history:', error);
            throw error;
        }
    }

    if (onProgress) {
        onProgress({
            operationsScanned,
            transfersFound: transfers.length,
            batchCount,
            status: 'complete'
        });
    }

    return transfers;
}

/**
 * Calculate totals and yearly breakdown from transfers
 */
function calculateTotals(transfers) {
    const totals = {
        totalInflow: 0,
        totalOutflow: 0,
        netFlow: 0,
        transactionCount: transfers.length,
        yearly: {}
    };

    for (const transfer of transfers) {
        const year = new Date(transfer.timestamp).getFullYear();

        // Initialize year if not exists
        if (!totals.yearly[year]) {
            totals.yearly[year] = {
                inflow: 0,
                outflow: 0,
                net: 0,
                count: 0
            };
        }

        if (transfer.type === 'inflow') {
            totals.totalInflow += transfer.amount;
            totals.yearly[year].inflow += transfer.amount;
        } else {
            totals.totalOutflow += transfer.amount;
            totals.yearly[year].outflow += transfer.amount;
        }

        totals.yearly[year].count++;
    }

    // Calculate net values
    totals.netFlow = totals.totalInflow - totals.totalOutflow;
    for (const year of Object.keys(totals.yearly)) {
        totals.yearly[year].net = totals.yearly[year].inflow - totals.yearly[year].outflow;
    }

    // Round values to 3 decimal places
    totals.totalInflow = Math.round(totals.totalInflow * 1000) / 1000;
    totals.totalOutflow = Math.round(totals.totalOutflow * 1000) / 1000;
    totals.netFlow = Math.round(totals.netFlow * 1000) / 1000;

    for (const year of Object.keys(totals.yearly)) {
        totals.yearly[year].inflow = Math.round(totals.yearly[year].inflow * 1000) / 1000;
        totals.yearly[year].outflow = Math.round(totals.yearly[year].outflow * 1000) / 1000;
        totals.yearly[year].net = Math.round(totals.yearly[year].net * 1000) / 1000;
    }

    return totals;
}

// API endpoint to get wallet history with streaming progress
app.get('/api/wallet-history-stream', async (req, res) => {
    const { username, startDate, endDate, currency } = req.query;

    // Set up SSE
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    // Validate input
    if (!username || !startDate || !endDate || !currency) {
        res.write(`data: ${JSON.stringify({ error: 'Missing required fields' })}\n\n`);
        res.end();
        return;
    }

    if (!['HIVE', 'HBD'].includes(currency.toUpperCase())) {
        res.write(`data: ${JSON.stringify({ error: 'Currency must be HIVE or HBD' })}\n\n`);
        res.end();
        return;
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    console.log(`Fetching ${currency} history for @${username} from ${start.toISOString()} to ${end.toISOString()}`);

    try {
        const transfers = await getTransferHistory(
            username.toLowerCase().trim(),
            start,
            end,
            currency.toUpperCase(),
            (progress) => {
                res.write(`data: ${JSON.stringify({ type: 'progress', ...progress })}\n\n`);
            }
        );

        const totals = calculateTotals(transfers);

        res.write(`data: ${JSON.stringify({
            type: 'result',
            username,
            currency: currency.toUpperCase(),
            dateRange: { start: start.toISOString(), end: end.toISOString() },
            totals,
            transfers
        })}\n\n`);

    } catch (error) {
        console.error('API Error:', error);
        res.write(`data: ${JSON.stringify({ type: 'error', error: error.message })}\n\n`);
    }

    res.end();
});

// API endpoint to get wallet history (non-streaming fallback)
app.post('/api/wallet-history', async (req, res) => {
    try {
        const { username, startDate, endDate, currency } = req.body;

        // Validate input
        if (!username || !startDate || !endDate || !currency) {
            return res.status(400).json({ 
                error: 'Missing required fields: username, startDate, endDate, currency' 
            });
        }

        if (!['HIVE', 'HBD'].includes(currency.toUpperCase())) {
            return res.status(400).json({ 
                error: 'Currency must be HIVE or HBD' 
            });
        }

        const start = new Date(startDate);
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999); // Include the full end day

        console.log(`Fetching ${currency} history for @${username} from ${start.toISOString()} to ${end.toISOString()}`);

        const transfers = await getTransferHistory(
            username.toLowerCase().trim(),
            start,
            end,
            currency.toUpperCase()
        );

        const totals = calculateTotals(transfers);

        res.json({
            username,
            currency: currency.toUpperCase(),
            dateRange: {
                start: start.toISOString(),
                end: end.toISOString()
            },
            totals,
            transfers
        });

    } catch (error) {
        console.error('API Error:', error);
        res.status(500).json({ 
            error: 'Failed to fetch wallet history',
            details: error.message 
        });
    }
});

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.listen(PORT, () => {
    console.log(`🚀 Hive Wallet History server running at http://localhost:${PORT}`);
});

// Export for Vercel
module.exports = app;
