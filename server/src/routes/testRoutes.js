const router = require('express').Router();

const {
  createTest,
  getAdminTest,
  getPlacementTest,
  getTestById,
  listTests,
  updateTest,
} = require('../controllers/testController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

// The literal paths must stay ahead of "/:id" so neither is read as an id.
router.get('/', verifyToken, authorizeRoles('student'), listTests);
router.get('/placement', verifyToken, authorizeRoles('student'), getPlacementTest);
router.get('/admin/:id', verifyToken, authorizeRoles('admin'), getAdminTest);
router.get('/:id', verifyToken, authorizeRoles('student'), getTestById);
router.post('/', verifyToken, authorizeRoles('admin'), createTest);
router.put('/:id', verifyToken, authorizeRoles('admin'), updateTest);

module.exports = router;
