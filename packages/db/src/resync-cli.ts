import { resyncConcentrate } from './resync-concentrate';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
const done = await resyncConcentrate(url);
console.log(
  `concentrate resync: ${done.followedUl} followed the µl, ${done.densities} densities set, ${done.movesFilled} moves filled`,
);
