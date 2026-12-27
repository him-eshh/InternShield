// Resume header detection (shared by resumeModel). Rewording and tailored-line storage moved to the resume pipeline.
import { isHeadingText } from "./resumeLines";

const BULLET = /^[•\-*●▪◦‣·–]\s*/;

export function isHeader(line: string): boolean {
  const t = line.trim();
  return !BULLET.test(t) && isHeadingText(t);
}
