import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { describeInput, fromDraft, toDraft } from './setting-input';
import { settingDefinitions, settingKeys, toSettingIssues } from '@lummi/contracts';

describe('describeInput', () => {
  it('describes numbers with bounds, nullable ids, lists and groups', () => {
    expect(describeInput(z.number().int().min(1).max(9))).toEqual({
      kind: 'integer',
      min: 1,
      max: 9,
    });
    expect(describeInput(z.number().int().nullable())).toEqual({
      kind: 'nullable',
      inner: { kind: 'integer' },
    });
    expect(describeInput(z.array(z.number().int()).min(1))).toMatchObject({
      kind: 'list',
      minItems: 1,
    });
    expect(describeInput(z.object({ a: z.boolean() }))).toEqual({
      kind: 'group',
      fields: [{ name: 'a', spec: { kind: 'boolean' } }],
    });
    // a list of objects is a list of groups; a list of lists still falls back to JSON
    expect(describeInput(z.array(z.object({ a: z.number().int() })))).toEqual({
      kind: 'rows',
      item: { kind: 'group', fields: [{ name: 'a', spec: { kind: 'integer' } }] },
    });
    expect(describeInput(z.array(z.array(z.number())))).toEqual({ kind: 'json' });
    // a refinement is the server's rule; the shape under it is what is edited
    expect(
      describeInput(
        z
          .number()
          .int()
          .refine((n) => n > 0),
      ),
    ).toEqual({ kind: 'integer' });
  });

  it('gives every registered setting a draft that round-trips to its stored value', () => {
    for (const key of settingKeys) {
      const def = settingDefinitions[key];
      const spec = describeInput(def.schema);
      expect(spec.kind, key).not.toBe('json');
      const back = fromDraft(spec, toDraft(spec, def.default));
      expect(def.schema.parse(back), key).toEqual(def.default);
    }
  });
});

describe('drafts and issues', () => {
  it('maps what the owner typed to refusals the form can word', () => {
    const schema = z.number().int().min(10).max(20);
    const spec = describeInput(schema);
    const issues = (raw: string) => {
      const r = schema.safeParse(fromDraft(spec, raw));
      return r.success ? [] : toSettingIssues(r.error);
    };
    expect(issues('')).toEqual([{ path: [], code: 'required' }]);
    expect(issues('5')).toEqual([{ path: [], code: 'too_small', min: 10, exclusive: false }]);
    expect(issues('25')).toEqual([{ path: [], code: 'too_big', max: 20, exclusive: false }]);
    expect(issues('12.5')).toEqual([{ path: [], code: 'not_integer' }]);
    expect(issues('15')).toEqual([]);
  });

  it('parses a comma list and refuses an empty one', () => {
    const schema = z.array(z.number().int().gt(10)).min(1);
    const spec = describeInput(schema);
    expect(fromDraft(spec, '30, 50')).toEqual([30, 50]);
    const r = schema.safeParse(fromDraft(spec, ''));
    expect(!r.success && toSettingIssues(r.error)[0]).toMatchObject({
      code: 'too_few_items',
      min: 1,
    });
  });
});

describe('a field with a default', () => {
  it('is edited as what is under the default, not as raw JSON', () => {
    expect(describeInput(z.enum(['before', 'after']).default('before'))).toEqual({
      kind: 'enum',
      options: ['before', 'after'],
    });
    expect(describeInput(z.boolean().default(false))).toEqual({ kind: 'boolean' });
  });
});

describe('rows (the Club tiers)', () => {
  const schema = z.array(z.object({ name: z.string(), min: z.number().int() })).length(2);
  const spec = describeInput(schema);

  it('round-trips through the form, row by row', () => {
    const value = [
      { name: 'Клуб', min: 0 },
      { name: 'Золото', min: 500_000 },
    ];
    const draft = toDraft(spec, value);
    expect(draft).toEqual([
      { name: 'Клуб', min: '0' },
      { name: 'Золото', min: '500000' },
    ]);
    expect(schema.parse(fromDraft(spec, draft))).toEqual(value);
  });

  it('keeps an unparseable cell invalid so the schema names it', () => {
    const r = schema.safeParse(
      fromDraft(spec, [
        { name: 'a', min: 'x' },
        { name: 'b', min: '1' },
      ]),
    );
    expect(r.success).toBe(false);
  });
});
