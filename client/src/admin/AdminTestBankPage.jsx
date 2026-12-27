import { useState } from 'react';
import { Navigate } from 'react-router-dom';

import AdminShell from '../app/AdminShell.jsx';
import AuthAlert from '../auth/AuthAlert.jsx';
import { useAuth } from '../auth/useAuth.js';
import { createDraftTest, generateQuestions } from './api.js';
import {
  GENERATOR_CEFR_LEVELS,
  GENERATOR_PARTS,
  GENERATOR_QUESTION_TYPES,
  GENERATOR_SKILLS,
  TEST_TARGET_CEFRS,
  TEST_TYPES,
  createAdminTestBankViewState,
  isDraftSaveDisabled,
  isGenerationSubmitDisabled,
  removePreviewQuestion,
  validateDraftForSave,
  validateGeneratorForm,
  withDraftField,
  withDraftSaved,
  withDraftValidationErrors,
  withDropdownSetField,
  withDropdownSetOption,
  withFormFieldField,
  withGeneratedQuestions,
  withGenerationError,
  withGenerationStarted,
  withGeneratorField,
  withGeneratorValidationErrors,
  withQuestionCorrectIndex,
  withQuestionField,
  withQuestionOption,
  withSaveError,
  withSaveStarted,
  withSentenceField,
} from './adminTestBankViewState.js';

const PRIMARY_BUTTON =
  'rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-teal-300 focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40';
const INPUT_CLASS =
  'w-full rounded-xl border border-white/10 bg-slate-950/60 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-teal-400 focus:ring-2 focus:ring-teal-400/20';
const LABEL_CLASS = 'mb-1.5 block text-sm font-medium text-slate-200';

const QUESTION_TYPE_LABELS = Object.freeze({
  mcq_single: 'Multiple choice (single answer)',
  dropdown_match: 'Dropdown matching',
  dropdown_cloze: 'Dropdown cloze',
  sentence_order: 'Sentence ordering',
  short_fields: 'Short form fields',
  essay_text: 'Essay text',
  audio_record: 'Audio recording',
});

function numericInputValue(value) {
  return value === '' ? '' : Number(value);
}

function QuestionEditor({ question, index, setViewState }) {
  const number = index + 1;
  const promptId = `preview-${index}-prompt`;
  const contextId = `preview-${index}-context`;
  const mediaId = `preview-${index}-media`;

  function updateField(field, value) {
    setViewState((current) => withQuestionField(current, index, field, value));
  }

  return (
    <article
      aria-labelledby={`admin-preview-question-${number}`}
      className="rounded-2xl border border-white/10 bg-slate-950/40 p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.16em] text-teal-300 uppercase">
            Question {number}
          </p>
          <h3
            id={`admin-preview-question-${number}`}
            className="mt-1 text-sm font-semibold text-white"
          >
            Question {number}: {question.skill} · part {question.part} · {question.questionType}
          </h3>
        </div>
        <button
          type="button"
          aria-label={`Remove question ${number}`}
          onClick={() => setViewState((current) => removePreviewQuestion(current, index))}
          className="rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-rose-400/40 hover:bg-rose-400/10 hover:text-rose-100 focus-visible:ring-2 focus-visible:ring-teal-400/60 focus-visible:outline-none"
        >
          Remove question
        </button>
      </div>

      <div className="mt-4 grid gap-4">
        <div>
          <label htmlFor={promptId} className={LABEL_CLASS}>
            Prompt for question {number}
          </label>
          <textarea
            id={promptId}
            rows={3}
            value={question.prompt}
            onChange={(event) => updateField('prompt', event.target.value)}
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={contextId} className={LABEL_CLASS}>
              Context passage for question {number}
            </label>
            <textarea
              id={contextId}
              rows={2}
              value={question.contextPassage}
              onChange={(event) => updateField('contextPassage', event.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor={mediaId} className={LABEL_CLASS}>
              Media URL for question {number}
            </label>
            <input
              id={mediaId}
              type="url"
              value={question.mediaUrl}
              onChange={(event) => updateField('mediaUrl', event.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        {question.questionType === 'mcq_single' ? (
          <fieldset className="rounded-xl border border-white/10 p-4">
            <legend className="px-1 text-xs font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Options for question {number}
            </legend>
            <div className="mt-2 space-y-3">
              {question.options.map((option, optionIndex) => {
                const optionId = `preview-${index}-option-${optionIndex}`;

                return (
                  <div key={optionIndex}>
                    <label htmlFor={optionId} className={LABEL_CLASS}>
                      Option {optionIndex + 1} for question {number}
                    </label>
                    <input
                      id={optionId}
                      type="text"
                      value={option}
                      onChange={(event) =>
                        setViewState((current) =>
                          withQuestionOption(current, index, optionIndex, event.target.value)
                        )
                      }
                      className={INPUT_CLASS}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-4">
              <label htmlFor={`preview-${index}-correct`} className={LABEL_CLASS}>
                Correct answer for question {number}
              </label>
              <select
                id={`preview-${index}-correct`}
                value={String(question.correctAnswer)}
                onChange={(event) =>
                  setViewState((current) =>
                    withQuestionCorrectIndex(current, index, event.target.value)
                  )
                }
                className={INPUT_CLASS}
              >
                {question.options.map((option, optionIndex) => (
                  <option key={optionIndex} value={String(optionIndex)}>
                    Option {optionIndex + 1}: {option || '(empty)'}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>
        ) : null}

        {question.questionType === 'dropdown_match' ||
        question.questionType === 'dropdown_cloze' ? (
          <fieldset className="rounded-xl border border-white/10 p-4">
            <legend className="px-1 text-xs font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Dropdown gaps for question {number}
            </legend>
            <div className="mt-2 space-y-4">
              {question.dropdownSets.map((set, setIndex) => {
                const setPromptId = `preview-${index}-dropdown-${setIndex}-prompt`;
                const setAnswerId = `preview-${index}-dropdown-${setIndex}-answer`;
                const hasCurrentAnswer = set.options.includes(set.correctAnswer);

                return (
                  <div
                    key={setIndex}
                    className="space-y-3 rounded-xl border border-white/5 bg-white/[0.02] p-3"
                  >
                    <div>
                      <label htmlFor={setPromptId} className={LABEL_CLASS}>
                        Gap {setIndex + 1} prompt for question {number}
                      </label>
                      <input
                        id={setPromptId}
                        type="text"
                        value={set.prompt}
                        onChange={(event) =>
                          setViewState((current) =>
                            withDropdownSetField(
                              current,
                              index,
                              setIndex,
                              'prompt',
                              event.target.value
                            )
                          )
                        }
                        className={INPUT_CLASS}
                      />
                    </div>

                    {set.options.map((option, optionIndex) => {
                      const optionId = `preview-${index}-dropdown-${setIndex}-option-${optionIndex}`;

                      return (
                        <div key={optionIndex}>
                          <label htmlFor={optionId} className={LABEL_CLASS}>
                            Gap {setIndex + 1} option {optionIndex + 1} for question {number}
                          </label>
                          <input
                            id={optionId}
                            type="text"
                            value={option}
                            onChange={(event) =>
                              setViewState((current) =>
                                withDropdownSetOption(
                                  current,
                                  index,
                                  setIndex,
                                  optionIndex,
                                  event.target.value
                                )
                              )
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                      );
                    })}

                    <div>
                      <label htmlFor={setAnswerId} className={LABEL_CLASS}>
                        Correct answer for question {number} gap {setIndex + 1}
                      </label>
                      <select
                        id={setAnswerId}
                        value={set.correctAnswer}
                        onChange={(event) =>
                          setViewState((current) =>
                            withDropdownSetField(
                              current,
                              index,
                              setIndex,
                              'correctAnswer',
                              event.target.value
                            )
                          )
                        }
                        className={INPUT_CLASS}
                      >
                        {!hasCurrentAnswer ? (
                          <option value={set.correctAnswer}>
                            {set.correctAnswer || 'Select an option'}
                          </option>
                        ) : null}
                        {set.options.map((option, optionIndex) => (
                          <option key={optionIndex} value={option}>
                            {option || `Option ${optionIndex + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {question.questionType === 'sentence_order' ? (
          <fieldset className="rounded-xl border border-white/10 p-4">
            <legend className="px-1 text-xs font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Sentences for question {number}
            </legend>
            <div className="mt-2 space-y-4">
              {question.sentences.map((sentence, sentenceIndex) => {
                const orderId = `preview-${index}-sentence-${sentenceIndex}-order`;
                const textId = `preview-${index}-sentence-${sentenceIndex}-text`;
                const fixedId = `preview-${index}-sentence-${sentenceIndex}-fixed`;

                return (
                  <div
                    key={sentenceIndex}
                    className="space-y-3 rounded-xl border border-white/5 bg-white/[0.02] p-3"
                  >
                    <div>
                      <label htmlFor={orderId} className={LABEL_CLASS}>
                        Sentence {sentenceIndex + 1} order for question {number}
                      </label>
                      <input
                        id={orderId}
                        type="number"
                        min={1}
                        value={sentence.order}
                        onChange={(event) =>
                          setViewState((current) =>
                            withSentenceField(
                              current,
                              index,
                              sentenceIndex,
                              'order',
                              event.target.value
                            )
                          )
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor={textId} className={LABEL_CLASS}>
                        Sentence {sentenceIndex + 1} text for question {number}
                      </label>
                      <textarea
                        id={textId}
                        rows={2}
                        value={sentence.text}
                        onChange={(event) =>
                          setViewState((current) =>
                            withSentenceField(
                              current,
                              index,
                              sentenceIndex,
                              'text',
                              event.target.value
                            )
                          )
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                    <label
                      htmlFor={fixedId}
                      className="flex items-center gap-2 text-sm text-slate-300"
                    >
                      <input
                        id={fixedId}
                        type="checkbox"
                        checked={sentence.isFixed}
                        onChange={(event) =>
                          setViewState((current) =>
                            withSentenceField(
                              current,
                              index,
                              sentenceIndex,
                              'isFixed',
                              event.target.checked
                            )
                          )
                        }
                        className="size-4 rounded border-white/20 bg-slate-950"
                      />
                      Sentence {sentenceIndex + 1} fixed for question {number}
                    </label>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {question.questionType === 'short_fields' ? (
          <fieldset className="rounded-xl border border-white/10 p-4">
            <legend className="px-1 text-xs font-semibold tracking-[0.12em] text-slate-400 uppercase">
              Form fields for question {number}
            </legend>
            <div className="mt-2 space-y-4">
              {question.formFields.map((field, fieldIndex) => {
                const baseId = `preview-${index}-form-field-${fieldIndex}`;

                return (
                  <div
                    key={fieldIndex}
                    className="grid gap-3 rounded-xl border border-white/5 bg-white/[0.02] p-3 sm:grid-cols-2"
                  >
                    <div>
                      <label htmlFor={`${baseId}-id`} className={LABEL_CLASS}>
                        Field {fieldIndex + 1} id for question {number}
                      </label>
                      <input
                        id={`${baseId}-id`}
                        type="text"
                        value={field.fieldId}
                        onChange={(event) =>
                          setViewState((current) =>
                            withFormFieldField(
                              current,
                              index,
                              fieldIndex,
                              'fieldId',
                              event.target.value
                            )
                          )
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor={`${baseId}-label`} className={LABEL_CLASS}>
                        Field {fieldIndex + 1} label for question {number}
                      </label>
                      <input
                        id={`${baseId}-label`}
                        type="text"
                        value={field.label}
                        onChange={(event) =>
                          setViewState((current) =>
                            withFormFieldField(
                              current,
                              index,
                              fieldIndex,
                              'label',
                              event.target.value
                            )
                          )
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor={`${baseId}-min`} className={LABEL_CLASS}>
                        Field {fieldIndex + 1} minimum words for question {number}
                      </label>
                      <input
                        id={`${baseId}-min`}
                        type="number"
                        min={1}
                        value={field.minWords}
                        onChange={(event) =>
                          setViewState((current) =>
                            withFormFieldField(
                              current,
                              index,
                              fieldIndex,
                              'minWords',
                              event.target.value
                            )
                          )
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor={`${baseId}-max`} className={LABEL_CLASS}>
                        Field {fieldIndex + 1} maximum words for question {number}
                      </label>
                      <input
                        id={`${baseId}-max`}
                        type="number"
                        min={1}
                        value={field.maxWords}
                        onChange={(event) =>
                          setViewState((current) =>
                            withFormFieldField(
                              current,
                              index,
                              fieldIndex,
                              'maxWords',
                              event.target.value
                            )
                          )
                        }
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
        ) : null}

        {question.questionType === 'essay_text' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`preview-${index}-min-words`} className={LABEL_CLASS}>
                Minimum words for question {number}
              </label>
              <input
                id={`preview-${index}-min-words`}
                type="number"
                min={1}
                value={question.minWords}
                onChange={(event) => updateField('minWords', numericInputValue(event.target.value))}
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor={`preview-${index}-max-words`} className={LABEL_CLASS}>
                Maximum words for question {number}
              </label>
              <input
                id={`preview-${index}-max-words`}
                type="number"
                min={1}
                value={question.maxWords}
                onChange={(event) => updateField('maxWords', numericInputValue(event.target.value))}
                className={INPUT_CLASS}
              />
            </div>
          </div>
        ) : null}

        {question.questionType === 'audio_record' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`preview-${index}-prep-time`} className={LABEL_CLASS}>
                Preparation seconds for question {number}
              </label>
              <input
                id={`preview-${index}-prep-time`}
                type="number"
                min={0}
                max={120}
                value={question.prepTimeSeconds}
                onChange={(event) =>
                  updateField('prepTimeSeconds', numericInputValue(event.target.value))
                }
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <label htmlFor={`preview-${index}-record-time`} className={LABEL_CLASS}>
                Recording seconds for question {number}
              </label>
              <input
                id={`preview-${index}-record-time`}
                type="number"
                min={10}
                max={120}
                value={question.recordTimeSeconds}
                onChange={(event) =>
                  updateField('recordTimeSeconds', numericInputValue(event.target.value))
                }
                className={INPUT_CLASS}
              />
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export default function AdminTestBankPage() {
  const { user } = useAuth();
  const [viewState, setViewState] = useState(createAdminTestBankViewState);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  async function handleGenerate(event) {
    event.preventDefault();

    const validation = validateGeneratorForm(viewState.generator);

    if (!validation.value) {
      setViewState((current) => withGeneratorValidationErrors(current, validation.errors));
      return;
    }

    setViewState((current) => withGenerationStarted(current));

    try {
      const payload = await generateQuestions(validation.value);

      setViewState((current) => withGeneratedQuestions(current, payload));
    } catch (error) {
      setViewState((current) =>
        withGenerationError(current, {
          message: error?.message,
          details: error?.details ?? [],
        })
      );
    }
  }

  async function handleSaveDraft(event) {
    event.preventDefault();

    const validation = validateDraftForSave(viewState.draft, viewState.preview.questions);

    if (!validation.payload) {
      setViewState((current) => withDraftValidationErrors(current, validation.errors));
      return;
    }

    setViewState((current) => withSaveStarted(current));

    try {
      const saved = await createDraftTest(validation.payload);

      setViewState((current) => withDraftSaved(current, saved));
    } catch (error) {
      setViewState((current) =>
        withSaveError(current, {
          message: error?.message,
          details: error?.details ?? [],
        })
      );
    }
  }

  const generatorErrors = Object.values(viewState.generatorErrors);
  const dropped = viewState.preview.dropped;
  const savedDraft = viewState.savedDraft;

  return (
    <AdminShell active="test-bank">
      <div className="space-y-6">
        <header>
          <p className="text-xs font-semibold tracking-[0.2em] text-teal-300 uppercase">
            Admin test bank · FR08
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">
            Administrator workspace
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
            Generate Aptis questions with AI, edit every field in the preview, and save the reviewed
            batch as an unpublished draft test.
          </p>
        </header>

        {savedDraft ? (
          <section
            role="status"
            aria-labelledby="admin-saved-draft-heading"
            className="rounded-2xl border border-emerald-400/30 bg-emerald-400/10 p-5"
          >
            <p className="text-xs font-semibold tracking-[0.18em] text-emerald-300 uppercase">
              Saved draft
            </p>
            <h2 id="admin-saved-draft-heading" className="mt-1 text-lg font-semibold text-white">
              Draft saved (unpublished)
            </h2>
            <p className="mt-2 text-sm font-semibold text-emerald-50">{savedDraft.title}</p>
            <p className="mt-1 text-xs text-emerald-100/80">
              Test ID: <span className="font-mono">{savedDraft.id}</span>
            </p>
            <p className="mt-1 text-sm text-emerald-100">
              {savedDraft.questionCount} {savedDraft.questionCount === 1 ? 'question' : 'questions'}
            </p>
            <p className="mt-2 text-sm text-emerald-100">
              Unpublished until you publish it from test authoring.
            </p>
          </section>
        ) : null}

        <section
          aria-labelledby="admin-generator-heading"
          className="rounded-[2rem] border border-white/10 bg-slate-900/80 p-5 shadow-2xl shadow-black/30"
        >
          <h2 id="admin-generator-heading" className="text-lg font-semibold text-white">
            Generate questions with AI
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-400">
            Choose the Aptis slot, target CEFR, topic, and count. The generator returns validated
            questions and drops invalid candidates with one replacement retry.
          </p>

          <form
            onSubmit={handleGenerate}
            noValidate
            aria-label="Generate questions"
            className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div>
              <label htmlFor="generator-skill" className={LABEL_CLASS}>
                Skill
              </label>
              <select
                id="generator-skill"
                value={viewState.generator.skill}
                onChange={(event) =>
                  setViewState((current) =>
                    withGeneratorField(current, 'skill', event.target.value)
                  )
                }
                className={INPUT_CLASS}
              >
                {GENERATOR_SKILLS.map((skill) => (
                  <option key={skill} value={skill}>
                    {skill}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="generator-part" className={LABEL_CLASS}>
                Part
              </label>
              <select
                id="generator-part"
                value={String(viewState.generator.part)}
                onChange={(event) =>
                  setViewState((current) =>
                    withGeneratorField(current, 'part', Number(event.target.value))
                  )
                }
                className={INPUT_CLASS}
              >
                {GENERATOR_PARTS.map((part) => (
                  <option key={part} value={String(part)}>
                    Part {part}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="generator-question-type" className={LABEL_CLASS}>
                Question type
              </label>
              <select
                id="generator-question-type"
                value={viewState.generator.questionType}
                onChange={(event) =>
                  setViewState((current) =>
                    withGeneratorField(current, 'questionType', event.target.value)
                  )
                }
                className={INPUT_CLASS}
              >
                {GENERATOR_QUESTION_TYPES.map((questionType) => (
                  <option key={questionType} value={questionType}>
                    {QUESTION_TYPE_LABELS[questionType]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="generator-cefr" className={LABEL_CLASS}>
                Target CEFR
              </label>
              <select
                id="generator-cefr"
                value={viewState.generator.cefr}
                onChange={(event) =>
                  setViewState((current) => withGeneratorField(current, 'cefr', event.target.value))
                }
                className={INPUT_CLASS}
              >
                {GENERATOR_CEFR_LEVELS.map((cefr) => (
                  <option key={cefr} value={cefr}>
                    {cefr}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="generator-topic" className={LABEL_CLASS}>
                Topic
              </label>
              <input
                id="generator-topic"
                type="text"
                value={viewState.generator.topic}
                placeholder="e.g. second conditional"
                onChange={(event) =>
                  setViewState((current) =>
                    withGeneratorField(current, 'topic', event.target.value)
                  )
                }
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label htmlFor="generator-count" className={LABEL_CLASS}>
                Count
              </label>
              <input
                id="generator-count"
                type="number"
                min={1}
                max={10}
                value={viewState.generator.count}
                onChange={(event) =>
                  setViewState((current) =>
                    withGeneratorField(
                      current,
                      'count',
                      event.target.value === '' ? '' : Number(event.target.value)
                    )
                  )
                }
                className={INPUT_CLASS}
              />
            </div>

            {generatorErrors.length > 0 ? (
              <div className="sm:col-span-2 lg:col-span-3">
                <AuthAlert title="Check the generator form." details={generatorErrors} />
              </div>
            ) : null}

            {viewState.generationError ? (
              <div className="sm:col-span-2 lg:col-span-3">
                <AuthAlert
                  title={viewState.generationError.message}
                  details={viewState.generationError.details}
                />
              </div>
            ) : null}

            <div className="sm:col-span-2 lg:col-span-3">
              <button
                type="submit"
                disabled={isGenerationSubmitDisabled(viewState)}
                className={PRIMARY_BUTTON}
              >
                {viewState.generationStatus === 'generating' ? 'Generating…' : 'Generate questions'}
              </button>
            </div>
          </form>
        </section>

        <form
          onSubmit={handleSaveDraft}
          noValidate
          aria-label="Draft test details"
          className="space-y-6"
        >
          <section
            aria-labelledby="admin-draft-heading"
            className="rounded-[2rem] border border-white/10 bg-slate-900/80 p-5 shadow-2xl shadow-black/30"
          >
            <h2 id="admin-draft-heading" className="text-lg font-semibold text-white">
              Draft test details
            </h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-400">
              Saving uses the admin create endpoint with <code>isPublished: false</code> so the
              draft stays hidden from students until you publish it.
            </p>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="draft-title" className={LABEL_CLASS}>
                  Draft title
                </label>
                <input
                  id="draft-title"
                  type="text"
                  value={viewState.draft.title}
                  onChange={(event) =>
                    setViewState((current) => withDraftField(current, 'title', event.target.value))
                  }
                  className={INPUT_CLASS}
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="draft-description" className={LABEL_CLASS}>
                  Description
                </label>
                <textarea
                  id="draft-description"
                  rows={2}
                  value={viewState.draft.description}
                  onChange={(event) =>
                    setViewState((current) =>
                      withDraftField(current, 'description', event.target.value)
                    )
                  }
                  className={INPUT_CLASS}
                />
              </div>

              <div>
                <label htmlFor="draft-type" className={LABEL_CLASS}>
                  Test type
                </label>
                <select
                  id="draft-type"
                  value={viewState.draft.type}
                  onChange={(event) =>
                    setViewState((current) => withDraftField(current, 'type', event.target.value))
                  }
                  className={INPUT_CLASS}
                >
                  {TEST_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="draft-target-cefr" className={LABEL_CLASS}>
                  Test target CEFR
                </label>
                <select
                  id="draft-target-cefr"
                  value={viewState.draft.targetCefr}
                  onChange={(event) =>
                    setViewState((current) =>
                      withDraftField(current, 'targetCefr', event.target.value)
                    )
                  }
                  className={INPUT_CLASS}
                >
                  {TEST_TARGET_CEFRS.map((cefr) => (
                    <option key={cefr} value={cefr}>
                      {cefr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="draft-duration" className={LABEL_CLASS}>
                  Duration (minutes)
                </label>
                <input
                  id="draft-duration"
                  type="number"
                  min={1}
                  value={viewState.draft.durationMinutes}
                  onChange={(event) =>
                    setViewState((current) =>
                      withDraftField(
                        current,
                        'durationMinutes',
                        event.target.value === '' ? '' : Number(event.target.value)
                      )
                    )
                  }
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          </section>

          {viewState.validationErrors.length > 0 ? (
            <AuthAlert title="Fix the draft before saving" details={viewState.validationErrors} />
          ) : null}

          {viewState.saveError ? (
            <AuthAlert title={viewState.saveError.message} details={viewState.saveError.details} />
          ) : null}

          <section
            aria-labelledby="admin-preview-heading"
            className="rounded-[2rem] border border-white/10 bg-slate-900/80 p-5 shadow-2xl shadow-black/30"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 id="admin-preview-heading" className="text-lg font-semibold text-white">
                  Editable preview
                </h2>
                <p className="mt-1 text-sm text-slate-400">
                  Review and edit generated questions before saving the draft.
                </p>
              </div>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.12em] text-slate-300 uppercase">
                {viewState.preview.questions.length} ready
              </span>
            </div>

            {dropped > 0 ? (
              <p
                role="status"
                className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-100"
              >
                {dropped} generated {dropped === 1 ? 'item was' : 'items were'} dropped and retried
                once.
              </p>
            ) : null}

            {viewState.preview.questions.length === 0 ? (
              <p className="mt-4 rounded-2xl border border-dashed border-white/15 bg-slate-950/30 p-6 text-sm text-slate-400">
                Generate questions to see an editable preview here.
              </p>
            ) : (
              <div className="mt-4 space-y-4">
                {viewState.preview.questions.map((question, index) => (
                  <QuestionEditor
                    key={index}
                    question={question}
                    index={index}
                    setViewState={setViewState}
                  />
                ))}
              </div>
            )}
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Saving always creates an unpublished draft in the test bank.
            </p>
            <button
              type="submit"
              disabled={isDraftSaveDisabled(viewState)}
              className={PRIMARY_BUTTON}
            >
              {viewState.saveStatus === 'saving'
                ? 'Saving draft…'
                : savedDraft
                  ? 'Draft saved'
                  : 'Save as draft'}
            </button>
          </div>
        </form>
      </div>
    </AdminShell>
  );
}
