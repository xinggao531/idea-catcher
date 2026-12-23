// The Account picture, top right: the user's photo, or one of nine little
// trains (icons/train-1.png to train-9.png) when there isn't one.

const NAMES = ['Sunset', 'Starry night', 'Autumn', 'Lavender clouds', 'Golden', 'Neon', 'Mountain', 'Blossom', 'Moonlight'];
export const TRAINS = NAMES.map((name, i) => ({ name, src: `icons/train-${i + 1}.png` }));
const today = TRAINS[Math.floor(Math.random() * TRAINS.length)].src; // a new one each time the app opens

// An account without a photo keeps the same train on every device.
function trainFor(email) {
  let n = 0;
  for (const c of email) n = (n * 31 + c.codePointAt(0)) >>> 0;
  return TRAINS[n % TRAINS.length].src;
}

/** Where the account's picture is: their own photo, the train they picked, or their usual one. */
export const photoOf = (account) => account.photo || trainFor(account.email);

/** @param {{email: string, photo?: string}|null} account */
export function avatar(account, cls = '') {
  const el = document.createElement('span');
  el.className = `avatar ${cls}`;
  el.setAttribute('aria-hidden', 'true');
  const img = document.createElement('img');
  img.src = account ? photoOf(account) : today;
  img.alt = '';
  img.decoding = 'sync'; // no flicker when the screen is redrawn
  el.append(img);
  return el;
}
