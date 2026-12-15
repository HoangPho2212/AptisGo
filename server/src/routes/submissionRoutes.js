const router = require('express').Router();

const { audioUploadSingle } = require('../config/audioUpload');
const {
  createSubmission,
  getStudentHistory,
  gradeSubmission,
  listPendingSubmissions,
  uploadAudio,
} = require('../controllers/submissionController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

// Literal paths stay ahead of any future "/:id" route.
router.post(
  '/upload-audio',
  verifyToken,
  authorizeRoles('student'),
  audioUploadSingle,
  uploadAudio
);
router.get('/student/history', verifyToken, authorizeRoles('student'), getStudentHistory);
router.get(
  '/lecturer/pending',
  verifyToken,
  authorizeRoles('lecturer', 'admin'),
  listPendingSubmissions
);
router.patch('/:id/grade', verifyToken, authorizeRoles('lecturer', 'admin'), gradeSubmission);
router.post('/', verifyToken, authorizeRoles('student'), createSubmission);

module.exports = router;
