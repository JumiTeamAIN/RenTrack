import assert from 'node:assert/strict';
import { parseFoundRoomLabel, parseFoundBySuggestion, normalizeFinderName, normalizeFoundLocation, parseFoundDate, resolveFoundDate, parseFoundLocationSuggestion } from './src/lib/foundRoomLabel';

const accepted = [
  ['Room 506', '506'],
  ['Guest Room 1204', '1204'],
  ['Rm #506A', '506A'],
  ['Room No. 005', '005'],
  ['room 5-06', '5-06'],
  ['  Room A12  ', 'A12'],
];
for (const [label, roomNumber] of accepted) {
  assert.deepEqual(parseFoundRoomLabel(label), { roomNumber, locationFound: 'Guest Room ' + roomNumber });
}
for (const label of ['', undefined, null, 506, '506', 'Marie', '11/29/26', 'Model 506', 'Room 506 or 507', 'Room 506, Marie', 'Room 506\nRoom 507', 'Room unknown', 'Room 123456789', '<script>Room 506</script>']) {
  assert.deepEqual(parseFoundRoomLabel(label), { roomNumber: '', locationFound: '' });
}
console.log('PASS: 20 room-tag normalization cases');

assert.equal(parseFoundBySuggestion('Marie,', 'housekeeping_tag', 'Room 506'), 'Marie');
assert.equal(parseFoundBySuggestion('Ana María O’Neil', 'explicit_finder', ''), 'Ana María O’Neil');
assert.equal(parseFoundBySuggestion('Marie', 'none', 'Room 506'), '');
assert.equal(parseFoundBySuggestion('Marie', 'housekeeping_tag', '506'), '');
assert.equal(parseFoundBySuggestion('Guest', 'explicit_finder', 'Room 506'), '');
assert.equal(parseFoundBySuggestion('Marie 506', 'explicit_finder', 'Room 506'), '');
assert.equal(parseFoundBySuggestion('<script>Marie</script>', 'explicit_finder', 'Room 506'), '');
assert.equal(parseFoundBySuggestion('Unknown', 'explicit_finder', 'Room 506'), '');
assert.equal(parseFoundBySuggestion(undefined, 'explicit_finder', 'Room 506'), '');
console.log('PASS: 9 finder suggestion cases');

for (const value of [undefined, null, '', '   ', 'unknown', ' UNKNOWN ']) assert.equal(normalizeFinderName(value), 'Unknown');
assert.equal(normalizeFinderName(' Marie '), 'Marie');
assert.equal(normalizeFinderName('A'.repeat(130)).length, 120);
console.log('PASS: 8 finder attribution normalization cases');

for (const value of [undefined, null, '', '   ', 'unknown']) assert.equal(normalizeFoundLocation(value), 'Unknown');
assert.equal(normalizeFoundLocation(' Lobby Lounge '), 'Lobby Lounge');
assert.equal(parseFoundLocationSuggestion('Pool'), 'Pool');
assert.equal(parseFoundLocationSuggestion('Unknown'), '');
assert.equal(parseFoundLocationSuggestion('<script>'), '');
const today = '2026-11-29';
for (const value of [undefined, '', '2026-02-30', '2026-13-01', '11/29/26', '2026-11-30']) assert.equal(resolveFoundDate(value, today), today);
assert.equal(resolveFoundDate('2026-11-27', today), '2026-11-27');
assert.equal(parseFoundDate('2024-02-29'), '2024-02-29');
assert.equal(parseFoundDate('2025-02-29'), '');
console.log('PASS: found location and date defaults (18 cases)');
