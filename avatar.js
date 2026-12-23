// The Account picture, top right: the user's photo, or one of nine little
// trains (icons/train-1.png to train-9.png) when there isn't one.

const TRAINS = 9;
const today = 1 + Math.floor(Math.random() * TRAINS); // a new one each time the app opens

// An account without a photo keeps the same train on every device.
function trainFor(email) {
  let n = 0;
  for (const c of email) n = (n * 31 + c.codePointAt(0)) >>> 0;
  return 1 + (n % TRAINS);
}

/** @param {{email: string, photo?: string}|null} account */
export function avatar(account, cls = '') {
  const el = document.createElement('span');
  el.className = `avatar ${cls}`;
  el.setAttribute('aria-hidden', 'true');
  const img = document.createElement('img');
  img.src = account?.photo || `icons/train-${account ? trainFor(account.email) : today}.png`;
  img.alt = '';
  img.decoding = 'sync'; // no flicker when the screen is redrawn
  el.append(img);
  return el;
}
