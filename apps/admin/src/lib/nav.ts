import type { StaffDto } from '@lummi/contracts';
import {
  BanknoteArrowDown,
  Bot,
  Boxes,
  BellRing,
  PartyPopper,
  Wallet,
  Calculator,
  Cake,
  ChartColumn,
  CircleUserRound,
  CreditCard,
  Droplet,
  Gift,
  FileText,
  House,
  Link2,
  MapPin,
  Megaphone,
  MessageSquareText,
  Package,
  ScrollText,
  ShoppingBag,
  ShoppingBasket,
  SlidersHorizontal,
  Sparkles,
  Settings,
  Store,
  Target,
  TicketPercent,
  TrendingUp,
  UserCog,
  UserPlus,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import type { AdminMessages } from './i18n';
import { fill } from './utils';

type Role = StaffDto['role'];
type NavKey = Exclude<
  keyof AdminMessages['nav'],
  'label' | 'menu' | 'close' | 'soon' | 'soonTag' | 'signOut' | 'groups' | 'general'
>;

export type NavItem = {
  key: NavKey;
  icon: LucideIcon;
  /** `null` until the ticket that builds the section sets its route; shown as "coming later". */
  href: string | null;
  roles: readonly Role[];
  /** Pages reached through this item's tabs; the item stays current on them. */
  tabs?: NavItem[];
};
type GroupKey = Exclude<keyof AdminMessages['nav']['groups'], 'departments'>;

export type NavGroup = {
  key: GroupKey;
  items: NavItem[];
  /** A caption over plain rows, instead of a collapsible header. */
  caption?: boolean;
  /** A caption over this and the collapsible groups after it. */
  heading?: 'departments';
};

const ALL: readonly Role[] = ['owner', 'manager'];
const OWNER: readonly Role[] = ['owner'];

/** The icon on each group's collapsible header. */
export const GROUP_ICONS: Record<'sales' | 'shop' | 'marketing', LucideIcon> = {
  sales: TrendingUp,
  shop: Boxes,
  marketing: Target,
};

/**
 * The panel's sections, in menu order. Roles follow ADR 0017: managers handle orders, stock and
 * BTS points; everything else is the owner's. The API guards are the real gate; this only hides
 * what a role can't open. A later ticket fills its section by setting `href`.
 */
export const NAV: NavGroup[] = [
  {
    key: 'overview',
    caption: true,
    items: [
      { key: 'home', icon: House, href: '/', roles: ALL },
      { key: 'reports', icon: ChartColumn, href: '/reports', roles: OWNER },
      { key: 'profitability', icon: Calculator, href: '/profitability', roles: OWNER },
    ],
  },
  {
    key: 'sales',
    heading: 'departments',
    items: [
      { key: 'orders', icon: ShoppingBag, href: '/orders', roles: ALL },
      { key: 'credits', icon: BanknoteArrowDown, href: '/credits', roles: ALL },
      { key: 'uzum', icon: Store, href: '/uzum', roles: ALL },
      { key: 'btsPoints', icon: MapPin, href: '/bts-points', roles: ALL },
      { key: 'customers', icon: Users, href: '/customers', roles: ALL },
      { key: 'reviews', icon: MessageSquareText, href: '/reviews', roles: ALL },
    ],
  },
  {
    key: 'shop',
    items: [
      { key: 'catalog', icon: Droplet, href: '/catalog', roles: OWNER },
      { key: 'stock', icon: Warehouse, href: '/stock', roles: ALL },
      { key: 'purchase', icon: ShoppingBasket, href: '/purchase', roles: OWNER },
      { key: 'sets', icon: Package, href: '/sets', roles: ALL },
      { key: 'content', icon: FileText, href: '/content', roles: OWNER },
    ],
  },
  {
    key: 'marketing',
    items: [
      { key: 'promoCodes', icon: TicketPercent, href: '/promo-codes', roles: OWNER },
      { key: 'campaignLinks', icon: Link2, href: '/campaign-links', roles: OWNER },
      { key: 'broadcasts', icon: Megaphone, href: '/broadcasts', roles: OWNER },
      { key: 'birthdayCoupons', icon: Cake, href: '/birthday-coupons', roles: OWNER },
      { key: 'clubCodes', icon: Gift, href: '/club-codes', roles: OWNER },
      { key: 'referrals', icon: UserPlus, href: '/referrals', roles: ALL },
      { key: 'picker', icon: Sparkles, href: '/picker', roles: OWNER },
      { key: 'holidays', icon: PartyPopper, href: '/holidays', roles: OWNER },
      { key: 'marketingSpend', icon: Wallet, href: '/marketing-spend', roles: OWNER },
      { key: 'notifications', icon: BellRing, href: '/notifications', roles: OWNER },
    ],
  },
  // apart from the day's work: the shop's settings, and every member's own account (ADR 0038)
  {
    key: 'manage',
    caption: true,
    items: [
      {
        key: 'settings',
        icon: Settings,
        href: '/settings',
        roles: OWNER,
        tabs: [
          { key: 'settings', icon: SlidersHorizontal, href: '/settings', roles: OWNER },
          { key: 'shopCard', icon: CreditCard, href: '/shop-card', roles: OWNER },
          { key: 'staff', icon: UserCog, href: '/staff', roles: OWNER },
          { key: 'audit', icon: ScrollText, href: '/audit', roles: OWNER },
          { key: 'mcp', icon: Bot, href: '/claude', roles: OWNER },
        ],
      },
      { key: 'profile', icon: CircleUserRound, href: '/profile', roles: ALL },
    ],
  },
];

/** Every page of the menu, tabbed ones included (each once). */
export const NAV_PAGES: NavItem[] = NAV.flatMap((g) => g.items).flatMap((i) => i.tabs ?? [i]);

/** Whether `item` or one of its tabs owns `pathname`. */
export function isCurrent(item: NavItem, pathname: string) {
  return (item.tabs ?? [item]).some((i) => i.href && isActive(i.href, pathname));
}

export function navFor(role: Role): NavGroup[] {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) })).filter(
    (g) => g.items.length > 0,
  );
}

/**
 * What a role opens, for the staff page: section labels straight from `NAV`, so a role change in
 * the table above shows up in the copy. Home and the member's own profile are every role's, so
 * they are left out. An owner's line is just «Полный доступ» (the full list was too long to read).
 */
export function opensFor(role: Role, t: AdminMessages): string {
  const keys = (r: Role) =>
    NAV_PAGES.filter((i) => i.roles.includes(r) && i.key !== 'home' && i.key !== 'profile').map(
      (i) => i.key,
    );
  if (role === 'owner') return t.staff.opensOwner;
  return fill(t.staff.opensManager, {
    sections: keys(role)
      .map((k) => t.nav[k])
      .join(', '),
  });
}

/** The item whose route owns `pathname` (longest prefix wins; `/` only matches itself). */
export function isActive(href: string, pathname: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}
