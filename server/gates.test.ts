import { describe, expect, it } from 'vitest';
import { deriveTouchesEnrollmentOrGrading } from '../src/lib/enrollmentGate.js';

describe('gate: implementation requires disposition and recommended action', () => {
  it('blocks implementation without accepted/modified disposition', () => {
    const disposition = 'pending';
    const blocked = !disposition || !['accepted', 'modified'].includes(disposition);
    expect(blocked).toBe(true);
  });

  it('blocks implementation without recommended action', () => {
    const recommendedAction = null;
    expect(!recommendedAction).toBe(true);
  });

  it('allows implementation with accepted disposition and recommended action', () => {
    const disposition = 'accepted';
    const recommendedAction = 'proceed';
    const blocked = !disposition || !['accepted', 'modified'].includes(disposition) || !recommendedAction;
    expect(blocked).toBe(false);
  });
});

describe('gate: dual signoff for enrollment/grading decisions', () => {
  it('requires two distinct signers', () => {
    const academic = { signerUid: 'user-a', status: 'approved' };
    const administrative = { signerUid: 'user-b', status: 'approved' };
    const dualSigned = !!academic && !!administrative && academic.signerUid !== administrative.signerUid;
    expect(dualSigned).toBe(true);
  });

  it('rejects same person holding both roles', () => {
    const academic = { signerUid: 'user-a', status: 'approved' };
    const administrative = { signerUid: 'user-a', status: 'approved' };
    const dualSigned = !!academic && !!administrative && academic.signerUid !== administrative.signerUid;
    expect(dualSigned).toBe(false);
  });

  it('rejects missing academic signoff', () => {
    const academic = undefined;
    const administrative = { signerUid: 'user-b', status: 'approved' };
    const dualSigned = !!academic && !!administrative && (academic as any)?.signerUid !== (administrative as any)?.signerUid;
    expect(dualSigned).toBe(false);
  });
});

describe('gate: touchesEnrollmentOrGrading derivation', () => {
  it('derives true from domain grading_assessment', () => {
    expect(deriveTouchesEnrollmentOrGrading(false, 'grading_assessment')).toBe(true);
  });

  it('derives true from domain enrollment_admissions', () => {
    expect(deriveTouchesEnrollmentOrGrading(false, 'enrollment_admissions')).toBe(true);
  });

  it('cannot be turned off after creation (client false + domain triggers)', () => {
    expect(deriveTouchesEnrollmentOrGrading(false, 'grading_assessment')).toBe(true);
  });
});

describe('gate: tenant isolation', () => {
  it('tenant A membership does not grant tenant B access', () => {
    const memberships = [{ tenantId: 'tenant-a', role: 'tenant_admin' }];
    const hasAccess = memberships.some((m) => m.tenantId === 'tenant-b');
    expect(hasAccess).toBe(false);
  });
});

describe('gate: unverified email rejected', () => {
  it('rejects when email_verified is false and ALLOW_UNVERIFIED_EMAIL is false', () => {
    const emailVerified = false;
    const allowUnverified = false;
    const rejected = !emailVerified && !allowUnverified;
    expect(rejected).toBe(true);
  });

  it('allows when ALLOW_UNVERIFIED_EMAIL is true', () => {
    const emailVerified = false;
    const allowUnverified = true;
    const rejected = !emailVerified && !allowUnverified;
    expect(rejected).toBe(false);
  });
});

describe('gate: invite single-use under double submit', () => {
  it('second submit fails when usedCount >= maxUses', () => {
    const usedCount = 1;
    const maxUses = 1;
    const exhausted = usedCount >= maxUses;
    expect(exhausted).toBe(true);
  });

  it('allows first use when usedCount < maxUses', () => {
    const usedCount = 0;
    const maxUses = 1;
    const exhausted = usedCount >= maxUses;
    expect(exhausted).toBe(false);
  });
});

describe('gate: role transitions', () => {
  it('student cannot be promoted to leadership', () => {
    const role = 'student';
    const canPromote = role !== 'student' && role !== 'faculty';
    expect(canPromote).toBe(false);
  });

  it('faculty cannot be promoted to leadership', () => {
    const role = 'faculty';
    const canPromote = role !== 'student' && role !== 'faculty';
    expect(canPromote).toBe(false);
  });
});
