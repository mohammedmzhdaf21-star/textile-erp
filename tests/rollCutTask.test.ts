import test from 'node:test';
import assert from 'node:assert/strict';
import {
  noteWithoutRollCutMarker,
  parseRollCutMarker,
  pickShelfPiece,
  rollCutWorkTitle,
  rollToCutWhenPiecesAreGone,
} from '../src/lib/rollCutTask';

const roll = {
  id: 'roll-a',
  type: 'ROLL',
  designCode: 'a',
  quantity: 1,
  meters: '40',
  isPiecePackage: false,
};
const otherRoll = {
  id: 'roll-b',
  type: 'ROLL',
  designCode: 'b',
  quantity: 1,
  meters: '12',
  isPiecePackage: false,
};

test('asks for a cut when this design has a roll and no pieces', () => {
  const chosen = rollToCutWhenPiecesAreGone(
    [
      roll,
      otherRoll,
      { id: 'piece-b', type: 'PIECE', designCode: 'b', quantity: 3, meters: null, isPiecePackage: false },
      { id: 'gone', type: 'PIECE', designCode: 'A', quantity: 0, meters: null, isPiecePackage: false },
    ],
    'a'
  );
  assert.equal(chosen?.id, 'roll-a');
});

test('does not ask for a cut while a shelf piece of that design remains', () => {
  const chosen = rollToCutWhenPiecesAreGone(
    [roll, { id: 'piece-a', type: 'PIECE', designCode: 'a', quantity: 1, meters: null, isPiecePackage: false }],
    'a'
  );
  assert.equal(chosen, null);
});

test('a package or a remnant does not count as a shelf piece', () => {
  const chosen = rollToCutWhenPiecesAreGone(
    [
      roll,
      { id: 'pack', type: 'PIECE', designCode: 'a', quantity: 4, meters: null, isPiecePackage: true },
      { id: 'rem', type: 'REMANENT', designCode: 'a', quantity: 1, meters: '0.4', isPiecePackage: false },
    ],
    'a'
  );
  assert.equal(chosen?.id, 'roll-a');
});

test('picks the fullest roll of that design', () => {
  const chosen = rollToCutWhenPiecesAreGone(
    [
      { ...roll, id: 'short', meters: '8' },
      { ...roll, id: 'long', meters: '40' },
    ],
    'a'
  );
  assert.equal(chosen?.id, 'long');
});

test('keeps the design code together in the task title', () => {
  assert.equal(rollCutWorkTitle({ code: 1, designCode: 'a', colorName: 'Black' }), 'بڕینی تۆپ بۆ پارچە \u2066001-A · Black\u2069');
});

test('hides the stock marker from the task note', () => {
  const note = noteWithoutRollCutMarker(
    'پارچە لەسەر ڕەف نەماوە. لە تۆپی B003-001-A پارچە ببڕە.\nauto-roll-cut:3:a:black'
  );
  assert.equal(note, 'پارچە لەسەر ڕەف نەماوە. لە تۆپی B003-001-A پارچە ببڕە.');
});

test('reads the roll-cut marker from the task note', () => {
  const marker = parseRollCutMarker('پارچە ببڕە.\nauto-roll-cut:1:a:color-black;');
  assert.deepEqual(marker, { code: 1, designCode: 'a', colorId: 'color-black' });
  assert.equal(parseRollCutMarker('ئەرکێکی ئاسایی'), null);
});

test('adds a cut to the same-length piece, including quantity zero', () => {
  const pieces = [
    { id: 'stocked-other', pieceLength: 5, quantity: 2, isPiecePackage: false },
    { id: 'zero-same', pieceLength: 3, quantity: 0, isPiecePackage: false },
    { id: 'pack', pieceLength: 3, quantity: 0, isPiecePackage: true },
  ];
  assert.equal(pickShelfPiece(pieces, 3)?.id, 'zero-same');
});

test('keeps a stocked same-length piece ahead of a zero piece of another length', () => {
  const pieces = [
    { id: 'zero-other', pieceLength: 2, quantity: 0, isPiecePackage: false },
    { id: 'stocked-same', pieceLength: 4, quantity: 1, isPiecePackage: false },
  ];
  assert.equal(pickShelfPiece(pieces, 4)?.id, 'stocked-same');
});

test('uses a zero piece of this design when no piece has the cut length', () => {
  const pieces = [
    { id: 'empty-shelf', pieceLength: 3.5, quantity: 0, isPiecePackage: false },
    { id: 'other-stock', pieceLength: 6, quantity: 2, isPiecePackage: false },
  ];
  assert.equal(pickShelfPiece(pieces, 4)?.id, 'empty-shelf');
});

test('creates a new piece when every existing piece of another length still has stock', () => {
  const pieces = [{ id: 'stocked', pieceLength: 5, quantity: 2, isPiecePackage: false }];
  assert.equal(pickShelfPiece(pieces, 4), null);
});

test('does not ask for a cut when that design has no roll', () => {
  const chosen = rollToCutWhenPiecesAreGone(
    [{ id: 'gone', type: 'PIECE', designCode: 'a', quantity: 0, meters: null, isPiecePackage: false }, otherRoll],
    'a'
  );
  assert.equal(chosen, null);
});
