const router = require('express').Router();

const { getAiHealth } = require('../controllers/aiController');

router.get('/health', getAiHealth);

module.exports = router;
