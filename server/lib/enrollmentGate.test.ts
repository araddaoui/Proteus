import { describe, expect, it } from 'vitest';
import { deriveTouchesEnrollmentOrGrading } from '../../src/lib/enrollmentGate.js';

describe('deriveTouchesEnrollmentOrGrading', () => {
  it('returns true when the client sends true', () => {
    expect(deriveTouchesEnrollmentOrGrading(true, 'general')).toBe(true);
  });

  it('returns true for grading_assessment even when client sends false', () => {
    expect(deriveTouchesEnrollmentOrGrading(false, 'grading_assessment')).toBe(true);
  });

  it('returns true for enrollment_admissions even when client sends false', () => {
    expect(deriveTouchesEnrollmentOrGrading(false, 'enrollment_admissions')).toBe(true);
  });

  it('returns false when client is false and domain is unrelated', () => {
    expect(deriveTouchesEnrollmentOrGrading(false, 'research')).toBe(false);
  });

  it('treats missing client value as false unless domain triggers', () => {
    expect(deriveTouchesEnrollmentOrGrading(undefined, 'research')).toBe(false);
    expect(deriveTouchesEnrollmentOrGrading(undefined, 'grading_assessment')).toBe(true);
  });

  it('normalizes domain casing and whitespace', () => {
    expect(deriveTouchesEnrollmentOrGrading(false, '  Enrollment_Admissions  ')).toBe(true);
  });
});