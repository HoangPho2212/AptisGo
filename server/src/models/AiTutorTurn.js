const mongoose = require('mongoose');

const AI_TUTOR_TURN_ROLES = Object.freeze(['user', 'assistant']);

const aiTutorTurnSchema = new mongoose.Schema(
  {
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'student is required'],
    },
    question: {
      type: mongoose.Schema.Types.ObjectId,
      required: [true, 'question is required'],
    },
    role: {
      type: String,
      enum: {
        values: AI_TUTOR_TURN_ROLES,
        message: 'role must be one of: user, assistant',
      },
      required: [true, 'role is required'],
    },
    content: {
      type: String,
      required: [true, 'content is required'],
      trim: true,
    },
    model: {
      type: String,
      default: null,
      trim: true,
    },
    latencyMs: {
      type: Number,
      default: 0,
      min: [0, 'latencyMs must be at least 0'],
    },
    blocked: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

aiTutorTurnSchema.index({ student: 1, question: 1, createdAt: 1 });
aiTutorTurnSchema.index({ student: 1, createdAt: -1 });

module.exports = mongoose.model('AiTutorTurn', aiTutorTurnSchema);
module.exports.AI_TUTOR_TURN_ROLES = AI_TUTOR_TURN_ROLES;
