// TypeScript answers for the pattern problems by problem id, taken from the unit-test reference solutions.
import { PATTERN_PROBLEMS } from "../lib/tiers/patternProblems.ts";
import { PATTERN_RIGHT } from "../tests/tiers/patternSolutions.ts";

export const patternAnswers = Object.fromEntries(PATTERN_PROBLEMS.map((p) => [p.id, PATTERN_RIGHT[p.functionName]]));
