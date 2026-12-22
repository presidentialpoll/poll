const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const authRoutes = require('./routes/auth');
const catalogRoutes = require('./routes/catalog');
const voteRoutes = require('./routes/votes');

const app = express();

app.use(cors());

// Webhook needs the raw body, so mount it before the JSON parser
app.use('/api/votes/webhook', express.raw({ type: 'application/json' }));
app.use(express.json());

app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'Kenya Opinion Vote API' }));

app.use('/api/auth', authRoutes);
app.use('/api', catalogRoutes);
app.use('/api/votes', voteRoutes);

// The website itself (only the public folder is served)
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Opinion vote backend running on port ${PORT}`));
