import type { AuditEntryDto } from '@lummi/contracts';
import {
  formatCalendarDate,
  formatMoney,
  formatTiyin,
  promoGiftLabel,
  type Language,
} from '@lummi/i18n';
import { ordersMessages } from '@lummi/i18n/orders';
import { signedPoints } from './club-admin';
import type { AdminMessages } from './i18n';
import { formatTashkent, num } from './setting-copy';
import { fill } from './utils';

/**
 * What an audit entry says in words, one short line per fact, in the staff member's language.
 * One describer per action. A setting change and the shop card are the exceptions: the view shows
 * their «was → became» pair itself, so they describe nothing here. A key a describer does not
 * know still reads as a «field: value» line (never braces), so a later ticket's payload is
 * readable before it is labelled.
 */

type Payload = Record<string, unknown>;
type Ctx = {
  t: AdminMessages;
  language: Language;
  e: AuditEntryDto;
  /** The payload; each describer takes the keys it reads with `take`, the rest print as «field: value». */
  p: Payload;
  take: (...keys: string[]) => void;
};
type Describer = (c: Ctx) => (string | null | undefined | false)[];

const isRecord = (v: unknown): v is Payload =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** `canonicalDate` → «14 ноября 2026»; an instant → Tashkent date and time; anything else as is. */
function when(v: unknown, language: Language): string | null {
  const s = str(v);
  if (s === null) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return formatCalendarDate(s, language);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s))) return formatTashkent(s);
  return s;
}

/** `belowReserve` → «Below reserve»: the fallback label for a key nobody has named yet. */
export function humanise(key: string): string {
  const words = key
    .replace(/[_.-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Sentence case: «RU» and «Telegram» keep their capitals inside a sentence. */
const lower = (s: string) =>
  /^[A-Z]{2}|^Telegram|^Uzum/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1);
/** A field's name starting a line («Цена: 1 → 2»). */
const label = (t: AdminMessages, key: string) =>
  cap((t.audit.fields as Record<string, string>)[key] ?? humanise(key));
/** The same name inside a sentence («Изменено: цена, текст»). */
const fieldLabel = (t: AdminMessages, key: string) => lower(label(t, key));

const SHORT = 80;
const clip = (s: string) => (s.length > SHORT ? `${s.slice(0, SHORT - 1)}…` : s);

/** Any value as plain text: lists joined, objects as «key: value», never braces or JSON. */
export function valueText(c: Pick<Ctx, 't' | 'language'>, v: unknown, depth = 0): string {
  const { t, language } = c;
  const d = t.audit.detail;
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? d.yes : d.no;
  if (typeof v === 'number') return num(v);
  if (typeof v === 'string') return clip(when(v, language) ?? v);
  if (Array.isArray(v)) return v.map((x) => valueText(c, x, depth + 1)).join(', ');
  if (isRecord(v)) {
    const parts = Object.entries(v).map(([k, x]) =>
      depth >= 2 ? valueText(c, x, depth + 1) : `${fieldLabel(t, k)} ${valueText(c, x, depth + 1)}`,
    );
    return parts.join(', ');
  }
  return String(v);
}

/** A `[before, after]` pair, or a `{from, to}` one. */
function asPair(v: unknown): [unknown, unknown] | null {
  if (Array.isArray(v) && v.length === 2) return [v[0], v[1]];
  if (isRecord(v) && 'from' in v && 'to' in v) return [v.from, v.to];
  if (isRecord(v) && 'old' in v && 'new' in v) return [v.old, v.new];
  return null;
}

/** «цена: 1 → 2» pairs of a diff keyed by field, the name in sentence case inside a line. */
function diffPairs(c: Ctx, diff: unknown): string[] {
  if (!isRecord(diff)) return [];
  return Object.entries(diff).map(([k, v]) => {
    const pair = asPair(v);
    const value = pair ? `${valueText(c, pair[0])} → ${valueText(c, pair[1])}` : valueText(c, v);
    return fill(c.t.audit.detail.field, { label: fieldLabel(c.t, k), value });
  });
}

/** «Цена: 1 → 2», for a diff keyed by field; a list of keys reads as «Изменено: цена, текст». */
function changedLines(c: Ctx, changed: unknown): string[] {
  const { t } = c;
  if (Array.isArray(changed)) {
    const keys = changed.filter((k): k is string => typeof k === 'string');
    return keys.length
      ? [fill(t.audit.detail.changed, { list: keys.map((k) => fieldLabel(t, k)).join(', ') })]
      : [];
  }
  return diffPairs(c, changed).map(cap);
}

const orderStatus = (language: Language, s: unknown): string => {
  const names = ordersMessages[language].orders.status as Record<string, string>;
  return typeof s === 'string' ? (names[s] ?? humanise(s)) : '—';
};

/** A reason a manager or the customer gave: one of our coded ones by its name, else as typed. */
function reasonText(c: Ctx, v: unknown): string | null {
  const s = str(v);
  if (s === null) return null;
  const known = { ...c.t.orders.cancelReasons, ...c.t.orders.rejectReasons } as Record<
    string,
    string
  >;
  return known[s] ?? s;
}

/** So'm as the panel writes it; a figure that is not a whole number reads as a plain number. */
/** An RU/UZ text the owner edited, one line per language that changed. */
function describeTextPair(c: Ctx, label: string): string[] {
  c.take('ru', 'uz');
  const lines: string[] = [];
  for (const lang of ['ru', 'uz'] as const) {
    const pair = asPair(c.p[lang]);
    if (pair && pair[0] !== pair[1])
      lines.push(
        fill(label, {
          lang: lang.toUpperCase(),
          old: valueText(c, pair[0]),
          new: valueText(c, pair[1]),
        }),
      );
  }
  return lines;
}

const money = (c: Ctx, n: number) =>
  Number.isSafeInteger(n) ? formatMoney(n, c.language) : num(n);
/** An exact amount in tiyin (a credit), with its sign outside `formatTiyin`. */
const tiyin = (c: Ctx, n: number) =>
  Number.isSafeInteger(n)
    ? `${n < 0 ? '−' : ''}${formatTiyin(Math.abs(n), c.language)}`
    : num(n / 100);
const quote = (s: string) => `«${s}»`;

/** The order's number, from the payload, else the target id. */
const orderNumber = (c: Ctx) =>
  String(int(c.p.number) ?? (c.e.targetType === 'order' ? c.e.targetId : null) ?? '—');

/** One returned line as the API enriched it: «Tygar, 30 мл × 2: вернули на полку». */
function returnLine(c: Ctx, l: Payload): string {
  const d = c.t.audit.detail;
  const name =
    c.language === 'uz' ? (str(l.nameUz) ?? str(l.nameRu)) : (str(l.nameRu) ?? str(l.nameUz));
  const back = l.backToStock === true ? d.backYes : d.backNo;
  if (!name) return `${fill(d.returnPosition, { n: String((int(l.position) ?? 0) + 1) })}: ${back}`;
  return fill(d.returnLine, {
    name,
    ml: String(int(l.ml) ?? '—'),
    qty: String(int(l.qty) ?? 1),
    back,
  });
}

/** One line for an order's move: «Заказ № 12: Принят → Собирается», then why, where and how much. */
const orderMove: Describer = (c) => {
  const { p, t } = c;
  const d = t.audit.detail;
  c.take(
    'number',
    'from',
    'to',
    'reason',
    'note',
    'trackingNumber',
    'creditAmountTiyin',
    'amountDue',
    'differenceTiyin',
    'cardLast4',
    'offShopCard',
    'duplicateOf',
    'reserveEnded',
    'lines',
  );
  const lines: (string | null)[] = [
    fill(d.move, {
      number: orderNumber(c),
      from: orderStatus(c.language, p.from),
      to: orderStatus(c.language, p.to),
    }),
  ];
  const reason = reasonText(c, p.reason);
  if (reason) lines.push(fill(d.reason, { reason }));
  if (str(p.note)) lines.push(fill(d.note, { note: str(p.note)! }));
  if (str(p.trackingNumber)) lines.push(fill(d.tracking, { number: str(p.trackingNumber)! }));
  const credit = int(p.creditAmountTiyin);
  if (credit !== null) {
    const card = str(p.cardLast4);
    lines.push(
      fill(d.credit, { amount: tiyin(c, credit) }) +
        (card ? `, ${fill(d.cardLast4, { last4: card })}` : ''),
    );
    const diff = int(p.differenceTiyin);
    if (diff) lines.push(fill(d.creditDiff, { diff: tiyin(c, diff) }));
    if (p.offShopCard === true) lines.push(d.otherCard);
  }
  if (p.duplicateOf !== undefined && p.duplicateOf !== null) lines.push(d.duplicate);
  if (p.reserveEnded === true) lines.push(d.reserveEnded);
  if (Array.isArray(p.lines)) lines.push(...p.lines.filter(isRecord).map((l) => returnLine(c, l)));
  return lines;
};

/** The ids a payload stays quiet about: they point at rows, not at anything a person reads. */
const QUIET = [
  'receiptId',
  'creditId',
  'pausedSeconds',
  'onHand',
  'stock',
  'orderId',
  'slug',
  'code',
];

/** The target's name in the panel's language, when the audit read found one. */
const targetName = (c: Ctx) =>
  (c.language === 'uz' ? (c.e.targetNameUz ?? c.e.targetName) : c.e.targetName) || null;
const staffName = (c: Ctx) => str(c.p.name) ?? targetName(c) ?? c.t.audit.actors.unknownStaff;
const roleName = (c: Ctx, role: unknown) =>
  (c.t.roles as Record<string, string>)[String(role)] ?? String(role ?? '—');
const onHandText = (c: Ctx, v: unknown) => (typeof v === 'number' ? String(v) : valueText(c, v));
/** A consumable's count with its unit («12 шт.», «930 мл»), from the payload's `unit`. */
const unitText = (c: Ctx, v: unknown) => {
  const unit = c.p.unit === 'ml' || c.p.unit === 'pcs' || c.p.unit === 'g' ? c.p.unit : null;
  const n = valueText(c, v);
  return unit ? `${n} ${c.t.stock.consumables.units[unit]}` : n;
};
/** A consumable's name in the panel's language: its payload carries both (ADR 0043). */
const consumableName = (c: Ctx) =>
  (c.language === 'uz' ? str(c.p.nameUz) : str(c.p.nameRu)) ??
  targetName(c) ??
  c.t.audit.detail.unknownName;

/** A banner's name for a sentence: «Title» when known, else its number. */
const bannerName = (title: string | null, id: unknown) =>
  title ? quote(title) : String(id ?? '—');

/**
 * The slider since #62: `{id, title}` slides after the Discovery set. The Discovery set is slide 1
 * (as the admin list and preview number them), so a banner at index i is slide i + 2.
 */
type BannerRef = { id: unknown; title: string | null };
const bannerRefs = (v: unknown): BannerRef[] | null =>
  Array.isArray(v)
    ? v.map((x) => (isRecord(x) ? { id: x.id, title: str(x.title) } : { id: x, title: null }))
    : null;
const slideOf = (list: BannerRef[], id: unknown) => {
  const i = list.findIndex((r) => String(r.id) === String(id));
  return i < 0 ? null : i + 2;
};
/** «Слайдер: Discovery set, «Зима», «Лето»»: the order a customer swipes after the change. */
const sliderLine = (c: Ctx, list: BannerRef[]) =>
  fill(c.t.audit.detail.slider, {
    list: ['Discovery set', ...list.map((r) => bannerName(r.title, r.id))].join(', '),
  });
/** This entry's banner: the audit read's name (panel language), else the payload's, else its number. */
const thisBanner = (c: Ctx) => bannerName(targetName(c) ?? str(c.p.title), c.e.targetId);

/** `switchedOff`: banner numbers (legacy) or `{id, title}` objects; each reads as one line. */
function switchedOff(c: Ctx): string[] {
  const list = c.p.switchedOff;
  if (!Array.isArray(list)) return [];
  c.take('switchedOff');
  return list.map((x) => {
    const o = isRecord(x) ? x : null;
    const title = o ? (str(o.title) ?? str(o.titleRu)) : null;
    return fill(c.t.audit.detail.bannerOff, { name: bannerName(title, o ? o.id : x) });
  });
}

/** A promo code's rule, as short as it reads: «10 %», «50 000 сум» or «подарок Rain Tea 10 мл». */
function promoRule(c: Ctx): string | null {
  const percent = int(c.p.percent);
  const amount = int(c.p.amount);
  const gift = giftName(c, c.p.promoGift);
  if (percent !== null) return fill(c.t.audit.detail.promoPercent, { percent: String(percent) });
  if (amount !== null) return money(c, amount);
  if (gift !== null) return fill(c.t.audit.detail.promoGift, { gift });
  return null;
}

/** A Promo gift as the payload carries it (ADR 0039), by its one name: «Rain Tea 10 мл». */
function giftName(c: Ctx, v: unknown): string | null {
  if (!isRecord(v)) return null;
  if (v.kind === 'discovery_set') return promoGiftLabel({ kind: 'discovery_set' }, c.language);
  const ml = int(v.ml);
  const name = str(v.name);
  if (name === null || ml === null) return null;
  return promoGiftLabel({ kind: 'volume', name, ml }, c.language);
}

/** A staff member's account changed: who it is. */
const staffOnly: Describer = (c) => {
  c.take('name', 'login', 'telegramId');
  return [staffName(c)];
};
const telegramOf: Describer = (c) => {
  c.take('name', 'telegramId');
  return [
    fill(c.t.audit.detail.telegram, { name: staffName(c), id: String(c.p.telegramId ?? '—') }),
  ];
};
const photoOf: Describer = (c) => {
  c.take('photo', 'source');
  const how = c.t.audit.detail.profilePhoto as Record<string, string>;
  return [how[String(c.p.source)] ?? c.t.audit.detail.photo];
};
const reviewOf: Describer = (c) => {
  c.take('orderId', 'rating');
  return [
    int(c.p.rating) !== null && fill(c.t.audit.detail.rating, { rating: String(c.p.rating) }),
  ];
};
/** A credit marked, or freed again: its amount, time and card, and the note staff left. */
const creditOf: Describer = (c) => {
  c.take('amountTiyin', 'occurredAt', 'cardLast4', 'note', 'markedBy', 'markedAt');
  const d = c.t.audit.detail;
  const card = str(c.p.cardLast4);
  return [
    fill(d.creditMarked, {
      amount: tiyin(c, int(c.p.amountTiyin) ?? 0),
      at: when(c.p.occurredAt, c.language) ?? '—',
    }) + (card ? `, ${fill(d.cardLast4, { last4: card })}` : ''),
    str(c.p.note) && fill(d.note, { note: str(c.p.note)! }),
  ];
};
const btsOf: Describer = (c) => (
  c.take('code'),
  [fill(c.t.audit.detail.bts, { code: str(c.p.code) ?? '—' })]
);
const fragranceOf: Describer = (c) => (c.take('name'), [str(c.p.name) ?? targetName(c)]);

const describers: Record<string, Describer> = {
  // settings and the shop card: the view prints the «was → became» pair
  'setting.changed': (c) => (c.take('old', 'new'), []),
  'shop_card.changed': (c) => (c.take('old', 'new'), []),
  'shop_card.cleared': (c) => (c.take('old', 'new'), []),

  'staff.created': (c) => {
    c.take('name', 'login', 'role');
    return [
      fill(c.t.audit.detail.staffCreated, {
        name: staffName(c),
        login: str(c.p.login) ?? '—',
        role: roleName(c, c.p.role).toLowerCase(),
      }),
    ];
  },
  'staff.role_changed': (c) => {
    c.take('name', 'login', 'from', 'to');
    return [
      fill(c.t.audit.detail.roleChanged, {
        name: staffName(c),
        from: roleName(c, c.p.from),
        to: roleName(c, c.p.to),
      }),
    ];
  },
  'staff.removed': (c) => {
    c.take('name', 'login', 'role', 'telegramId');
    return [
      fill(c.t.audit.detail.staffLogin, { name: staffName(c), login: str(c.p.login) ?? '—' }),
    ];
  },
  'staff.activated': staffOnly,
  'staff.impersonation_started': staffOnly,
  'staff.impersonation_ended': staffOnly,
  'staff.deactivated': staffOnly,
  'staff.owner_seeded': staffOnly,
  'staff.owner_updated': staffOnly,
  'staff.password_reset': (c) => {
    c.take('name', 'login');
    return [fill(c.t.audit.detail.passwordReset, { name: staffName(c) })];
  },
  'staff.password_changed': (c) => {
    c.take('forced');
    return [c.p.forced === true ? c.t.audit.detail.passwordForced : c.t.audit.detail.passwordOwn];
  },
  'staff.telegram_linked': telegramOf,
  'staff.telegram_unlinked': telegramOf,
  'staff.locked': (c) => {
    c.take('until', 'by');
    return [fill(c.t.audit.detail.until, { until: when(c.p.until, c.language) ?? '—' })];
  },
  'auth.address_locked': (c) => {
    c.take('until');
    return [
      fill(c.t.audit.detail.address, {
        ip: c.e.targetId ?? '—',
        until: when(c.p.until, c.language) ?? '—',
      }),
    ];
  },
  'staff.signed_in': (c) => {
    c.take('method');
    const how = c.t.audit.detail.signedIn as Record<string, string>;
    return [how[String(c.p.method)] ?? valueText(c, c.p.method)];
  },
  // ADR 0045: the owner connected Claude, or was refused
  'mcp.connected': (c) => {
    c.take('client');
    return [fill(c.t.audit.detail.mcpClient, { client: str(c.p.client) ?? '—' })];
  },
  'mcp.disconnected': (c) => {
    c.take('client');
    return [fill(c.t.audit.detail.mcpClient, { client: str(c.p.client) ?? '—' })];
  },
  'mcp.refused': (c) => {
    c.take('client', 'reason');
    const why = c.t.audit.detail.mcpRefused as Record<string, string>;
    return [
      why[String(c.p.reason)] ?? valueText(c, c.p.reason),
      fill(c.t.audit.detail.mcpClient, { client: str(c.p.client) ?? '—' }),
    ];
  },

  'customer.created': () => [],
  'customer.photo_changed': photoOf,
  'staff.photo_changed': photoOf,
  'customer.phone_set': (c) => {
    c.take('previous');
    return [c.p.previous === true ? c.t.audit.detail.phoneChanged : c.t.audit.detail.phoneSet];
  },
  'customer.relinked': (c) => {
    c.take('fromTelegramId', 'toTelegramId', 'mergedCustomerId');
    return [fill(c.t.audit.detail.relinked, { id: String(c.p.mergedCustomerId ?? '—') })];
  },
  'customer.preferences_changed': (c) => {
    c.take('from', 'to');
    const d = c.t.audit.detail;
    const from = isRecord(c.p.from) ? c.p.from : {};
    const to = isRecord(c.p.to) ? c.p.to : {};
    const name = (dict: Record<string, string>, v: unknown) => dict[String(v)] ?? String(v ?? '—');
    return [
      from.language !== to.language &&
        fill(d.language, {
          from: name(d.languages, from.language),
          to: name(d.languages, to.language),
        }),
      from.theme !== to.theme &&
        fill(d.theme, { from: name(d.themes, from.theme), to: name(d.themes, to.theme) }),
    ];
  },
  'customer.delivery_city_changed': (c) => {
    c.take('from', 'to');
    const city = (v: unknown) => (isRecord(v) ? (str(v.city) ?? '—') : '—');
    return [fill(c.t.audit.detail.city, { from: city(c.p.from), to: city(c.p.to) })];
  },
  'customer.write_access_granted': () => [],
  'customer.write_access_refused': () => [],
  'customer.data_consent_given': (c) => {
    c.take('order', 'via');
    const d = c.t.audit.detail;
    return [
      c.p.order !== undefined
        ? fill(d.consentOrder, { number: String(c.p.order) })
        : d.consentBirth,
    ];
  },
  'customer.birth_date_set': (c) => {
    c.take('via', 'set');
    return [(c.t.audit.detail.via as Record<string, string>)[String(c.p.via)] ?? null];
  },
  'customer.birth_date_corrected': (c) => {
    c.take('changed');
    return [c.t.audit.detail.birthCorrected];
  },

  // the owner's «Loyalty» (ADR 0050): a manual move of points, and the Uzum card codes
  'club.points_adjusted': (c) => {
    c.take('delta', 'reason');
    return [
      fill(c.t.audit.detail.pointsAdjusted, { change: signedPoints(int(c.p.delta) ?? 0) }),
      str(c.p.reason) && fill(c.t.audit.detail.reason, { reason: str(c.p.reason) ?? '' }),
    ];
  },
  // the referral (ADR 0053)
  'referral.linked': (c) => {
    c.take('inviterId');
    return [fill(c.t.audit.detail.referralInviter, { id: String(int(c.p.inviterId) ?? '') })];
  },
  'referral.gift_refused': (c) => {
    c.take('reason', 'friendId', 'inviterId');
    return [fill(c.t.audit.detail.referralRefused, { reason: str(c.p.reason) ?? '' })];
  },
  // the smart notifications (ADR 0054): the scenario is the target; the wording is in the payload
  'notifications.text_set': (c) => {
    c.take('textRu', 'textUz');
    return [];
  },
  'notifications.text_reset': () => [],
  // holiday campaigns (ADR 0056): the campaign's name; the launch adds how many codes it gave
  'marketing.campaign_created': (c) => {
    c.take('name', 'channel', 'plannedBudget');
    return [str(c.p.name) ?? '—', String(int(c.p.plannedBudget) ?? '')];
  },
  'marketing.campaign_updated': (c) => {
    c.take('name', 'plannedBudget', 'archived');
    const [was, now] = Array.isArray(c.p.plannedBudget) ? c.p.plannedBudget : [];
    return [str(c.p.name) ?? '—', was === now ? null : `${int(was) ?? '—'} → ${int(now) ?? '—'}`];
  },
  'marketing.expense_created': (c) => {
    c.take('amount', 'type', 'campaign');
    return [String(int(c.p.amount) ?? '—'), str(c.p.campaign)];
  },
  'marketing.expense_deleted': (c) => {
    c.take('amount', 'type', 'spentOn');
    return [String(int(c.p.amount) ?? '—'), str(c.p.spentOn)];
  },
  'marketing.gift_given': (c) => {
    c.take('amount', 'lines', 'campaign');
    const lines = Array.isArray(c.p.lines) ? c.p.lines.filter(isRecord) : [];
    return [
      String(int(c.p.amount) ?? '—'),
      ...lines.map((l) => `${str(l.name) ?? '—'} ${int(l.ml) ?? ''} ml × ${int(l.qty) ?? ''}`),
      str(c.p.campaign),
    ];
  },
  'holiday.created': (c) => {
    c.take('name', 'startsOn', 'endsOn');
    return [fill(c.t.audit.detail.holiday, { name: str(c.p.name) ?? '—' })];
  },
  'holiday.updated': (c) => {
    c.take('name');
    return [fill(c.t.audit.detail.holiday, { name: str(c.p.name) ?? '—' })];
  },
  'holiday.deleted': (c) => {
    c.take('name');
    return [fill(c.t.audit.detail.holiday, { name: str(c.p.name) ?? '—' })];
  },
  'holiday.launched': (c) => {
    c.take('name', 'audienceSize', 'codes');
    return [
      fill(c.t.audit.detail.holidayLaunched, {
        name: str(c.p.name) ?? '—',
        codes: String(int(c.p.codes) ?? 0),
        size: String(int(c.p.audienceSize) ?? 0),
      }),
    ];
  },
  'club.code_created': (c) => {
    const keys = ['code', 'amount', 'validDays', 'activationLimit', 'active'];
    c.take(...keys);
    return keys
      .filter((k) => k in c.p)
      .map((k) =>
        fill(c.t.audit.detail.field, { label: label(c.t, k), value: valueText(c, c.p[k]) }),
      );
  },
  'club.code_updated': (c) => {
    c.take('before', 'after');
    const before = isRecord(c.p.before) ? c.p.before : {};
    const after = isRecord(c.p.after) ? c.p.after : {};
    return Object.keys(after)
      .filter((k) => valueText(c, before[k]) !== valueText(c, after[k]))
      .map((k) =>
        fill(c.t.audit.detail.field, {
          label: label(c.t, k),
          value: `${valueText(c, before[k])} → ${valueText(c, after[k])}`,
        }),
      );
  },

  'order.created': (c) => {
    c.take('number', 'total', 'status');
    return [
      fill(c.t.audit.detail.orderCreated, {
        number: orderNumber(c),
        total: money(c, int(c.p.total) ?? 0),
      }),
    ];
  },
  'order.receipt_submitted': orderMove,
  'order.payment_confirmed': orderMove,
  'order.receipt_rejected': orderMove,
  'order.payment_not_found': orderMove,
  'order.accepted': orderMove,
  'order.assembling': orderMove,
  'order.handed_to_bts': orderMove,
  'order.delivered': orderMove,
  'order.returned': orderMove,
  'order.cancelled': orderMove,
  'order.refunded': (c) => {
    c.take('number', 'amount', 'date', 'reason', 'paid', 'refundedBefore');
    const d = c.t.audit.detail;
    const { p } = c;
    return [
      fill(d.refund, {
        number: orderNumber(c),
        amount: money(c, int(p.amount) ?? 0),
        date: when(p.date, c.language) ?? '—',
      }),
      str(p.reason) && fill(d.note, { note: str(p.reason)! }),
      int(p.paid) !== null &&
        fill(d.refundPaid, {
          paid: money(c, int(p.paid)!),
          before: money(c, int(p.refundedBefore) ?? 0),
        }),
    ];
  },
  'review.published': reviewOf,
  'review.hidden': reviewOf,

  'credit.marked_not_for_order': creditOf,
  'credit.unmarked_not_for_order': creditOf,

  'bts_point.created': (c) => {
    c.take('code', 'city', 'name', 'address', 'landmark', 'hours', 'active', 'regionId');
    return [
      fill(c.t.audit.detail.btsNew, { city: str(c.p.city) ?? '—', name: str(c.p.name) ?? '—' }),
      str(c.p.address),
    ];
  },
  'bts_point.updated': (c) => {
    c.take('code', 'changed');
    return [
      fill(c.t.audit.detail.bts, { code: str(c.p.code) ?? '—' }),
      ...changedLines(c, c.p.changed),
    ];
  },
  'bts_point.shown': btsOf,
  'bts_point.hidden': btsOf,
  'bts_points.imported': (c) => {
    c.take('inserted', 'updated', 'unchanged', 'source', 'fetchedAt', 'refresh');
    return [
      fill(c.t.audit.detail.imported, {
        inserted: String(int(c.p.inserted) ?? 0),
        updated: String(int(c.p.updated) ?? 0),
        unchanged: String(int(c.p.unchanged) ?? 0),
      }),
    ];
  },
  'region.tariff_changed': (c) => {
    c.take('code', 'old', 'new');
    return [
      fill(c.t.audit.detail.tariff, {
        code: str(c.p.code) ?? String(c.e.targetId ?? '—'),
        old: money(c, int(c.p.old) ?? 0),
        new: money(c, int(c.p.new) ?? 0),
      }),
    ];
  },

  'catalog.fragrance_created': (c) => {
    c.take('name', 'slug', 'code', 'hidden', 'source', 'concentrateMl');
    const d = c.t.audit.detail;
    return [
      str(c.p.name) ?? targetName(c),
      c.p.hidden === true && d.hiddenNew,
      // its starting ready concentrate (ADR 0043)
      typeof c.p.concentrateMl === 'number' &&
        c.p.concentrateMl > 0 &&
        fill(d.concentrateStart, { ml: valueText(c, c.p.concentrateMl) }),
    ];
  },
  'catalog.fragrance_updated': (c) => {
    c.take('name', 'changed', 'volumes', 'source', 'concentrateMl', 'density');
    const d = c.t.audit.detail;
    const volumes = Array.isArray(c.p.volumes) ? c.p.volumes.filter(isRecord) : [];
    const concentrate = asPair(c.p.concentrateMl);
    const density = asPair(c.p.density);
    const name = str(c.p.name) ?? targetName(c);
    return [
      name,
      ...changedLines(c, c.p.changed),
      ...volumes.map((v) => {
        const { ml, ...diff } = v;
        return fill(d.volumes, { ml: String(ml ?? '—'), changes: diffPairs(c, diff).join('; ') });
      }),
      // the form's concentrate count (ADR 0043)
      concentrate &&
        fill(d.concentrate, {
          name: name ?? d.unknownName,
          old: valueText(c, concentrate[0]),
          new: valueText(c, concentrate[1]),
        }),
      // the density as weighed (V2 TZ, ADR 0046)
      density &&
        fill(d.density, {
          name: name ?? d.unknownName,
          old: valueText(c, density[0]),
          new: valueText(c, density[1]),
        }),
    ];
  },
  'catalog.fragrance_hidden': fragranceOf,
  'catalog.fragrance_unhidden': fragranceOf,
  'catalog.on_hand_changed': (c) => {
    c.take('fragrance', 'ml', 'onHand', 'reason');
    const pair = asPair(c.p.onHand) ?? [null, null];
    return [
      fill(c.t.audit.detail.stock, {
        name: str(c.p.fragrance) ?? targetName(c) ?? '—',
        ml: String(c.p.ml ?? '—'),
        old: onHandText(c, pair[0]),
        new: onHandText(c, pair[1]),
      }),
      str(c.p.reason) && fill(c.t.audit.detail.reason, { reason: str(c.p.reason)! }),
    ];
  },
  'catalog.shown_count_changed': (c) => {
    c.take('name', 'shownCount');
    const pair = asPair(c.p.shownCount) ?? [null, null];
    return [
      fill(c.t.audit.detail.shownCount, {
        name: str(c.p.name) ?? targetName(c) ?? '—',
        old: onHandText(c, pair[0]),
        new: onHandText(c, pair[1]),
      }),
    ];
  },
  'catalog.photo_uploaded': (c) => {
    c.take('ml', 'fragranceId', 'photo');
    const ml = int(c.p.ml);
    return [
      targetName(c),
      ml !== null ? fill(c.t.audit.detail.photoFor, { ml: String(ml) }) : c.t.audit.detail.photo,
    ];
  },
  'catalog.family_created': (c) => dictionary(c),
  'catalog.family_updated': (c) => dictionary(c),
  'catalog.note_created': (c) => dictionary(c),
  'catalog.note_updated': (c) => dictionary(c),
  'catalog.import_applied': (c) => {
    c.take('counts', 'file', 'belowReserve');
    const counts = isRecord(c.p.counts) ? c.p.counts : {};
    const f = isRecord(counts.fragrances) ? counts.fragrances : {};
    const v = isRecord(counts.volumes) ? counts.volumes : {};
    const below = Array.isArray(c.p.belowReserve) ? c.p.belowReserve.length : 0;
    return [
      fill(c.t.audit.detail.importCounts, {
        fn: String(int(f.new) ?? 0),
        fc: String(int(f.changed) ?? 0),
        vn: String(int(v.new) ?? 0),
        vc: String(int(v.changed) ?? 0),
      }),
      below > 0 && fill(c.t.audit.detail.belowReserve, { n: String(below) }),
    ];
  },
  // the raw-material warehouse (#76)
  'warehouse.oil_received': (c) => {
    c.take(
      'fragrance',
      'supplier',
      'invoice',
      'receivedOn',
      'grams',
      'pricePerGram',
      'discountPercent',
      'importPercent',
      'fromDraft',
    );
    const d = c.t.audit.detail;
    return [
      c.p.fromDraft === true && d.fromDraft,
      fill(d.oilReceived, {
        name: str(c.p.fragrance) ?? d.unknownName,
        grams: valueText(c, c.p.grams),
        invoice: str(c.p.invoice) ?? '—',
        supplier: str(c.p.supplier) ?? '—',
      }),
      str(c.p.receivedOn) &&
        fill(d.field, { label: label(c.t, 'receivedOn'), value: valueText(c, c.p.receivedOn) }),
      int(c.p.pricePerGram) !== null &&
        fill(d.oilPrice, {
          price: money(c, int(c.p.pricePerGram)!),
          discount: valueText(c, c.p.discountPercent),
          import: valueText(c, c.p.importPercent),
        }),
    ];
  },
  'warehouse.oil_receipt_corrected': (c) => {
    const { fragrance, invoice, reason, ...diff } = c.p;
    c.take(...Object.keys(c.p));
    const d = c.t.audit.detail;
    return [
      fill(d.oilReceiptCorrected, {
        name: str(fragrance) ?? d.unknownName,
        invoice: str(invoice) ?? '—',
      }),
      ...diffPairs(c, diff).map(cap),
      str(reason) && fill(d.reason, { reason: str(reason)! }),
    ];
  },
  'warehouse.oil_receipt_voided': (c) => {
    c.take('fragrance', 'supplier', 'invoice', 'grams', 'reason');
    const d = c.t.audit.detail;
    return [
      fill(d.oilReceiptVoided, {
        name: str(c.p.fragrance) ?? d.unknownName,
        grams: valueText(c, c.p.grams),
        invoice: str(c.p.invoice) ?? '—',
      }),
      str(c.p.reason) && fill(d.reason, { reason: str(c.p.reason)! }),
    ];
  },
  'warehouse.bottled': (c) => {
    c.take(
      'fragrance',
      'lines',
      'oilGrams',
      'ethanolMl',
      'oilPercent',
      'oilDensity',
      'fillingLossPercent',
    );
    const d = c.t.audit.detail;
    const lines = Array.isArray(c.p.lines) ? c.p.lines.filter(isRecord) : [];
    return [
      fill(d.bottled, {
        name: str(c.p.fragrance) ?? targetName(c) ?? d.unknownName,
        lines: lines
          .map((l) =>
            fill(d.bottledLine, { ml: String(l.ml ?? '—'), qty: valueText(c, l.quantity) }),
          )
          .join(', '),
      }),
      fill(d.bottledOil, { grams: valueText(c, c.p.oilGrams), ml: valueText(c, c.p.ethanolMl) }),
    ];
  },
  'warehouse.set_bottled': (c) => {
    c.take(
      'vialMl',
      'quantity',
      'onHand',
      'fragrances',
      'oilGrams',
      'ethanolMl',
      'oilPercent',
      'oilDensity',
      'fillingLossPercent',
    );
    const d = c.t.audit.detail;
    const pair = asPair(c.p.onHand) ?? [null, null];
    const names = Array.isArray(c.p.fragrances)
      ? c.p.fragrances.filter((x): x is string => typeof x === 'string')
      : [];
    return [
      fill(d.setBottled, {
        ml: valueText(c, c.p.vialMl),
        qty: valueText(c, c.p.quantity),
        old: onHandText(c, pair[0]),
        new: onHandText(c, pair[1]),
      }),
      fill(d.setBottledOil, {
        grams: valueText(c, c.p.oilGrams),
        names: clip(names.join(', ')),
        ml: valueText(c, c.p.ethanolMl),
      }),
    ];
  },
  'warehouse.oil_receipt_drafts_created': (c) => {
    c.take('count', 'grams', 'fragrances');
    const names = Array.isArray(c.p.fragrances)
      ? c.p.fragrances.filter((x): x is string => typeof x === 'string')
      : [];
    return [
      fill(c.t.audit.detail.oilReceiptDrafts, {
        count: String(int(c.p.count) ?? names.length),
        grams: valueText(c, c.p.grams),
      }),
      names.length > 0 && clip(names.join(', ')),
    ];
  },
  'warehouse.oil_receipt_draft_discarded': (c) => {
    c.take('fragrance', 'grams');
    const d = c.t.audit.detail;
    return [
      fill(d.draftDiscarded, {
        name: str(c.p.fragrance) ?? d.unknownName,
        grams: valueText(c, c.p.grams),
      }),
    ];
  },
  // stock in liquid (#82, ADR 0043)
  'warehouse.mixed': (c) => {
    c.take(
      'fragrance',
      'ml',
      'oilGrams',
      'ethanolMl',
      'ethanolGrams',
      'concentrateGrams',
      'oilPercent',
      'ethanolPercent',
      'oilDensity',
    );
    const d = c.t.audit.detail;
    return [
      fill(d.mixed, {
        name: str(c.p.fragrance) ?? targetName(c) ?? d.unknownName,
        ml: valueText(c, c.p.ml),
      }),
      // weighed grams since the gram ledger (ADR 0046); entries before it kept the spirit in ml
      c.p.ethanolGrams !== undefined
        ? fill(d.mixedTookGrams, {
            grams: valueText(c, c.p.oilGrams),
            ethanol: valueText(c, c.p.ethanolGrams),
          })
        : fill(d.mixedTook, {
            grams: valueText(c, c.p.oilGrams),
            ethanol: valueText(c, c.p.ethanolMl),
          }),
    ];
  },
  'warehouse.set_assembled': (c) => {
    c.take('vialMl', 'quantity', 'onHand', 'fragrances', 'concentrateMl', 'flacons');
    const d = c.t.audit.detail;
    const pair = asPair(c.p.onHand) ?? [null, null];
    const names = Array.isArray(c.p.fragrances)
      ? c.p.fragrances.filter((x): x is string => typeof x === 'string')
      : [];
    return [
      fill(d.setAssembled, {
        ml: valueText(c, c.p.vialMl),
        qty: valueText(c, c.p.quantity),
        old: onHandText(c, pair[0]),
        new: onHandText(c, pair[1]),
      }),
      fill(d.setAssembledTook, {
        conc: valueText(c, c.p.concentrateMl),
        names: clip(names.join(', ')),
        flacons: valueText(c, c.p.flacons),
      }),
    ];
  },
  'warehouse.concentrate_corrected': (c) => {
    c.take('fragrance', 'concentrateMl', 'concentrateMg', 'reason');
    const d = c.t.audit.detail;
    const pair = asPair(c.p.concentrateMl) ?? [null, null];
    return [
      fill(d.concentrate, {
        name: str(c.p.fragrance) ?? targetName(c) ?? d.unknownName,
        old: valueText(c, pair[0]),
        new: valueText(c, pair[1]),
      }),
      str(c.p.reason) && fill(d.reason, { reason: str(c.p.reason)! }),
    ];
  },
  'warehouse.oil_corrected': (c) => {
    c.take('fragrance', 'oilGrams', 'reason');
    const d = c.t.audit.detail;
    const pair = asPair(c.p.oilGrams) ?? [null, null];
    return [
      fill(d.oilCounted, {
        name: str(c.p.fragrance) ?? targetName(c) ?? d.unknownName,
        old: valueText(c, pair[0]),
        new: valueText(c, pair[1]),
      }),
      str(c.p.reason) && fill(d.reason, { reason: str(c.p.reason)! }),
    ];
  },
  'consumable.created': (c) => {
    c.take('nameRu', 'nameUz', 'unit', 'use', 'ml', 'lowThreshold');
    return [fill(c.t.audit.detail.consumableCreated, { name: consumableName(c) })];
  },
  'consumable.updated': (c) => {
    c.take('nameRu', 'nameUz', 'changes');
    const d = c.t.audit.detail;
    const { archived, ...diff } = isRecord(c.p.changes) ? c.p.changes : {};
    const flag = asPair(archived);
    return [
      fill(d.consumableUpdated, {
        name: consumableName(c),
        changes: [
          ...diffPairs(c, diff),
          flag && (flag[1] === true ? d.consumableArchived : d.consumableRestored),
        ]
          .filter(Boolean)
          .join('; '),
      }),
    ];
  },
  'consumable.received': (c) => {
    c.take('nameRu', 'nameUz', 'unit', 'quantity', 'litres', 'kg', 'onHand', 'note');
    const d = c.t.audit.detail;
    const pair = asPair(c.p.onHand) ?? [null, null];
    return [
      fill(d.consumableReceived, {
        name: consumableName(c),
        qty: unitText(c, c.p.quantity),
        old: unitText(c, pair[0]),
        new: unitText(c, pair[1]),
      }),
      str(c.p.note) && fill(d.consumableNote, { note: str(c.p.note)! }),
    ];
  },
  'consumable.corrected': (c) => {
    c.take('nameRu', 'nameUz', 'unit', 'onHand', 'reason');
    const d = c.t.audit.detail;
    const pair = asPair(c.p.onHand) ?? [null, null];
    return [
      fill(d.consumableCounted, {
        name: consumableName(c),
        old: unitText(c, pair[0]),
        new: unitText(c, pair[1]),
      }),
      str(c.p.reason) && fill(d.reason, { reason: str(c.p.reason)! }),
    ];
  },
  'warehouse.exported': (c) => {
    c.take('fragrances', 'moves', 'consumables');
    return [
      fill(c.t.audit.detail.warehouseExported, {
        fragrances: String(int(c.p.fragrances) ?? 0),
        moves: String(int(c.p.moves) ?? 0),
      }),
    ];
  },
  // Uzum sales (#80)
  'uzum.sale_recorded': (c) => uzumSale(c),
  'uzum.sale_voided': (c) => uzumSale(c),

  'orders.exported': (c) => {
    c.take('filters', 'count');
    return [fill(c.t.audit.detail.exported, { count: String(int(c.p.count) ?? 0) })];
  },

  // the Target column names the set (the API looks its name up by key, ADR 0044)
  'sets.discovery_created': (c) => {
    c.take('vialMl', 'name', 'price', 'hidden', 'composition', 'builderSize');
    const d = c.t.audit.detail;
    const s = c.t.sets;
    const name = isRecord(c.p.name) ? c.p.name : {};
    const composition = Array.isArray(c.p.composition)
      ? c.p.composition.filter((x): x is string => typeof x === 'string')
      : [];
    return [
      fill(d.field, {
        label: s.vialMl,
        value: fill(s.setSub, { ml: valueText(c, c.p.vialMl) }),
      }),
      fill(d.field, { label: s.nameRu, value: valueText(c, name.ru) }),
      fill(d.field, { label: s.nameUz, value: valueText(c, name.uz) }),
      fill(d.field, { label: s.price, value: money(c, int(c.p.price) ?? 0) }),
      fill(d.field, { label: s.onSale, value: valueText(c, c.p.hidden !== true) }),
      int(c.p.builderSize) !== null
        ? fill(d.field, { label: s.constructorSize, value: valueText(c, c.p.builderSize) })
        : fill(d.composition, { list: clip(composition.join(', ')) }),
    ];
  },
  'sets.discovery_changed': (c) => {
    c.take(
      'vialMl',
      'name',
      'hidden',
      'price',
      'uzumUrl',
      'description',
      'composition',
      'builderSize',
    );
    const d = c.t.audit.detail;
    const s = c.t.sets;
    const setNames = asPair(c.p.name);
    const nameOf = (v: unknown, l: 'ru' | 'uz') => (isRecord(v) ? valueText(c, v[l]) : '—');
    const hidden = asPair(c.p.hidden);
    const price = asPair(c.p.price);
    const comp = asPair(c.p.composition);
    const builderSize = asPair(c.p.builderSize);
    const names = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
    const before = names(comp?.[0]);
    const after = names(comp?.[1]);
    const added = after.filter((n) => !before.includes(n));
    const removed = before.filter((n) => !after.includes(n));
    const change = [
      added.length && fill(d.added, { list: added.join(', ') }),
      removed.length && fill(d.removed, { list: removed.join(', ') }),
    ]
      .filter(Boolean)
      .join('; ');
    const uzum = asPair(c.p.uzumUrl);
    const desc = asPair(c.p.description);
    return [
      ...(setNames
        ? (['ru', 'uz'] as const).map(
            (l) =>
              nameOf(setNames[0], l) !== nameOf(setNames[1], l) &&
              fill(d.field, {
                label: l === 'ru' ? s.nameRu : s.nameUz,
                value: `${nameOf(setNames[0], l)} → ${nameOf(setNames[1], l)}`,
              }),
          )
        : []),
      hidden &&
        fill(d.field, {
          label: s.onSale,
          value: `${valueText(c, hidden[0] !== true)} → ${valueText(c, hidden[1] !== true)}`,
        }),
      price &&
        price[0] !== price[1] &&
        fill(d.price, { old: money(c, int(price[0]) ?? 0), new: money(c, int(price[1]) ?? 0) }),
      change && fill(d.composition, { list: change }),
      builderSize &&
        fill(d.field, {
          label: s.constructorSize,
          value: `${valueText(c, builderSize[0])} → ${valueText(c, builderSize[1])}`,
        }),
      desc && fill(d.field, { label: s.descriptionLabel, value: '✎' }),
      uzum &&
        uzum[0] !== uzum[1] &&
        fill(d.field, {
          label: 'Uzum',
          value: `${valueText(c, uzum[0])} → ${valueText(c, uzum[1])}`,
        }),
    ];
  },
  'sets.discovery_on_hand_changed': (c) => {
    c.take('vialMl', 'onHand', 'reason');
    const pair = asPair(c.p.onHand) ?? [null, null];
    return [
      fill(c.t.audit.detail.onHand, { old: onHandText(c, pair[0]), new: onHandText(c, pair[1]) }),
      str(c.p.reason) && fill(c.t.audit.detail.reason, { reason: str(c.p.reason)! }),
    ];
  },
  'sets.discovery_photo_uploaded': (c) => (c.take('vialMl', 'photo'), [c.t.audit.detail.photo]),

  'content.banner_created': (c) => {
    c.take('title', 'target');
    return [
      fill(c.t.audit.detail.banner, { title: str(c.p.title) ?? c.t.audit.detail.unknownName }),
      str(c.p.target) &&
        ((c.t.content.banner.targets as Record<string, string>)[String(c.p.target)] ??
          valueText(c, c.p.target)),
    ];
  },
  'content.banner_updated': (c) => {
    c.take('changed');
    return [
      targetName(c) && fill(c.t.audit.detail.banner, { title: targetName(c) ?? '' }),
      ...changedLines(c, c.p.changed),
    ];
  },
  // #62 writes `{title, slider}`; an older entry has `switchedOff` (the one-active rule)
  'content.banner_activated': (c) => {
    const d = c.t.audit.detail;
    c.take('title', 'slider');
    const name = thisBanner(c);
    const slider = bannerRefs(c.p.slider);
    const n = slider && slideOf(slider, c.e.targetId);
    return [
      n
        ? fill(d.bannerOnAt, { name, n: String(n), total: String(slider.length + 1) })
        : fill(d.bannerOn, { name }),
      slider && sliderLine(c, slider),
      ...switchedOff(c),
    ];
  },
  'content.banner_deactivated': (c) => {
    c.take('title', 'slider');
    const slider = bannerRefs(c.p.slider);
    return [
      fill(c.t.audit.detail.bannerOff, { name: thisBanner(c) }),
      slider && sliderLine(c, slider),
      ...switchedOff(c),
    ];
  },
  'content.banner_moved': (c) => {
    const d = c.t.audit.detail;
    c.take('title', 'direction', 'before', 'after');
    const name = thisBanner(c);
    const after = bannerRefs(c.p.after);
    const from = slideOf(bannerRefs(c.p.before) ?? [], c.e.targetId);
    const to = after && slideOf(after, c.e.targetId);
    const up =
      c.p.direction === 'up' || (c.p.direction === undefined && !!from && !!to && to < from);
    return [
      from && to
        ? fill(up ? d.bannerUp : d.bannerDown, { name, from: String(from), to: String(to) })
        : fill(d.banner, { title: targetName(c) ?? str(c.p.title) ?? d.unknownName }),
      after && sliderLine(c, after),
    ];
  },
  'content.banner_deleted': (c) => {
    c.take('title', 'wasActive');
    return [
      fill(c.t.audit.detail.banner, { title: str(c.p.title) ?? c.t.audit.detail.unknownName }),
      c.p.wasActive === true && c.t.audit.detail.bannerWasActive,
    ];
  },
  'content.banner_photo_uploaded': (c) => {
    c.take('photo');
    return [
      targetName(c) && fill(c.t.audit.detail.banner, { title: targetName(c) ?? '' }),
      c.t.audit.detail.photo,
    ];
  },
  'content.slogan_changed': (c) => describeTextPair(c, c.t.audit.detail.slogan),
  'content.disclaimer_changed': (c) => describeTextPair(c, c.t.audit.detail.disclaimer),
  'content.page_updated': (c) => {
    c.take('changed', 'draft');
    const draft = asPair(c.p.draft);
    return [
      ...changedLines(c, c.p.changed),
      draft &&
        fill(c.t.audit.detail.draft, {
          old: valueText(c, draft[0]),
          new: valueText(c, draft[1]),
        }),
    ];
  },

  'promo.created': (c) => {
    c.take(
      'code',
      'kind',
      'percent',
      'amount',
      'maxDiscount',
      'promoGift',
      'expiresOn',
      'minOrderTotal',
      'totalLimit',
      'perCustomerLimit',
      'newCustomersOnly',
      'appliesToMarkedDown',
      'active',
    );
    const rule = promoRule(c);
    return [
      rule
        ? fill(c.t.audit.detail.promoNew, { code: str(c.p.code) ?? '—', rule })
        : fill(c.t.audit.detail.code, { code: str(c.p.code) ?? '—' }),
    ];
  },
  'promo.updated': (c) => {
    c.take('code', 'changed');
    // a changed gift reads by its name, not as its fields
    const changed = c.p.changed;
    const gift = isRecord(changed) && Array.isArray(changed.promoGift) ? changed.promoGift : null;
    const named =
      gift && isRecord(changed)
        ? { ...changed, promoGift: gift.map((g) => giftName(c, g) ?? '—') }
        : changed;
    return [fill(c.t.audit.detail.code, { code: str(c.p.code) ?? '—' }), ...changedLines(c, named)];
  },
  'promo.deleted': (c) => (
    c.take('code'),
    [fill(c.t.audit.detail.code, { code: str(c.p.code) ?? '—' })]
  ),

  'campaign_link.created': (c) => {
    c.take('code', 'target', 'promoCode', 'source', 'sourceLabel', 'automatic');
    const d = c.t.audit.detail;
    const code = str(c.p.code) ?? '—';
    if (c.p.automatic === true)
      return [fill(d.link, { code }), fill(d.automatic, { promo: str(c.p.promoCode) ?? '—' })];
    return [
      fill(d.link, { code }),
      str(c.p.sourceLabel),
      str(c.p.promoCode) && fill(d.promoLinked, { promo: str(c.p.promoCode)! }),
    ];
  },
  'campaign_link.updated': (c) => {
    c.take('code', 'changed');
    return [
      fill(c.t.audit.detail.link, { code: str(c.p.code) ?? '—' }),
      ...changedLines(c, c.p.changed),
    ];
  },
  'campaign_link.deleted': (c) => (
    c.take('code'),
    [fill(c.t.audit.detail.link, { code: str(c.p.code) ?? '—' })]
  ),

  'broadcast.test_sent': (c) => {
    c.take('audience', 'hasImage');
    return [c.t.audit.detail.testSent];
  },
  'broadcast.sent': (c) => {
    c.take('audience', 'audienceSize', 'sender', 'hasImage', 'buttonTarget');
    const d = c.t.audit.detail;
    const audience =
      (d.audiences as Record<string, string>)[String(c.p.audience)] ?? valueText(c, c.p.audience);
    return [
      fill(d.audience, { audience }) + (c.p.hasImage === true ? `, ${d.withImage}` : ''),
      fill(d.sent, { size: String(int(c.p.audienceSize) ?? 0), sender: str(c.p.sender) ?? '—' }),
    ];
  },
};

/** A family or a note: its Russian and Uzbek names side by side. */
function dictionary(c: Ctx): string[] {
  c.take('nameRu', 'nameUz', 'aliases');
  const ru = str(c.p.nameRu);
  const uz = str(c.p.nameUz);
  if (!ru && !uz) return [];
  return [fill(c.t.audit.detail.dictionary, { ru: ru ?? '—', uz: uz ?? '—' })];
}

/**
 * The entry's details as short lines, in the language the panel is in. A setting change and the
 * shop card give none (the view prints their pair). Any key the action's describer did not read
 * follows as a «field: value» line; an action nobody described gets only those lines.
 */
export function describeAudit(t: AdminMessages, language: Language, e: AuditEntryDto): string[] {
  const used = new Set<string>(QUIET);
  const c: Ctx = {
    t,
    language,
    e,
    p: e.payload,
    take: (...keys) => keys.forEach((k) => used.add(k)),
  };
  const lines = (describers[e.action]?.(c) ?? []).filter(
    (l): l is string => typeof l === 'string' && l !== '',
  );
  // a move the owner made through Claude (ADR 0045) says so first
  if (e.payload.channel === 'mcp') {
    used.add('channel');
    lines.unshift(t.audit.detail.viaClaude);
  }
  // done by an owner inside this member's panel: the name on the entry is not who pressed
  if (e.payload.openedBy !== undefined) {
    used.add('openedBy');
    lines.unshift(t.audit.detail.byOwner);
  }
  for (const [key, value] of Object.entries(e.payload)) {
    if (used.has(key)) continue;
    lines.push(fill(t.audit.detail.field, { label: label(t, key), value: valueText(c, value) }));
  }
  return lines;
}

/** Every action this module describes: the table's keys, for the unit test that every action has a case. */
export const DESCRIBED_ACTIONS = Object.keys(describers);

/** An Uzum sale, recorded or voided: its order, day and lines, its money, the file it came from. */
function uzumSale(c: Ctx): ReturnType<Describer> {
  c.take('uzumOrder', 'soldOn', 'lines', 'revenue', 'commissionPercent', 'via', 'rows', 'reason');
  const d = c.t.audit.detail;
  const lines = Array.isArray(c.p.lines) ? c.p.lines.filter(isRecord) : [];
  const rows = Array.isArray(c.p.rows) ? c.p.rows.filter((r) => typeof r === 'number') : [];
  return [
    fill(d.uzumSale, {
      order: str(c.p.uzumOrder) ?? '—',
      date: when(c.p.soldOn, c.language) ?? '—',
      lines: lines
        .map((l) => {
          const ml = String(l.ml ?? '—');
          const item = str(l.name)
            ? `${str(l.name)} ${fill(c.t.uzum.ml, { ml })}`
            : fill(c.t.uzum.setName, { ml });
          return `${item} × ${valueText(c, l.qty)}`;
        })
        .join(', '),
    }),
    int(c.p.revenue) !== null &&
      fill(d.uzumMoney, {
        revenue: money(c, int(c.p.revenue)!),
        percent: valueText(c, c.p.commissionPercent),
      }),
    c.p.via === 'import' && fill(d.uzumImported, { rows: rows.join(', ') || '—' }),
    str(c.p.reason) && fill(d.reason, { reason: str(c.p.reason)! }),
  ];
}
