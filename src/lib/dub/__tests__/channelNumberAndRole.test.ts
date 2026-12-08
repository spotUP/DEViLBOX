import { expect, it } from 'vitest';
import { channelNumberAndRole } from '../channelRoleLabels';

it('names a channel button by number and role, number alone without a role', () => {
  expect(channelNumberAndRole(0, null, 'percussion')).toBe('1 Drums');
  expect(channelNumberAndRole(1, null, 'bass')).toBe('2 Bass');
  expect(channelNumberAndRole(2, null, 'chord')).toBe('3 Skank');
  expect(channelNumberAndRole(3, 'lead', 'bass')).toBe('4 Lead'); // the performer's pick wins
  expect(channelNumberAndRole(4, null, 'arpeggio')).toBe('5 Arpeggio');
  expect(channelNumberAndRole(5, null, 'fx')).toBe('6 Effects');
  expect(channelNumberAndRole(6, null, undefined)).toBe('7');
  expect(channelNumberAndRole(7, null, 'empty')).toBe('8');
  expect(channelNumberAndRole(8, 'empty', 'bass')).toBe('9');
});
