// Text with headings, lists, bold and italics. It is kept as plain data, never HTML:
//   [{ t: 'p' | 'h' | 'li', s: [[text, 'b' | 'i' | 'bi' | '']] }]

const BLOCKS = { P: 'p', DIV: 'p', H1: 'h', H2: 'h', H3: 'h', H4: 'h', LI: 'li' };

export const plainText = (doc) => (doc || []).map((b) => b.s.map(([t]) => t).join('')).join('\n').trim();

export function show(doc, into) {
  into.replaceChildren();
  let list = null;
  for (const { t, s } of doc || []) {
    const el = document.createElement(t === 'h' ? 'h4' : t === 'li' ? 'li' : 'p');
    for (const [text, style] of s) {
      let node = document.createTextNode(text);
      for (const [mark, tag] of [['i', 'i'], ['b', 'b']]) {
        if (!style.includes(mark)) continue;
        const wrap = document.createElement(tag);
        wrap.append(node);
        node = wrap;
      }
      el.append(node);
    }
    if (!s.length) el.append(document.createElement('br'));
    if (t === 'li') {
      if (!list) into.append((list = document.createElement('ul')));
      list.append(el);
    } else {
      list = null;
      into.append(el);
    }
  }
}

export function read(root) {
  const doc = [];
  let block = null;
  const start = (t) => doc.push((block = { t, s: [] }));
  const walk = (node, style, t) => {
    if (node.nodeType === 3) {
      if (!node.data || (!block && !node.data.trim())) return;
      if (!block) start(t);
      const last = block.s.at(-1);
      if (last && last[1] === style) last[0] += node.data;
      else block.s.push([node.data, style]);
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.tagName === 'BR') {
      if (node.parentNode.childNodes.length === 1) return; // the filler in an empty line
      block = null;
      if (node.nextSibling) start(t);
      return;
    }
    const type = BLOCKS[node.tagName];
    if (type) start(type);
    const bold = /^(B|STRONG)$/.test(node.tagName) && !style.includes('b');
    const italic = /^(I|EM)$/.test(node.tagName) && !style.includes('i');
    const next = `${bold || style.includes('b') ? 'b' : ''}${italic || style.includes('i') ? 'i' : ''}`;
    for (const child of [...node.childNodes]) walk(child, next, type || t);
    if (type) block = null;
  };
  for (const child of [...root.childNodes]) walk(child, '', 'p');
  // A line that wraps other blocks leaves an empty one in front of them.
  while (doc.length && !doc.at(-1).s.length) doc.pop();
  return doc;
}

const TOOLS = [
  ['B', 'Bold', 'bold'],
  ['I', 'Italic', 'italic'],
  ['H', 'Heading', 'formatBlock', 'h4'],
  ['•', 'List', 'insertUnorderedList'],
];

/** An editable text with its small toolbar. `onChange` gets the new data. */
export function richText(doc, { label, placeholder, onChange, onDone }) {
  const box = document.createElement('div');
  box.className = 'rich';
  const area = document.createElement('div');
  area.className = 'rich-text';
  Object.assign(area, { contentEditable: 'true', spellcheck: true });
  for (const [k, v] of Object.entries({ role: 'textbox', 'aria-multiline': 'true', 'aria-label': label, 'data-placeholder': placeholder })) area.setAttribute(k, v);
  show(doc, area);
  const mark = () => area.classList.toggle('is-empty', !area.textContent.trim() && !area.querySelector('li'));
  const changed = () => {
    mark();
    onChange(read(area));
  };
  mark();
  area.addEventListener('input', changed);
  area.addEventListener('blur', () => onDone?.());
  area.addEventListener('focus', () => document.execCommand('defaultParagraphSeparator', false, 'p'));
  // Only words come in: no styles, pictures or code from other pages.
  area.addEventListener('paste', (e) => {
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });
  area.addEventListener('drop', (e) => e.preventDefault());
  const bar = document.createElement('div');
  bar.className = 'rich-tools';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', `Format ${label}`);
  for (const [text, name, command, value] of TOOLS) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, title: name });
    b.setAttribute('aria-label', name);
    b.addEventListener('pointerdown', (e) => e.preventDefault()); // keeps the words selected
    b.addEventListener('click', () => {
      area.focus();
      const again = command === 'formatBlock' && getSelection().anchorNode?.parentElement?.closest('h4');
      document.execCommand(command, false, again ? 'p' : value);
      changed();
    });
    bar.append(b);
  }
  box.append(bar, area);
  return box;
}
