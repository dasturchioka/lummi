'use client';

import {
  DISCLAIMER_MAX,
  disclaimerInputSchema,
  SLOGAN_MAX,
  sloganInputSchema,
  type Slogan,
} from '@lummi/contracts';
import { fill } from '@lummi/i18n';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Notice } from '@/components/ui/notice';
import { browserApi } from '@/lib/api';
import type { AdminMessages } from '@/lib/i18n';

const KINDS = {
  slogan: { max: SLOGAN_MAX, schema: sloganInputSchema },
  disclaimer: { max: { ru: DISCLAIMER_MAX, uz: DISCLAIMER_MAX }, schema: disclaimerInputSchema },
} as const;

/** One RU/UZ line the owner edits: the Home slogan, or the line under every product card. */
export function SloganEditor({
  slogan,
  t,
  kind = 'slogan',
}: {
  slogan: Slogan;
  t: AdminMessages;
  kind?: keyof typeof KINDS;
}) {
  const c = t.content;
  const words = c[kind];
  const { max, schema } = KINDS[kind];
  const [ru, setRu] = useState(slogan.ru);
  const [uz, setUz] = useState(slogan.uz);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'invalid'>('idle');
  const save = async () => {
    const parsed = schema.safeParse({ ru, uz });
    if (!parsed.success) return setState('invalid');
    setState('saving');
    const res = await browserApi.content[kind].set({ body: parsed.data });
    if (res.status === 200) {
      setRu(res.body.ru);
      setUz(res.body.uz);
      setState('saved');
    } else setState(res.status === 422 ? 'invalid' : 'failed');
  };
  return (
    <Card className="grid gap-5 p-4 sm:p-6" data-section={kind}>
      <div>
        <h2 className="text-base font-semibold">{words.section}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{words.hint}</p>
      </div>
      <form
        className="grid gap-4 sm:grid-cols-2"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field
          id={`${kind}-ru`}
          label={words.ru}
          // what fits one line on a 360 px phone, counted as the owner types
          hint={fill(words.count, { n: String(ru.length), max: String(max.ru) })}
          error={state === 'invalid' && !ru.trim() ? c.required : undefined}
        >
          <Input value={ru} maxLength={max.ru} lang="ru" onChange={(e) => setRu(e.target.value)} />
        </Field>
        <Field
          id={`${kind}-uz`}
          label={words.uz}
          // what fits one line on a 360 px phone, counted as the owner types
          hint={fill(words.count, { n: String(uz.length), max: String(max.uz) })}
          error={state === 'invalid' && !uz.trim() ? c.required : undefined}
        >
          <Input value={uz} maxLength={max.uz} lang="uz" onChange={(e) => setUz(e.target.value)} />
        </Field>
        {state === 'failed' && <Notice className="sm:col-span-2" title={c.failed} />}
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" loading={state === 'saving'}>
            {state === 'saving' ? c.saving : c.save}
          </Button>
          {state === 'saved' && (
            <p role="status" className="flex items-center gap-1.5 text-sm font-medium">
              <Check className="size-4 text-sage-ink" strokeWidth={1.5} aria-hidden />
              {c.saved}
            </p>
          )}
        </div>
      </form>
    </Card>
  );
}
