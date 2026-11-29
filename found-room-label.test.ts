import assert from 'node:assert/strict';
import { parseFoundRoomLabel } from './src/lib/foundRoomLabel';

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
