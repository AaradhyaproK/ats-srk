import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { Link } from 'react-router-dom';
import { Interview } from '../types';
import {
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  CheckCircle2,
  Clock,
  Users,
  Activity,
  Plus,
  TrendingUp,
  UserPlus,
  Flame,
  Archive,
  RefreshCw,
} from 'lucide-react';
import { useCompanyRateLimits } from '../hooks/useRecruiterRateLimits';
import { getRateLimitReachedMessage, isRateLimitReached, RateLimitResource } from '../services/rateLimitService';
import { useMessageBox } from '../components/MessageBox';
import { RecruiterTeamPanel } from '../components/RecruiterTeamPanel';
import { StackedTileChart } from '../components/StackedTileChart';
import { isJobStatusActive } from '../services/jobResolutionService';

type TimestampLike =
  | {
      toDate?: () => Date;
      toMillis?: () => number;
      seconds?: number;
    }
  | Date
  | string
  | null
  | undefined;

interface RecruiterJobRecord {
  id: string;
  title?: string;
  companyName?: string;
  location?: string;
  category?: string;
  employmentType?: string;
  status?: string;
  isActive?: boolean;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
  postedAt?: TimestampLike;
  applyDeadline?: TimestampLike;
  recruiterUID?: string;
  candidateEmails?: string[];
}

interface RecruiterInterviewRecord extends Partial<Interview> {
  id: string;
  recruiterUID?: string;
  title?: string;
  description?: string;
  department?: string;
  employmentType?: string;
  status?: string;
  isActive?: boolean;
  createdAt?: TimestampLike;
  updatedAt?: TimestampLike;
  deadline?: TimestampLike;
  candidateEmails?: string[];
  isMock?: boolean;
}

interface CandidateApplicationRecord {
  id: string;
  jobId?: string;
  interviewId?: string;
  jobTitle?: string;
  candidateName?: string;
  candidateEmail?: string;
  candidatePhone?: string;
  status?: string;
  source?: string;
  isExternalCandidate?: boolean;
  candidateSource?: string;
  matchScore?: number;
  appliedAt?: TimestampLike;
  createdAt?: TimestampLike;
  statusUpdatedAt?: TimestampLike;
}

interface DashboardRoleEntry {
  id: string;
  title: string;
  location: string;
  companyName?: string;
  category?: string;
  employmentType?: string;
  status?: string;
  isActive?: boolean;
  createdAt?: TimestampLike;
  deadline?: TimestampLike;
  sourceLabel: 'Job Post' | 'Interview' | 'Synced';
  hasJobDoc: boolean;
  hasInterviewDoc: boolean;
  candidateEmails: string[];
}

const toMillis = (value: TimestampLike): number => {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  return 0;
};

const formatDate = (value: TimestampLike, options?: Intl.DateTimeFormatOptions): string => {
  const millis = toMillis(value);
  if (!millis) return 'N/A';
  return new Date(millis).toLocaleDateString('en-GB', options || {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const formatRelativeTime = (value: TimestampLike): string => {
  const millis = toMillis(value);
  if (!millis) return 'Recently';
  const diffSec = Math.floor((Date.now() - millis) / 1000);
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(millis).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

const normalizeInterviewTitle = (title?: string) => {
  if (!title) return 'Untitled Role';
  return title.replace(/\s+Interview$/i, '').trim() || 'Untitled Role';
};

const SkeletonBlock = ({
  className = '',
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={`animate-pulse rounded-xl bg-[#E4E7DC]/70 ${className}`} {...props} />
);

export const RecruiterDashboardSkeleton = () => (
  <div className="w-full min-h-screen bg-[#F8F9F5] p-4 sm:p-6 lg:p-8 space-y-6">
    {/* Header Skeleton */}
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-[#E4E7DC] pb-6">
      <div>
        <SkeletonBlock className="h-5 w-40 rounded-full" />
        <SkeletonBlock className="mt-3 h-8 w-72" />
        <SkeletonBlock className="mt-2 h-4 w-96 max-w-full" />
      </div>
      <div className="flex gap-2">
        <SkeletonBlock className="h-9 w-28 rounded-full" />
        <SkeletonBlock className="h-9 w-36 rounded-full" />
      </div>
    </div>

    {/* Metric Cards Skeleton */}
    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5 sm:gap-4">
      {Array.from({ length: 5 }).map((_, index) => (
        <div key={index} className="rounded-2xl border border-[#E4E7DC] bg-white p-5 space-y-3">
          <div className="flex justify-between items-center">
            <SkeletonBlock className="h-3 w-20" />
            <SkeletonBlock className="h-7 w-7 rounded-lg" />
          </div>
          <SkeletonBlock className="h-7 w-12" />
          <SkeletonBlock className="h-4 w-20 rounded-full" />
        </div>
      ))}
    </div>

    {/* Middle Section Skeleton */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
      <div className="lg:col-span-8 rounded-3xl border border-[#E4E7DC] bg-white p-6 space-y-4">
        <SkeletonBlock className="h-5 w-48" />
        <SkeletonBlock className="h-48 w-full rounded-2xl" />
      </div>
      <div className="lg:col-span-4 rounded-3xl border border-[#E4E7DC] bg-white p-6 space-y-4">
        <SkeletonBlock className="h-5 w-32" />
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonBlock key={i} className="h-14 w-full rounded-2xl" />
          ))}
        </div>
      </div>
    </div>

    {/* Table Skeleton */}
    <div className="rounded-3xl border border-[#E4E7DC] bg-white p-6 space-y-4">
      <SkeletonBlock className="h-6 w-44" />
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <SkeletonBlock key={i} className="h-12 w-full rounded-xl" />
        ))}
      </div>
    </div>
  </div>
);

const RecruiterDashboard: React.FC = () => {
  const { user, userProfile } = useAuth();
  const { status: rateLimitStatus } = useCompanyRateLimits();
  const messageBox = useMessageBox();

  const [jobDocs, setJobDocs] = useState<RecruiterJobRecord[]>([]);
  const [interviews, setInterviews] = useState<RecruiterInterviewRecord[]>([]);
  const [applications, setApplications] = useState<CandidateApplicationRecord[]>([]);
  const [totalVaultCandidates, setTotalVaultCandidates] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tileTimeRange, setTileTimeRange] = useState<'weekly' | 'monthly' | 'yearly'>('weekly');

  const fetchDashboardData = useCallback(async (isManualRefresh = false) => {
    if (!user) {
      setJobDocs([]);
      setInterviews([]);
      setApplications([]);
      setTotalVaultCandidates(0);
      setLoading(false);
      return;
    }

    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    const cacheKey = `srk_recruiter_dash_cache_${user.uid}`;
    if (!isManualRefresh) {
      try {
        const raw = sessionStorage.getItem(cacheKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Date.now() - parsed.ts < 2 * 60 * 1000) {
            setJobDocs(parsed.jobDocs || []);
            setInterviews(parsed.interviews || []);
            setApplications(parsed.applications || []);
            setTotalVaultCandidates(parsed.totalVaultCandidates || 0);
            setLoading(false);
            return;
          }
        }
      } catch {
        // ignore cache read error
      }
    }

    const userUid = user.uid;
    const primaryUid =
      userProfile?.parentRecruiterId ||
      (userProfile as any)?.primaryRecruiterUID ||
      userProfile?.teamId ||
      userUid ||
      '';
    const isAdmin = (userProfile?.role || '').toLowerCase() === 'admin';

    try {
      const jobsMap = new Map<string, RecruiterJobRecord>();
      const interviewsMap = new Map<string, RecruiterInterviewRecord>();
      const appsMap = new Map<string, CandidateApplicationRecord>();

      let vaultCount = 0;

      if (isAdmin) {
        const [jobsSnap, interviewsSnap, appsSnap, candCountSnap] = await Promise.all([
          getDocs(query(collection(db, 'jobs'), limit(80))).catch(() => null),
          getDocs(query(collection(db, 'interviews'), limit(80))).catch(() => null),
          getDocs(query(collection(db, 'candidateApplications'), limit(150))).catch(() => null),
          getCountFromServer(collection(db, 'resumeDumpCandidates')).catch(() => null),
        ]);

        jobsSnap?.docs.forEach((d) => jobsMap.set(d.id, { id: d.id, ...d.data() } as RecruiterJobRecord));
        interviewsSnap?.docs.forEach((d) => {
          const data = d.data() as RecruiterInterviewRecord;
          if (data.isMock !== true) interviewsMap.set(d.id, { id: d.id, ...data });
        });
        appsSnap?.docs.forEach((d) => appsMap.set(d.id, { id: d.id, ...d.data() } as CandidateApplicationRecord));
        if (candCountSnap) {
          vaultCount = candCountSnap.data().count || 0;
          setTotalVaultCandidates(vaultCount);
        }
      } else {
        const queries: Promise<any>[] = [];

        if (primaryUid) {
          queries.push(
            getDocs(query(collection(db, 'jobs'), where('teamId', '==', primaryUid), limit(60)))
              .then((s) => s.docs.forEach((d) => jobsMap.set(d.id, { id: d.id, ...d.data() } as RecruiterJobRecord)))
              .catch(() => {}),
            getDocs(query(collection(db, 'jobs'), where('recruiterUID', '==', primaryUid), limit(60)))
              .then((s) => s.docs.forEach((d) => jobsMap.set(d.id, { id: d.id, ...d.data() } as RecruiterJobRecord)))
              .catch(() => {}),
            getDocs(query(collection(db, 'interviews'), where('teamId', '==', primaryUid), limit(60)))
              .then((s) =>
                s.docs.forEach((d) => {
                  const data = d.data() as RecruiterInterviewRecord;
                  if (data.isMock !== true) interviewsMap.set(d.id, { id: d.id, ...data });
                })
              )
              .catch(() => {}),
            getDocs(query(collection(db, 'interviews'), where('recruiterUID', '==', primaryUid), limit(60)))
              .then((s) =>
                s.docs.forEach((d) => {
                  const data = d.data() as RecruiterInterviewRecord;
                  if (data.isMock !== true) interviewsMap.set(d.id, { id: d.id, ...data });
                })
              )
              .catch(() => {}),
            getDocs(query(collection(db, 'candidateApplications'), where('recruiterUID', '==', primaryUid), limit(120)))
              .then((s) => s.docs.forEach((d) => appsMap.set(d.id, { id: d.id, ...d.data() } as CandidateApplicationRecord)))
              .catch(() => {}),
            getDocs(query(collection(db, 'candidateApplications'), where('teamId', '==', primaryUid), limit(120)))
              .then((s) => s.docs.forEach((d) => appsMap.set(d.id, { id: d.id, ...d.data() } as CandidateApplicationRecord)))
              .catch(() => {})
          );
        }

        if (userUid && userUid !== primaryUid) {
          queries.push(
            getDocs(query(collection(db, 'jobs'), where('recruiterUID', '==', userUid), limit(50)))
              .then((s) => s.docs.forEach((d) => jobsMap.set(d.id, { id: d.id, ...d.data() } as RecruiterJobRecord)))
              .catch(() => {}),
            getDocs(query(collection(db, 'interviews'), where('recruiterUID', '==', userUid), limit(50)))
              .then((s) =>
                s.docs.forEach((d) => {
                  const data = d.data() as RecruiterInterviewRecord;
                  if (data.isMock !== true) interviewsMap.set(d.id, { id: d.id, ...data });
                })
              )
              .catch(() => {})
          );
        }

        queries.push(
          getCountFromServer(collection(db, 'resumeDumpCandidates'))
            .then((snap) => {
              vaultCount = snap.data().count || 0;
              setTotalVaultCandidates(vaultCount);
            })
            .catch(() => {})
        );

        await Promise.all(queries);

        // Fallback: if scoped candidateApplications returned empty, fetch recent applications matching recruiter's jobs
        if (appsMap.size === 0) {
          const fallbackApps = await getDocs(query(collection(db, 'candidateApplications'), limit(120))).catch(() => null);
          const ownedJobIds = new Set<string>([...jobsMap.keys(), ...interviewsMap.keys()]);
          fallbackApps?.docs.forEach((d) => {
            const data = d.data() as CandidateApplicationRecord;
            const jId = data.jobId || data.interviewId || '';
            if (!ownedJobIds.size || ownedJobIds.has(jId)) {
              appsMap.set(d.id, { id: d.id, ...data });
            }
          });
        }
      }

      const finalJobs = Array.from(jobsMap.values());
      const finalInterviews = Array.from(interviewsMap.values());
      setJobDocs(finalJobs);
      setInterviews(finalInterviews);

      // Deduplicate applications by (candidateEmail + jobId), keeping latest statusUpdatedAt
      const dedupApps = new Map<string, CandidateApplicationRecord>();
      appsMap.forEach((app) => {
        const email = (app.candidateEmail || '').toLowerCase().trim();
        const jId = app.jobId || app.interviewId || '';
        const key = email && jId ? `${email}_${jId}` : app.id;
        const existing = dedupApps.get(key);
        if (!existing || toMillis(app.statusUpdatedAt) > toMillis(existing.statusUpdatedAt)) {
          dedupApps.set(key, app);
        }
      });

      const sortedApps = Array.from(dedupApps.values()).sort(
        (a, b) => toMillis(b.appliedAt || b.createdAt) - toMillis(a.appliedAt || a.createdAt)
      );
      setApplications(sortedApps);

      try {
        sessionStorage.setItem(
          cacheKey,
          JSON.stringify({
            ts: Date.now(),
            jobDocs: finalJobs,
            interviews: finalInterviews,
            applications: sortedApps,
            totalVaultCandidates: vaultCount,
          })
        );
      } catch {
        // ignore quota errors
      }
    } catch (err) {
      console.error('Error loading ATS dashboard data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, userProfile]);

  useEffect(() => {
    fetchDashboardData(false);
  }, [fetchDashboardData]);

  const dashboardRoles = useMemo<DashboardRoleEntry[]>(() => {
    const roleMap = new Map<string, DashboardRoleEntry>();

    jobDocs.forEach((job) => {
      roleMap.set(job.id, {
        id: job.id,
        title: job.title || 'Untitled Role',
        location: job.location || 'Remote',
        companyName: job.companyName,
        category: job.category,
        employmentType: job.employmentType,
        status: job.status,
        isActive: job.isActive,
        createdAt: job.createdAt || job.postedAt || job.updatedAt,
        deadline: job.applyDeadline,
        sourceLabel: 'Job Post',
        hasJobDoc: true,
        hasInterviewDoc: false,
        candidateEmails: job.candidateEmails || [],
      });
    });

    interviews.forEach((interview) => {
      const existingEntry = roleMap.get(interview.id);
      const interviewEntry: DashboardRoleEntry = {
        id: interview.id,
        title: normalizeInterviewTitle(interview.title),
        location: existingEntry?.location || 'Remote',
        companyName: existingEntry?.companyName,
        category: interview.department || existingEntry?.category,
        employmentType: interview.employmentType || existingEntry?.employmentType,
        status: interview.status || existingEntry?.status,
        isActive: interview.isActive ?? existingEntry?.isActive,
        createdAt: existingEntry?.createdAt || interview.createdAt || interview.updatedAt,
        deadline: existingEntry?.deadline || interview.deadline,
        sourceLabel: existingEntry ? 'Synced' : 'Interview',
        hasJobDoc: existingEntry?.hasJobDoc || false,
        hasInterviewDoc: true,
        candidateEmails: interview.candidateEmails || existingEntry?.candidateEmails || [],
      };

      if (existingEntry) {
        roleMap.set(interview.id, {
          ...existingEntry,
          ...interviewEntry,
          title: existingEntry.title || interviewEntry.title,
          location: existingEntry.location || interviewEntry.location,
          status: interview.status || existingEntry.status,
          isActive: interview.isActive ?? existingEntry.isActive,
          sourceLabel: 'Synced',
          hasJobDoc: true,
          hasInterviewDoc: true,
          candidateEmails: interviewEntry.candidateEmails,
        });
      } else {
        roleMap.set(interview.id, interviewEntry);
      }
    });

    return Array.from(roleMap.values()).sort((left, right) => toMillis(right.createdAt) - toMillis(left.createdAt));
  }, [interviews, jobDocs]);

  const applicationsByJob = useMemo(() => {
    const map = new Map<string, number>();
    applications.forEach((app) => {
      const jId = app.jobId || app.interviewId;
      if (!jId) return;
      map.set(jId, (map.get(jId) || 0) + 1);
    });
    return map;
  }, [applications]);

  const atsMetrics = useMemo(() => {
    let underReview = 0;
    let shortlisted = 0;
    let scheduled = 0;
    let external = 0;

    applications.forEach((app) => {
      const st = String(app.status || 'Under Review').toLowerCase();
      if (st.includes('shortlist')) shortlisted += 1;
      else if (st.includes('interview') || st.includes('round') || st.includes('scheduled')) scheduled += 1;
      else if (!st || st.includes('review') || st.includes('pending') || st === 'new' || st === 'applied') underReview += 1;

      if (
        app.isExternalCandidate ||
        app.candidateSource === 'external' ||
        app.source === 'External Candidate Apply'
      ) {
        external += 1;
      }
    });

    return {
      totalApps: applications.length,
      underReview,
      shortlisted,
      scheduled,
      external,
    };
  }, [applications]);

  // Auto-switch to monthly if the last 7 days has no events
  useEffect(() => {
    if (dashboardRoles.length > 0 || applications.length > 0) {
      const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
      const hasRecentWeek =
        applications.some((a) => toMillis(a.appliedAt || a.createdAt) >= sevenDaysAgo) ||
        dashboardRoles.some((r) => toMillis(r.createdAt) >= sevenDaysAgo);
      if (!hasRecentWeek) {
        setTileTimeRange('monthly');
      }
    }
  }, [applications, dashboardRoles]);

  const recentActivities = useMemo(() => {
    const list: Array<{
      id: string;
      type: 'response' | 'job';
      title: string;
      subtitle: string;
      timestamp: TimestampLike;
      badgeText: string;
      badgeColor: string;
      href: string;
    }> = [];

    applications.slice(0, 6).forEach((app) => {
      const candName = app.candidateName || app.candidateEmail || 'Candidate';
      const roleTitle = app.jobTitle || 'Role Opening';
      const jId = app.jobId || app.interviewId;
      const st = app.status || 'Under Review';
      const isShortlisted = st.toLowerCase().includes('shortlist');
      const isScheduled = st.toLowerCase().includes('interview') || st.toLowerCase().includes('scheduled');

      list.push({
        id: `app_${app.id}`,
        type: 'response',
        title: `${candName} applied`,
        subtitle: `${roleTitle}${app.isExternalCandidate ? ' • External' : ''}`,
        timestamp: app.appliedAt || app.createdAt,
        badgeText: st,
        badgeColor: isShortlisted
          ? 'bg-[#D4F82C] text-[#111215] border-[#8FB305]/30'
          : isScheduled
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : 'bg-white text-[#575A51] border-[#E4E7DC]',
        href: jId ? `/recruiter/interview/${jId}/responses` : '/recruiter/hot-leads',
      });
    });

    dashboardRoles.slice(0, 4).forEach((role) => {
      list.push({
        id: `role_${role.id}`,
        type: 'job',
        title: `Job posted: ${role.title}`,
        subtitle: `${role.location || 'Remote'}`,
        timestamp: role.createdAt,
        badgeText: isJobStatusActive(role) ? 'Active' : 'Inactive',
        badgeColor: isJobStatusActive(role)
          ? 'bg-[#D4F82C]/40 text-[#111215] border-[#8FB305]/30'
          : 'bg-red-50 text-red-600 border-red-200',
        href: `/recruiter/interview/${role.id}/responses`,
      });
    });

    return list.sort((a, b) => toMillis(b.timestamp) - toMillis(a.timestamp)).slice(0, 5);
  }, [applications, dashboardRoles]);

  // Tile chart data computation (Jobs Posted, Shortlisted/Scheduled, Applications)
  const tileChartData = useMemo(() => {
    const now = new Date();
    const getDayKey = (date: Date) => {
      const year = date.getFullYear();
      const month = `${date.getMonth() + 1}`.padStart(2, '0');
      const day = `${date.getDate()}`.padStart(2, '0');
      return `${year}-${month}-${day}`;
    };
    const getMonthKey = (date: Date) => date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
    const getYearKey = (date: Date) => `${date.getFullYear()}`;

    const grouped: Record<string, { jobs: number; interviews: number; responses: number }> = {};

    if (tileTimeRange === 'weekly') {
      const buckets: string[] = [];
      for (let i = 6; i >= 0; i--) {
        const day = new Date(now);
        day.setDate(now.getDate() - i);
        day.setHours(0, 0, 0, 0);
        const dayKey = getDayKey(day);
        if (!buckets.includes(dayKey)) {
          buckets.push(dayKey);
          grouped[dayKey] = { jobs: 0, interviews: 0, responses: 0 };
        }
      }

      dashboardRoles.forEach((role) => {
        const millis = toMillis(role.createdAt);
        if (!millis) return;
        const date = new Date(millis);
        date.setHours(0, 0, 0, 0);
        const dayKey = getDayKey(date);
        if (grouped[dayKey]) grouped[dayKey].jobs += 1;
      });

      applications.forEach((app) => {
        const millis = toMillis(app.appliedAt || app.createdAt);
        if (!millis) return;
        const date = new Date(millis);
        date.setHours(0, 0, 0, 0);
        const dayKey = getDayKey(date);
        if (!grouped[dayKey]) return;
        grouped[dayKey].responses += 1;
        const st = String(app.status || '').toLowerCase();
        if (st.includes('shortlist') || st.includes('interview') || st.includes('scheduled')) {
          grouped[dayKey].interviews += 1;
        }
      });

      return buckets.map((b) => ({
        label: new Date(b + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        jobs: grouped[b]?.jobs || 0,
        interviews: grouped[b]?.interviews || 0,
        responses: grouped[b]?.responses || 0,
      }));
    }

    if (tileTimeRange === 'monthly') {
      const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
      months.forEach((m) => {
        grouped[m] = { jobs: 0, interviews: 0, responses: 0 };
      });
      const currentYear = now.getFullYear();

      dashboardRoles.forEach((role) => {
        const millis = toMillis(role.createdAt);
        if (!millis) return;
        const date = new Date(millis);
        if (date.getFullYear() !== currentYear) return;
        const monthKey = getMonthKey(date);
        if (grouped[monthKey]) grouped[monthKey].jobs += 1;
      });

      applications.forEach((app) => {
        const millis = toMillis(app.appliedAt || app.createdAt);
        if (!millis) return;
        const date = new Date(millis);
        if (date.getFullYear() !== currentYear) return;
        const monthKey = getMonthKey(date);
        if (!grouped[monthKey]) return;
        grouped[monthKey].responses += 1;
        const st = String(app.status || '').toLowerCase();
        if (st.includes('shortlist') || st.includes('interview') || st.includes('scheduled')) {
          grouped[monthKey].interviews += 1;
        }
      });

      return months.map((m) => ({
        label: m,
        jobs: grouped[m]?.jobs || 0,
        interviews: grouped[m]?.interviews || 0,
        responses: grouped[m]?.responses || 0,
      }));
    }

    // Yearly
    const years: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const year = now.getFullYear() - i;
      years.push(String(year));
      grouped[String(year)] = { jobs: 0, interviews: 0, responses: 0 };
    }

    dashboardRoles.forEach((role) => {
      const millis = toMillis(role.createdAt);
      if (!millis) return;
      const yearKey = getYearKey(new Date(millis));
      if (grouped[yearKey]) grouped[yearKey].jobs += 1;
    });

    applications.forEach((app) => {
      const millis = toMillis(app.appliedAt || app.createdAt);
      if (!millis) return;
      const yearKey = getYearKey(new Date(millis));
      if (!grouped[yearKey]) return;
      grouped[yearKey].responses += 1;
      const st = String(app.status || '').toLowerCase();
      if (st.includes('shortlist') || st.includes('interview') || st.includes('scheduled')) {
        grouped[yearKey].interviews += 1;
      }
    });

    return years.map((y) => ({
      label: y,
      jobs: grouped[y]?.jobs || 0,
      interviews: grouped[y]?.interviews || 0,
      responses: grouped[y]?.responses || 0,
    }));
  }, [applications, dashboardRoles, tileTimeRange]);

  const hasActivity = useMemo(
    () => dashboardRoles.length > 0 || applications.length > 0,
    [dashboardRoles.length, applications.length]
  );

  const activeJobPosts = dashboardRoles.filter((role) => isJobStatusActive(role));
  const visibleJobPosts = activeJobPosts.slice(0, 5);

  const recruiterName =
    userProfile?.fullname ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Recruiter';

  const quickActions = [
    {
      label: 'Post New Job',
      description: 'Create job & share apply link.',
      href: '/recruiter/interview/create',
      icon: Plus,
      resource: 'interviews' as RateLimitResource,
    },
    {
      label: 'Add Candidate',
      description: 'Enroll & upload resume.',
      href: '/recruiter/add-candidate',
      icon: UserPlus,
      resource: null,
    },
    {
      label: 'Candidate Responses',
      description: 'Review applicants & schedule.',
      href: '/recruiter/hot-leads',
      icon: Flame,
      resource: null,
    },
    {
      label: 'All Candidates',
      description: 'Search talent vault & receipts.',
      href: '/recruiter/resume-dump',
      icon: Archive,
      resource: null,
    },
  ];

  if (loading) {
    return <RecruiterDashboardSkeleton />;
  }

  return (
    <div className="w-full min-h-screen bg-[#F8F9F5] text-[#111215] p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Editorial Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-[#E4E7DC] pb-6">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#E4E7DC] bg-white px-3 py-1 text-[11px] font-semibold tracking-wider uppercase text-[#575A51] shadow-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-[#8FB305] animate-pulse" />
            01 • RECRUITER DESK • ATS OVERVIEW
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#111215]">
            Welcome back, {recruiterName}
          </h1>
          <p className="mt-1 text-sm text-[#575A51]">
            Live overview of active jobs, candidate applications, shortlists, and scheduled interviews.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => fetchDashboardData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E7DC] bg-white px-3.5 py-2 text-xs font-semibold text-[#111215] shadow-xs transition-colors hover:bg-[#F8F9F5] cursor-pointer disabled:opacity-50"
            title="Refresh ATS dashboard stats"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
          <Link
            to="/recruiter/interview/create"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#111215] px-4 py-2 text-xs font-semibold !text-white shadow-xs transition-colors hover:bg-[#202227]"
          >
            <Plus size={14} className="text-[#D4F82C]" />
            <span>Create Job</span>
          </Link>
        </div>
      </section>

      {/* 5 High-Impact ATS Metric Cards */}
      <section className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5 sm:gap-4">
        {/* Card 1: Active Job Postings */}
        <Link
          to="/recruiter/all-jobs"
          className="group relative flex flex-col justify-between rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
              Active Jobs
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215] transition-colors group-hover:bg-[#111215] group-hover:text-[#D4F82C]">
              <BriefcaseBusiness size={13} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">
              {activeJobPosts.length}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#D4F82C] px-2.5 py-0.5 text-[11px] font-bold text-[#111215]">
              {dashboardRoles.length} total
            </span>
          </div>
        </Link>

        {/* Card 2: Total Applications */}
        <Link
          to="/recruiter/hot-leads"
          className="group relative flex flex-col justify-between rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
              Applications
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215] transition-colors group-hover:bg-[#111215] group-hover:text-[#D4F82C]">
              <TrendingUp size={13} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">
              {atsMetrics.totalApps}
            </span>
            <span className="inline-flex items-center rounded-full border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 py-0.5 text-[11px] font-medium text-[#575A51]">
              {atsMetrics.external} external
            </span>
          </div>
        </Link>

        {/* Card 3: Under Review */}
        <Link
          to="/recruiter/hot-leads"
          className="group relative flex flex-col justify-between rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
              Under Review
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215] transition-colors group-hover:bg-[#111215] group-hover:text-[#D4F82C]">
              <Clock size={13} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">
              {atsMetrics.underReview}
            </span>
            <span className="inline-flex items-center rounded-full border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 py-0.5 text-[11px] font-medium text-[#575A51]">
              awaiting review
            </span>
          </div>
        </Link>

        {/* Card 4: Shortlisted & Scheduled */}
        <Link
          to="/recruiter/hot-leads"
          className="group relative flex flex-col justify-between rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
              Shortlisted
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215] transition-colors group-hover:bg-[#111215] group-hover:text-[#D4F82C]">
              <CheckCircle2 size={13} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">
              {atsMetrics.shortlisted}
            </span>
            <span className="inline-flex items-center rounded-full border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 py-0.5 text-[11px] font-semibold text-[#111215]">
              {atsMetrics.scheduled} scheduled
            </span>
          </div>
        </Link>

        {/* Card 5: All Candidates (Talent Vault) */}
        <Link
          to="/recruiter/resume-dump"
          className="group relative flex flex-col justify-between rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md col-span-2 sm:col-span-1"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
              All Candidates
            </span>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215] transition-colors group-hover:bg-[#111215] group-hover:text-[#D4F82C]">
              <Users size={13} />
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between gap-2">
            <span className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">
              {totalVaultCandidates}
            </span>
            <span className="inline-flex items-center rounded-full border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 py-0.5 text-[11px] font-medium text-[#575A51]">
              talent vault
            </span>
          </div>
        </Link>
      </section>

      {/* Analytics Chart + Quick Action Bento Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
        {/* Left: Chart Container */}
        <div className="lg:col-span-8 rounded-3xl border border-[#E4E7DC] bg-white p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#8FB305]" />
                <h3 className="text-base font-bold tracking-tight text-[#111215]">
                  ATS Pipeline Activity
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-[#575A51]">
                Volume breakdown across posted jobs, candidate applications, and shortlisted/scheduled rounds.
              </p>
            </div>
          </div>

          <div className="min-h-[260px] flex-1 w-full">
            {hasActivity ? (
              <div className="space-y-5">
                <StackedTileChart
                  data={tileChartData}
                  timeRange={tileTimeRange}
                  onTimeRangeChange={setTileTimeRange}
                  seriesLabels={{
                    jobs: 'Jobs Posted',
                    interviews: 'Shortlisted / Scheduled',
                    responses: 'Applications',
                  }}
                />

                {/* Recent Pipeline Activity Stream */}
                {recentActivities.length > 0 && (
                  <div className="pt-4 border-t border-[#E4E7DC]">
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <TrendingUp size={14} className="text-[#8FB305]" />
                        <span className="text-xs font-bold uppercase tracking-wider text-[#111215]">
                          Recent Activity Feed
                        </span>
                      </div>
                      <Link
                        to="/recruiter/hot-leads"
                        className="text-[11px] font-semibold text-[#575A51] hover:text-[#111215] inline-flex items-center gap-1 transition-colors"
                      >
                        <span>View all candidate responses</span>
                        <ArrowRight size={12} />
                      </Link>
                    </div>

                    <div className="space-y-2">
                      {recentActivities.map((act) => (
                        <Link
                          key={act.id}
                          to={act.href}
                          className="flex items-center justify-between p-2.5 rounded-xl border border-[#E4E7DC] hover:border-[#111215]/30 bg-[#F8F9F5]/50 hover:bg-[#F8F9F5] transition-all group"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-7 w-7 rounded-lg bg-white border border-[#E4E7DC] flex items-center justify-center shrink-0 text-[#111215] group-hover:bg-[#111215] group-hover:text-[#D4F82C] transition-colors">
                              {act.type === 'response' ? <TrendingUp size={13} /> : <BriefcaseBusiness size={13} />}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#111215] truncate">
                                {act.title}
                              </p>
                              <p className="text-[11px] text-[#73766C] truncate">
                                {act.subtitle}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0 ml-3">
                            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${act.badgeColor}`}>
                              {act.badgeText}
                            </span>
                            <span className="text-[10px] text-[#73766C]">
                              {formatRelativeTime(act.timestamp)}
                            </span>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5] text-[#73766C]">
                  <Activity size={20} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#111215]">No live activity yet</p>
                  <p className="mt-1 max-w-sm text-xs text-[#575A51]">
                    New recruiter activity will appear here as jobs are published and candidates apply.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <Link
                    to="/recruiter/interview/create"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#111215] px-3.5 py-1.5 text-xs font-semibold !text-white shadow-xs hover:bg-[#202227] transition-colors"
                  >
                    <Plus size={12} className="text-[#D4F82C]" />
                    <span>Create First Job</span>
                  </Link>
                  <Link
                    to="/recruiter/resume-dump"
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] px-3.5 py-1.5 text-xs font-semibold text-[#111215] hover:bg-[#E4E7DC] transition-colors"
                  >
                    <span>All Candidates</span>
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Quick Actions Card */}
        <div className="lg:col-span-4 rounded-3xl border border-[#E4E7DC] bg-white p-5 sm:p-6 shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold tracking-tight text-[#111215]">
                  Quick Actions
                </h3>
                <p className="mt-0.5 text-xs text-[#575A51]">
                  Jump to core ATS workflows in one tap.
                </p>
              </div>
              <div className="h-2 w-2 rounded-full bg-[#D4F82C]" />
            </div>

            <div className="mt-5 space-y-2.5">
              {quickActions.map((action, index) => {
                const ActionIcon = action.icon;
                const limitReached = action.resource ? isRateLimitReached(rateLimitStatus, action.resource) : false;
                const iconStyles =
                  index === 0
                    ? 'border-[#111215] bg-[#111215] text-[#D4F82C]'
                    : 'border-[#E4E7DC] bg-[#F8F9F5] text-[#111215]';

                return (
                  <Link
                    key={action.label}
                    to={action.href}
                    onClick={(event) => {
                      if (!limitReached || !action.resource) return;
                      event.preventDefault();
                      messageBox.showWarning(getRateLimitReachedMessage(action.resource));
                    }}
                    aria-disabled={limitReached}
                    className={`group flex items-center gap-3.5 rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5]/50 p-3 text-left transition-all hover:border-[#111215] hover:bg-white hover:shadow-sm ${
                      limitReached ? 'cursor-not-allowed opacity-55' : ''
                    }`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${iconStyles}`}>
                      <ActionIcon size={15} strokeWidth={2} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-[#111215]">
                        {action.label}
                      </span>
                      <span className={`block text-[11px] ${limitReached ? 'text-red-500 font-semibold' : 'text-[#73766C]'}`}>
                        {limitReached ? 'Rate limit reached.' : action.description}
                      </span>
                    </span>
                    <ArrowUpRight
                      className="h-4 w-4 text-[#73766C] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#111215]"
                      strokeWidth={2}
                    />
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="mt-5 rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5] p-3.5 text-center">
            <span className="text-[11px] font-medium text-[#575A51]">
              View your live candidate board on{' '}
              <Link to="/active-jobs" className="font-bold text-[#111215] underline hover:text-[#8FB305]">
                Public Jobs Board
              </Link>
            </span>
          </div>
        </div>
      </section>

      {/* Active Job Posts Table Card */}
      <section className="rounded-3xl border border-[#E4E7DC] bg-white overflow-hidden shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-6 py-5 border-b border-[#E4E7DC]">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold tracking-tight text-[#111215]">
                Active Job Posts
              </h2>
              <span className="inline-flex items-center rounded-full bg-[#F8F9F5] border border-[#E4E7DC] px-2.5 py-0.5 text-[11px] font-semibold text-[#575A51]">
                {visibleJobPosts.length} shown
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#575A51]">
              Quick access to responses and Kanban pipeline for your active jobs.
            </p>
          </div>

          <Link
            to="/recruiter/all-jobs"
            className="text-xs font-semibold text-[#111215] hover:text-[#8FB305] inline-flex items-center gap-1 transition-colors self-start sm:self-center"
          >
            <span>View All Jobs</span>
            <ArrowRight size={13} />
          </Link>
        </div>

        {visibleJobPosts.length === 0 ? (
          <div className="py-12 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5] text-[#73766C]">
              <BriefcaseBusiness size={18} />
            </div>
            <p className="text-sm font-semibold text-[#111215]">
              No active jobs posted yet
            </p>
            <p className="mt-1 text-xs text-[#73766C]">
              Post a job opening to start receiving candidate applications.
            </p>
            <div className="mt-4">
              <Link
                to="/recruiter/interview/create"
                className="inline-flex items-center gap-1.5 rounded-full bg-[#111215] px-4 py-2 text-xs font-semibold !text-white shadow-xs hover:bg-[#202227]"
              >
                <Plus size={13} className="text-[#D4F82C]" />
                <span>Create First Job</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#E4E7DC]">
              <thead className="bg-[#F8F9F5]">
                <tr>
                  <th className="px-6 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                    Job Title
                  </th>
                  <th className="px-6 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                    Applied
                  </th>
                  <th className="px-6 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                    Posted Date
                  </th>
                  <th className="px-6 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                    Status
                  </th>
                  <th className="px-6 py-3 text-right text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7DC] bg-white">
                {visibleJobPosts.map((role) => {
                  const applied = applicationsByJob.get(role.id) || 0;
                  return (
                    <tr key={role.id} className="group hover:bg-[#F8F9F5]/70 transition-colors">
                      <td className="px-6 py-4">
                        <div className="font-semibold text-sm text-[#111215]">
                          {role.title}
                        </div>
                        <div className="mt-0.5 text-xs text-[#73766C]">
                          {role.category || role.companyName || role.location || 'General'}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4">
                        <span className="inline-flex items-center rounded-full border border-[#E4E7DC] bg-[#F8F9F5] px-2.5 py-0.5 text-[11px] font-semibold text-[#111215]">
                          {applied} {applied === 1 ? 'applicant' : 'applicants'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-xs font-medium text-[#73766C]">
                        {formatDate(role.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-6 py-4">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#D4F82C] px-2.5 py-0.5 text-[11px] font-bold text-[#111215]">
                          <span className="h-1.5 w-1.5 rounded-full bg-[#8FB305]" />
                          Active
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            to={`/recruiter/interview/${role.id}/responses`}
                            className="inline-flex items-center gap-1 rounded-full border border-[#E4E7DC] bg-white px-3 py-1 text-xs font-semibold text-[#111215] hover:bg-[#F8F9F5] transition-colors"
                          >
                            <span>Responses</span>
                          </Link>
                          <Link
                            to={`/recruiter/interview/${role.id}/kanban`}
                            className="inline-flex items-center gap-1 rounded-full bg-[#111215] px-3 py-1 text-xs font-semibold !text-white hover:bg-[#202227] transition-colors"
                          >
                            <span>Kanban</span>
                            <ArrowRight size={12} className="text-[#D4F82C]" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recruiter Team & Audit Logs Section */}
      <div className="rounded-3xl border border-[#E4E7DC] bg-white overflow-hidden shadow-xs">
        <RecruiterTeamPanel />
      </div>
    </div>
  );
};

export default RecruiterDashboard;
