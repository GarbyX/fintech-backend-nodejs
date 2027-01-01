// src/index.js
require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const swaggerUi = require('swagger-ui-express');
const { PrismaClient } = require('@prisma/client');
const swaggerSpec = require('./swagger');
const apiRoutes = require('./routes/api');
const { apiLimiter } = require('./middleware/rateLimiter');

const app = express();
const prisma = new PrismaClient();

app.disable('x-powered-by');
app.use(helmet());
app.use(express.json({ limit: '32kb' }));
app.use('/api', apiLimiter);

// Healthcheck Route
app.get('/health', async (req, res) => {
    try {
        await prisma.$queryRaw`SELECT 1`;
        res.status(200).json({ status: 'UP', database: 'CONNECTED' });
    } catch (error) {
        console.error('Health check failed:', error);
        res.status(503).json({ status: 'DOWN', database: 'DISCONNECTED' });
    }
});

// Expose raw OpenAPI JSON spec endpoint for Postman and tools
app.get('/api-docs-json', (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.status(200).json(swaggerSpec);
});

// Swagger UI Configuration
const swaggerUiOptions = {
    explorer: true,
    swaggerOptions: {
        url: '/api-docs-json',
        persistAuthorization: true, // Retains JWT token on page refreshes
    },
    customCss: '.swagger-ui .topbar { display: flex; }',
    customSiteTitle: 'Fintech API Documentation',
};

// Mount Swagger UI — Pass swaggerSpec directly to ensure fallback rendering
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, swaggerUiOptions));

// API Routes
app.use('/api', apiRoutes);

app.use((req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
});

app.use((error, req, res, next) => {
    console.error('Unhandled application error:', error);

    if (error instanceof SyntaxError && 'body' in error) {
        return res.status(400).json({
            error: { code: 'INVALID_JSON', message: 'Request body contains invalid JSON' }
        });
    }

    res.status(500).json({
        error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' }
    });
});

async function start() {
    if (!process.env.JWT_SECRET) {
        throw new Error('JWT_SECRET environment variable is required');
    }
    if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL environment variable is required');
    }

    await prisma.$connect();
    const PORT = process.env.PORT || 5001;

    const server = app.listen(PORT, () => {
        console.log('Database connected successfully.');
        console.log(`Server running on http://localhost:${PORT}`);
        console.log(`Swagger Docs available at http://localhost:${PORT}/api-docs`);
        console.log(`OpenAPI JSON Spec available at http://localhost:${PORT}/api-docs-json`);
    });

    let shuttingDown = false;
    const shutdown = (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`${signal} signal received: closing HTTP server`);

        server.close(async () => {
            await prisma.$disconnect();
            console.log('HTTP server closed and Prisma client disconnected');
            process.exit(0);
        });

        setTimeout(() => {
            console.error('Forced shutdown after timeout');
            process.exit(1);
        }, 10000).unref();
    };

    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));

    return server;
}

if (require.main === module) {
    start().catch((error) => {
        console.error('Failed to start application:', error);
        process.exit(1);
    });
}

module.exports = app;