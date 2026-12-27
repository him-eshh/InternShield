import { describe, expect, it } from "vitest";
import { isHeader } from "@/lib/tiers/tailored";
import { lineKind } from "@/lib/tiers/resumeLines";
import { parseTextResume, docLines, sectionOf } from "@/lib/tiers/resumeModel";

const HEADINGS = [
  "EDUCATION", "Work Experience", "Skills:", "SKILLS & TOOLS", "Skills and Tools",
  "Relevant Projects", "Academic Projects", "Personal Projects", "Technical Projects",
  "Volunteer Work", "REFERENCES", "ABOUT ME", "AREAS OF EXPERTISE", "PROFESSIONAL BACKGROUND", "CAREER HIGHLIGHTS", "Extra-Curricular Activities", "Qualifications", "Licenses & Certifications",
  "Teaching Experience", "Internship Experience", "INTERNSHIP EXPERIENCE",
  "Leadership & Activities", "LEADERSHIP AND ACTIVITIES", "Campus Involvement",
  "Education & Certifications", "Work and Research Experience", "Skills, Activities & Interests",
  "Honors and Awards", "Relevant Coursework", "Community Service", "Experience:", "PROJECTS:",
  "Volunteer Experience", "DATA SCIENCE PROJECTS",
];
const NOT_HEADINGS = [
  "GOOGLE", "ACME CORP", "PYTHON, SQL, JAVA", "NEW YORK, NY", "AWS", "JANE DOE", "STUDY ABROAD",
  "Spring Boot", "Research Assistant", "Project Manager, Acme", "Teaching Assistant",
  "Software Engineering Intern", "Customer Service", "Skills: Python, SQL", "research experience",
  "team projects", "Built three class projects", "Experience with Python.",
];

describe("shared heading classifier", () => {
  it.each(HEADINGS)("%s is a heading", (line) => {
    expect(isHeader(line)).toBe(true);
    expect(lineKind(line)).toBe("heading");
  });
  it.each(NOT_HEADINGS)("%s is not a heading", (line) => {
    expect(isHeader(line)).toBe(false);
    expect(lineKind(line)).toBe("text");
  });
  it("splits Experience from Projects and ignores an all-caps company line", () => {
    const doc = parseTextResume("Work Experience\nGOOGLE\n- Wrote tests for one service.\nAcademic Projects\n- Built a club website.");
    const [work, project] = docLines(doc).filter((l) => l.kind === "bullet");
    expect(sectionOf(doc, work.id)?.heading).toBe("Work Experience");
    expect(sectionOf(doc, project.id)?.heading).toBe("Academic Projects");
  });
});
