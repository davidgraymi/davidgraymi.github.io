// DOM wiring for "Rock paper scissors" (src/components/games/RockPaperScissors.astro).
// The learner's next move is computed and stored the moment a round ends, before
// you can throw again: `locked` is never touched between then and the reveal.
import { Learner, outcome, type Prediction, type Throw } from './model';

const NAMES = ['rock', 'paper', 'scissors'] as const;
const CHART_W = 300;
const CHART_H = 72;
const BAR_MAX_REM = 3.1;

export function mount(root: HTMLElement) {
  const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const $$ = <T extends Element = HTMLElement>(sel: string) => [...root.querySelectorAll<T>(sel)];
  const throwBtns = $$<HTMLButtonElement>('[data-rps-throw]');
  const bars = $$('[data-rps-bar]');
  const pcts = $$('[data-rps-pct]');
  const hands = { you: $('[data-rps-hand="you"]'), bot: $('[data-rps-hand="bot"]') };
  const statusEl = $('[data-rps-status]');
  const stat = (name: string) => $(`[data-rps-stat="${name}"]`);
  const line = $<SVGPolylineElement>('[data-rps-line]');

  let learner = new Learner();
  let locked: Prediction = learner.predict();
  let rates: number[] = [];
  let score = { you: 0, bot: 0, tie: 0 };

  function setStatus(main: string, dim = '') {
    statusEl.textContent = main;
    if (dim) {
      const span = document.createElement('span');
      span.dataset.dim = '';
      span.textContent = ` ${dim}`;
      statusEl.append(span);
    }
  }

  function showHand(el: HTMLElement, t: Throw | null, won = false) {
    el.dataset.hand = t === null ? 'hidden' : NAMES[t];
    el.toggleAttribute('data-won', won);
    // Restart the settle animation on every round.
    el.classList.remove('is-in');
    void el.offsetWidth;
    if (t !== null) el.classList.add('is-in');
  }

  /** The prediction it had locked in for the round just played. */
  function showPrediction(p: Prediction | null) {
    bars.forEach((bar, t) => {
      const v = p?.dist[t] ?? 0;
      const top = p?.top === t;
      bar.style.height = `max(3px, ${(v * BAR_MAX_REM).toFixed(3)}rem)`;
      bar.toggleAttribute('data-top', top);
      pcts[t].textContent = p ? `${Math.round(v * 100)}%` : '';
      pcts[t].toggleAttribute('data-top', top);
    });
  }

  function showScore() {
    const n = learner.rounds.length;
    stat('you').textContent = String(score.you);
    stat('tie').textContent = String(score.tie);
    stat('bot').textContent = String(score.bot);
    stat('rate').textContent = n ? `${Math.round((100 * score.bot) / n)}%` : '—';
    const x = (i: number) => (rates.length < 2 ? 0 : (i / (rates.length - 1)) * CHART_W);
    const y = (r: number) => CHART_H - r * CHART_H;
    line.setAttribute('points', rates.map((r, i) => `${x(i).toFixed(1)},${y(r).toFixed(1)}`).join(' '));
  }

  function play(you: Throw) {
    const p = locked;
    const result = outcome(you, p.move);
    learner.update({ you, bot: p.move });
    if (result === 1) score.you++;
    else if (result === -1) score.bot++;
    else score.tie++;
    rates.push(score.bot / learner.rounds.length);

    showHand(hands.you, you, result === 1);
    showHand(hands.bot, p.move, result === -1);
    throwBtns.forEach((b, t) => b.toggleAttribute('data-last', t === you));
    showPrediction(p);
    showScore();
    const verdict = result === 1 ? 'You win.' : result === -1 ? 'It wins.' : 'A tie.';
    const guess =
      Math.max(...p.dist) < 0.345
        ? 'It had nothing to go on.'
        : `It expected ${NAMES[p.top]}, ${Math.round(p.dist[p.top] * 100)}% sure.`;
    setStatus(verdict, guess);

    // Commit to the next move now, before the next throw is possible.
    locked = learner.predict();
  }

  function reset() {
    learner = new Learner();
    locked = learner.predict();
    rates = [];
    score = { you: 0, bot: 0, tie: 0 };
    showHand(hands.you, null);
    showHand(hands.bot, null);
    throwBtns.forEach((b) => b.removeAttribute('data-last'));
    showPrediction(null);
    showScore();
    setStatus('Its move is locked in.', 'Throw when you like.');
  }

  throwBtns.forEach((b, t) => b.addEventListener('click', () => play(t as Throw)));
  $('[data-rps-reset]').addEventListener('click', reset);
  // R, P and S (or 1–3) work anywhere on the page while the game is on screen.
  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || t.closest('input, textarea, select, [contenteditable], dialog[open]'))
      return;
    const rect = root.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > innerHeight) return;
    const i = Math.max('rps'.indexOf(e.key.toLowerCase()), '123'.indexOf(e.key));
    if (i < 0) return;
    e.preventDefault();
    play(i as Throw);
  });

  throwBtns.forEach((b) => (b.disabled = false));
  reset();
}
