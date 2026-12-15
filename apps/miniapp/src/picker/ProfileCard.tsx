import { useRouter } from '@tanstack/react-router';
import { useOpenFragrance } from '../lib/navigation';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { NameLockup } from '../ui/NameLockup';
import { Thumb } from '../ui/Thumb';
import { forgetPicker } from './kept';
import { answerLabels } from './labels';
import { useMyPicker, usePickerText } from './queries';

/**
 * Profile «Ароматический профиль»: the last pick's answers as chips and the fragrances of it that
 * are still in stock, with «Подобрать заново». Nothing while the picker is off.
 */
export function PickerProfileCard() {
  const p = usePickerText();
  const router = useRouter();
  const open = useOpenFragrance();
  const { data } = useMyPicker();
  // nothing while it loads: the card would otherwise appear and vanish for a shop that has it off
  if (!data || !data.enabled) return null;
  const profile = data.profile;
  // «Подобрать заново» is a new survey, not the kept result
  const go = () => {
    forgetPicker();
    void router.navigate({ to: '/picker' });
  };
  return (
    <section
      className="mt-3 flex flex-col gap-2"
      aria-label={p.profile.title}
      data-testid="picker-profile"
    >
      <h2 className="type-label px-1 text-muted">{p.profile.title}</h2>
      <Card className="flex flex-col gap-3 px-4 py-3.5">
        {profile ? (
          <>
            <ul className="flex flex-wrap gap-1.5" data-testid="profile-chips">
              {answerLabels(p, profile.answers).map((label, i) => (
                <li
                  key={`${label}-${i}`}
                  className="rounded-pill bg-field px-3 py-1.5 text-[13px] leading-none font-medium text-ink"
                >
                  {label}
                </li>
              ))}
            </ul>
            {profile.picks.length > 0 ? (
              <div>
                <p className="type-small mb-1 text-muted">{p.profile.picks}</p>
                <ul className="divide-y divide-line">
                  {profile.picks.map((x) => (
                    <li key={x.fragrance.slug}>
                      <button
                        type="button"
                        onClick={() => open(x.fragrance.slug)}
                        data-testid="profile-pick"
                        className="flex min-h-14 w-full items-center gap-3 py-2 text-left active:opacity-70"
                      >
                        <Thumb photo={x.fragrance.photo} className="w-10" />
                        <span className="min-w-0 flex-1">
                          <NameLockup brand={x.fragrance.brand} name={x.fragrance.name} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="type-small text-pretty text-muted" data-testid="profile-gone">
                {p.profile.goneText}
              </p>
            )}
            <Button block variant="secondary" onClick={go} data-testid="profile-again">
              {p.profile.again}
            </Button>
          </>
        ) : (
          <>
            <p className="type-small text-pretty text-muted">{p.profile.emptyText}</p>
            <Button block onClick={go} data-testid="profile-start">
              {p.profile.start}
            </Button>
          </>
        )}
      </Card>
    </section>
  );
}
