import { showBackButton } from '../lib/back-button';
import { usePrefs } from '../lib/prefs';
import { freshen, keepRequest, kept, type Phase } from '../picker/kept';
import {
  PICKER_AUDIENCES,
  PICKER_BUDGETS,
  PICKER_INTENSITIES,
  PICKER_SEASONS,
  PICKER_TASTES,
  PICKER_TEXT_MAX,
  type PickerAnswers,
  type PickerResultDto,
} from '@lummi/contracts';
import { fill } from '@lummi/i18n';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useState, type ReactNode } from 'react';
import { goBackOrCatalog, useOpenFragrance } from '../lib/navigation';
import { CHOICE_ICONS } from '../picker/choiceIcons';
import { PickerResultSkeleton } from '../picker/Skeleton';
import {
  usePickerRequests,
  usePickerText,
  useMyPicker,
  type PickerOutcome,
} from '../picker/queries';
import { Result } from '../picker/Result';
import { Button } from '../ui/Button';
import { TextArea } from '../ui/Field';
import { AlertIcon, ArrowLeftIcon, Spinner } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { ScreenHeader } from '../ui/ScreenHeader';
import { EmptyState } from '../ui/States';

const STEPS = ['audience', 'season', 'tastes', 'intensity', 'budget'] as const;
type StepKey = (typeof STEPS)[number];
const TASTES_MAX = 3;

/** One big button of a question: 56 px tall at least, the chosen one in the primary fill. */
function Choice({
  label,
  icon: Picture,
  hint,
  selected,
  disabled,
  multi = false,
  onClick,
  testId,
}: {
  label: string;
  icon: (p: { size?: number }) => ReactNode;
  hint?: string;
  selected: boolean;
  disabled?: boolean;
  /** Several may be chosen (a checkbox); else one (a radio). */
  multi?: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      role={multi ? 'checkbox' : 'radio'}
      aria-checked={selected}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-card px-4 py-2.5 text-left transition-[scale,background-color,color,opacity] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] enabled:active:scale-[0.98] disabled:opacity-45 ${
        selected ? 'bg-btn text-btn-ink' : 'bg-card text-ink'
      }`}
    >
      <span className="flex min-w-0 flex-col">
        <span className="type-row font-semibold">{label}</span>
        {hint ? (
          <span className={`type-small ${selected ? 'text-btn-ink/80' : 'text-muted'}`}>
            {hint}
          </span>
        ) : null}
      </span>
      <span className={`shrink-0 ${selected ? 'text-btn-ink' : 'text-sage-ink'}`}>
        <Picture size={24} />
      </span>
    </button>
  );
}

/** Five segments: the done ones Graphite, the rest a hairline. */
function Progress({ step }: { step: number }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={1}
      aria-valuemax={STEPS.length}
      aria-valuenow={step + 1}
      className="flex gap-1.5"
      data-testid="picker-progress"
    >
      {STEPS.map((k, i) => (
        <span
          key={k}
          className={`h-1 flex-1 rounded-pill transition-colors duration-200 ${
            i <= step ? 'bg-ink' : 'bg-line-strong'
          }`}
        />
      ))}
    </div>
  );
}

function BackButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="picker-back"
      className="-ml-2 inline-flex h-11 items-center gap-1 self-start rounded-btn px-2 text-[14px] font-medium text-ink active:opacity-70"
    >
      <ArrowLeftIcon size={18} />
      {label}
    </button>
  );
}

export function Picker() {
  const router = useRouter();
  const open = useOpenFragrance();
  const p = usePickerText();
  const mine = useMyPicker();
  const { language } = usePrefs();
  const { start } = usePickerRequests();
  // «loading» comes back only while its request is still on the way
  const [phase, setPhase] = useState<Phase>(() =>
    kept.phase.kind === 'loading' && !kept.pending ? { kind: 'question' } : kept.phase,
  );
  const [answers, setAnswers] = useState<Partial<PickerAnswers>>(kept.answers);
  const [question, setQuestion] = useState(kept.question);
  const [result, setResult] = useState<PickerResultDto | null>(() =>
    // the AI's texts are in one language: after a switch they are dropped, as the server does
    kept.result && kept.language !== language
      ? { ...kept.result, picks: kept.result.picks.map((x) => ({ ...x, why: null })) }
      : kept.result,
  );
  useEffect(() => {
    // a result already stripped keeps no text, so the new language is safe to record
    // an error is not kept: a limit or a switched-off picker may be over by the next visit
    Object.assign(kept, {
      phase: phase.kind === 'error' ? { kind: 'question' } : phase,
      answers,
      question,
      result,
      language,
    });
  }, [phase, answers, question, result, language]);

  // a new pick starts from the saved aroma profile: its answers are already chosen (TZ Etap 2 §2.1)
  const saved = mine.data?.profile?.answers;
  useEffect(() => {
    if (!saved || phase.kind !== 'survey' || phase.step !== 0) return;
    setAnswers((prev) => (Object.keys(prev).length > 0 ? prev : saved));
  }, [saved]);

  // Telegram's and Android's back go one question back, not out of the survey
  const previous: Phase | null =
    phase.kind === 'question'
      ? { kind: 'survey', step: STEPS.length - 1 }
      : phase.kind === 'survey' && phase.step > 0
        ? { kind: 'survey', step: phase.step - 1 }
        : null;
  const previousStep = previous?.kind === 'survey' ? previous.step : null;
  useEffect(() => {
    if (previousStep === null) return;
    return showBackButton(true, () => setPhase({ kind: 'survey', step: previousStep }));
  }, [previousStep]);

  /** Shows what a request came to, if this screen is still the one waiting for it. */
  const follow = (request: Promise<PickerOutcome>) => {
    void request.then((out) => {
      if (out.ok) {
        setResult(out.result);
        setPhase({ kind: 'result' });
      } else setPhase({ kind: 'error', failure: out.failure });
    });
  };
  // left during the wait and came back: the same request is awaited, not sent again
  useEffect(() => {
    if (kept.pending) follow(kept.pending);
  }, []);

  const run = (a: PickerAnswers, q: string) => {
    if (kept.pending) return;
    setPhase({ kind: 'loading' });
    const text = q.trim();
    const request = start.mutateAsync({ answers: a, ...(text ? { question: text } : {}) });
    keepRequest(request);
    follow(request);
  };

  const complete = (): PickerAnswers | null => {
    const { audience, season, tastes, intensity, budget } = answers;
    return audience && season && tastes && tastes.length > 0 && intensity && budget
      ? { audience, season, tastes, intensity, budget }
      : null;
  };

  const restart = () => {
    setAnswers((prev) => (Object.keys(prev).length > 0 ? prev : (saved ?? {})));
    setQuestion('');
    setResult(null);
    setPhase({ kind: 'survey', step: 0 });
  };

  // the survey is closed (or the API said so before the first answer)
  const off = mine.data?.enabled === false;
  if (off || (phase.kind === 'error' && phase.failure === 'disabled')) {
    return (
      <Screen tabBar={false}>
        <ScreenHeader title={p.title} />
        <EmptyState
          fill
          icon={<AlertIcon size={28} />}
          title={p.errors.disabledTitle}
          text={p.errors.disabledText}
          action={
            <Button block onClick={() => void router.navigate({ to: '/catalog', replace: true })}>
              {p.errors.toCatalog}
            </Button>
          }
        />
      </Screen>
    );
  }

  if (phase.kind === 'error') {
    const f = phase.failure;
    const daily = f === 'daily_limit';
    const a = complete();
    return (
      <Screen tabBar={false}>
        <ScreenHeader title={p.title} />
        <EmptyState
          fill
          icon={<AlertIcon size={28} />}
          title={daily ? p.errors.dailyTitle : p.errors.networkTitle}
          text={
            daily ? p.errors.dailyText : f === 'network' ? p.errors.networkText : p.errors.invalid
          }
          action={
            daily ? (
              <Button block onClick={() => void router.navigate({ to: '/profile' })}>
                {p.errors.toProfile}
              </Button>
            ) : (
              <>
                <Button block onClick={() => (a ? run(a, question) : restart())}>
                  {p.errors.retry}
                </Button>
                <Button block variant="secondary" onClick={restart}>
                  {p.result.restart}
                </Button>
              </>
            )
          }
        />
      </Screen>
    );
  }

  if (phase.kind === 'loading') {
    return (
      <Screen tabBar={false}>
        <ScreenHeader title={p.title} />
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center px-6 pt-6 text-center"
          data-testid="picker-loading"
        >
          <span className="text-ink">
            <Spinner size={28} />
          </span>
          <h2 className="type-heading mt-4 text-ink">{p.loading.title}</h2>
          <p className="type-body mt-2 text-muted">{p.loading.text}</p>
        </div>
        <div className="mt-8">
          <PickerResultSkeleton />
        </div>
      </Screen>
    );
  }

  if (phase.kind === 'result' && result) {
    return (
      <Screen tabBar={false}>
        <ScreenHeader title={p.title} />
        <Result
          result={freshen(result, mine.data?.profile, mine.isFetching)}
          onChange={setResult}
          onRestart={restart}
          onOpen={open}
        />
      </Screen>
    );
  }

  if (phase.kind === 'question') {
    const a = complete();
    return (
      <Screen tabBar={false}>
        <ScreenHeader title={p.title} />
        <div className="flex flex-col gap-4">
          <BackButton
            label={p.back}
            onClick={() => setPhase({ kind: 'survey', step: STEPS.length - 1 })}
          />
          <h2 className="type-heading text-ink text-balance">{p.question.title}</h2>
          <TextArea
            label={p.question.label}
            aside={fill(p.question.count, {
              n: String(question.length),
              max: String(PICKER_TEXT_MAX),
            })}
            hint={p.question.hint}
            placeholder={p.question.placeholder}
            maxLength={PICKER_TEXT_MAX}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            data-testid="picker-question"
          />
          <div className="flex flex-col gap-2">
            <Button
              block
              disabled={!a}
              onClick={() => a && run(a, question)}
              data-testid="picker-submit"
            >
              {p.question.submit}
            </Button>
            <Button
              block
              variant="secondary"
              disabled={!a}
              onClick={() => a && run(a, '')}
              data-testid="picker-skip"
            >
              {p.question.skip}
            </Button>
          </div>
        </div>
      </Screen>
    );
  }

  const step = phase.kind === 'survey' ? phase.step : 0;
  const key: StepKey = STEPS[step]!;
  const goTo = (next: number) =>
    setPhase(next >= STEPS.length ? { kind: 'question' } : { kind: 'survey', step: next });
  const pick = <K extends 'audience' | 'season' | 'intensity' | 'budget'>(
    k: K,
    v: PickerAnswers[K],
  ) => {
    setAnswers((prev) => ({ ...prev, [k]: v }));
    goTo(step + 1);
  };
  const tastes = answers.tastes ?? [];
  const toggleTaste = (v: (typeof PICKER_TASTES)[number]) =>
    setAnswers((prev) => {
      const cur = prev.tastes ?? [];
      return {
        ...prev,
        tastes: cur.includes(v)
          ? cur.filter((x) => x !== v)
          : cur.length < TASTES_MAX
            ? [...cur, v]
            : cur,
      };
    });

  return (
    <Screen tabBar={false}>
      <ScreenHeader title={p.title} />
      <div className="flex flex-col gap-4" data-testid={`picker-step-${key}`}>
        <BackButton
          label={p.back}
          onClick={() => (step === 0 ? goBackOrCatalog(router) : goTo(step - 1))}
        />
        <Progress step={step} />
        <p className="type-small text-muted" data-testid="picker-step-label">
          {fill(p.step, { n: String(step + 1), total: String(STEPS.length) })}
        </p>
        <h2 id="picker-q" className="type-heading text-ink text-balance">
          {p[key].title}
        </h2>

        {key === 'audience' ? (
          <div role="radiogroup" aria-labelledby="picker-q" className="flex flex-col gap-2.5">
            {PICKER_AUDIENCES.map((v) => (
              <Choice
                key={v}
                testId={`choice-${v}`}
                label={p.audience[v]}
                icon={CHOICE_ICONS.audience[v]}
                selected={answers.audience === v}
                onClick={() => pick('audience', v)}
              />
            ))}
          </div>
        ) : null}

        {key === 'season' ? (
          <div role="radiogroup" aria-labelledby="picker-q" className="flex flex-col gap-2.5">
            {PICKER_SEASONS.map((v) => (
              <Choice
                key={v}
                testId={`choice-${v}`}
                label={p.season[v]}
                icon={CHOICE_ICONS.season[v]}
                hint={p.season[`${v}Hint` as 'warmHint' | 'coldHint' | 'anyHint']}
                selected={answers.season === v}
                onClick={() => pick('season', v)}
              />
            ))}
          </div>
        ) : null}

        {key === 'tastes' ? (
          <>
            <p className="type-small -mt-2 text-muted">{p.tastes.hint}</p>
            <div className="grid grid-cols-2 gap-2.5">
              {PICKER_TASTES.map((v) => (
                <Choice
                  key={v}
                  testId={`choice-${v}`}
                  label={p.tastes[v]}
                  icon={CHOICE_ICONS.tastes[v]}
                  multi
                  selected={tastes.includes(v)}
                  disabled={!tastes.includes(v) && tastes.length >= TASTES_MAX}
                  onClick={() => toggleTaste(v)}
                />
              ))}
            </div>
            <p className="type-small text-muted" aria-live="polite" data-testid="tastes-count">
              {fill(p.tastes.chosen, { n: String(tastes.length), max: String(TASTES_MAX) })}
            </p>
            <Button
              block
              disabled={tastes.length === 0}
              onClick={() => goTo(step + 1)}
              data-testid="picker-next"
            >
              {p.next}
            </Button>
          </>
        ) : null}

        {key === 'intensity' ? (
          <div role="radiogroup" aria-labelledby="picker-q" className="flex flex-col gap-2.5">
            {PICKER_INTENSITIES.map((v) => (
              <Choice
                key={v}
                testId={`choice-${v}`}
                label={p.intensity[v]}
                icon={CHOICE_ICONS.intensity[v]}
                hint={p.intensity[`${v}Hint` as 'lightHint' | 'mediumHint' | 'strongHint']}
                selected={answers.intensity === v}
                onClick={() => pick('intensity', v)}
              />
            ))}
          </div>
        ) : null}

        {key === 'budget' ? (
          <div role="radiogroup" aria-labelledby="picker-q" className="grid grid-cols-2 gap-2.5">
            {PICKER_BUDGETS.map((v) => (
              <Choice
                key={v}
                testId={`choice-${v}`}
                label={p.budget[v]}
                icon={CHOICE_ICONS.budget[v]}
                selected={answers.budget === v}
                onClick={() => pick('budget', v)}
              />
            ))}
          </div>
        ) : null}

        {key !== 'tastes' && answers[key] ? (
          // a kept answer needs no second tap on it to move on
          <Button block onClick={() => goTo(step + 1)} data-testid="picker-next">
            {p.next}
          </Button>
        ) : null}
      </div>
    </Screen>
  );
}
