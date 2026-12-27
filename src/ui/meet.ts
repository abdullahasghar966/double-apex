/** Kept in two pieces so that address harvesters reading the page find nothing. */
const MAIL = ['abdullah.asghar.cs', 'gmail.com'].join('@');

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers, and pages inside a frame.
    const t = document.createElement('textarea');
    t.value = text;
    t.style.cssText = 'position:fixed;opacity:0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

/** The tab turns over on the same hinge as everything else, and the address is on the clipboard. */
export function buildMeet(tick: () => void): void {
  const tab = document.getElementById('meet')!;
  const note = document.getElementById('meet-note')!;
  const back = tab.querySelector<HTMLElement>('.court')!;
  let timer = 0;
  const turn = (over: boolean) => (tab.firstElementChild as HTMLElement).style.setProperty('--turn', over ? '90deg' : '0deg');
  tab.addEventListener('click', async () => {
    const ok = await copy(MAIL);
    back.textContent = ok ? 'Email copied' : 'Here\u2019s my email';
    const a = document.createElement('a');
    a.href = `mailto:${MAIL}?subject=${encodeURIComponent('Let\u2019s book a meeting')}`;
    a.textContent = MAIL;
    note.replaceChildren(ok ? 'Paste it into your email or calendar invite: ' : 'Your browser blocked copying, so here it is: ', a);
    turn(true);
    tick();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => turn(false), 3600);
    if (!ok) getSelection()?.selectAllChildren(a);
  });
}
