/**
 * Key names in tutorial text follow the user's effective key scheme.
 *
 * Tutorial text writes `{key:cmdA|cmdB=fallback}`: the key bound to the first listed command that the scheme binds
 * (scheme command ids, public/keyboard-schemes/*.json), else the fallback text. Bindings come from
 * useEffectiveSchemeBindings, the same source as the shortcut sheet.
 */
const KEY_PLACEHOLDER = /\{key:([a-z0-9_|]+)=([^}]*)\}/g;

/** Replace every key placeholder in `text`; with no bindings (loading, missing file) the fallback text is used. */
export function resolveKeyPlaceholders(text: string, bindings: Record<string, string> | null): string {
  return text.replace(KEY_PLACEHOLDER, (_, commands: string, fallback: string) => {
    for (const cmd of commands.split('|')) {
      const bound = bindings && Object.keys(bindings).find((k) => bindings[k] === cmd);
      if (bound) return bound;
    }
    return fallback;
  });
}
