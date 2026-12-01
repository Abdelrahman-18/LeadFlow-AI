const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// CORS Configuration (supports comma-separated CORS_ORIGIN and explicit PATCH preflight)
const allowedOrigins = (process.env.CORS_ORIGIN || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

const corsOptions = {
    origin: (origin, callback) => {
        if (
            !origin ||
            allowedOrigins.length === 0 ||
            allowedOrigins.includes('*') ||
            allowedOrigins.includes(origin)
        ) {
            return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
    },
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    credentials: true,
    optionsSuccessStatus: 204,
};

// Middleware
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging middleware
app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.path}`);
    next();
});

// Health check endpoint
app.get('/api/health', (req, res) => {
    res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        service: 'LeadFlow AI API',
        version: '1.0.0'
    });
});

// API Routes
const authRoutes = require('./routes/auth');
const managerRoutes = require('./routes/manager');
app.use('/api/auth', authRoutes);
app.use('/api/manager', managerRoutes);
const dashboardRoutes = require('./routes/dashboards');
app.use('/api/dashboards', dashboardRoutes);
const aiRoutes = require('./routes/ai');
app.use('/api/v1/ai', aiRoutes);

// LeadFlow AI Routes
const leadflowRoutes = require('./routes/leadflow');
app.use('/api/leadflow', leadflowRoutes);

// Webhook Routes
const webhookRoutes = require('./routes/webhook');
app.use('/webhook', webhookRoutes);

// Placeholder routes
app.get('/api', (req, res) => {
    res.json({
        message: 'LeadFlow AI API',
        version: '1.0.0',
        endpoints: {
            health: '/api/health',
            auth: '/api/auth/*',
            leadflow: '/api/leadflow/*',
            ai: '/api/v1/ai/*'
        }
    });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        error: 'Not Found',
        message: `Route ${req.method} ${req.path} not found`
    });
});

// Error handler
app.use((err, req, res, next) => {
    console.error('Error:', err);
    res.status(err.status || 500).json({
        error: err.message || 'Internal Server Error',
        ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
    });
});

// Start server locally (Vercel imports the Express app cleanly without binding a port)
if (!process.env.VERCEL && require.main === module) {
    app.listen(PORT, () => {
        console.log('');
        console.log('🚀 LeadFlow AI Server');
        console.log(`📡 Server running on port ${PORT}`);
        console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
        console.log(`✅ Health check: http://localhost:${PORT}/api/health`);
        console.log('');
    });
}

module.exports = app;
