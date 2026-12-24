// The app's own yes/no question. The browser's confirm() isn't used: Chrome adds
// a "Suppress dialogs" button to it, and after that every question counts as "no".

let open = false; // a double tap must not ask twice

/**
 * Asks a question. Resolves to true for `yes`, false for Cancel, Escape or going back.
 * @param {string} question
 * @param {string} yes what the button does, e.g. "Delete"
 * @param {{ detail?: string, danger?: boolean }} [options]
 */
export async function ask(question, yes, { detail = '', danger = true } = {}) {
  if (open) return false;
  open = true;
  return new Promise((resolve) => {
    const make = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });
    const box = make('dialog', 'ask', '');
    const title = make('h2', '', question);
    title.id = 'ask-title';
    box.setAttribute('aria-labelledby', title.id);
    const done = (answer) => {
      open = false;
      removeEventListener('hashchange', leave);
      box.remove();
      resolve(answer);
    };
    const leave = () => done(false);
    const no = make('button', 'secondary', 'Cancel');
    const go = make('button', `yes ${danger ? 'danger-fill' : 'primary'}`, yes);
    no.type = go.type = 'button';
    no.onclick = leave;
    go.onclick = () => done(true);
    const buttons = make('div', 'ask-buttons', '');
    buttons.append(no, go);
    box.append(title, ...(detail ? [make('p', 'muted', detail)] : []), buttons);
    box.addEventListener('cancel', (e) => {
      e.preventDefault();
      leave();
    });
    box.addEventListener('click', (e) => e.target === box && leave()); // the dimmed area around it
    addEventListener('hashchange', leave);
    document.body.append(box);
    // Keys pressed here are not for the screen behind, like Escape in the drawing pad.
    box.addEventListener('keydown', (e) => e.stopPropagation());
    box.showModal();
    no.focus({ preventScroll: true });
  });
}
