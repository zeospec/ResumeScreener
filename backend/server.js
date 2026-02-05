/**
 * Resume Screener - Express Backend
 * Simple proxy server for Claude API calls
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const Anthropic = require('@anthropic-ai/sdk');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Initialize Anthropic client
const anthropic = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
});

// Health check endpoint
app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        timestamp: new Date().toISOString(),
        version: '1.0.0'
    });
});

// Claude API proxy endpoint
app.post('/api/claude', async (req, res) => {
    try {
        const { systemPrompt, userPrompt, maxTokens = 4096 } = req.body;

        // Validation
        if (!systemPrompt || !userPrompt) {
            return res.status(400).json({
                error: 'Missing required parameters: systemPrompt and userPrompt'
            });
        }

        if (!process.env.ANTHROPIC_API_KEY) {
            return res.status(500).json({
                error: 'Server configuration error: ANTHROPIC_API_KEY not set'
            });
        }

        // Call Claude API
        const message = await anthropic.messages.create({
            model: 'claude-sonnet-4-5-20250929',
            max_tokens: maxTokens,
            system: systemPrompt,
            messages: [{
                role: 'user',
                content: userPrompt
            }]
        });

        // Return response
        res.json({
            content: message.content[0].text,
            usage: message.usage,
            model: message.model
        });

    } catch (error) {
        // Handle different error types
        if (error.status === 401) {
            return res.status(401).json({
                error: 'Invalid API key or authentication failed'
            });
        } else if (error.status === 429) {
            return res.status(429).json({
                error: 'Rate limit exceeded. Please try again later.'
            });
        } else if (error.status === 400) {
            return res.status(400).json({
                error: error.message || 'Bad request'
            });
        }

        res.status(500).json({
            error: error.message || 'Internal server error'
        });
    }
});

// Error handling middleware
app.use((err, req, res) => {
    res.status(500).json({
        error: 'Internal server error'
    });
});

// Start server
app.listen(PORT, () => {
    console.log('='.repeat(50));
    console.log('Resume Screener Backend Server');
    console.log('='.repeat(50));
    console.log(`Server running at: http://localhost:${PORT}`);
    console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log(`Health check: http://localhost:${PORT}/health`);

    if (!process.env.ANTHROPIC_API_KEY) {
        console.warn('\n⚠️  WARNING: ANTHROPIC_API_KEY not set in environment variables!');
        console.warn('   AI features will not work until the API key is configured.\n');
    } else {
        console.log('✓ Anthropic API key configured');
    }

    console.log('='.repeat(50));
    console.log('Server is ready to accept connections\n');
});
