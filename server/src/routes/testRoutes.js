const router = require('express').Router();

const { getPlacementTest, getTestById, listTests } = require('../controllers/testController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

// The literal paths must stay ahead of "/:id" so neither is read as an id.
router.get('/', verifyToken, authorizeRoles('student'), listTests);
router.get('/placement', verifyToken, authorizeRoles('student'), getPlacementTest);
router.get('/:id', verifyToken, authorizeRoles('student'), getTestById);

module.exports = router;
