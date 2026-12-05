import type { Section, Strings } from "./types";
import core from "./core";
import market from "./market";
import tasks from "./tasks";
import round3 from "./round3";

// Every section is deep-merged into the base dictionaries (en.ts / hinglish.ts) by the I18nProvider.
export const SECTIONS: Section[] = [core, market, tasks, round3];
export type { Section, Strings };
