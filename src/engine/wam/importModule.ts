/** import() of an address known only at run time. Only pluginGate.ts may use it; it has checked the address. */
export const importModule = (href: string): Promise<Record<string, unknown>> =>
  import(/* @vite-ignore */ href) as Promise<Record<string, unknown>>;
