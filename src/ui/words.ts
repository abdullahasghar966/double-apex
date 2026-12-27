const WORDS: [string, string, string][] = [
  ['Box', 'Come in this lap. The crew is out and the tyres are ready.', 'Put your body between an opponent and the rebound.'],
  ['Drive', 'Squeeze the power down on the way out of the corner.', 'Put the ball on the floor and go straight at the rim.'],
  ['Lane', 'The pit lane. 80 km/h, and not one over.', 'The painted area. Three seconds, then get out.'],
  ['Bank', 'A tilted corner. The last one at Zandvoort leans 18 degrees.', 'Off the glass and in.'],
];

/** Each word is a block on a hinge, the same quarter turn the film makes. */
export function buildWords(still: boolean, tick: () => void): void {
  const list = document.getElementById('word-list')!;
  const side: ('track' | 'court')[] = WORDS.map(() => 'track');
  const turn = WORDS.map(() => 0);
  const blocks = WORDS.map(([w, track, court], i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'block';
    b.innerHTML = `<span class="prism"><span class="face track"><span class="word"></span><span class="sense"></span></span><span class="face court"><span class="word"></span><span class="sense"></span></span></span>`;
    b.querySelectorAll('.word').forEach((e) => (e.textContent = w));
    const s = b.querySelectorAll('.sense');
    s[0].textContent = track;
    s[1].textContent = court;
    b.addEventListener('click', () => {
      flip(i, side[i] === 'track' ? 'court' : 'track', 0);
      tick();
      sync();
    });
    li.append(b);
    list.append(li);
    return b;
  });
  const label = (i: number) => {
    const [w, track, court] = WORDS[i];
    blocks[i].setAttribute('aria-label', `${w}, on ${side[i]}: ${side[i] === 'track' ? track : court} Press to see the other meaning.`);
  };
  const flip = (i: number, to: 'track' | 'court', wait: number) => {
    if (side[i] === to) return;
    side[i] = to;
    turn[i] += to === 'court' ? 90 : -90;
    const p = blocks[i].firstElementChild as HTMLElement;
    p.style.setProperty('--wait', `${wait}ms`);
    p.style.setProperty('--turn', `${turn[i]}deg`);
    label(i);
  };
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('#words .switch button')];
  const sync = () => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(side.every((s) => s === b.dataset.side)));
  };
  WORDS.forEach((_, i) => label(i));
  for (const b of buttons)
    b.addEventListener('click', () => {
      WORDS.forEach((_, i) => flip(i, b.dataset.side as 'track' | 'court', still ? 0 : i * 90));
      tick();
      sync();
    });
}
