/** A section of UI strings: same nested shape in both languages (Hinglish falls back to English per key). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Strings = { [k: string]: string | Strings };
export interface Section { en: Strings; hinglish: Strings }
