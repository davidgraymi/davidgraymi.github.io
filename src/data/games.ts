/**
 * The game catalog: one entry per game on /play. Each one gets a full-screen
 * player at /play/<slug> (src/pages/play/[game].astro maps the slug to its
 * component). The same components also stay embedded in the write-ups.
 *
 * To add a game: write the component in src/components/games/, add an entry
 * here, and map its slug in src/pages/play/[game].astro.
 */

export interface Game {
  slug: string;
  title: string;
  /** One line for the catalog card and <meta description>. */
  blurb: string;
  /** Shown in the player's "How to play" sheet, one paragraph each. */
  howTo: string[];
  /** What Easy, Medium and Hard change, for the same sheet. */
  levels: string;
  /** Short controls summary for the card, e.g. "Keyboard or touch". */
  controls: string;
  /** Rough length of one round. */
  length: string;
  /** What's on the other side of the board. */
  opponent: string;
  group: 'model' | 'quick';
  /** The write-up the game came from, if any. */
  story?: { label: string; href: string };
  /** Widest the game wants to be in the player. */
  width: 'sm' | 'md' | 'lg' | 'xl';
}

export const groups = {
  model: {
    title: 'Play against the model',
    lead: 'Each of these runs a real model or solver in your browser and shows its working. Several come from my projects.',
  },
  quick: {
    title: 'Quick games',
    lead: 'Small ones. A minute or two each, nothing to install, scores stay in this browser.',
  },
} as const;

export const games: Game[] = [
  {
    slug: 'four-in-a-row',
    title: 'Four in a row',
    blurb: 'Connect Four against my recursive thinking model. It decides how long to think, and you watch its pick change at every step.',
    howTo: [
      'Drop discs by clicking a column or pressing 1–7 (or ← → and Enter). Get four in a row across, down or diagonally before the model does.',
      'After each of your moves the model thinks in steps. The bars over the board are how much it likes each column, live. The ring fills as it gets ready to answer; when it closes, it plays.',
    ],
    levels: 'The model gets one step of thought on Easy, three on Medium, and as many as it wants on Hard. On Easy it also plays the odds instead of its best guess.',
    controls: 'Mouse, touch or keys 1–7',
    length: '3–5 min',
    opponent: 'Thinking model',
    group: 'model',
    story: { label: 'Teaching a network to think longer', href: '/blog/teaching-a-network-to-think-longer' },
    width: 'md',
  },
  {
    slug: 'reversi',
    title: 'Reversi',
    blurb: 'Trap discs to turn them over. The bot tells you how it rates every move you could make, and you can still lose.',
    howTo: [
      'Place a disc so that a straight line of the bot\'s discs is trapped between it and another of yours, in any of eight directions. Everything trapped turns over. Most discs at the end wins.',
      'Shaded squares are your legal moves. Point at one, or tap it once, to see what it would turn over; click or tap again to play. If you have no legal move, your turn is skipped.',
      'The number on a square is the final margin the bot expects if you play there. Early on, taking a lot of discs is usually bad. Corners can never be turned back.',
    ],
    levels: 'How far ahead the bot looks, and how early it starts solving the ending.',
    controls: 'Mouse, touch or keyboard',
    length: '5–10 min',
    opponent: 'Pattern evaluation',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'rock-paper-scissors',
    title: 'Rock paper scissors',
    blurb: 'It starts out guessing. Then it learns your habits, one throw at a time, and stops guessing.',
    howTo: [
      'Pick rock, paper or scissors, or press R, P or S. The model locks in its move before you throw, so it can only win by predicting you.',
      'After each round the bars show what it expected and how sure it was. The chart tracks its win rate against the one in three that luck would give it.',
      'It learns in this browser and forgets everything when you start a new game or leave the page. Playing at random is the only defense, and people are bad at random.',
    ],
    levels: 'How much it remembers. Easy only counts your throws, Medium also sees what follows your last one, and Hard looks up to four throws back.',
    controls: 'Mouse, touch or keys R, P, S',
    length: '2 min',
    opponent: 'Online learner',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'minesweeper-race',
    title: 'Minesweeper race',
    blurb: 'You and a solver clear the same board from the same opening. It never guesses, and on these boards you never have to either.',
    howTo: [
      'A number says how many mines touch that square. Open every square that isn\'t a mine before the bot does. Open a mine and you lose. The clock starts with your first move.',
      'Click or tap to open. To flag a mine, right-click, press and hold, or turn on Place flags. On a keyboard, arrow keys move, Enter opens and F flags. Opening a number that has all its flags opens the squares around it.',
      'Hint asks the solver to explain the next step on your board. Green squares are safe and amber ones are mines. The bot keeps going while you read.',
    ],
    levels: 'How fast the bot works. The boards are the same.',
    controls: 'Mouse, touch or keyboard',
    length: '1–3 min',
    opponent: 'Constraint solver',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'beat-the-bot',
    title: 'Beat the bot',
    blurb: 'Tetris against the value network from my reinforcement-learning project. Same pieces, two minutes, most lines wins.',
    howTo: [
      'You and the agent get the same pieces in the same order. After two minutes, whoever has cleared more lines wins.',
      'Arrow keys move, ↑ or X rotates, Z rotates back, ↓ soft-drops and Space hard-drops. P or Esc pauses. On a phone, use the pad under the boards.',
    ],
    levels: 'How fast the agent plays. It picks the same placements at every level.',
    controls: 'Keyboard or touch',
    length: '2 min',
    opponent: 'Neural network',
    group: 'model',
    story: { label: 'Reinforcement Learning applied to Tetris', href: '/work/tetris-rl' },
    width: 'lg',
  },
  {
    slug: 'air-hockey',
    title: 'Air hockey',
    blurb: 'First to seven against an agent that learned the game in the same physics your browser is about to run.',
    howTo: [
      'You defend the bottom. Move the mouse over the table, drag a finger anywhere on it, or use the arrow keys (or WASD). Space pauses. First to seven wins.',
      'The dashed line is where the agent expects the puck to cross its goal line, bounces included. It is one of ten numbers the network sees; change the angle late and the forecast is wrong.',
      'Its mallet has a top speed and yours is faster. A puck left on one side for seven seconds goes to the other player.',
    ],
    levels: 'How fast the agent can move its mallet. The network is the same.',
    controls: 'Mouse, touch or keyboard',
    length: '3 min',
    opponent: 'RL agent',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'draw-a-digit',
    title: 'Draw a digit',
    blurb: 'It names a digit and you draw it. A KNN classifier decides whether it counts, by its nearest MNIST neighbours.',
    howTo: [
      'Draw the digit it asks for with a mouse, finger or stylus, then pause. If the classifier can\'t read it, add to your drawing, or clear it and lose your streak.',
      'The panel shows the training digits it matched, live. Change k to see how many neighbours get a vote there; the game itself always asks five. Small k trusts the single closest match; large k lets more distant digits outvote it.',
    ],
    levels: 'How sure it has to be. On Easy your digit has to win the vote, on Medium four of the five nearest neighbours must agree, and on Hard all five.',
    controls: 'Mouse, touch or stylus',
    length: '10 s a digit',
    opponent: 'KNN classifier',
    group: 'model',
    story: { label: 'Handwritten digit recognition with weighted KNN', href: '/work/knn-digits' },
    width: 'lg',
  },
  {
    slug: 'checkers',
    title: 'Checkers',
    blurb: 'Checkers against a bot that worked out what a good position looks like by playing itself 20,000 times.',
    howTo: [
      'You play from the bottom and move first. Pick a ringed piece, then one of the dotted squares. With a keyboard, use the arrow keys and Enter.',
      'Captures are forced, and a capture that can continue has to. A man that reaches the far row becomes a king and can move backwards.',
      'The bar is how likely the bot thinks it is to win, and the line under it is what it expects next, in standard square numbers.',
    ],
    levels: 'How many moves ahead the bot looks.',
    controls: 'Mouse, touch or keyboard',
    length: '5–10 min',
    opponent: 'Learned evaluation',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'is-it-poisonous',
    title: 'Is it poisonous?',
    blurb: 'A real mushroom from the UCI dataset. Make your call, then watch an ID3 decision tree make its own.',
    howTo: [
      "You get a real specimen's 22 attributes. Decide whether it's edible or poisonous.",
      'Press E or P (or tap a button) to make your call. Then the decision tree lights up the path it took to its verdict; press N, Space or Enter for the next specimen.',
      'The tree was trained on all 8,124 specimens and gets every one of them right, so its path tells you which attributes to look at first.',
    ],
    levels: 'Easy marks the traits the tree will look at. Hard hides the one it always asks about first.',
    controls: 'Mouse, touch or keyboard',
    length: '30 s a round',
    opponent: 'Decision tree',
    group: 'model',
    story: { label: 'ID3 mushroom classification', href: '/work/id3-mushrooms' },
    width: 'xl',
  },
  {
    slug: 'dots-and-boxes',
    title: 'Dots and boxes',
    blurb: 'Draw the last side of a box and it is yours. The bot plays the opening by feel, then solves the ending exactly.',
    howTo: [
      'Take turns drawing a line between two neighboring dots. Finish the fourth side of a box and you keep it, and you have to draw again. Most boxes wins. You and the bot take turns going first.',
      'Tap or click near the gap you want. On a keyboard, arrow keys move and Enter draws.',
      'Boxes with two sides drawn link up into chains, and whoever opens a chain hands it over. Taking all but the last two boxes of a chain often wins the next one too.',
    ],
    levels: 'Easy never plans, Medium solves the ending, and Hard also works on the opening.',
    controls: 'Mouse, touch or keyboard',
    length: '3–5 min',
    opponent: 'Chain-counting search',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'route-the-robots',
    title: 'Route the robots',
    blurb: 'Draw a warehouse, place robots and goals, and race a LaCAM multi-agent path-finding solver to the shortest plan.',
    howTo: [
      'Give each robot a move by tapping a square next to it, or with the arrow keys or the pad. Then press Step, and they all move at once. No two may end on the same square or swap places.',
      'Get every robot to its goal in fewer steps than the solver. You can watch its plan, or edit the board and draw a puzzle of your own.',
    ],
    levels: 'Which puzzles you get: two robots on Easy, four on Medium, six on Hard. New game brings the next one.',
    controls: 'Mouse, touch or keyboard',
    length: '2–5 min',
    opponent: 'Search algorithm',
    group: 'model',
    story: { label: 'LaCam for Multi-Agent Path Finding', href: '/work/lacam-mapf' },
    width: 'xl',
  },
  {
    slug: 'hidden-fleet',
    title: 'Hidden fleet',
    blurb: 'Find four hidden ships before the bot finds yours. It counts every way your fleet could be lying, millions of them, before each shot.',
    howTo: [
      'Place your four ships, or shuffle until you like them. Then take turns firing at one square. Hit every square of a ship to sink it. Sink all four to win.',
      'While placing, drag a ship to move it and tap it to turn it. On a keyboard, arrow keys move the ship or the target and Enter turns or fires.',
      'The tint on your board is the chance of a ship in each square, from every layout that fits the bot\'s shots. Ships may touch.',
    ],
    levels: 'How the bot aims. Easy follows up its hits, Medium searches in a pattern, and Hard always fires where a ship is likeliest.',
    controls: 'Mouse, touch or keyboard',
    length: '3–5 min',
    opponent: 'Layout counting',
    group: 'model',
    width: 'xl',
  },
  {
    slug: 'wordlet',
    title: 'Daily Wordlet',
    blurb: 'One five-letter word a day, the same for everyone. Six guesses.',
    howTo: [
      'Guess the five-letter word in six tries. Any five letters count as a guess, just like the original.',
      'An amber tile is in the right spot; a blue one is in the word somewhere else. Type on your keyboard or tap the keys.',
      'Your board, streak and stats stay in this browser. Want endless rounds instead? The original Flutter build at /wordlet picks a new word every time.',
    ],
    levels: 'Easy gives you the first letter. On Hard, every hint has to be used in your next guess. Pick before your first guess; it is set for the day.',
    controls: 'Keyboard or touch',
    length: '3 min, once a day',
    opponent: 'Your vocabulary',
    group: 'quick',
    story: { label: 'Wordlet', href: '/work/wordlet' },
    width: 'sm',
  },
  {
    slug: 'race-2048',
    title: '2048 race',
    blurb: 'You and the bot get the same tiles in the same order, and 200 moves each. The only difference is how well you merge.',
    howTo: [
      'Slide all your tiles one way. Two equal tiles that meet become one worth double, and that is what you score. After 200 moves, or when neither of you can move, the higher score wins.',
      'Swipe on your board, or use the arrow keys or WASD. The bot makes one move for each of yours, so take your time.',
      'Each new tile has the same value for both of you and lands by the same random draw, among whichever squares each of you has empty. The bot can\'t see what is coming.',
    ],
    levels: 'How the bot picks. Easy grabs the biggest merge, Medium judges the board each slide leaves, and Hard also plays out the next two tiles.',
    controls: 'Swipe or arrow keys',
    length: '2–5 min',
    opponent: 'Expectimax search',
    group: 'model',
    width: 'xl',
  },
  {
    slug: 'reaction',
    title: 'Reaction test',
    blurb: 'Wait for amber, then hit it as fast as you can. Blue is there to fool you.',
    howTo: [
      'Click, tap or press Space to start. Wait for the panel to turn amber, then respond as fast as you can.',
      "Jump early, or at blue, and it doesn't count. The panel tracks your last time, your best and the average of five; your best is kept in this browser.",
    ],
    levels: 'Easy is only ever amber. Medium may flash blue once first, and Hard up to three times.',
    controls: 'Click, tap or Space',
    length: '30 s',
    opponent: 'The clock',
    group: 'quick',
    width: 'md',
  },
  {
    slug: 'snake-duel',
    title: 'Snake duel',
    blurb: 'Two snakes, one board, one piece of food at a time. The other snake taught itself by playing.',
    howTo: [
      'Steer with the arrow keys or WASD, or swipe on the board. Space pauses. Both snakes move at the same moment and chase the same food.',
      'Hit a wall, yourself or the other snake and you lose the round. Head-on, the longer snake wins. Eat 12 and you win outright.',
      'The bars over the board are how likely the agent thinks it is to win after each move it could make. Cut off its space and watch them fall.',
    ],
    levels: 'How fast the snakes move. On Easy the agent also stops looking a move ahead.',
    controls: 'Keyboard or swipe',
    length: '1–2 min a round',
    opponent: 'RL agent',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'lost-signal',
    title: 'Lost signal',
    blurb: "The 404 page's dodge game. Packets rain down; steer the receiver out of the way.",
    howTo: [
      'Press Space or tap the board to start. Steer with ← / → (or A / D); on a touch screen, drag across the board. Space pauses.',
      'Packets fall faster the longer you last. One hit and the signal is lost.',
    ],
    levels: 'How fast the packets fall.',
    controls: 'Keyboard or touch',
    length: '1 min',
    opponent: 'Gravity',
    group: 'quick',
    width: 'md',
  },
  {
    slug: 'cut-off',
    title: 'Cut off',
    blurb: 'Two lines that never stop growing. Wall the bot into the smaller half of the board before it does that to you.',
    howTo: [
      'Your line grows on its own and you steer it. Run into a wall, your own line or the bot\'s and you lose the round. If you both crash at once, nobody scores. First to three rounds wins.',
      'Swipe on the board, or use the arrow keys or WASD. Space pauses.',
      'The tint shows which squares each of you would reach first. The bot looks a few turns ahead for the move that leaves it the most. The bar above the board is the same count.',
    ],
    levels: "How many turns ahead the bot looks. On Easy it doesn't.",
    controls: 'Swipe or arrow keys',
    length: '2–4 min',
    opponent: 'Territory search',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'pong',
    title: 'Pong',
    blurb: 'First to seven against a 123-weight network. Pick how much training it has had.',
    howTo: [
      'You are on the left. Steer with ↑ / ↓ (or W / S), move the mouse over the court, or drag a finger up and down it. Space pauses. First to seven wins.',
      'Where the ball meets your paddle sets its angle, so aim with the edges. The network is quick to read the ball but its paddle has a speed limit, and a steep shot at the right moment beats it.',
      'The three opponents are the same network at three points in one training run. Under the court you can watch its six inputs and the action it picks, 30 times a second.',
    ],
    levels: 'How much training the network has had: 12, 60 or 500 generations.',
    controls: 'Mouse, touch or keyboard',
    length: '2–4 min',
    opponent: 'Policy network',
    group: 'model',
    width: 'md',
  },
  {
    slug: 'cornered',
    title: 'Cornered',
    blurb: 'Collect every dot before a team of pursuers shuts you in. They are slower than you, but they plan together.',
    howTo: [
      'Collect every dot in the maze to win. If a pursuer reaches you, everyone goes back to the start and you lose one of three lives. The dots you took stay taken.',
      'Swipe on the maze, or use the arrow keys or WASD. You keep going the way you last turned. Space pauses.',
      'One pursuer comes for you and the others head for the junctions you could leave through. The dashed lines are their planned routes, and the rings are where each one is going. The plan changes with every step.',
    ],
    levels: 'How many pursuers there are: two, three or four.',
    controls: 'Swipe or arrow keys',
    length: '1–3 min',
    opponent: 'LaCAM planner',
    group: 'model',
    story: { label: 'LaCam for Multi-Agent Path Finding', href: '/work/lacam-mapf' },
    width: 'md',
  },
];

export const gameBySlug = (slug: string) => games.find((g) => g.slug === slug);
