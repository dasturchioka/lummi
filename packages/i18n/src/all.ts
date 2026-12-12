import type { Language } from './language';
import { adminMessages } from './admin';
import { botMessages } from './bot';
import { clubMessages } from './club';
import { discountsMessages } from './discounts';
import { favouritesMessages } from './favourites';
import { financeMessages } from './finance';
import { holidaysMessages } from './holidays';
import { marketingSpendMessages } from './marketing-spend';
import { marketingMessages } from './marketing';
import { miniappMessages } from './miniapp';
import { ordersMessages } from './orders';
import { pickerMessages } from './picker';
import { pickerAdminMessages } from './picker-admin';
import { setsMessages } from './sets';
import { reviewsMessages } from './reviews';
import { sharedMessages } from './shared';

/**
 * Every namespace merged, for server code that needs several (the API). The Mini App and the
 * admin import their own namespace instead, so they never bundle another surface's strings.
 */
export const dictionaries = {
  ru: {
    ...sharedMessages.ru,
    ...botMessages.ru,
    ...miniappMessages.ru,
    ...ordersMessages.ru,
    ...pickerAdminMessages.ru,
    ...setsMessages.ru,
    ...discountsMessages.ru,
    ...clubMessages.ru,
    ...pickerMessages.ru,
    ...favouritesMessages.ru,
    ...marketingMessages.ru,
    ...financeMessages.ru,
    ...holidaysMessages.ru,
    ...marketingSpendMessages.ru,
    ...reviewsMessages.ru,
    ...adminMessages.ru,
  },
  uz: {
    ...sharedMessages.uz,
    ...botMessages.uz,
    ...miniappMessages.uz,
    ...ordersMessages.uz,
    ...pickerAdminMessages.uz,
    ...setsMessages.uz,
    ...discountsMessages.uz,
    ...clubMessages.uz,
    ...pickerMessages.uz,
    ...favouritesMessages.uz,
    ...marketingMessages.uz,
    ...financeMessages.uz,
    ...holidaysMessages.uz,
    ...marketingSpendMessages.uz,
    ...reviewsMessages.uz,
    ...adminMessages.uz,
  },
} satisfies Record<Language, object>;
