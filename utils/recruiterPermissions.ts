import { UserProfile } from '../types';

export type RecruiterPermissionKey =
  | 'dashboard'
  | 'postJob'
  | 'allJobs'
  | 'addCandidate'
  | 'allCandidates'
  | 'candidateResponses'
  | 'assessments'
  | 'receiptsConsent'
  | 'profile';

export interface RecruiterFeaturePermissionMeta {
  key: RecruiterPermissionKey;
  label: string;
  description: string;
  href: string;
}

export const RECRUITER_FEATURE_PERMISSIONS: RecruiterFeaturePermissionMeta[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    description: 'View recruiter dashboard overview & metrics',
    href: '/recruiter/jobs',
  },
  {
    key: 'postJob',
    label: 'Add / Post Job',
    description: 'Create and publish new job openings',
    href: '/recruiter/interview/create',
  },
  {
    key: 'allJobs',
    label: 'See All Jobs',
    description: 'View, edit, activate/deactivate jobs, overview & kanban',
    href: '/recruiter/all-jobs',
  },
  {
    key: 'addCandidate',
    label: 'Add Candidate',
    description: 'Add candidates via resume upload, manual entry, or bulk import',
    href: '/recruiter/add-candidate',
  },
  {
    key: 'allCandidates',
    label: 'See All Candidates',
    description: 'Browse all candidates, filters, masked resumes & invite candidates',
    href: '/recruiter/resume-dump',
  },
  {
    key: 'candidateResponses',
    label: 'Candidate Responses',
    description: 'Review applications, shortlist, reject, schedule interviews & export',
    href: '/recruiter/hot-leads',
  },
  {
    key: 'assessments',
    label: 'Assessments',
    description: 'Create & manage assessments and view test results',
    href: '/recruiter/tests',
  },
  {
    key: 'receiptsConsent',
    label: 'Receipts & Consent',
    description: 'View and download fee receipts and enrollment consent forms',
    href: '/recruiter/candidate-documents',
  },
  {
    key: 'profile',
    label: 'Profile & Signature',
    description: 'View profile settings, WhatsApp connection & own signature',
    href: '/profile',
  },
];

export const DEFAULT_SUB_RECRUITER_PERMISSIONS: Record<RecruiterPermissionKey, boolean> = {
  dashboard: true,
  postJob: true,
  allJobs: true,
  addCandidate: true,
  allCandidates: true,
  candidateResponses: true,
  assessments: true,
  receiptsConsent: true,
  profile: true,
};

export const isPrimaryRecruiter = (userProfile?: Partial<UserProfile> | null): boolean => {
  if (!userProfile) return false;
  return (
    !userProfile.parentRecruiterId &&
    !userProfile.isSecondary &&
    !(userProfile as any).isSubRecruiter &&
    (userProfile as any).role !== 'sub_recruiter'
  );
};

export const hasRecruiterPermission = (
  userProfile: Partial<UserProfile> | null | undefined,
  permissionKey: RecruiterPermissionKey
): boolean => {
  if (!userProfile) return false;
  if (isPrimaryRecruiter(userProfile)) return true;
  const perms = userProfile.permissions;
  if (!perms || typeof perms !== 'object') {
    // Backward compatibility for legacy sub-recruiters created before granular permissions
    return true;
  }
  return Boolean(perms[permissionKey]);
};

export const getFirstAllowedRecruiterRoute = (
  userProfile?: Partial<UserProfile> | null
): string => {
  if (!userProfile || isPrimaryRecruiter(userProfile)) return '/recruiter/jobs';
  const match = RECRUITER_FEATURE_PERMISSIONS.find((item) =>
    hasRecruiterPermission(userProfile, item.key)
  );
  return match?.href || '/profile';
};

export const getRecruiterDisplayEmail = (
  userProfile?: Partial<UserProfile> | null,
  fallbackEmail?: string | null
): string => {
  return (
    String(userProfile?.displayEmail || '').trim() ||
    String(userProfile?.email || '').trim() ||
    String(fallbackEmail || '').trim()
  );
};
