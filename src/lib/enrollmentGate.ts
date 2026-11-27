export const ENROLLMENT_GRADING_DOMAINS = ['grading_assessment', 'enrollment_admissions'] as const;

export function deriveTouchesEnrollmentOrGrading(
  clientValue: boolean | undefined | null,
  domain: string | undefined | null,
): boolean {
  if (clientValue === true) return true;
  const normalizedDomain = (domain || '').trim().toLowerCase();
  return ENROLLMENT_GRADING_DOMAINS.includes(normalizedDomain as (typeof ENROLLMENT_GRADING_DOMAINS)[number]);
}