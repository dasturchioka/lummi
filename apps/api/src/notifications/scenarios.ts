import { formatMoney, fill } from '@lummi/i18n';
import { dictionaries } from '@lummi/i18n/all';
import { sql, type DbOrTx, type MarketingButton } from '@lummi/db';
import { readSettings } from '../settings/settings.service';
import { planMarketing, twoLanguages, type PlannedMarketing } from './marketing';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** The most customers one scenario plans per tick; the next minute takes the rest. */
const BATCH = 500;

type Lang = 'ru' | 'uz';
type Rows<T> = { rows: T[] };

/** One cart line as the abandoned-cart query reads it: a bottle (name, ml) or a set (its kind). */
interface CartItem {
  name: string | null;
  ml: number | null;
  kind: string;
}
const ML: Record<Lang, string> = { ru: 'мл', uz: 'ml' };
const SET_NAME: Record<Lang, string> = { ru: 'Набор', uz: 'Toʻplam' };
export function cartItemLabel(i: CartItem, l: Lang): string {
  if (i.kind === 'volume') return `${i.name} ${i.ml} ${ML[l]}`;
  return i.kind === 'discovery_set' ? 'Discovery set' : SET_NAME[l];
}

/** The owner's own wording per scenario, when set; the i18n default otherwise. */
export type Texts = Map<string, { ru: string; uz: string }>;

/**
 * The moment a scenario's switch was last turned on: only events after it are considered, so the
 * old base never gets everything at once (like the Club's launch moment). Null while off.
 */
async function enabledSince(tx: DbOrTx, key: string): Promise<Date | null> {
  const r = (await tx.execute(
    sql`select updated_at from settings where key = ${key} and value = 'true'::jsonb`,
  )) as unknown as Rows<{ updated_at: Date }>;
  return r.rows[0] ? new Date(r.rows[0].updated_at) : null;
}

const link = (base: string, param: string): MarketingButton => ({
  text: '',
  url: `${base}?startapp=${param}`,
});
const button = (text: string, base: string, param: string): MarketingButton => ({
  ...link(base, param),
  text,
});

/**
 * Plans the due messages of every enabled scenario (ADR 0054). Reads only what the marker-free
 * queries below find; planning is idempotent through `(customer, scenario, dedupe_key)`.
 */
export async function planScenarios(
  tx: DbOrTx,
  now: Date,
  botLink: string,
  texts: Texts,
): Promise<number> {
  const base = botLink.replace(/\/$/, '');
  const s = await readSettings(tx, [
    'notifications.firstOrder.enabled',
    'notifications.firstOrder.delayHours',
    'notifications.cart.enabled',
    'notifications.cart.firstDelayHours',
    'notifications.cart.repeatDelayHours',
    'notifications.setToBottle.enabled',
    'notifications.setToBottle.delayDays',
    'notifications.repeat.enabled',
    'notifications.repeat.days10',
    'notifications.repeat.days30',
    'club.enabled',
    'club.welcome.points',
  ]);
  const planned: PlannedMarketing[] = [];
  const custom = (scenario: string, language: Lang, fallback: string) =>
    texts.get(scenario)?.[language] ?? fallback;
  const reachable = sql`not c.bot_blocked and c.write_access is distinct from 'refused' and c.marketing_opt_out_at is null`;

  // ---- first order: registered N hours ago, no order yet
  const firstSince = s['notifications.firstOrder.enabled']
    ? await enabledSince(tx, 'notifications.firstOrder.enabled')
    : null;
  if (firstSince && s['club.enabled'] && s['club.welcome.points'] > 0) {
    const delay = s['notifications.firstOrder.delayHours'] * HOUR_MS;
    const due = new Date(now.getTime() - delay);
    const r = (await tx.execute(sql`
      select c.id from customers c
      where ${reachable} and c.created_at >= ${firstSince} and c.created_at <= ${due}
        and not exists (select 1 from orders o where o.customer_id = c.id)
        and not exists (select 1 from marketing_messages m where m.customer_id = c.id and m.scenario = 'first_order')
      limit ${BATCH}`)) as unknown as Rows<{ id: number }>;
    for (const row of r.rows)
      planned.push({
        customerId: row.id,
        scenario: 'first_order',
        dedupeKey: 'once',
        plannedAt: now,
        ...twoLanguages((l) => {
          const t = dictionaries[l].marketing.firstOrder;
          return {
            text: fill(custom('first_order', l, t.text), {
              amount: formatMoney(s['club.welcome.points'], l),
            }),
            buttons: [button(t.pick, base, 'catalog'), button(t.set5, base, 'set_discovery')],
          };
        }),
      });
  }

  // ---- abandoned cart: first after N hours, again after M, while nothing was ordered since
  const cartSince = s['notifications.cart.enabled']
    ? await enabledSince(tx, 'notifications.cart.enabled')
    : null;
  if (cartSince) {
    for (const stage of [1, 2] as const) {
      const hours =
        stage === 1
          ? s['notifications.cart.firstDelayHours']
          : s['notifications.cart.repeatDelayHours'];
      const due = new Date(now.getTime() - hours * HOUR_MS);
      const r = (await tx.execute(sql`
        select c.id, k.updated_at,
          (select coalesce(json_agg(json_build_object('name', x.name, 'ml', x.ml, 'kind', x.kind) order by x.pos), '[]'::json) from (
            select f.name as name, v.ml as ml, 'volume' as kind, l.id as pos
            from cart_lines l join volumes v on v.id = l.volume_id join fragrances f on f.id = v.fragrance_id
            where l.customer_id = c.id and l.kind = 'volume'
            union all
            select null, null, l.kind::text, l.id
            from cart_lines l where l.customer_id = c.id and l.kind <> 'volume'
          ) x) as items
        from carts k join customers c on c.id = k.customer_id
        where ${reachable} and k.updated_at >= ${cartSince} and k.updated_at <= ${due}
          and exists (select 1 from cart_lines l where l.customer_id = c.id)
          and not exists (select 1 from orders o where o.customer_id = c.id and o.created_at >= k.updated_at)
          ${
            stage === 2
              ? sql`and exists (select 1 from marketing_messages m where m.customer_id = c.id and m.scenario = 'abandoned_cart' and m.dedupe_key = 'a1:' || extract(epoch from k.updated_at)::bigint and m.status = 'sent')`
              : sql``
          }
        limit ${BATCH}`)) as unknown as Rows<{ id: number; updated_at: Date; items: CartItem[] }>;
      for (const row of r.rows) {
        const stamp = Math.floor(new Date(row.updated_at).getTime() / 1000);
        planned.push({
          customerId: row.id,
          scenario: 'abandoned_cart',
          dedupeKey: `a${stage}:${stamp}`,
          plannedAt: now,
          ...twoLanguages((l) => {
            const t = dictionaries[l].marketing.cart;
            // the item names carry the language too: «30 ml» / «30 мл», never a Russian unit in a Uzbek text
            const labels = row.items.map((i) => cartItemLabel(i, l));
            const shown = labels.slice(0, 3);
            const more = labels.length - shown.length;
            const items =
              shown.join(', ') + (more > 0 ? `, ${fill(t.more, { n: String(more) })}` : '');
            return {
              text: fill(custom('abandoned_cart', l, stage === 1 ? t.first : t.repeat), { items }),
              buttons: [button(t.checkout, base, 'cart')],
            };
          }),
        });
      }
    }
  }

  // ---- set → bottle: N days after a Discovery set was delivered, ask which one they liked
  const setSince = s['notifications.setToBottle.enabled']
    ? await enabledSince(tx, 'notifications.setToBottle.enabled')
    : null;
  if (setSince) {
    const due = new Date(now.getTime() - s['notifications.setToBottle.delayDays'] * DAY_MS);
    const r = (await tx.execute(sql`
      select o.id as order_id, o.customer_id, l.set_composition as composition
      from orders o
      join customers c on c.id = o.customer_id
      join lateral (select l.set_composition from order_lines l
        where l.order_id = o.id and l.kind = 'discovery_set' and l.set_volume_ids is null
        order by l.position limit 1) l on true
      join lateral (select max(e.created_at) as at from order_events e
        where e.order_id = o.id and e.to_status = 'delivered') d on d.at is not null
      where ${reachable} and o.status = 'delivered' and d.at >= ${setSince} and d.at <= ${due}
      limit ${BATCH}`)) as unknown as Rows<{
      order_id: number;
      customer_id: number;
      composition: { fragranceId: number; name: string }[];
    }>;
    for (const row of r.rows) {
      const choices = row.composition.slice(0, 10);
      planned.push({
        customerId: row.customer_id,
        scenario: 'set_to_bottle',
        dedupeKey: `o${row.order_id}`,
        plannedAt: now,
        ...twoLanguages((l) => ({
          text: custom('set_to_bottle', l, dictionaries[l].marketing.setToBottle.text),
          buttons: choices.map((f) => ({ text: f.name, callback: `s2b:${f.fragranceId}` })),
        })),
      });
    }
  }

  // ---- repeat order: N days after the last delivery, when nothing was ordered since
  const repeatSince = s['notifications.repeat.enabled']
    ? await enabledSince(tx, 'notifications.repeat.enabled')
    : null;
  if (repeatSince) {
    const r = (await tx.execute(sql`
      select o.id as order_id, o.customer_id, d.at,
        (select max(v.ml) from order_lines l join volumes v on v.id = l.volume_id
          where l.order_id = o.id and l.kind = 'volume') as ml,
        (select f.slug from order_lines l join volumes v on v.id = l.volume_id join fragrances f on f.id = v.fragrance_id
          where l.order_id = o.id and l.kind = 'volume' order by l.position limit 1) as slug
      from orders o
      join customers c on c.id = o.customer_id
      join lateral (select max(e.created_at) as at from order_events e
        where e.order_id = o.id and e.to_status = 'delivered') d on d.at is not null
      where ${reachable} and o.status = 'delivered' and d.at >= ${repeatSince}
        and exists (select 1 from order_lines l where l.order_id = o.id and l.kind = 'volume')
        and not exists (select 1 from orders n where n.customer_id = o.customer_id and n.id > o.id and n.status <> 'cancelled')
      limit ${BATCH * 4}`)) as unknown as Rows<{
      order_id: number;
      customer_id: number;
      at: Date;
      ml: number;
      slug: string | null;
    }>;
    for (const row of r.rows) {
      const days =
        row.ml <= 10 ? s['notifications.repeat.days10'] : s['notifications.repeat.days30'];
      if (new Date(row.at).getTime() + days * DAY_MS > now.getTime()) continue;
      planned.push({
        customerId: row.customer_id,
        scenario: 'repeat_order',
        dedupeKey: `o${row.order_id}`,
        plannedAt: now,
        ...twoLanguages((l) => {
          const t = dictionaries[l].marketing.repeat;
          return {
            text: custom('repeat_order', l, t.text),
            buttons: [button(t.reorder, base, row.slug ? `p_${row.slug}` : 'catalog')],
          };
        }),
      });
    }
  }

  return planMarketing(tx, planned);
}
