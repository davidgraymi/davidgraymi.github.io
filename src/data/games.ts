/**
 * The game catalog: one entry per game on /play. Each one gets a full-screen
 * player at /play/<slug> (src/pages/play/[game].astro maps the slug to its
 * component). The same components also stay embedded in the write-ups.
 *
 * Only games belong here: something to win or lose, or a score to beat. A demo
 * of a model (the digit classifier, the mushroom tree, the LaCAM solver) lives
 * in its write-up alone.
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
  /** What you see when the AI plays itself, for the same sheet. */
  watch?: string;
  /** Short controls summary for the card, e.g. "Keyboard or touch". */
  controls: string;
  /** Rough length of one round. */
  length: string;
  /** What's on the other side of the board. */
  opponent: string;
  group: 'model' | 'solo';
  /** The write-up the game came from, if any. */
  story?: { label: string; href: string };
  /** Widest the game wants to be in the player. */
  width: 'sm' | 'md' | 'lg' | 'xl';
  /** Runs in real time, so P pauses it. */
  pauses?: true;
  /** Can also be played by two people on one screen. */
  twoPlayers?: true;
  /** Letters are typed into the game (Wordlet), so full screen is Shift+F. */
  typing?: true;
}

export const groups = {
  model: {
    title: 'Play against the model',
    lead: 'Each of these runs a real model or solver in your browser and shows its working. Several come from my projects.',
  },
  solo: {
    title: 'Solo games',
    lead: 'Just you and a score to beat. Nothing to install, and scores stay in this browser.',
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
    watch: 'The model plays both colors. The bars and the ring are for whichever side is thinking.',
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
    watch: 'The bot plays both sides. The numbers are the margin the side to move expects from each square.',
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
    slug: 'minesweeper',
    title: 'Minesweeper',
    blurb: 'The three classic boards, with the bad luck taken out: every one can be finished without a guess. Race a solver if the clock isn\'t enough.',
    howTo: [
      'A number says how many mines touch that square. Open every square that isn\'t a mine. Your first square is always safe, and it starts the clock.',
      'Click or tap to open. To flag a mine, Ctrl+click (or Cmd+click on a Mac), right-click, press and hold, or turn on Place flags. On a keyboard, arrow keys move, Enter opens and M marks a mine. Opening a number that has all its flags opens the squares around it. On a phone, drag the larger boards to move around them.',
      'Hint asks the solver to explain the next step on your board. Green squares are safe and amber ones are mines. The clock keeps going while you read.',
      'Turn on Race the bot and the solver clears its own copy of the board, from the same opening. If it finishes first, you can still finish yours.',
    ],
    levels: 'The size of the board. Easy is 9×9 with 10 mines, Medium 16×16 with 40, and Hard 30×16 with 99. In a race, the bot also works faster. Each size keeps its own best time in this browser.',
    watch: "Two solvers race on copies of one board. You see the first one's, with the numbers it is reading ringed.",
    controls: 'Mouse, touch or keyboard',
    length: '1–15 min',
    opponent: 'The clock',
    group: 'solo',
    width: 'md',
  },
  {
    slug: 'mine-hunt',
    title: 'Mine hunt',
    blurb: 'Minesweeper turned around: you want the mines. Take turns on one board against a bot that works out the exact odds, or against a friend.',
    howTo: [
      'Take turns picking a square. Find a mine and you score it and go again. Find a number and the turn passes. There are 31 mines, and the first to 16 wins.',
      'A number says how many mines touch that square, and both sides can read it. So a miss next to the wrong square hands the other side a row of mines.',
      'Click or tap to pick, or use the arrow keys and Enter. Show the odds writes the chance of a mine, in percent, on every hidden square.',
      'Turn on Two players to share the screen with someone.',
    ],
    levels: 'How the bot picks. Easy reads one number at a time and overlooks things, Medium always takes the likeliest square, and Hard also weighs what a miss would give you.',
    controls: 'Mouse, touch or keyboard',
    length: '3–5 min',
    opponent: 'Exact odds',
    group: 'model',
    width: 'md',
    twoPlayers: true,
  },
  {
    slug: 'saboteur',
    title: 'Saboteur',
    blurb: '2048, except the new tiles aren\'t random. Your opponent places every one of them, and then you get to do the same back.',
    howTo: [
      'In round one you slide the tiles, as in 2048, and the bot chooses where each new tile goes. The round ends when you are stuck.',
      'In round two you swap. Tap an empty square to place a tile, a 2 or a 4, and stop the bot from beating your score.',
      'Slide with a swipe, the arrow keys or WASD. To place with a keyboard, arrow keys move between empty squares, Enter puts the tile down, and 2 and 4 choose it.',
      'Turn on Two players to share the screen with someone. Player 1 slides first.',
    ],
    levels: 'How far the bot looks ahead, on both sides of the game. Easy grabs merges and places tiles half at random. Medium plans for the next move, and Hard for the one after that too.',
    controls: 'Swipe or arrow keys',
    length: '4–8 min',
    opponent: 'Minimax search',
    group: 'model',
    width: 'md',
    twoPlayers: true,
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
    pauses: true,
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
    watch: 'The agent plays both ends. Every hit speeds the puck up until somebody misses.',
    controls: 'Mouse, touch or keyboard',
    length: '3 min',
    opponent: 'RL agent',
    group: 'model',
    width: 'md',
    pauses: true,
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
    watch: 'The bot plays both sides. The bar is the chance it gives the amber one.',
    controls: 'Mouse, touch or keyboard',
    length: '5–10 min',
    opponent: 'Learned evaluation',
    group: 'model',
    width: 'md',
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
    watch: 'The bot plays both sides.',
    controls: 'Mouse, touch or keyboard',
    length: '3–5 min',
    opponent: 'Chain-counting search',
    group: 'model',
    width: 'md',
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
    watch: 'The bot hunts both fleets, and you see all the ships. The tint is where the side to fire expects one.',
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
    watch: "A solver plays practice words, never today's. Your own board waits.",
    controls: 'Keyboard or touch',
    length: '3 min, once a day',
    opponent: 'Your vocabulary',
    group: 'solo',
    story: { label: 'Wordlet', href: '/work/wordlet' },
    width: 'sm',
    typing: true,
  },
  {
    slug: '2048',
    title: '2048',
    blurb: 'Slide, merge, and keep going. It doesn\'t stop at 2048: the game ends when nothing on the board can move.',
    howTo: [
      'Slide all the tiles one way. Two equal tiles that meet become one worth double, and that is what you score. Every slide adds a new tile, and the game ends when the board is full and nothing can merge.',
      'Swipe on the board, or use the arrow keys or WASD. U takes a move back, three times a game. Making the same move again brings the same tile.',
      'Hint (or H) asks a search to play out the next few tiles. The bars show how it rates each direction.',
      'Your game is saved in this browser, one for each size, so you can close the tab and come back to it.',
    ],
    levels: 'The size of the board. Easy is 5×5, Medium is the usual 4×4, and Hard is 3×3, where even 512 is a good game. Changing it keeps the game you were in.',
    watch: 'The search behind Hint plays until nothing can move. Your own game and best score are kept.',
    controls: 'Swipe or arrow keys',
    length: 'As long as you last',
    opponent: 'A full board',
    group: 'solo',
    width: 'md',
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
    watch: 'Two simulated players race, first to five. Each sees the panel through noise, so they can be slow, or fall for blue. Your times are kept.',
    controls: 'Click, tap or Space',
    length: '30 s',
    opponent: 'The clock',
    group: 'solo',
    width: 'md',
  },
  {
    slug: 'snake-duel',
    title: 'Snake duel',
    blurb: 'Two snakes, one board, one piece of food at a time. The other snake taught itself by playing.',
    howTo: [
      'Steer with the arrow keys or WASD, or swipe on the board. Space pauses. Both snakes move at the same moment and chase the same food.',
      'Hit a wall, yourself or the other snake and you lose the round. Head-on, the longer snake wins.',
      'The bars by the score are how likely the agent thinks it is to win after each move it could make. Cut off its space and watch them fall.',
    ],
    levels: 'How fast the snakes move, and how far the agent looks ahead: not at all on Easy, one move on Medium, several on Hard.',
    watch: 'The agent plays both snakes, round after round. In training it paid for going in circles, or the two would circle the food forever.',
    controls: 'Keyboard or swipe',
    length: '1–2 min a round',
    opponent: 'RL agent',
    group: 'model',
    width: 'md',
    pauses: true,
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
    watch: 'An autopilot steers, looking a second and a half ahead. Your best score is kept.',
    controls: 'Keyboard or touch',
    length: '1 min',
    opponent: 'Gravity',
    group: 'solo',
    width: 'md',
    pauses: true,
  },
  {
    slug: 'cut-off',
    title: 'Cut off',
    blurb: 'Two lines that never stop growing. Wall the bot into the smaller half of the board before it does that to you.',
    howTo: [
      'Your line grows on its own and you steer it. Run into a wall, your own line or the bot\'s and you lose the round. If you both crash at once, nobody scores. First to three rounds wins.',
      'Swipe on the board, or use the arrow keys or WASD. Space pauses.',
      'The tint shows which squares each of you would reach first. The bot looks a few turns ahead for the move that leaves it the most. The bar under the score is the same count.',
    ],
    levels: "How many turns ahead the bot looks. On Easy it doesn't.",
    watch: 'The bot plays both lines, from a random row each.',
    controls: 'Swipe or arrow keys',
    length: '2–4 min',
    opponent: 'Territory search',
    group: 'model',
    width: 'md',
    pauses: true,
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
    watch: 'The network plays both paddles. Every hit speeds the ball up, with no top speed, until somebody misses.',
    controls: 'Mouse, touch or keyboard',
    length: '2–4 min',
    opponent: 'Policy network',
    group: 'model',
    width: 'md',
    pauses: true,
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
    watch: 'A second AI runs the maze. It knows where the pursuers are but not what they plan.',
    controls: 'Swipe or arrow keys',
    length: '1–3 min',
    opponent: 'LaCAM planner',
    group: 'model',
    story: { label: 'LaCam for Multi-Agent Path Finding', href: '/work/lacam-mapf' },
    width: 'md',
    pauses: true,
  },
];

export const gameBySlug = (slug: string) => games.find((g) => g.slug === slug);
