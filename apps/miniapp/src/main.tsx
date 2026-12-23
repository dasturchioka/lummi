import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { campaignCodeOf, referralCodeOf } from '@lummi/contracts/constants';
import { App } from './app/App';
import { router } from './app/router';
import { session } from './lib/api';
import { applyInitialTheme } from './lib/prefs';
import { routeForStartParam, routeParts } from './lib/startapp';
import { bootTelegram, launchStartParam, telegramReady } from './lib/telegram';
import './styles/index.css';
import './styles/page-motion.css';

applyInitialTheme();

async function main() {
  await bootTelegram();

  // `startapp` -> route, once, on launch. Unknown values land on Home.
  const start = launchStartParam();
  const campaign = campaignCodeOf(start);
  const referral = referralCodeOf(start);
  if (referral && location.pathname === '/') {
    // `r_<code>`: a friend's link (ADR 0053); the shop opens on Home either way
    void import('./lib/referral').then((m) => m.openReferralLaunch(referral));
  } else if (campaign && location.pathname === '/') {
    // `l_<code>`: the API logs the open and names the target (ticket #35); loaded only for these launches
    void import('./lib/campaign').then((m) => m.openCampaignLaunch(campaign));
  } else if (start !== null && location.pathname === '/') {
    void router.navigate({ ...routeParts(routeForStartParam(start)), replace: true });
  }

  // Sign in once; every request after this carries the session. The shell does not wait for it.
  void session.start().catch(() => undefined);

  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  telegramReady();
  dispatchEvent(new Event('lummi:up')); // the opening (index.html) may lift
  void import('./lib/motion').then((m) => m.startMotion(router)).catch(() => undefined);
}

void main();
