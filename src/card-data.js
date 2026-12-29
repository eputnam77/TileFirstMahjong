// The TileFirst practice card: written for this app. It is NOT the National
// Mah Jongg League's card, copies none of its hands, and isn't connected with it.
//
// groups: "<tile>*<how many>". Tiles:
//   F flower · N E W S winds · Rd Gr Wh dragons
//   Ax   suit A, number x      Ax+2  two higher      Am  its mirror (x and m add to 10)
//   A5   suit A, the 5         dA    suit A's dragon (Crak red, Bam green, Dot white)
// A, B and C are always different suits. x: the numbers allowed, when limited.
// closed: a concealed hand: no exposures; only the last tile may be a discard.
// Each line has 14 tiles, and no tile in two of its groups.
export const CARD = {
  name: 'TileFirst practice card',
  version: 1,
  sections: [
    { id: 'mirrors', name: 'Mirrors', about: 'Numbers that add up to 10: 1 and 9, 2 and 8, 3 and 7, 4 and 6.', lines: [
      { id: 'twin-mirrors', name: 'Twin Mirrors', points: 25, groups: 'Ax*4 Am*4 Bx*3 Bm*3', x: [1, 2, 3, 4], note: 'A number and its mirror, in two suits.' },
      { id: 'hall', name: 'Hall of Mirrors', points: 30, groups: 'F*2 Ax*4 Am*4 Bx*2 Cm*2', x: [1, 2, 3, 4], note: 'A mirrored pair of numbers in one suit, and pairs of them in the other two.' },
      { id: 'around-five', name: 'Around the Five', points: 30, groups: 'Ax*3 A5*4 Am*3 dB*4', x: [1, 2, 3, 4], note: 'Fives between two mirrors, with another suit\'s dragon.' },
      { id: 'deep-mirror', name: 'Deep Mirror', points: 45, groups: 'Ax*5 Am*5 dA*4', x: [1, 2, 3, 4], note: 'Two quints and their own dragon.' },
    ] },
    { id: 'stairs', name: 'Stairs', about: 'Numbers climbing in even steps.', lines: [
      { id: 'landing', name: 'The Landing', points: 25, groups: 'Ax*3 Ax+1*4 Ax+2*4 Ax+3*3', note: 'Four numbers in a row, one suit.' },
      { id: 'switchback', name: 'Switchback', points: 25, groups: 'F*4 Ax*3 Bx+1*4 Cx+2*3', note: 'Three numbers in a row, a new suit each step.' },
      { id: 'two-by-two', name: 'Two at a Time', points: 25, groups: 'Ax*3 Ax+2*4 Ax+4*4 dA*3', note: 'Every other number, one suit, with its dragon.' },
      { id: 'long-stride', name: 'Long Stride', points: 30, groups: 'Ax*4 Ax+3*3 Ax+6*4 dB*3', note: 'Steps of three, one suit, with another suit\'s dragon.' },
      { id: 'growing', name: 'Growing Steps', points: 40, groups: 'Ax*2 Ax+1*3 Ax+2*4 Bx+3*5', note: 'Each step is one tile bigger; the last is in another suit.' },
    ] },
    { id: 'echoes', name: 'Echoes', about: 'The same number in different suits.', lines: [
      { id: 'three-voices', name: 'Three Voices', points: 25, groups: 'F*4 Ax*3 Bx*4 Cx*3', note: 'One number in all three suits, with flowers.' },
      { id: 'duet', name: 'Dragon Duet', points: 30, groups: 'Ax*4 Bx*4 dA*3 dB*3', note: 'One number in two suits, each with its dragon.' },
      { id: 'four-winds-echo', name: 'Echo on the Wind', points: 35, groups: 'N*1 E*1 W*1 S*1 Ax*4 Bx*3 Cx*3', note: 'One of each wind, and one number in all three suits.' },
    ] },
    { id: 'compass', name: 'Compass', about: 'Built around the winds.', lines: [
      { id: 'pole-to-pole', name: 'Pole to Pole', points: 25, groups: 'N*4 S*4 Ax*3 Bx*3', note: 'North and South, with one number in two suits.' },
      { id: 'sunrise-sunset', name: 'Sunrise, Sunset', points: 25, groups: 'E*4 W*4 Ax*3 Am*3', x: [1, 2, 3, 4], note: 'East and West, with a mirrored pair of numbers.' },
      { id: 'north-east', name: 'Northeast Passage', points: 25, groups: 'N*3 E*3 F*2 Ax*3 Ax+1*3', note: 'North and East, with two numbers in a row.' },
      { id: 'south-west', name: 'Southwest Trail', points: 25, groups: 'W*3 S*3 F*2 Ax*3 Bx*3', note: 'West and South, with one number in two suits.' },
    ] },
    { id: 'dragons', name: 'Dragon\'s Den', about: 'Built around the dragons.', lines: [
      { id: 'den', name: 'The Whole Den', points: 30, groups: 'F*3 Rd*4 Gr*3 Wh*4', note: 'All three dragons, with flowers.' },
      { id: 'guarded-stair', name: 'Guarded Stair', points: 25, groups: 'dA*4 Ax*3 Ax+1*3 Ax+2*4', note: 'Three numbers in a row with their own dragon.' },
      { id: 'two-guards', name: 'Two Guards', points: 30, groups: 'dA*3 dB*3 Ax*4 Bm*4', x: [1, 2, 3, 4, 6, 7, 8, 9], note: 'Mirrored numbers in two suits, each with its dragon.' },
      { id: 'hoard', name: 'Dragon\'s Hoard', points: 45, groups: 'F*4 dA*5 Ax*5', note: 'Two quints: a number and its own dragon.' },
    ] },
    { id: 'garden', name: 'Garden', about: 'Lots of flowers.', lines: [
      { id: 'full-bloom', name: 'Full Bloom', points: 30, groups: 'F*6 Ax*4 Bm*4', x: [1, 2, 3, 4, 6, 7, 8, 9], note: 'Six flowers, and mirrored numbers in two suits.' },
      { id: 'garden-path', name: 'Garden Path', points: 30, groups: 'F*5 Ax*3 Bx+1*3 Cx+2*3', note: 'Five flowers, and three numbers in a row, a new suit each step.' },
      { id: 'bookends', name: 'Bookends', points: 45, groups: 'F*4 A1*5 A9*5', note: 'Quints of 1s and 9s in one suit.' },
    ] },
    { id: 'quiet', name: 'Quiet Hands', about: 'Concealed: nothing may be exposed, and only your last tile may be a discard.', lines: [
      { id: 'side-by-side', name: 'Side by Side', points: 35, closed: true, groups: 'F*2 Ax*3 Ax+1*3 Bx*3 Bx+1*3', note: 'The same two neighbors in two suits.' },
      { id: 'mirror-pairs', name: 'Paired Mirrors', points: 50, closed: true, groups: 'F*2 Ax*2 Am*2 Bx*2 Bm*2 Cx*2 Cm*2', x: [1, 2, 3, 4], note: 'All pairs, so no jokers.' },
      { id: 'weathervane', name: 'Weather Vane', points: 50, closed: true, groups: 'N*2 E*2 W*2 S*2 Ax*2 Bx*2 Cx*2', note: 'All pairs, so no jokers.' },
    ] },
  ],
};
