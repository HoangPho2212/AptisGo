const router = require('express').Router();

const { getAiHealth } = require('../controllers/aiController');
const { postTutorChat } = require('../controllers/tutorController');
const { authorizeRoles, verifyToken } = require('../middleware/authMiddleware');

router.get('/health', getAiHealth);
router.post('/tutor/chat', verifyToken, authorizeRoles('student'), postTutorChat);

module.exports = router;
