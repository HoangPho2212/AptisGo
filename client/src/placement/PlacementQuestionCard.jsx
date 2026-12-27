import { countWords } from '../exam/examViewState.js';
import ListeningAudioPlayer from '../exam/ListeningAudioPlayer.jsx';
import SpeakingRecorder from '../exam/SpeakingRecorder.jsx';
import { isQuestionAnswerable, sentenceOrderForPlacement } from './placementViewState.js';

const DROPDOWN_TYPES = Object.freeze(['dropdown_match', 'dropdown_cloze']);

function QuestionMeta({ question, index }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="rounded-full border border-teal-400/25 bg-teal-400/10 px-3 py-1 text-[11px] font-semibold tracking-[0.14em] text-teal-200 uppercase">
        Item {index + 1} · {question.skill} part {question.part}
      </span>
      <span className="text-[11px] font-medium tracking-[0.14em] text-slate-500 uppercase">
        {question.questionType === 'essay_text' ? 'short_writing' : question.questionType}
      </span>
    </div>
  );
}

function ChoiceOptions({ question, answer, disabled, onOption }) {
  return (
    <fieldset className="mt-5">
      <legend className="sr-only">{question.prompt}</legend>
      <div className="space-y-2.5">
        {(question.options ?? []).map((option, index) => {
          const optionId = `option-${question.id}-${index}`;

          return (
            <label
              key={optionId}
              htmlFor={optionId}
              className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm transition ${
                answer?.optionIndex === index
                  ? 'border-teal-400/60 bg-teal-400/10 text-white'
                  : 'border-white/10 bg-slate-950/40 text-slate-300 hover:border-white/20'
              } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <input
                id={optionId}
                type="radio"
                name={`question-${question.id}`}
                value={index}
                checked={answer?.optionIndex === index}
                disabled={disabled}
                onChange={() => onOption(index)}
                className="size-4 accent-teal-400"
              />
              <span>{option}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

function DropdownSets({ question, answer, disabled, onDropdown }) {
  const selections = answer?.kind === 'dropdowns' ? answer.selections : {};

  return (
    <div className="mt-5 space-y-4">
      {(question.dropdownSets ?? []).map((set) => {
        const selectId = `dropdown-${question.id}-${set.id}`;
        const selected = selections[set.id];

        return (
          <div key={set.id}>
            <label htmlFor={selectId} className="mb-2 block text-sm font-medium text-slate-200">
              {set.prompt}
            </label>
            <select
              id={selectId}
              value={Number.isInteger(selected) ? (set.options?.[selected] ?? '') : ''}
              disabled={disabled}
              onChange={(event) => {
                const optionIndex = (set.options ?? []).indexOf(event.target.value);

                if (optionIndex >= 0) {
                  onDropdown(set.id, optionIndex);
                }
              }}
              className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="">Choose an option</option>
              {(set.options ?? []).map((option) => (
                <option key={`${set.id}-${option}`} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </div>
  );
}

function SentenceOrder({ question, answer, disabled, onSentenceMove }) {
  const order = sentenceOrderForPlacement(question, answer);
  const sentences = new Map((question.sentences ?? []).map((sentence) => [sentence.id, sentence]));
  const isFixed = (id) => sentences.get(id)?.isFixed === true;

  return (
    <ol className="mt-5 space-y-2.5">
      {order.map((id, position) => {
        const sentence = sentences.get(id);
        const movable = !isFixed(id) && !disabled;
        const canMoveUp = movable && position > 0 && !isFixed(order[position - 1]);
        const canMoveDown = movable && position < order.length - 1 && !isFixed(order[position + 1]);

        return (
          <li
            key={id}
            className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-slate-950/40 px-4 py-3 text-sm text-slate-200"
          >
            <span className="text-xs font-semibold text-slate-500">{position + 1}</span>
            <span className="flex-1">{sentence?.text ?? id}</span>
            {isFixed(id) ? (
              <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
                Fixed
              </span>
            ) : null}
            <span className="flex gap-1">
              <button
                type="button"
                aria-label={`Move up ${position + 1}`}
                disabled={!canMoveUp}
                onClick={() => onSentenceMove(position, 'up')}
                className="rounded-lg border border-white/10 px-2 py-1 text-xs font-semibold text-slate-300 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-30"
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move down ${position + 1}`}
                disabled={!canMoveDown}
                onClick={() => onSentenceMove(position, 'down')}
                className="rounded-lg border border-white/10 px-2 py-1 text-xs font-semibold text-slate-300 transition hover:border-white/20 hover:bg-white/[0.05] focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-30"
              >
                ↓
              </button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ShortFields({ question, answer, disabled, onFieldChange }) {
  const values = answer?.kind === 'fields' ? answer.values : {};

  return (
    <div className="mt-5 grid gap-4 sm:grid-cols-2">
      {(question.formFields ?? []).map((field) => {
        const inputId = `placement-${question.id}-field-${field.fieldId}`;

        return (
          <div key={field.fieldId}>
            <label htmlFor={inputId} className="mb-2 block text-sm font-medium text-slate-200">
              {field.label}
            </label>
            <input
              id={inputId}
              type="text"
              value={values[field.fieldId] ?? ''}
              disabled={disabled}
              onChange={(event) => onFieldChange(field.fieldId, event.target.value)}
              className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20 disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>
        );
      })}
    </div>
  );
}

function EssayText({ question, answer, promptId, disabled, onEssayChange }) {
  const text = answer?.kind === 'essay' ? answer.text : '';
  const words = countWords(text);
  const limits =
    Number.isFinite(question.minWords) || Number.isFinite(question.maxWords)
      ? `Write ${question.minWords ?? 0}–${question.maxWords ?? '?'} words. `
      : '';
  const maxLength =
    Number.isFinite(question.maxWords) && question.maxWords > 0
      ? Math.min(20000, Math.max(200, question.maxWords * 12))
      : 20000;

  return (
    <div className="mt-5">
      <textarea
        aria-labelledby={promptId}
        value={text}
        disabled={disabled}
        maxLength={maxLength}
        rows={5}
        placeholder="Write a short response..."
        onChange={(event) => onEssayChange(event.target.value)}
        className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm leading-6 text-slate-100 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20 disabled:cursor-not-allowed disabled:opacity-60"
      />
      <p className="mt-2 text-xs text-slate-500">
        {limits}
        {words} {words === 1 ? 'word' : 'words'}
      </p>
    </div>
  );
}

export default function PlacementQuestionCard({
  question,
  answer,
  index,
  disabled = false,
  playsUsed = 0,
  audioUrl = null,
  onOption,
  onDropdown,
  onSentenceMove,
  onFieldChange,
  onEssayChange,
  onAudioUploaded,
  onAudioBusyChange,
  onPlayStarted,
}) {
  if (!question) {
    return null;
  }

  const promptId = `question-${question.id}-prompt`;

  return (
    <section
      aria-labelledby={promptId}
      className="rounded-2xl border border-white/10 bg-slate-950/40 p-5"
    >
      <QuestionMeta question={question} index={index} />

      {question.contextPassage ? (
        <p className="mt-4 rounded-xl border border-white/5 bg-white/[0.03] p-3 text-sm leading-6 text-slate-400">
          {question.contextPassage}
        </p>
      ) : null}

      <p id={promptId} className="mt-4 text-base leading-7 font-medium text-white">
        {question.prompt}
      </p>

      {question.skill === 'listening' ? (
        question.mediaUrl ? (
          <ListeningAudioPlayer
            questionId={question.id}
            src={question.mediaUrl}
            playsUsed={playsUsed}
            disabled={disabled}
            onPlayStarted={onPlayStarted}
          />
        ) : (
          <p className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm text-slate-400">
            Audio is not available for this question.
          </p>
        )
      ) : null}

      {question.questionType === 'mcq_single' && isQuestionAnswerable(question) ? (
        <ChoiceOptions
          question={question}
          answer={answer}
          disabled={disabled}
          onOption={onOption}
        />
      ) : null}

      {DROPDOWN_TYPES.includes(question.questionType) && isQuestionAnswerable(question) ? (
        <DropdownSets
          question={question}
          answer={answer}
          disabled={disabled}
          onDropdown={onDropdown}
        />
      ) : null}

      {question.questionType === 'sentence_order' && isQuestionAnswerable(question) ? (
        <SentenceOrder
          question={question}
          answer={answer}
          disabled={disabled}
          onSentenceMove={onSentenceMove}
        />
      ) : null}

      {question.questionType === 'short_fields' && isQuestionAnswerable(question) ? (
        <ShortFields
          question={question}
          answer={answer}
          disabled={disabled}
          onFieldChange={onFieldChange}
        />
      ) : null}

      {question.questionType === 'essay_text' && isQuestionAnswerable(question) ? (
        <EssayText
          question={question}
          answer={answer}
          promptId={promptId}
          disabled={disabled}
          onEssayChange={onEssayChange}
        />
      ) : null}

      {question.questionType === 'audio_record' && isQuestionAnswerable(question) ? (
        <SpeakingRecorder
          question={question}
          mediaUrl={audioUrl}
          disabled={disabled}
          onUploaded={onAudioUploaded}
          onBusyChange={onAudioBusyChange}
        />
      ) : null}

      {!isQuestionAnswerable(question) ? (
        <p className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm leading-6 text-amber-100">
          This question is missing the data needed to answer it.
        </p>
      ) : null}
    </section>
  );
}
