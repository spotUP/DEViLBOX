/** A classifier role in the Dub Deck's terms: a chord channel is the skank. */
export function toDeckRole(role: string): string {
  return role === 'chord' ? 'skank' : role;
}

/** The performer's role choices on a Dub Deck channel card. */
export const DUB_ROLE_OPTIONS = [
  { value: 'percussion', label: 'Drums' },
  { value: 'bass', label: 'Bass' },
  { value: 'lead', label: 'Lead' },
  { value: 'skank', label: 'Skank' },
  { value: 'pad', label: 'Pad' },
  { value: 'empty', label: 'Exclude' },
];

/**
 * The role table's verdict for a channel, named in the deck's words. A chord
 * channel is the skank: the skank moves target it (skankEchoThrow on 'chord',
 * riddimSection's SKANK_ROLES).
 */
export function autoRoleLabel(role: string | null): string {
  if (role == null) return '—';
  return DUB_ROLE_OPTIONS.find(o => o.value === toDeckRole(role))?.label ?? role;
}

/**
 * THE role label of a channel: the performer's pick where set, else the
 * classifier's. The tracker header chip and the Dub Deck dropdown both show it.
 */
export function channelRoleLabel(userRole: string | null | undefined, autoRole: string | null | undefined): string {
  return userRole ? (DUB_ROLE_OPTIONS.find(o => o.value === userRole)?.label ?? userRole) : autoRoleLabel(autoRole ?? null);
}

/**
 * A channel select button's text: the channel number plus its role word
 * ("1 Drums", "2 Bass"), or the number alone when the channel has no role
 * (unclassified, empty or excluded).
 */
export function channelNumberAndRole(index: number, userRole: string | null | undefined, autoRole: string | null | undefined): string {
  const role = toDeckRole(userRole || autoRole || 'empty');
  if (role === 'empty') return `${index + 1}`;
  const word = DUB_ROLE_OPTIONS.find(o => o.value === role)?.label
    ?? (role === 'fx' ? 'Effects' : role.charAt(0).toUpperCase() + role.slice(1));
  return `${index + 1} ${word}`;
}
