const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const aiRoutes = require('./routes/aiRoutes');
const authRoutes = require('./routes/authRoutes');
const goalRoutes = require('./routes/goalRoutes');
const studyPlanRoutes = require('./routes/studyPlanRoutes');
const submissionRoutes = require('./routes/submissionRoutes');
const testRoutes = require('./routes/testRoutes');
const { AUDIO_UPLOAD_DIR, PUBLIC_AUDIO_PATH } = require('./config/audioUpload');
const mongoSanitize = require('./middleware/mongoSanitize');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
    credentials: true,
  })
);
app.use(express.json({ limit: '1mb' }));
app.use(mongoSanitize);

app.get('/api/health', (_request, response) => {
  response.status(200).json({
    status: 'ok',
    service: 'aptis-go-api',
    timestamp: new Date().toISOString(),
  });
});

// Uploaded recordings are immutable UUID files. The CORP override is scoped to
// this mount so the Vite origin can play them; Helmet keeps same-origin on the
// JSON API.
app.use(
  PUBLIC_AUDIO_PATH,
  express.static(AUDIO_UPLOAD_DIR, {
    index: false,
    dotfiles: 'deny',
    immutable: true,
    maxAge: '1h',
    setHeaders(response, filePath) {
      response.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

      // `send` maps `.webm` to `video/webm`; these files are audio-only, so
      // pin the content type from the allowlisted extension instead.
      if (filePath.endsWith('.webm')) {
        response.setHeader('Content-Type', 'audio/webm');
      } else if (filePath.endsWith('.mp3')) {
        response.setHeader('Content-Type', 'audio/mpeg');
      }
    },
  })
);

app.use('/api/ai', aiRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/goals', goalRoutes);
app.use('/api/study-plans', studyPlanRoutes);
app.use('/api/submissions', submissionRoutes);
app.use('/api/tests', testRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
