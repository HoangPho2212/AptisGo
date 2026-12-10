const router = require('express').Router();

const { audioUploadSingle } = require('../config/audioUpload');
const { createSubmission, uploadAudio } = require('../controllers/submissionController');
const { verifyToken, authorizeRoles } = require('../middleware/authMiddleware');

// The literal upload path stays ahead of any future "/:id" route.
router.post(
  '/upload-audio',
  verifyToken,
  authorizeRoles('student'),
  audioUploadSingle,
  uploadAudio
);
router.post('/', verifyToken, authorizeRoles('student'), createSubmission);

module.exports = router;
