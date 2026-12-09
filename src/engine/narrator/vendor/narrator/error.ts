/** What the device reports in `io_Error` rather than speaking. */
export class SpeakError extends Error {
  /** 1-based offset of the offending character, when the parser found one. */
  readonly at?: number
  // DEViLBOX: parameter property split out (erasableSyntaxOnly).
  constructor(message: string, at?: number) {
    super(message)
    this.at = at
    this.name = 'SpeakError'
  }
}

export function invalidVoice(): never {
  throw new SpeakError('invalid voice data')
}
