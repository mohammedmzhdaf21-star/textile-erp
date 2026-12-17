import test from 'node:test';
import assert from 'node:assert/strict';
import { noteWithoutRollCutMarker, rollCutWorkTitle, rollToCutWhenPiecesAreGone } from '../src/lib/rollCutTask';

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

test('does not ask for a cut when that design has no roll', () => {
  const chosen = rollToCutWhenPiecesAreGone(
    [{ id: 'gone', type: 'PIECE', designCode: 'a', quantity: 0, meters: null, isPiecePackage: false }, otherRoll],
    'a'
  );
  assert.equal(chosen, null);
});
