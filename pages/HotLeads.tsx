import React, { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  deleteDoc,
  updateDoc,
  setDoc,
  getDocs,
  getDoc,
  serverTimestamp,
  addDoc,
  limit,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { isPrimaryRecruiter } from '../utils/recruiterPermissions';
import { useMessageBox } from '../components/MessageBox';
import { useFreeTrial } from '../hooks/useFreeTrial';
import { useTheme } from '../context/ThemeContext';
import {
  Search,
  Mail,
  MessageCircle,
  ExternalLink,
  CheckCircle2,
  CheckCircle,
  Clock,
  Send,
  User,
  Phone,
  Briefcase,
  CheckSquare,
  Square,
  ArrowLeft,
  ArrowRight,
  RotateCw,
  Copy,
  Check,
  ChevronDown,
  X,
  Trash2,
  FileText,
  Eye,
  Calendar,
  GraduationCap,
  MapPin,
  DollarSign,
  Tag,
  ShieldCheck,
  Sparkles,
  Award,
  Bell,
  BellOff,
  Wand2,
  Target,
  Scale,
  ArrowUpDown,
  SlidersHorizontal,
  AlertCircle,
  Zap,
  Share2,
  FileSpreadsheet,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { MorphResumeModal, MorphedCandidateData } from '../components/MorphResumeModal';
import {
  fetchWhatsAppStatus,
  getStoredSessionId,
  getStoredPasscode,
} from '../services/waSenderService';
import WhatsAppConnectModal from '../components/WhatsAppConnectModal';
import { isJobStatusActive } from '../services/jobResolutionService';
import { RecruiterInterviewsSkeleton } from './RecruiterInterviews';
import {
  sendAtsCandidateStatusEmail,
  sendAtsCandidateStatusWhatsApp,
} from '../services/atsNotificationService';
import {
  calculateJobMatchScore,
  JobMatchResult,
  CandidateMatchProfile,
} from '../services/jobMatchService';
import { AiScreeningRecord } from '../types';

export const ATS_PIPELINE_STAGES = [
  { key: 'Under Review', label: 'Under Review', color: 'border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400' },
  { key: 'Shortlisted', label: 'Shortlisted', color: 'border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' },
  { key: 'Interview Scheduled', label: 'Interview Scheduled', color: 'border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-400' },
  { key: 'Technical Round', label: 'Technical Round', color: 'border-purple-500/30 bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-400' },
  { key: 'HR Round', label: 'HR Round', color: 'border-teal-500/30 bg-teal-50 dark:bg-teal-500/10 text-teal-700 dark:text-teal-400' },
  { key: 'Offer Extended', label: 'Offer Extended', color: 'border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400' },
  { key: 'Hired', label: 'Hired', color: 'border-green-600/30 bg-green-50 dark:bg-green-600/10 text-green-700 dark:text-green-400' },
  { key: 'Rejected', label: 'Rejected', color: 'border-red-500/30 bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400' },
  { key: 'On Hold', label: 'On Hold', color: 'border-gray-400/30 bg-gray-50 dark:bg-white/[0.06] text-gray-700 dark:text-gray-300' },
];

export interface HotLeadItem {
  id: string;
  applicationDocId?: string;
  candidateId?: string;
  candidateName: string;
  candidateEmail: string;
  candidatePhone: string;
  jobId: string;
  jobTitle: string;
  companyName: string;
  accessCode: string;
  interviewLink: string;
  deadline: string;
  isJobActive?: boolean;
  appliedAt: any;
  status: string;
  statusUpdatedAt?: any;
  scheduledInterview?: {
    contactPerson?: string;
    date?: string;
    time?: string;
    mode?: string;
    location?: string;
    link?: string;
    notes?: string;
  };
  recruiterNotes?: string;
  matchScore?: number;
  matchGrade?: string;
  resumeUrl?: string;
  resumeFileName?: string;
  source?: string;
  isExternalCandidate?: boolean;
  candidateSource?: string;
  screeningAnswers?: any[];
  screenerPassedCount?: number;
  screenerTotalCount?: number;
  screenerScore?: number;
  screenerSummary?: string;
  candidateDetails?: {
    experience?: string | number;
    education?: any;
    skills?: string[];
    location?: string;
    preferredLocations?: string[];
    currentSalary?: string;
    expectedSalary?: string;
    noticePeriod?: string;
    summary?: string;
    resumeUrl?: string;
    resumeFileName?: string;
    extractedText?: string;
  };
}

export default function HotLeads() {
  const { interviewId: routeInterviewId } = useParams<{ interviewId?: string }>();
  const { user, userProfile } = useAuth();
  const { isDark } = useTheme();
  const messageBox = useMessageBox();
  const { isTrialActive } = useFreeTrial();

  const [loading, setLoading] = useState(true);
  const [jobs, setJobs] = useState<any[]>([]);
  const [leads, setLeads] = useState<HotLeadItem[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string>(routeInterviewId || '');

  useEffect(() => {
    setSelectedJobId(routeInterviewId || '');
  }, [routeInterviewId]);
  const [activeTab, setActiveTab] = useState<'all' | 'under_review' | 'shortlisted' | 'scheduled' | 'hired' | 'rejected'>('all');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'external' | 'database'>('all');
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  const [sendingReminderId, setSendingReminderId] = useState<string | null>(null);
  const [bulkSending, setBulkSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isJobDropdownOpen, setIsJobDropdownOpen] = useState(false);
  const [jobSearchQuery, setJobSearchQuery] = useState('');
  const jobDropdownRef = useRef<HTMLDivElement>(null);
  const jobSearchInputRef = useRef<HTMLInputElement>(null);

  // Dynamic Unbiased Match Scoring & Profiles Cache
  const [candidateProfilesMap, setCandidateProfilesMap] = useState<Map<string, any>>(new Map());
  const [scoreModalData, setScoreModalData] = useState<{ lead: HotLeadItem; result: JobMatchResult } | null>(null);
  const [showSideResume, setShowSideResume] = useState(false);
  const [scoreSortOrder, setScoreSortOrder] = useState<'default' | 'score_desc' | 'score_asc'>('default');

  // Candidate Details & Resume Modal
  const [selectedCandidateDetail, setSelectedCandidateDetail] = useState<HotLeadItem | null>(null);
  const [morphResumeCandidate, setMorphResumeCandidate] = useState<MorphedCandidateData | null>(null);
  const [activeModalTab, setActiveModalTab] = useState<'resume' | 'profile'>('resume');
  const [isLoadingCandidateProfile, setIsLoadingCandidateProfile] = useState(false);
  const [recruiterNotesInput, setRecruiterNotesInput] = useState<string>('');
  const [newStatusSelection, setNewStatusSelection] = useState<string>('Shortlisted');
  const [notifyCandidateEmail, setNotifyCandidateEmail] = useState<boolean>(true);
  const [notifyCandidateWhatsApp, setNotifyCandidateWhatsApp] = useState<boolean>(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState<boolean>(false);
  const [scheduleContactPerson, setScheduleContactPerson] = useState<string>('');
  const [scheduleDate, setScheduleDate] = useState<string>('');
  const [scheduleTime, setScheduleTime] = useState<string>('11:00');
  const [scheduleMode, setScheduleMode] = useState<string>('Google Meet');
  const [scheduleLocation, setScheduleLocation] = useState<string>('');
  const [scheduleLink, setScheduleLink] = useState<string>('');
  const [scheduleNotes, setScheduleNotes] = useState<string>('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState<boolean>(false);

  // Client Shortlist Unique Link for Selected Job
  const [activeJobShortlist, setActiveJobShortlist] = useState<{
    id: string;
    shareId: string;
    jobId: string;
    jobTitle: string;
    clientName: string;
    shortlistUrl: string;
  } | null>(null);
  const [clientShortlistCandidates, setClientShortlistCandidates] = useState<any[]>([]);
  const [linkCopied, setLinkCopied] = useState<boolean>(false);

  // Memoized Client Review Decisions & Remarks Map
  const clientDecisionsMap = useMemo(() => {
    const map = new Map<string, { decision: string; feedback: string; decidedAt?: string }>();
    clientShortlistCandidates.forEach((c: any) => {
      const payload = {
        decision: c.clientDecision || 'pending',
        feedback: c.clientFeedback || '',
        decidedAt: c.decidedAt || '',
      };
      const email = (c.candidateEmail || '').toLowerCase().trim();
      const id = c.id || c.candidateId || '';
      if (email) map.set(email, payload);
      if (id) map.set(id, payload);
    });
    return map;
  }, [clientShortlistCandidates]);

  const handleCopyJobClientLink = async (targetJobId?: string) => {
    const jId = targetJobId || selectedJobId;
    if (!jId || jId === 'all') {
      messageBox.showInfo('Please select a specific job to view its client review link.');
      return;
    }

    try {
      const q = query(collection(db, 'clientShortlists'), where('jobId', '==', jId));
      const snap = await getDocs(q);
      let shareId = '';
      if (!snap.empty) {
        shareId = snap.docs[0].data().shareId;
      } else {
        shareId = activeJobShortlist?.shareId || jId;
      }
      const url = `${window.location.origin}/review/${shareId}`;
      await navigator.clipboard.writeText(url);
      messageBox.showSuccess('🔗 Client Review Link copied to clipboard!');
    } catch {
      messageBox.showError('Failed to copy link.');
    }
  };

  // Realtime Sync: Keeps this job's unique Client Review Link in 100% sync with all Shortlisted candidates
  const syncJobShortlist = async (targetJobId: string, currentLeads?: HotLeadItem[]) => {
    if (!targetJobId || targetJobId === 'all') return;

    try {
      const listToFilter = currentLeads || leads;
      const shortlistedLeads = listToFilter.filter(
        (l) => l.jobId === targetJobId && l.status === 'Shortlisted'
      );

      // Query persistent clientShortlists document for this jobId to preserve decisions & remarks
      const qShortlist = query(collection(db, 'clientShortlists'), where('jobId', '==', targetJobId));
      const snap = await getDocs(qShortlist);

      const existingDoc = snap.empty ? null : snap.docs[0].data();
      const existingCandidatesMap = new Map<string, any>();
      if (existingDoc && Array.isArray(existingDoc.candidates)) {
        existingDoc.candidates.forEach((ec: any) => {
          const k = (ec.candidateEmail || ec.id || '').toLowerCase().trim();
          if (k) existingCandidatesMap.set(k, ec);
        });
      }

      // Prepare candidate payloads with Cloudinary resumes and match scores
      const candidatePayloads = await Promise.all(
        shortlistedLeads.map(async (lead, index) => {
          const k = (lead.candidateEmail || lead.id || '').toLowerCase().trim();
          const prev = existingCandidatesMap.get(k);
          const maskedName = `Candidate #${index + 1}`;

          let skills = lead.candidateDetails?.skills || [];
          const exp = lead.candidateDetails?.experience || '3+';
          const notice = lead.candidateDetails?.noticePeriod || 'Immediate / 15 Days';
          const location = lead.candidateDetails?.location || 'Bangalore / Remote';
          const summary =
            lead.candidateDetails?.summary ||
            `Pre-screened talent with ${exp} years verified experience in ${lead.jobTitle}. Evaluated with AI match score of ${lead.matchScore || 85}%.`;

          let resumeUrl = lead.resumeUrl || lead.candidateDetails?.resumeUrl || '';
          let enrollmentNumber = (lead as any).enrollmentNumber || lead.candidateDetails?.enrollmentNumber || '';

          if ((!resumeUrl || skills.length === 0 || !enrollmentNumber) && lead.candidateEmail) {
            try {
              const cleanEmail = lead.candidateEmail.toLowerCase().trim();
              const qDump = query(collection(db, 'resumeDumpCandidates'), where('email', '==', cleanEmail));
              const snapDump = await getDocs(qDump).catch(() => null);
              if (snapDump && !snapDump.empty) {
                const dData = snapDump.docs[0].data();
                if (!resumeUrl) {
                  resumeUrl = dData.resumeUrl || dData.profile?.resumeUrl || dData.fileUrl || '';
                }
                if (skills.length === 0) {
                  skills = dData.skills || dData.profile?.skills || [];
                }
                if (!enrollmentNumber) {
                  enrollmentNumber = dData.enrollmentNumber || dData.profile?.enrollmentNumber || '';
                }
              }
            } catch (err) {
              console.warn('Fallback resume resolution error:', err);
            }
          }

          return {
            id: lead.id,
            applicationDocId: lead.applicationDocId || '',
            candidateId: lead.candidateId || '',
            enrollmentNumber,
            candidateEmail: lead.candidateEmail || '',
            candidatePhone: lead.candidatePhone || '',
            candidateName: lead.candidateName,
            maskedName,
            matchScore: lead.matchScore || 85,
            matchGrade: lead.matchGrade || 'Great Fit',
            skills,
            experience: typeof exp === 'number' ? `${exp} Years` : String(exp),
            noticePeriod: String(notice),
            location: String(location),
            currentSalary: lead.candidateDetails?.currentSalary || 'Confidential',
            expectedSalary: lead.candidateDetails?.expectedSalary || 'As per norms',
            summary,
            resumeUrl,
            clientDecision: prev?.clientDecision || 'pending',
            clientFeedback: prev?.clientFeedback || '',
            decidedAt: prev?.decidedAt || null,
            interviewDetails: prev?.interviewDetails || null,
          };
        })
      );

      if (!snap.empty) {
        const docId = snap.docs[0].id;
        await updateDoc(doc(db, 'clientShortlists', docId), {
          candidates: candidatePayloads,
          maskingLevel: 'anonymous',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn('Failed to sync job shortlist:', err);
    }
  };

  // Sync unique Client Review Link whenever a job is selected
  useEffect(() => {
    if (selectedJobId === 'all') {
      setActiveJobShortlist(null);
      setClientShortlistCandidates([]);
      return;
    }

    const matchingJob = jobs.find((j) => j.id === selectedJobId);
    const resolvedJobTitle = matchingJob?.title || matchingJob?.role || 'Role';
    let rawCompany = matchingJob?.companyName || matchingJob?.company || userProfile?.company || 'Client';
    rawCompany = rawCompany.replace(/\s*\(Dummy.*?\)\s*/gi, '').trim() || 'Client';

    const agencyName = userProfile?.company || (userProfile as any)?.agencyName || 'SNAB Talent Partners';
    const recruiterPhone = userProfile?.phone || (userProfile as any)?.whatsappNumber || '+91 9511779317';
    const recruiterEmail = user?.email || '';

    // Listen to persistent shortlist document for this jobId
    const qShortlist = query(collection(db, 'clientShortlists'), where('jobId', '==', selectedJobId));
    const unsubscribe = onSnapshot(qShortlist, async (snap) => {
      if (!snap.empty) {
        const d = snap.docs[0];
        const data = d.data();
        setClientShortlistCandidates(data.candidates || []);
        setActiveJobShortlist({
          id: d.id,
          shareId: data.shareId,
          jobId: selectedJobId,
          jobTitle: data.jobTitle || resolvedJobTitle,
          clientName: data.clientName || rawCompany,
          shortlistUrl: `${window.location.origin}/review/${data.shareId}`,
        });
      } else {
        setClientShortlistCandidates([]);
        // Create unique persistent shortlist document for this job
        const newShareId = `csl_${Math.random().toString(36).substring(2, 10)}${Date.now().toString(36).slice(-4)}`;
        const expirationDate = new Date();
        expirationDate.setDate(expirationDate.getDate() + 365);

        const docRef = await addDoc(collection(db, 'clientShortlists'), {
          shareId: newShareId,
          clientName: rawCompany,
          jobTitle: resolvedJobTitle,
          jobId: selectedJobId,
          agencyName,
          recruiterUID: user?.uid || '',
          recruiterName: userProfile?.name || user?.displayName || 'Recruiter Lead',
          recruiterPhone,
          recruiterEmail,
          clientContactPerson: '',
          clientPhone: '',
          executiveNote: 'Hi team, please find attached the curated, pre-screened candidates for this role. All candidates have verified skills, match requirements, and are available for interview rounds.',
          maskingLevel: 'anonymous',
          expiresAt: expirationDate.toISOString(),
          createdAt: serverTimestamp(),
          viewCount: 0,
          candidates: [],
          status: 'active',
        });

        setActiveJobShortlist({
          id: docRef.id,
          shareId: newShareId,
          jobId: selectedJobId,
          jobTitle: resolvedJobTitle,
          clientName: rawCompany,
          shortlistUrl: `${window.location.origin}/review/${newShareId}`,
        });
      }
    });

    // Initial sync of shortlisted candidates for this job
    syncJobShortlist(selectedJobId, leads);

    return () => unsubscribe();
  }, [selectedJobId, jobs, leads]);

  // Status Change Confirmation Popup
  const [statusChangePrompt, setStatusChangePrompt] = useState<{
    lead: HotLeadItem;
    targetStatus: string;
    previousStatus: string;
  } | null>(null);
  const [notifyMode, setNotifyMode] = useState<'both' | 'whatsapp' | 'email' | 'none'>('both');
  const [statusPromptNotes, setStatusPromptNotes] = useState<string>('');
  const [statusPromptDate, setStatusPromptDate] = useState<string>('');
  const [statusPromptTime, setStatusPromptTime] = useState<string>('11:00');
  const [statusPromptMode, setStatusPromptMode] = useState<string>('Google Meet');
  const [statusPromptLink, setStatusPromptLink] = useState<string>('');
  const [statusPromptReason, setStatusPromptReason] = useState<string>('');

  const userUid = user?.uid;
  const userTeamId = userProfile?.teamId;
  const userParentRecruiterId = userProfile?.parentRecruiterId;
  const isAdmin = userProfile?.role === 'admin';

  // Deleted Leads Tracking
  const [deletedLeadKeys, setDeletedLeadKeys] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(`ix_deleted_leads_${user?.uid || 'default'}`);
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });
  const deletedLeadKeysRef = useRef(deletedLeadKeys);
  deletedLeadKeysRef.current = deletedLeadKeys;

  const saveDeletedKeys = (newKeys: Set<string>) => {
    setDeletedLeadKeys(newKeys);
    deletedLeadKeysRef.current = newKeys;
    try {
      localStorage.setItem(`ix_deleted_leads_${user?.uid || 'default'}`, JSON.stringify(Array.from(newKeys)));
    } catch (e) {
      console.warn('Failed to save deleted leads to localStorage:', e);
    }
  };

  const [isDeletingLeads, setIsDeletingLeads] = useState(false);
  const [deletingLeadId, setDeletingLeadId] = useState<string | null>(null);

  // ── 1. Fetch Recruiter Jobs & Candidate Applications ──
  useEffect(() => {
    if (!userUid) return;
    setLoading(true);

    const primaryUid = userParentRecruiterId || (userProfile as any)?.primaryRecruiterUID || userTeamId || userUid || '';

    let jobsList: any[] = [];
    let applicationsList: any[] = [];

    const mergeAllData = () => {
      const jobMap = new Map<string, any>();
      jobsList.forEach((j) => jobMap.set(j.id, j));

      const leadsMap = new Map<string, HotLeadItem>();

      // 1. Ingest all from candidateApplications collection
      applicationsList.forEach((app) => {
        const jobId = app.interviewId || app.jobId;
        const job = jobMap.get(jobId);
        const email = (app.candidateEmail || app.email || '').toLowerCase().trim();
        if (!email) return;

        const uniqueKey = `${email}_${jobId}`;
        const deadline = job?.deadline || job?.deadlineDate || '';
        const appStatus = app.status || 'Under Review';

        const existingLead = leadsMap.get(uniqueKey);
        if (existingLead) {
          const existingTs = existingLead.statusUpdatedAt ? new Date(existingLead.statusUpdatedAt).getTime() : 0;
          const incomingTs = app.statusUpdatedAt ? new Date(app.statusUpdatedAt).getTime() : 0;
          if (incomingTs <= existingTs) return;
        }

        leadsMap.set(uniqueKey, {
          id: uniqueKey,
          applicationDocId: app.id,
          candidateId: app.candidateId,
          candidateName: app.candidateName || app.name || email.split('@')[0],
          candidateEmail: email,
          candidatePhone: app.candidatePhone || app.phone || '',
          jobId: jobId || '',
          jobTitle: app.jobTitle || job?.title || 'General Role',
          companyName: job?.companyName || job?.company || userProfile?.company || 'Company',
          accessCode: job?.accessCode || job?.jobNo || '',
          interviewLink: (job?.interviewLink && !job.interviewLink.includes('/interview/'))
            ? (job.interviewLink.includes('?') ? `${job.interviewLink}&email=${encodeURIComponent(email)}` : `${job.interviewLink}?email=${encodeURIComponent(email)}`)
            : `${window.location.origin}/candidate?job=${jobId}&email=${encodeURIComponent(email)}`,
          deadline,
          isJobActive: job ? isJobStatusActive(job) : true,
          appliedAt: app.appliedAt || app.createdAt,
          status: appStatus,
          statusUpdatedAt: app.statusUpdatedAt,
          scheduledInterview: app.scheduledInterview,
          recruiterNotes: app.recruiterNotes,
          matchScore: app.matchScore,
          matchGrade: app.matchGrade,
          resumeUrl: app.resumeUrl || '',
          source: app.source || 'Candidate Application',
          isExternalCandidate: Boolean(app.isExternalCandidate || app.candidateSource === 'external' || app.source === 'External Candidate Apply' || app.source === 'external_quick_apply'),
          candidateSource: app.candidateSource || (app.isExternalCandidate ? 'external' : 'database'),
          candidateDetails: app.candidateDetails || {
            experience: app.experience,
            education: app.highestEducation || app.education,
            skills: app.skills,
            location: app.location,
            currentSalary: app.currentSalary,
            expectedSalary: app.expectedSalary,
            noticePeriod: app.noticePeriod,
            resumeUrl: app.resumeUrl,
          },
          screeningAnswers: app.screeningAnswers || [],
          screenerPassedCount: app.screenerPassedCount || (Array.isArray(app.screeningAnswers) ? app.screeningAnswers.filter((a: any) => a.isPassed !== false).length : 0),
          screenerTotalCount: app.screenerTotalCount || (Array.isArray(app.screeningAnswers) ? app.screeningAnswers.length : 0),
          screenerScore: app.screenerScore,
          screenerSummary: app.screenerSummary,
        });
      });

      // 2. Ingest from candidateData and candidateEmails on jobs
      jobsList.forEach((job) => {
        const deadline = job.deadline || job.deadlineDate || '';
        const candidateDataArr = Array.isArray(job.candidateData) ? job.candidateData : [];
        const candidateEmailsArr = Array.isArray(job.candidateEmails) ? job.candidateEmails : [];

        // Check candidateData
        candidateDataArr.forEach((c: any) => {
          const email = (c?.email || '').toLowerCase().trim();
          if (!email) return;
          const uniqueKey = `${email}_${job.id}`;
          if (!leadsMap.has(uniqueKey)) {
            leadsMap.set(uniqueKey, {
              id: uniqueKey,
              candidateName: c.name || email.split('@')[0],
              candidateEmail: email,
              candidatePhone: c.phone || '',
              jobId: job.id,
              jobTitle: job.title || 'Role',
              companyName: job.companyName || job.company || userProfile?.company || 'Company',
              accessCode: job.accessCode || job.jobNo || '',
              interviewLink: (job.interviewLink && !job.interviewLink.includes('/interview/'))
                ? (job.interviewLink.includes('?') ? `${job.interviewLink}&email=${encodeURIComponent(email)}` : `${job.interviewLink}?email=${encodeURIComponent(email)}`)
                : `${window.location.origin}/candidate?job=${job.id}&email=${encodeURIComponent(email)}`,
              deadline,
              isJobActive: isJobStatusActive(job),
              appliedAt: c.appliedAt || c.invitedAt || job.createdAt,
              status: c.status || 'Under Review',
              statusUpdatedAt: c.statusUpdatedAt,
              scheduledInterview: c.scheduledInterview,
              recruiterNotes: c.recruiterNotes,
              matchScore: c.matchScore,
              resumeUrl: c.resumeUrl || '',
              source: c.source || 'Invited Candidate',
              screeningAnswers: c.screeningAnswers || [],
              screenerPassedCount: c.screenerPassedCount || (Array.isArray(c.screeningAnswers) ? c.screeningAnswers.filter((a: any) => a.isPassed !== false).length : 0),
              screenerTotalCount: c.screenerTotalCount || (Array.isArray(c.screeningAnswers) ? c.screeningAnswers.length : 0),
              screenerScore: c.screenerScore,
              screenerSummary: c.screenerSummary,
            });
          } else {
            // If lead already exists, merge screeningAnswers if c has them
            const existing = leadsMap.get(uniqueKey);
            if (existing && (!existing.screeningAnswers || existing.screeningAnswers.length === 0) && Array.isArray(c.screeningAnswers) && c.screeningAnswers.length > 0) {
              existing.screeningAnswers = c.screeningAnswers;
              existing.screenerPassedCount = c.screenerPassedCount || c.screeningAnswers.filter((a: any) => a.isPassed !== false).length;
              existing.screenerTotalCount = c.screenerTotalCount || c.screeningAnswers.length;
              existing.screenerScore = c.screenerScore;
              existing.screenerSummary = c.screenerSummary;
            }
          }
        });

        // Check raw candidateEmails
        candidateEmailsArr.forEach((emailRaw: string) => {
          const email = String(emailRaw || '').toLowerCase().trim();
          if (!email) return;
          const uniqueKey = `${email}_${job.id}`;
          if (!leadsMap.has(uniqueKey)) {
            leadsMap.set(uniqueKey, {
              id: uniqueKey,
              candidateName: email.split('@')[0],
              candidateEmail: email,
              candidatePhone: '',
              jobId: job.id,
              jobTitle: job.title || 'Role',
              companyName: job.companyName || job.company || userProfile?.company || 'Company',
              accessCode: job.accessCode || job.jobNo || '',
              interviewLink: (job.interviewLink && !job.interviewLink.includes('/interview/'))
                ? (job.interviewLink.includes('?') ? `${job.interviewLink}&email=${encodeURIComponent(email)}` : `${job.interviewLink}?email=${encodeURIComponent(email)}`)
                : `${window.location.origin}/candidate?job=${job.id}&email=${encodeURIComponent(email)}`,
              deadline,
              isJobActive: isJobStatusActive(job),
              appliedAt: job.createdAt,
              status: 'Under Review',
              source: 'Direct Lead',
            });
          }
        });
      });

      const list = Array.from(leadsMap.values());
      const validLeads = list.filter((lead) => {
        const cleanEmail = (lead.candidateEmail || '').toLowerCase().trim();
        const id1 = lead.id;
        const id2 = `${cleanEmail}_${lead.jobId}`;
        const id3 = lead.accessCode ? `${cleanEmail}_${lead.accessCode}` : '';
        const id4 = lead.applicationDocId || '';

        const isDeleted =
          deletedLeadKeysRef.current.has(id1) ||
          deletedLeadKeysRef.current.has(id2) ||
          (id3 && deletedLeadKeysRef.current.has(id3)) ||
          (id4 && deletedLeadKeysRef.current.has(id4));

        return !isDeleted;
      });
      validLeads.sort((a, b) => {
        const timeA = a.appliedAt?.toMillis
          ? a.appliedAt.toMillis()
          : new Date(a.appliedAt || 0).getTime();
        const timeB = b.appliedAt?.toMillis
          ? b.appliedAt.toMillis()
          : new Date(b.appliedAt || 0).getTime();
        return timeB - timeA;
      });

      setLeads(validLeads);
      setLoading(false);
    };

    // A. Query Recruiter Jobs
    const directJobsBySource: Record<string, any[]> = {};
    const interviewsBySource: Record<string, any[]> = {};

    const updateMergedJobs = () => {
      const mergedMap = new Map<string, any>();
      Object.values(directJobsBySource).flat().forEach((j) => mergedMap.set(j.id, j));
      Object.values(interviewsBySource).flat().forEach((i) => {
        const existing = mergedMap.get(i.id);
        mergedMap.set(i.id, {
          ...existing,
          ...i,
          jobNo: i.jobNo || existing?.jobNo || '',
          jobNumber: i.jobNumber || existing?.jobNumber || i.jobNo || existing?.jobNo || '',
          accessCode: i.accessCode || existing?.accessCode || (i.jobNo ? String(i.jobNo) : ''),
          title: i.title ? i.title.replace(/\s+Interview$/i, '').trim() : existing?.title || 'Untitled Role',
        });
      });
      jobsList = Array.from(mergedMap.values());
      setJobs(jobsList);
      mergeAllData();
    };

    let active = true;
    const HOTLEADS_CACHE_KEY = `srk_hotleads_cache_${routeInterviewId || 'all'}`;
    const HOTLEADS_CACHE_TTL = 3 * 60 * 1000;

    const loadHotLeadsData = async () => {
      try {
        const cachedRaw = sessionStorage.getItem(HOTLEADS_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached?.ts && Date.now() - cached.ts < HOTLEADS_CACHE_TTL && cached.payload) {
            if (!active) return;
            setJobs(cached.payload.jobs || []);
            setAllLeads(cached.payload.allLeads || []);
            const profMap = new Map<string, any>(cached.payload.profiles || []);
            setCandidateProfilesMap(profMap);
            const delSet = new Set<string>(cached.payload.deletedKeys || []);
            setDeletedLeadKeys(delSet);
            deletedLeadKeysRef.current = delSet;
            setLoading(false);
            return;
          }
        }
      } catch {}

      try {
        const jobQueries: Promise<any>[] = [];
        if (isAdmin) {
          jobQueries.push(
            getDocs(query(collection(db, 'interviews'), limit(60))).then(s => ({ type: 'int', key: 'all', docs: s.docs })).catch(() => null),
            getDocs(query(collection(db, 'jobs'), limit(60))).then(s => ({ type: 'job', key: 'all', docs: s.docs })).catch(() => null)
          );
        } else {
          if (primaryUid) {
            jobQueries.push(
              getDocs(query(collection(db, 'interviews'), where('teamId', '==', primaryUid), limit(50))).then(s => ({ type: 'int', key: 'team', docs: s.docs })).catch(() => null),
              getDocs(query(collection(db, 'jobs'), where('teamId', '==', primaryUid), limit(50))).then(s => ({ type: 'job', key: 'team', docs: s.docs })).catch(() => null),
              getDocs(query(collection(db, 'interviews'), where('recruiterUID', '==', primaryUid), limit(50))).then(s => ({ type: 'int', key: 'primary', docs: s.docs })).catch(() => null),
              getDocs(query(collection(db, 'jobs'), where('recruiterUID', '==', primaryUid), limit(50))).then(s => ({ type: 'job', key: 'primary', docs: s.docs })).catch(() => null)
            );
          }
          if (userUid && userUid !== primaryUid) {
            jobQueries.push(
              getDocs(query(collection(db, 'interviews'), where('recruiterUID', '==', userUid), limit(40))).then(s => ({ type: 'int', key: 'user', docs: s.docs })).catch(() => null),
              getDocs(query(collection(db, 'jobs'), where('recruiterUID', '==', userUid), limit(40))).then(s => ({ type: 'job', key: 'user', docs: s.docs })).catch(() => null)
            );
          }
        }

        const appsQ = routeInterviewId
          ? query(collection(db, 'candidateApplications'), where('jobId', '==', routeInterviewId), limit(150))
          : query(collection(db, 'candidateApplications'), limit(120));
        const jobAppsQ = routeInterviewId
          ? query(collection(db, 'jobApplications'), where('jobId', '==', routeInterviewId), limit(150))
          : query(collection(db, 'jobApplications'), limit(120));

        // Reuse shared candidates pool cache if available to avoid extra resumeDumpCandidates reads
        let cachedPoolItems: any[] | null = null;
        try {
          const poolRaw = sessionStorage.getItem('srk_candidates_pool_cache_v1');
          if (poolRaw) {
            const parsedPool = JSON.parse(poolRaw);
            if (parsedPool?.ts && Date.now() - parsedPool.ts < 5 * 60 * 1000 && Array.isArray(parsedPool.items)) {
              cachedPoolItems = parsedPool.items;
            }
          }
        } catch {}

        const [jobResults, appsSnap, jobAppsSnap, candsSnap, deletedSnap] = await Promise.all([
          Promise.all(jobQueries),
          getDocs(appsQ).catch(() => null),
          getDocs(jobAppsQ).catch(() => null),
          cachedPoolItems ? Promise.resolve(null) : getDocs(query(collection(db, 'resumeDumpCandidates'), limit(120))).catch(() => null),
          getDocs(query(collection(db, 'deletedApplications'), limit(100))).catch(() => null),
        ]);

        if (!active) return;

        jobResults.forEach((res) => {
          if (!res) return;
          const mapped = res.docs.map((d: any) => ({ id: d.id, ...d.data() }));
          if (res.type === 'int') interviewsBySource[res.key] = mapped;
          else directJobsBySource[res.key] = mapped;
        });

        const combinedAppsMap = new Map<string, any>();
        appsSnap?.docs.forEach((d) => combinedAppsMap.set(d.id, { id: d.id, ...d.data() }));
        jobAppsSnap?.docs.forEach((d) => {
          if (!combinedAppsMap.has(d.id)) combinedAppsMap.set(d.id, { id: d.id, ...d.data() });
        });
        applicationsList = Array.from(combinedAppsMap.values());

        const profMap = new Map<string, any>();
        if (cachedPoolItems) {
          cachedPoolItems.forEach((data: any) => {
            const email = (data.email || data.profile?.email || '').toLowerCase().trim();
            const phone = (data.phone || data.profile?.phone || '').replace(/[^0-9]/g, '').slice(-10);
            if (email) profMap.set(email, data);
            if (phone) profMap.set(phone, data);
          });
        } else {
          candsSnap?.docs.forEach((d) => {
            const data = d.data();
            const email = (data.email || data.profile?.email || '').toLowerCase().trim();
            const phone = (data.phone || data.profile?.phone || '').replace(/[^0-9]/g, '').slice(-10);
            if (email) profMap.set(email, { id: d.id, ...data });
            if (phone) profMap.set(phone, { id: d.id, ...data });
          });
        }
        setCandidateProfilesMap(profMap);

        const firestoreDeletedKeys = new Set<string>(deletedLeadKeysRef.current);
        deletedSnap?.docs.forEach((d) => {
          firestoreDeletedKeys.add(d.id);
          const data = d.data();
          if (data.candidateEmail && data.jobId) {
            firestoreDeletedKeys.add(`${data.candidateEmail.toLowerCase().trim()}_${data.jobId}`);
          }
        });
        setDeletedLeadKeys(firestoreDeletedKeys);
        deletedLeadKeysRef.current = firestoreDeletedKeys;

        updateMergedJobs();
      } catch (err) {
        console.warn('Error loading HotLeads data:', err);
        if (active) setLoading(false);
      }
    };

    loadHotLeadsData();

    return () => {
      active = false;
    };
  }, [userUid, userTeamId, userParentRecruiterId, isAdmin, (userProfile as any)?.primaryRecruiterUID, routeInterviewId]);

  // ── Open Candidate Modal and fetch full resume ──
  const handleOpenCandidateModal = async (lead: HotLeadItem) => {
    setSelectedCandidateDetail(lead);
    setActiveModalTab('resume');
    setNewStatusSelection(lead.status || 'Shortlisted');
    setRecruiterNotesInput(lead.recruiterNotes || '');
    const defaultRecruiter = userProfile?.name || userProfile?.fullname || (user as any)?.displayName || '';
    if (lead.scheduledInterview) {
      setScheduleContactPerson(lead.scheduledInterview.contactPerson || defaultRecruiter);
      setScheduleDate(lead.scheduledInterview.date || '');
      setScheduleTime(lead.scheduledInterview.time || '11:00');
      setScheduleMode(lead.scheduledInterview.mode || 'Google Meet');
      setScheduleLocation(lead.scheduledInterview.location || '');
      setScheduleLink(lead.scheduledInterview.link || '');
      setScheduleNotes(lead.scheduledInterview.notes || '');
    } else {
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      setScheduleContactPerson(defaultRecruiter);
      setScheduleDate(tomorrow.toISOString().split('T')[0]);
      setScheduleTime('11:00');
      setScheduleMode('Google Meet');
      setScheduleLocation('');
      setScheduleLink('');
      setScheduleNotes('');
    }

    setIsLoadingCandidateProfile(true);

    try {
      let candidateProfile: any = null;

      // 1. Try querying resumeDumpCandidates by email
      const cleanEmail = lead.candidateEmail.toLowerCase().trim();
      const qCand = query(collection(db, 'resumeDumpCandidates'), where('email', '==', cleanEmail));
      const snap = await getDocs(qCand).catch(() => null);

      if (snap && !snap.empty) {
        candidateProfile = { id: snap.docs[0].id, ...snap.docs[0].data() };
      } else {
        const qCand2 = query(collection(db, 'resumeDumpCandidates'), where('profile.email', '==', cleanEmail));
        const snap2 = await getDocs(qCand2).catch(() => null);
        if (snap2 && !snap2.empty) {
          candidateProfile = { id: snap2.docs[0].id, ...snap2.docs[0].data() };
        } else {
          const qLegacy = query(collection(db, 'resumeDump'), where('email', '==', cleanEmail));
          const snapLegacy = await getDocs(qLegacy).catch(() => null);
          if (snapLegacy && !snapLegacy.empty) {
            candidateProfile = { id: snapLegacy.docs[0].id, ...snapLegacy.docs[0].data() };
          }
        }
      }

      if (candidateProfile) {
        const prof = candidateProfile.profile || {};
        const mergedDetails = {
          experience: candidateProfile.experience || prof.experience || candidateProfile.totalExperienceYears || prof.totalExperienceYears || 'N/A',
          education: candidateProfile.education || prof.education || candidateProfile.highestEducation || prof.highestEducation || 'N/A',
          skills: candidateProfile.skills || prof.skills || [],
          location: candidateProfile.location || prof.location || candidateProfile.city || 'N/A',
          preferredLocations: candidateProfile.preferredLocations || prof.preferredLocations || [],
          currentSalary: candidateProfile.currentSalary || prof.currentSalary || 'N/A',
          expectedSalary: candidateProfile.expectedSalary || prof.expectedSalary || 'N/A',
          noticePeriod: candidateProfile.noticePeriod || prof.noticePeriod || 'Immediate',
          summary: candidateProfile.summary || prof.summary || '',
          resumeUrl: candidateProfile.resumeUrl || prof.resumeUrl || candidateProfile.fileUrl || lead.resumeUrl || '',
          resumeFileName: candidateProfile.resumeFileName || prof.resumeFileName || `${lead.candidateName}_Resume.pdf`,
          extractedText: candidateProfile.extractedText || prof.extractedText || candidateProfile.resumeText || '',
        };

        setSelectedCandidateDetail((prev) =>
          prev && prev.id === lead.id
            ? { ...prev, resumeUrl: mergedDetails.resumeUrl || prev.resumeUrl, candidateDetails: mergedDetails }
            : prev
        );
      }

      // 2. Fetch screening answers from candidateApplications if not already attached to lead
      if (!lead.screeningAnswers || lead.screeningAnswers.length === 0) {
        try {
          const qApp = query(collection(db, 'candidateApplications'), where('candidateEmail', '==', cleanEmail));
          const appSnap = await getDocs(qApp).catch(() => null);
          if (appSnap && !appSnap.empty) {
            const matchDoc = appSnap.docs.find(d => {
              const dData = d.data();
              return dData.jobId === lead.jobId || dData.interviewId === lead.jobId;
            }) || appSnap.docs[0];
            const appData = matchDoc.data();
            if (Array.isArray(appData.screeningAnswers) && appData.screeningAnswers.length > 0) {
              setSelectedCandidateDetail((prev) =>
                prev && prev.id === lead.id
                  ? {
                      ...prev,
                      screeningAnswers: appData.screeningAnswers,
                      screenerPassedCount: appData.screenerPassedCount ?? appData.screeningAnswers.filter((a: any) => a.isPassed !== false).length,
                      screenerTotalCount: appData.screenerTotalCount ?? appData.screeningAnswers.length,
                      screenerScore: appData.screenerScore,
                      screenerSummary: appData.screenerSummary,
                    }
                  : prev
              );
            }
          }
        } catch (e) {
          console.warn('Error fetching screener answers for candidate modal:', e);
        }
      }
    } catch (err) {
      console.warn('Error fetching candidate full profile:', err);
    } finally {
      setIsLoadingCandidateProfile(false);
    }
  };

  // ── Open Masked (Blind Client Copy) Resume Modal ──
  const handleOpenMaskedResume = async (lead: HotLeadItem) => {
    let resumeUrl = lead.resumeUrl || '';
    let resumeFileName = `${lead.candidateName.replace(/\s+/g, '_')}_Resume.pdf`;
    let resumeText = '';
    let details: any = lead.candidateDetails || {};

    if (!resumeUrl && lead.candidateEmail) {
      try {
        const cleanEmail = lead.candidateEmail.toLowerCase().trim();
        const qCand = query(collection(db, 'resumeDumpCandidates'), where('email', '==', cleanEmail));
        const snap = await getDocs(qCand).catch(() => null);
        if (snap && !snap.empty) {
          const cData = snap.docs[0].data();
          resumeUrl = cData.resumeUrl || cData.profile?.resumeUrl || cData.fileUrl || '';
          resumeFileName = cData.resumeFileName || cData.profile?.resumeFileName || resumeFileName;
          resumeText = cData.extractedText || cData.profile?.extractedText || cData.resumeText || '';
          if (!details.location) details.location = cData.location || cData.profile?.location || cData.city;
          if (!details.summary) details.summary = cData.summary || cData.profile?.summary;
          if (!details.skills || details.skills.length === 0) details.skills = cData.skills || cData.profile?.skills || [];
          if (!details.experience) details.experience = cData.experience || cData.profile?.experience || cData.totalExperienceYears;
          if (!details.education) details.education = cData.education || cData.profile?.education;
        }
      } catch (err) {
        console.warn('Error fetching candidate resume for masked copy:', err);
      }
    }

    const resolvedEnrollment =
      (lead as any).enrollmentNumber ||
      (details as any).enrollmentNumber ||
      candidateProfilesMap.get(lead.candidateEmail?.toLowerCase() || '')?.enrollmentNumber ||
      '';

    const morphedData: MorphedCandidateData = {
      id: lead.id,
      enrollmentNumber: resolvedEnrollment,
      name: lead.candidateName,
      email: lead.candidateEmail,
      phone: lead.candidatePhone,
      location: details.location,
      city: details.location,
      currentTitle: lead.jobTitle,
      summary: details.summary,
      totalExperienceYears: details.experience,
      skills: details.skills || [],
      resumeUrl: resumeUrl || lead.resumeUrl,
      resumeFileName,
      resumeText,
      education: Array.isArray(details.education) ? details.education : [],
    };

    setMorphResumeCandidate(morphedData);
  };

  // ── Open AI Match Score Modal with Lazy-Fetch for Screener Answers ──
  const handleOpenScoreModal = async (lead: HotLeadItem, result: JobMatchResult) => {
    setScoreModalData({ lead, result });

    // If screening answers are not yet loaded onto this lead item, lazy fetch from candidateApplications
    if (!lead.screeningAnswers || lead.screeningAnswers.length === 0) {
      try {
        const cleanEmail = (lead.candidateEmail || lead.email || '').toLowerCase().trim();
        if (cleanEmail) {
          const qApp = query(collection(db, 'candidateApplications'), where('candidateEmail', '==', cleanEmail));
          const snap = await getDocs(qApp).catch(() => null);
          if (snap && !snap.empty) {
            const matchDoc = snap.docs.find(d => {
              const dData = d.data();
              return dData.jobId === lead.jobId || dData.interviewId === lead.jobId;
            }) || snap.docs[0];
            const appData = matchDoc.data();
            if (Array.isArray(appData.screeningAnswers) && appData.screeningAnswers.length > 0) {
              setScoreModalData(prev => {
                if (!prev || prev.lead.id !== lead.id) return prev;
                return {
                  ...prev,
                  lead: {
                    ...prev.lead,
                    screeningAnswers: appData.screeningAnswers,
                    screenerPassedCount: appData.screenerPassedCount ?? appData.screeningAnswers.filter((a: any) => a.isPassed !== false).length,
                    screenerTotalCount: appData.screenerTotalCount ?? appData.screeningAnswers.length,
                    screenerScore: appData.screenerScore,
                    screenerSummary: appData.screenerSummary,
                  }
                };
              });
            }
          }
        }
      } catch (e) {
        console.warn('Lazy-fetch screener answers for score modal error:', e);
      }
    }
  };

  // ── WhatsApp Notification Checkmark Handler ──
  const handleToggleWhatsAppNotify = async (checked: boolean) => {
    setNotifyCandidateWhatsApp(checked);
    if (checked) {
      try {
        const activeSessionId = getStoredSessionId((userProfile as any)?.whatsappSessionId);
        const activePasscode = getStoredPasscode((userProfile as any)?.whatsappSessionPasscode);
        const res = await fetchWhatsAppStatus(activeSessionId, activePasscode);
        const isConnected =
          res.status === 'connected' ||
          res.status === 'CONNECTED' ||
          res.status === 'AUTHENTICATED' ||
          res.status === 'READY' ||
          !!res.userInfo;

        if (!isConnected) {
          // If not connected, directly show QR to link WhatsApp!
          setIsWhatsAppModalOpen(true);
          messageBox.show({
            title: 'WhatsApp Disconnected',
            message: 'Scan the QR code with WhatsApp on your phone (Linked Devices) to connect and send candidate notifications.',
            type: 'info',
          });
        }
      } catch (err) {
        setIsWhatsAppModalOpen(true);
      }
    }
  };

  // ── Update Candidate Status and Dispatch Email & WhatsApp Notifications ──
  const handleUpdateStatus = async (
    lead: HotLeadItem,
    targetStatus: string,
    options?: {
      notifyByEmail?: boolean;
      notifyByWhatsApp?: boolean;
      scheduleDetails?: {
        contactPerson?: string;
        date?: string;
        time?: string;
        mode?: string;
        location?: string;
        link?: string;
        notes?: string;
      };
      recruiterNotes?: string;
      rejectionReason?: string;
    }
  ) => {
    setIsUpdatingStatus(true);
    try {
      const notifyEmail = isTrialActive ? (options?.notifyByEmail ?? notifyCandidateEmail) : false;
      const notifyWhatsApp = isTrialActive ? (options?.notifyByWhatsApp ?? notifyCandidateWhatsApp) : false;
      const updateData: any = {
        status: targetStatus,
        statusUpdatedAt: new Date().toISOString(),
      };
      if (options?.scheduleDetails) {
        updateData.scheduledInterview = options.scheduleDetails;
      }
      if (options?.recruiterNotes !== undefined) {
        updateData.recruiterNotes = options.recruiterNotes;
      }
      if (options?.rejectionReason !== undefined) {
        updateData.rejectionReason = options.rejectionReason;
      }

      // 1. Update in candidateApplications & jobApplications collections (strictly scoped to this candidate email + jobId)
      const cleanLeadEmail = (lead.candidateEmail || '').toLowerCase().trim();
      if (lead.applicationDocId) {
        await Promise.all([
          updateDoc(doc(db, 'candidateApplications', lead.applicationDocId), updateData).catch(() => {}),
          updateDoc(doc(db, 'jobApplications', lead.applicationDocId), updateData).catch(() => {}),
        ]);
      }
      if (cleanLeadEmail) {
        const [candAppsSnap, jobAppsSnap] = await Promise.all([
          getDocs(query(collection(db, 'candidateApplications'), where('candidateEmail', '==', cleanLeadEmail))).catch(() => null),
          getDocs(query(collection(db, 'jobApplications'), where('candidateEmail', '==', cleanLeadEmail))).catch(() => null),
        ]);
        const updatePromises: Promise<any>[] = [];
        candAppsSnap?.docs.forEach((d) => {
          const data = d.data();
          if (d.id !== lead.applicationDocId && (data.jobId === lead.jobId || data.interviewId === lead.jobId)) {
            updatePromises.push(updateDoc(doc(db, 'candidateApplications', d.id), updateData).catch(() => {}));
          }
        });
        jobAppsSnap?.docs.forEach((d) => {
          const data = d.data();
          if (d.id !== lead.applicationDocId && (data.jobId === lead.jobId || data.interviewId === lead.jobId)) {
            updatePromises.push(updateDoc(doc(db, 'jobApplications', d.id), updateData).catch(() => {}));
          }
        });
        if (updatePromises.length > 0) {
          await Promise.all(updatePromises);
        }
      }

      // 2. Update candidateData in jobs & interviews collections (strictly for this candidate email)
      if (lead.jobId && cleanLeadEmail) {
        const updateJobCandidateStatus = async (collName: string) => {
          try {
            const jDoc = await getDoc(doc(db, collName, lead.jobId));
            if (jDoc.exists()) {
              const data = jDoc.data();
              const cData = data.candidateData || [];
              const updatedCData = cData.map((c: any) => {
                if (c.email && c.email.toLowerCase().trim() === cleanLeadEmail) {
                  return { ...c, status: targetStatus, ...updateData };
                }
                return c;
              });
              await updateDoc(doc(db, collName, lead.jobId), {
                candidateData: updatedCData,
                updatedAt: new Date().toISOString(),
              });
            }
          } catch (e) {
            console.warn(`[updateJobCandidateStatus] ${collName} update notice:`, e);
          }
        };
        await Promise.all([
          updateJobCandidateStatus('jobs'),
          updateJobCandidateStatus('interviews'),
        ]);
      }

      // 3. Dispatch Email Notification via SES if checkmark is active
      let emailDispatched = false;
      if (notifyEmail && lead.candidateEmail && lead.candidateEmail.includes('@')) {
        const emailRes = await sendAtsCandidateStatusEmail({
          candidateEmail: lead.candidateEmail,
          candidateName: lead.candidateName,
          jobTitle: lead.jobTitle,
          companyName: lead.companyName || userProfile?.company || 'InterviewXpert',
          newStatus: targetStatus,
          scheduleDetails: options?.scheduleDetails,
          recruiterNotes: options?.recruiterNotes,
          recruiterName: userProfile?.name || userProfile?.fullname || (user as any)?.displayName || 'Recruiter',
          recruiterPhone: userProfile?.phone || '',
          recruiterEmail: userProfile?.email || user?.email,
          candidatePortalLink: `${window.location.origin}/candidate?job=${lead.jobId}${lead.candidateEmail ? `&email=${encodeURIComponent(lead.candidateEmail)}` : ''}`,
        });
        emailDispatched = emailRes.success;
      }

      // 4. Dispatch WhatsApp Notification if checkmark is active
      let waDispatched = false;
      if (notifyWhatsApp) {
        const candPhone = lead.candidatePhone || lead.candidateDetails?.phone || '';
        if (!candPhone) {
          messageBox.show({
            title: 'Phone Number Missing',
            message: `Candidate ${lead.candidateName} does not have a phone number on file to receive WhatsApp notifications.`,
            type: 'warning',
          });
        } else {
          try {
            const activeSessionId = getStoredSessionId((userProfile as any)?.whatsappSessionId);
            const activePasscode = getStoredPasscode((userProfile as any)?.whatsappSessionPasscode);
            const statusRes = await fetchWhatsAppStatus(activeSessionId, activePasscode);
            const isConnected =
              statusRes.status === 'connected' ||
              statusRes.status === 'CONNECTED' ||
              statusRes.status === 'AUTHENTICATED' ||
              statusRes.status === 'READY' ||
              !!statusRes.userInfo;

            if (!isConnected) {
              // Not connected: directly show QR to link WhatsApp!
              setIsWhatsAppModalOpen(true);
              messageBox.show({
                title: 'WhatsApp Disconnected',
                message: 'WhatsApp is not connected. Scan the QR code with WhatsApp to connect and send status notifications.',
                type: 'warning',
              });
            } else {
              const waRes = await sendAtsCandidateStatusWhatsApp({
                candidatePhone: candPhone,
                candidateName: lead.candidateName,
                jobTitle: lead.jobTitle,
                companyName: lead.companyName || userProfile?.company || 'InterviewXpert',
                newStatus: targetStatus,
                scheduleDetails: options?.scheduleDetails,
                recruiterNotes: options?.recruiterNotes,
                recruiterName: userProfile?.name || userProfile?.fullname || (user as any)?.displayName || 'Recruiter',
                candidatePortalLink: `${window.location.origin}/candidate?job=${lead.jobId}${lead.candidateEmail ? `&email=${encodeURIComponent(lead.candidateEmail)}` : ''}`,
                sessionId: activeSessionId,
                passcode: activePasscode,
              });
              waDispatched = waRes.success;
            }
          } catch (waErr: any) {
            console.error('Error dispatching WhatsApp status update:', waErr);
            setIsWhatsAppModalOpen(true);
          }
        }
      }

      // 4. Update local state immediately
      setLeads((prev) =>
        prev.map((l) =>
          l.id === lead.id
            ? {
                ...l,
                status: targetStatus,
                statusUpdatedAt: updateData.statusUpdatedAt,
                scheduledInterview: options?.scheduleDetails || l.scheduledInterview,
                recruiterNotes: options?.recruiterNotes !== undefined ? options.recruiterNotes : l.recruiterNotes,
              }
            : l
        )
      );

      if (selectedCandidateDetail && selectedCandidateDetail.id === lead.id) {
        setSelectedCandidateDetail((prev) =>
          prev
            ? {
                ...prev,
                status: targetStatus,
                statusUpdatedAt: updateData.statusUpdatedAt,
                scheduledInterview: options?.scheduleDetails || prev.scheduledInterview,
                recruiterNotes: options?.recruiterNotes !== undefined ? options.recruiterNotes : prev.recruiterNotes,
              }
            : null
        );
      }

      const notificationParts = [];
      if (emailDispatched) notificationParts.push('Email sent');
      if (waDispatched) notificationParts.push('WhatsApp sent');
      const notificationSummary = notificationParts.length > 0 ? ` (${notificationParts.join(', ')})` : '';

      // Realtime Client Review Link Sync:
      // If candidate is shortlisted, they appear on the link; if moved to any other status, they are auto-removed!
      const updatedLeads = leads.map((l) =>
        l.id === lead.id ? { ...l, status: targetStatus } : l
      );
      if (lead.jobId) {
        syncJobShortlist(lead.jobId, updatedLeads).catch((e) =>
          console.warn('Realtime shortlist sync notice:', e)
        );
      }

      messageBox.showSuccess(
        `✅ Application status for ${lead.candidateName} moved to "${targetStatus}"!${notificationSummary}`
      );
    } catch (err: any) {
      console.error('Failed to update candidate status:', err);
      messageBox.showError(`Failed to update status: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  // ── Confirm Status Change from Quick Prompt Modal ──
  const handleConfirmStatusChange = async (overrideMode?: 'both' | 'whatsapp' | 'email' | 'none') => {
    if (!statusChangePrompt) return;
    const { lead, targetStatus } = statusChangePrompt;
    const modeToUse = overrideMode || notifyMode;

    const notifyByWhatsApp = modeToUse === 'both' || modeToUse === 'whatsapp';
    const notifyByEmail = modeToUse === 'both' || modeToUse === 'email';

    let schedulePayload = undefined;
    if (targetStatus === 'Interview Scheduled') {
      schedulePayload = {
        date: statusPromptDate,
        time: statusPromptTime,
        mode: statusPromptMode,
        link: statusPromptLink,
        notes: statusPromptNotes,
      };
    }

    const promptLead = statusChangePrompt.lead;
    const promptNotes = statusPromptNotes;
    const promptReason = statusPromptReason.trim();
    setStatusChangePrompt(null);
    setStatusPromptReason('');

    if (!isTrialActive && modeToUse !== 'none') {
      await handleUpdateStatus(promptLead, targetStatus, {
        notifyByEmail: false,
        notifyByWhatsApp: false,
        scheduleDetails: schedulePayload,
        recruiterNotes: promptNotes.trim() ? promptNotes.trim() : undefined,
        rejectionReason: promptReason || undefined,
      });

      const statusMsg = `Hello ${promptLead.candidateName},\n\nYour application status for ${promptLead.jobTitle} has been updated to: ${targetStatus}.\n${promptNotes.trim() ? `\nNote: ${promptNotes.trim()}\n` : ''}\nBest regards,\nHiring Team`;
      if (modeToUse === 'whatsapp' || modeToUse === 'both') {
        const rawPhone = String(promptLead.candidatePhone || '').replace(/\D/g, '');
        const waPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
        window.open(
          waPhone
            ? `https://web.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(statusMsg)}`
            : `https://wa.me/?text=${encodeURIComponent(statusMsg)}`,
          '_blank'
        );
      }
      if (modeToUse === 'email' || modeToUse === 'both') {
        const subject = `Application Update: ${promptLead.jobTitle} — ${targetStatus}`;
        const to = promptLead.candidateEmail ? encodeURIComponent(promptLead.candidateEmail) : '';
        window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(statusMsg)}`;
      }
      return;
    }

    await handleUpdateStatus(promptLead, targetStatus, {
      notifyByEmail,
      notifyByWhatsApp,
      scheduleDetails: schedulePayload,
      recruiterNotes: promptNotes.trim() ? promptNotes.trim() : undefined,
      rejectionReason: promptReason || undefined,
    });
  };

  // ── Objective & Unbiased Candidate Match Evaluation ──
  const getLeadMatchResult = useCallback((lead: HotLeadItem): JobMatchResult | null => {
    // Find applied job by id or accessCode
    const job = jobs.find((j) => j.id === lead.jobId || j.jobId === lead.jobId || (lead.accessCode && j.accessCode === lead.accessCode));
    if (!job) return null;

    const cleanEmail = (lead.candidateEmail || '').toLowerCase().trim();
    const cleanPhone = (lead.candidatePhone || '').replace(/[^0-9]/g, '').slice(-10);
    const dumpCandidate = (cleanEmail ? candidateProfilesMap.get(cleanEmail) : null) || 
                          (cleanPhone ? candidateProfilesMap.get(cleanPhone) : null) || {};

    const details = lead.candidateDetails || {};
    
    // Skills consolidation
    const rawSkills: string[] = [
      ...(Array.isArray(details.skills) ? details.skills : []),
      ...(Array.isArray(dumpCandidate.skills) ? dumpCandidate.skills : []),
      ...(Array.isArray(dumpCandidate.profile?.skills) ? dumpCandidate.profile.skills : []),
    ];
    const skills = Array.from(new Set(rawSkills.map(s => String(s).trim()).filter(Boolean)));

    // Education consolidation
    const education = details.education || dumpCandidate.education || dumpCandidate.profile?.education || dumpCandidate.highestEducation || '';

    // Experience consolidation
    const rawExp = details.experience ?? dumpCandidate.experience ?? dumpCandidate.totalExperienceYears ?? dumpCandidate.profile?.experience ?? 0;
    const experience = typeof rawExp === 'number' ? rawExp : parseFloat(String(rawExp)) || 0;

    // Location consolidation
    const location = details.location || dumpCandidate.location || dumpCandidate.city || dumpCandidate.profile?.city || '';

    // Text / summary for skill & domain extraction fallback
    const resumeText = details.extractedText || dumpCandidate.resumeText || dumpCandidate.extractedText || details.summary || dumpCandidate.summary || '';

    const candidateProfile: CandidateMatchProfile = {
      name: lead.candidateName,
      email: lead.candidateEmail,
      phone: lead.candidatePhone,
      location,
      city: location,
      skills,
      education,
      experience,
      totalExperienceYears: experience,
      resumeText,
      summary: details.summary || dumpCandidate.summary || '',
      preferredDomains: dumpCandidate.domains || dumpCandidate.preferredDomains || [],
    };

    const matchResult = calculateJobMatchScore(job, candidateProfile);

    // Harmonize with previously persisted matchScore if it exists and is higher
    if (lead.matchScore && lead.matchScore > matchResult.overallScore) {
      matchResult.overallScore = lead.matchScore;
      if (lead.matchGrade) {
        matchResult.matchGrade = lead.matchGrade as any;
      }
    }

    return matchResult;
  }, [jobs, candidateProfilesMap]);

  // ── Filtered Leads ──-
  const filteredLeads = useMemo(() => {
    if (!selectedJobId) return [];
    const list = leads.filter((lead) => {
      // Tab filter
      if (activeTab === 'under_review' && (lead.status && lead.status !== 'Under Review' && lead.status !== 'New')) return false;
      if (activeTab === 'shortlisted' && lead.status !== 'Shortlisted') return false;
      if (activeTab === 'scheduled' && lead.status !== 'Interview Scheduled' && !lead.status?.includes('Round')) return false;
      if (activeTab === 'hired' && lead.status !== 'Hired' && lead.status !== 'Offer Extended') return false;
      if (activeTab === 'rejected' && lead.status !== 'Rejected' && lead.status !== 'On Hold') return false;

      // Stage filter
      if (stageFilter !== 'all' && lead.status !== stageFilter) return false;

      // External vs Database filter
      const isExt = Boolean(lead.isExternalCandidate || lead.candidateSource === 'external' || lead.source === 'External Candidate Apply' || lead.source === 'external_quick_apply');
      if (sourceFilter === 'external' && !isExt) return false;
      if (sourceFilter === 'database' && isExt) return false;

      // Job filter
      if (selectedJobId !== 'all' && lead.jobId !== selectedJobId) return false;

      // Search term
      if (searchTerm.trim()) {
        const queryLower = searchTerm.toLowerCase();
        const cleanNum = queryLower.replace(/^[#\s]+/, '').trim();
        const matchesName = lead.candidateName.toLowerCase().includes(queryLower);
        const matchesEnrollment = String((lead as any).enrollmentNumber || '').toLowerCase().includes(queryLower);
        const matchesEmail = lead.candidateEmail.toLowerCase().includes(queryLower);
        const matchesPhone = lead.candidatePhone.toLowerCase().includes(queryLower);
        const matchesJob = lead.jobTitle.toLowerCase().includes(queryLower);
        const job = jobs.find((j) => j.id === lead.jobId);
        const jobNo = String(job?.jobNo || job?.jobNumber || lead.accessCode || '').toLowerCase();
        const matchesJobNo = Boolean(
          cleanNum && (
            jobNo.includes(cleanNum) ||
            lead.jobId.toLowerCase().includes(cleanNum) ||
            (lead.accessCode && lead.accessCode.toLowerCase().includes(cleanNum))
          )
        );
        if (!matchesName && !matchesEnrollment && !matchesEmail && !matchesPhone && !matchesJob && !matchesJobNo) return false;
      }

      return true;
    });

    // Score Sorting
    if (scoreSortOrder === 'score_desc') {
      return [...list].sort((a, b) => {
        const scoreA = getLeadMatchResult(a)?.overallScore ?? (a.matchScore || 0);
        const scoreB = getLeadMatchResult(b)?.overallScore ?? (b.matchScore || 0);
        return scoreB - scoreA;
      });
    }
    if (scoreSortOrder === 'score_asc') {
      return [...list].sort((a, b) => {
        const scoreA = getLeadMatchResult(a)?.overallScore ?? (a.matchScore || 0);
        const scoreB = getLeadMatchResult(b)?.overallScore ?? (b.matchScore || 0);
        return scoreA - scoreB;
      });
    }

    return list;
  }, [leads, activeTab, stageFilter, selectedJobId, searchTerm, jobs, scoreSortOrder, getLeadMatchResult]);

  // ── KPI Metrics (Scoped to Selected Job) ──
  const jobScopedLeads = useMemo(() => {
    if (!selectedJobId) return [];
    if (selectedJobId === 'all') return leads;
    return leads.filter((l) => l.jobId === selectedJobId);
  }, [leads, selectedJobId]);

  const stats = useMemo(() => {
    const total = jobScopedLeads.length;
    const underReview = jobScopedLeads.filter((l) => !l.status || l.status === 'Under Review' || l.status === 'New').length;
    const shortlisted = jobScopedLeads.filter((l) => l.status === 'Shortlisted').length;
    const scheduled = jobScopedLeads.filter((l) => l.status === 'Interview Scheduled' || l.status?.includes('Round')).length;
    const hired = jobScopedLeads.filter((l) => l.status === 'Hired' || l.status === 'Offer Extended').length;

    return { total, underReview, shortlisted, scheduled, hired };
  }, [jobScopedLeads]);

  const shortlistedCountForJob = useMemo(() => {
    if (selectedJobId === 'all') return 0;
    return leads.filter((l) => l.jobId === selectedJobId && l.status === 'Shortlisted').length;
  }, [selectedJobId, leads]);

  // Click outside & Escape key handler for job dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (jobDropdownRef.current && !jobDropdownRef.current.contains(event.target as Node)) {
        setIsJobDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsJobDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const selectedJobTitle = useMemo(() => {
    if (!selectedJobId) return 'Select a Job...';
    if (selectedJobId === 'all') return 'All Jobs';
    const found = jobs.find((j) => j.id === selectedJobId);
    if (!found) return 'Select a Job...';
    const jobNum = found.jobNo || found.jobNumber || found.accessCode;
    const prefix = jobNum ? `#${jobNum} • ` : '';
    return `${prefix}${found.title || 'Untitled Role'}`;
  }, [selectedJobId, jobs]);

  const handleTabChange = (tab: typeof activeTab) => {
    setActiveTab(tab);
    setStageFilter('all');
  };

  const handleStageChange = (stage: string) => {
    setStageFilter(stage);
    if (stage !== 'all') {
      setActiveTab('all');
    }
  };

  const hasActiveFilters = Boolean(
    searchTerm.trim() || (!routeInterviewId && selectedJobId) || stageFilter !== 'all' || activeTab !== 'all' || scoreSortOrder !== 'default'
  );

  const handleExportExcel = () => {
    const targetLeads =
      selectedLeadIds.length > 0
        ? filteredLeads.filter((l) => selectedLeadIds.includes(l.id))
        : filteredLeads;

    if (targetLeads.length === 0) {
      messageBox.showWarning('No candidates available to export.');
      return;
    }

    const formatEdu = (edu: any): string => {
      if (!edu) return '';
      if (typeof edu === 'string') return edu;
      if (Array.isArray(edu)) {
        return edu
          .map((e) =>
            typeof e === 'string'
              ? e
              : [e?.degree, e?.institution, e?.year].filter(Boolean).join(' - ')
          )
          .filter(Boolean)
          .join('; ');
      }
      if (typeof edu === 'object') {
        return [edu.degree, edu.institution, edu.year].filter(Boolean).join(' - ');
      }
      return String(edu);
    };

    const formatDateVal = (val: any): string => {
      if (!val) return '';
      try {
        const d = val?.toDate ? val.toDate() : new Date(val);
        return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN');
      } catch {
        return '';
      }
    };

    const rows = targetLeads.map((lead, idx) => {
      const matchInfo = leadMatchMap.get(lead.id);
      const d = lead.candidateDetails || {};
      const skillsVal = Array.isArray(d.skills)
        ? d.skills.join(', ')
        : typeof d.skills === 'string'
          ? d.skills
          : '';
      const prefLocs = Array.isArray(d.preferredLocations)
        ? d.preferredLocations.join(', ')
        : '';

      return {
        'Sr. No.': idx + 1,
        'Candidate Name': lead.candidateName || '',
        'Email': lead.candidateEmail || '',
        'Phone': lead.candidatePhone || '',
        'Job Code': lead.accessCode || '',
        'Job Title': lead.jobTitle || '',
        'Company': lead.companyName || '',
        'ATS Stage': lead.status || 'Under Review',
        'Source':
          lead.candidateSource ||
          lead.source ||
          (lead.isExternalCandidate ? 'External Candidate Apply' : 'Quick Apply'),
        'Applied Date': formatDateVal(lead.appliedAt),
        'AI Match Score (%)': matchInfo?.score ?? lead.matchScore ?? '',
        'Match Grade': matchInfo?.grade ?? lead.matchGrade ?? '',
        'Experience': d.experience !== undefined && d.experience !== null ? String(d.experience) : '',
        'Education': formatEdu(d.education),
        'Location': d.location || '',
        'Preferred Locations': prefLocs,
        'Skills': skillsVal,
        'Current Salary': d.currentSalary || '',
        'Expected Salary': d.expectedSalary || '',
        'Notice Period': d.noticePeriod || '',
        'Summary': d.summary || '',
        'Interview Date': lead.scheduledInterview?.date || '',
        'Interview Time': lead.scheduledInterview?.time || '',
        'Interview Mode': lead.scheduledInterview?.mode || '',
        'Interview Location / Link':
          lead.scheduledInterview?.location || lead.scheduledInterview?.link || '',
        'Recruiter Notes / Reason':
          (lead as any).rejectionReason || lead.recruiterNotes || '',
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    worksheet['!cols'] = [
      { wch: 8 },
      { wch: 24 },
      { wch: 28 },
      { wch: 16 },
      { wch: 12 },
      { wch: 26 },
      { wch: 20 },
      { wch: 18 },
      { wch: 20 },
      { wch: 14 },
      { wch: 16 },
      { wch: 15 },
      { wch: 12 },
      { wch: 26 },
      { wch: 18 },
      { wch: 22 },
      { wch: 32 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 36 },
      { wch: 14 },
      { wch: 12 },
      { wch: 14 },
      { wch: 28 },
      { wch: 30 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Candidate Responses');
    const safeJobSlug = (selectedJob?.title || 'Candidates')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32);
    const dateStamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(workbook, `${safeJobSlug || 'Candidates'}_Responses_${dateStamp}.xlsx`);
    messageBox.showSuccess(`Exported ${rows.length} candidate${rows.length === 1 ? '' : 's'} to Excel (without resume).`);
  };

  const handleResetFilters = () => {
    setSearchTerm('');
    setSelectedJobId(routeInterviewId || '');
    setStageFilter('all');
    setActiveTab('all');
    setScoreSortOrder('default');
  };

  // ── Selection Handlers ──
  const handleToggleSelectAll = () => {
    if (filteredLeads.length === 0) return;
    const allFilteredIds = filteredLeads.map((l) => l.id);
    const areAllSelected = allFilteredIds.every((id) => selectedLeadIds.includes(id));
    if (areAllSelected) {
      setSelectedLeadIds((prev) => prev.filter((id) => !allFilteredIds.includes(id)));
    } else {
      setSelectedLeadIds((prev) => Array.from(new Set([...prev, ...allFilteredIds])));
    }
  };

  const toggleSelectLead = (id: string) => {
    setSelectedLeadIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  // ── Send WhatsApp Reminder ──
  const handleSendWhatsAppReminder = async (lead: HotLeadItem) => {
    if (!lead.candidatePhone) {
      messageBox.showError(`Phone number missing for candidate ${lead.candidateName}.`);
      return;
    }

    setSendingReminderId(`wa_${lead.id}`);
    try {
      const res = await sendInterviewWhatsAppInvite({
        phone: lead.candidatePhone,
        candidateName: lead.candidateName,
        jobTitle: lead.jobTitle,
        interviewLink: lead.interviewLink,
        accessCode: lead.accessCode,
        isReminder: true,
        options: {
          deadline: lead.deadline,
          recruiterName: userProfile?.name || userProfile?.fullname || 'Recruiter',
          recruiterPhone: userProfile?.phone || '',
          recruiterUid: userUid,
        },
      });

      if (res.success) {
        messageBox.showSuccess(`WhatsApp reminder sent to ${lead.candidateName}!`);
      } else {
        const text = buildWhatsAppInviteText({
          candidateName: lead.candidateName,
          jobTitle: lead.jobTitle,
          interviewLink: lead.interviewLink,
          accessCode: lead.accessCode,
          isReminder: true,
          options: { deadline: lead.deadline },
        });
        openWhatsAppWebInvite(lead.candidatePhone, text);
        messageBox.showInfo(`Opening WhatsApp Web chat for ${lead.candidateName}...`);
      }
    } catch (err: any) {
      console.error('WhatsApp reminder error:', err);
      const text = buildWhatsAppInviteText({
        candidateName: lead.candidateName,
        jobTitle: lead.jobTitle,
        interviewLink: lead.interviewLink,
        accessCode: lead.accessCode,
        isReminder: true,
        options: { deadline: lead.deadline },
      });
      openWhatsAppWebInvite(lead.candidatePhone, text);
      messageBox.showInfo(`Opening WhatsApp Web chat for ${lead.candidateName}...`);
    } finally {
      setSendingReminderId(null);
    }
  };

  // ── Send Email Reminder ──
  const handleSendEmailReminder = async (lead: HotLeadItem) => {
    setSendingReminderId(`email_${lead.id}`);
    try {
      const job = jobs.find((j) => j.id === lead.jobId);
      const result = await sendInterviewInvitations(
        [{ email: lead.candidateEmail, name: lead.candidateName }],
        lead.jobTitle,
        lead.interviewLink,
        lead.accessCode,
        true,
        {
          location: (job as any)?.location,
          qualification: (job as any)?.qualifications || (job as any)?.education,
          experience: (job as any)?.experience,
          salary: (job as any)?.salary || (job as any)?.salaryRange,
          deadline: lead.deadline,
          recruiterName: userProfile?.name || userProfile?.fullname || 'Recruiter',
          recruiterPhone: userProfile?.phone || '',
          recruiterEmail: userProfile?.email || user?.email,
          recruiterUid: userUid,
        }
      );

      if (result.success) {
        messageBox.showSuccess(`Email reminder sent to ${lead.candidateName}!`);
      } else {
        messageBox.showError(`Failed to send email: ${result.error || 'Unknown error'}`);
      }
    } catch (err: any) {
      console.error('Email reminder error:', err);
      messageBox.showError(`Failed to send email: ${err?.message || 'Unknown error'}`);
    } finally {
      setSendingReminderId(null);
    }
  };

  const canDeleteLeads = isPrimaryRecruiter(userProfile);

  // ── Delete Leads (Comprehensive, permanent Firestore deletion) ──
  const executeDeleteLeads = async (leadsToDelete: HotLeadItem[]) => {
    if (!canDeleteLeads) {
      messageBox.showError('Only the main recruiter can delete candidate applications.');
      return;
    }
    if (!leadsToDelete.length) return;
    setIsDeletingLeads(true);

    // 1. Optimistic immediate update to local state & ref
    const newKeys = new Set(deletedLeadKeysRef.current);
    leadsToDelete.forEach((l) => {
      const cleanEmail = (l.candidateEmail || '').toLowerCase().trim();
      newKeys.add(l.id);
      if (cleanEmail && l.jobId) {
        newKeys.add(`${cleanEmail}_${l.jobId}`);
      }
      if (cleanEmail && l.accessCode) {
        newKeys.add(`${cleanEmail}_${l.accessCode}`);
      }
      if (l.applicationDocId) {
        newKeys.add(l.applicationDocId);
      }
    });
    saveDeletedKeys(newKeys);

    setLeads((prev) => prev.filter((l) => !leadsToDelete.some((del) => del.id === l.id)));
    setSelectedLeadIds((prev) => prev.filter((id) => !leadsToDelete.some((del) => del.id === id)));

    if (selectedCandidateDetail && leadsToDelete.some((del) => del.id === selectedCandidateDetail.id)) {
      setSelectedCandidateDetail(null);
    }

    try {
      const deletePromises: Promise<any>[] = [];

      for (const lead of leadsToDelete) {
        const cleanEmail = (lead.candidateEmail || '').toLowerCase().trim();
        const targetJobId = lead.jobId;
        const targetAccessCode = lead.accessCode;

        // A. Delete direct application doc if known
        if (lead.applicationDocId) {
          deletePromises.push(
            deleteDoc(doc(db, 'candidateApplications', lead.applicationDocId)).catch(() => {})
          );
          deletePromises.push(
            deleteDoc(doc(db, 'jobApplications', lead.applicationDocId)).catch(() => {})
          );
        }

        // B. Query & delete any matching candidateApplications by email + jobId/interviewId
        if (cleanEmail) {
          const qCandApps1 = query(
            collection(db, 'candidateApplications'),
            where('candidateEmail', '==', cleanEmail)
          );
          deletePromises.push(
            getDocs(qCandApps1).then((snap) => {
              const subDeletes = snap.docs
                .filter((d) => {
                  const data = d.data();
                  return (
                    !targetJobId ||
                    data.jobId === targetJobId ||
                    data.interviewId === targetJobId ||
                    (targetAccessCode && data.jobAccessCode === targetAccessCode)
                  );
                })
                .map((d) => deleteDoc(d.ref).catch(() => {}));
              return Promise.all(subDeletes);
            }).catch(() => {})
          );

          const qCandApps2 = query(
            collection(db, 'candidateApplications'),
            where('email', '==', cleanEmail)
          );
          deletePromises.push(
            getDocs(qCandApps2).then((snap) => {
              const subDeletes = snap.docs
                .filter((d) => {
                  const data = d.data();
                  return (
                    !targetJobId ||
                    data.jobId === targetJobId ||
                    data.interviewId === targetJobId ||
                    (targetAccessCode && data.jobAccessCode === targetAccessCode)
                  );
                })
                .map((d) => deleteDoc(d.ref).catch(() => {}));
              return Promise.all(subDeletes);
            }).catch(() => {})
          );

          // C. Query & delete any matching jobApplications by email + jobId/interviewId
          const qJobApps = query(
            collection(db, 'jobApplications'),
            where('candidateEmail', '==', cleanEmail)
          );
          deletePromises.push(
            getDocs(qJobApps).then((snap) => {
              const subDeletes = snap.docs
                .filter((d) => {
                  const data = d.data();
                  return (
                    !targetJobId ||
                    data.jobId === targetJobId ||
                    data.interviewId === targetJobId
                  );
                })
                .map((d) => deleteDoc(d.ref).catch(() => {}));
              return Promise.all(subDeletes);
            }).catch(() => {})
          );
        }

        // D. Clean candidateData and candidateEmails from the Job / Interview documents in Firestore
        const cleanJobDoc = async (col: 'interviews' | 'jobs', id: string) => {
          try {
            const jobRef = doc(db, col, id);
            const jobSnap = await getDoc(jobRef);
            if (jobSnap.exists()) {
              const data = jobSnap.data();
              const emails = Array.isArray(data.candidateEmails) ? data.candidateEmails : [];
              const candData = Array.isArray(data.candidateData) ? data.candidateData : [];

              const newEmails = emails.filter(
                (e: string) => String(e || '').toLowerCase().trim() !== cleanEmail
              );
              const newCandData = candData.filter(
                (c: any) => String(c?.email || '').toLowerCase().trim() !== cleanEmail
              );

              if (newEmails.length !== emails.length || newCandData.length !== candData.length) {
                await updateDoc(jobRef, {
                  candidateEmails: newEmails,
                  candidateData: newCandData,
                });
              }
            }
          } catch (e) {
            console.warn(`[cleanJobDoc] Error updating ${col}/${id}:`, e);
          }
        };

        if (targetJobId) {
          deletePromises.push(cleanJobDoc('interviews', targetJobId));
          deletePromises.push(cleanJobDoc('jobs', targetJobId));
        }

        // E. Record tombstones in deletedApplications (so ALL production devices / tabs stay synced)
        const tombstoneId = `${cleanEmail}_${targetJobId}`;
        deletePromises.push(
          setDoc(doc(db, 'deletedApplications', tombstoneId), {
            id: tombstoneId,
            candidateEmail: cleanEmail,
            jobId: targetJobId || '',
            deletedAt: serverTimestamp(),
            deletedBy: userUid || 'recruiter',
          }).catch((err) => console.warn('Tombstone save warning:', err))
        );

        if (targetAccessCode && targetAccessCode !== targetJobId) {
          const tombstoneId2 = `${cleanEmail}_${targetAccessCode}`;
          deletePromises.push(
            setDoc(doc(db, 'deletedApplications', tombstoneId2), {
              id: tombstoneId2,
              candidateEmail: cleanEmail,
              jobId: targetAccessCode,
              deletedAt: serverTimestamp(),
              deletedBy: userUid || 'recruiter',
            }).catch((err) => console.warn('Tombstone save warning:', err))
          );
        }
      }

      await Promise.all(deletePromises);

      // Realtime Client Review Link Sync: Auto-remove deleted candidates from the job's client link
      const remainingLeads = leads.filter((l) => !leadsToDelete.some((del) => del.id === l.id));
      const affectedJobIds = new Set(leadsToDelete.map((l) => l.jobId).filter(Boolean));
      affectedJobIds.forEach((jId) => {
        syncJobShortlist(jId, remainingLeads).catch((e) => console.warn('Shortlist deletion sync notice:', e));
      });
      messageBox.showSuccess(
        leadsToDelete.length === 1
          ? `Application for "${leadsToDelete[0].candidateName || leadsToDelete[0].candidateEmail}" permanently deleted!`
          : `Successfully deleted ${leadsToDelete.length} applications!`
      );
    } catch (err: any) {
      console.error('[executeDeleteLeads] Error:', err);
      messageBox.showError(`Failed to delete lead: ${err?.message || 'Unknown error'}`);
    } finally {
      setIsDeletingLeads(false);
      setDeletingLeadId(null);
    }
  };

  const handleDeleteSingleLead = (lead: HotLeadItem) => {
    setDeletingLeadId(lead.id);
    messageBox.showConfirm(
      `Are you sure you want to delete lead "${lead.candidateName || lead.candidateEmail}"?`,
      () => executeDeleteLeads([lead]),
      () => setDeletingLeadId(null)
    );
  };

  const formatDate = (val: any) => {
    if (!val) return '—';
    try {
      const date = val?.toDate ? val.toDate() : val instanceof Date ? val : new Date(val);
      if (isNaN(date.getTime())) return '—';
      return date.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '—';
    }
  };

  if (loading) {
    return <RecruiterInterviewsSkeleton />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#F8F9F5] text-[#111215] font-sans transition-colors">
      {/* ── 1. Top Section Header ── */}
      <section className="shrink-0 border-b border-[#E4E7DC] bg-[#F8F9F5]">
        <div className="flex flex-col gap-3 px-4 py-4 sm:px-6 sm:py-5 lg:px-8 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <div className="flex items-center gap-2.5">
              <Link
                to="/recruiter/jobs"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E7DC] bg-white px-3 py-1 text-xs font-semibold text-[#111215] shadow-xs transition-colors hover:bg-[#F8F9F5]"
              >
                <ArrowLeft className="w-3 h-3 text-[#575A51]" />
                <span>Dashboard</span>
              </Link>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E7DC] bg-white px-3 py-1 text-[11px] font-semibold tracking-wider uppercase text-[#575A51] shadow-xs">
                <span className="h-1.5 w-1.5 rounded-full bg-[#8FB305] animate-pulse" />
                <span>Candidate Pipeline</span>
              </div>
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#111215] flex items-center gap-2.5 flex-wrap">
              <User className="w-6 h-6 text-[#111215]" />
              <span>
                {routeInterviewId && selectedJobTitle !== 'Select a Job...'
                  ? `${selectedJobTitle} — Responses`
                  : routeInterviewId
                  ? 'Job Responses'
                  : 'Candidate Responses & Applications'}
              </span>
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#575A51] max-w-3xl">
              {routeInterviewId
                ? 'Manage candidate applications, review resumes, and progress ATS pipeline stages for this role.'
                : 'Manage candidate applications, review resumes, progress ATS pipeline stages, and dispatch candidate email notifications.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              to="/recruiter/all-jobs"
              className="inline-flex items-center gap-2 rounded-full border border-[#E4E7DC] bg-white px-4 py-2 text-xs font-semibold text-[#111215] shadow-xs transition-colors hover:bg-[#F8F9F5]"
            >
              <Briefcase className="w-3.5 h-3.5 text-[#575A51]" />
              <span>All Jobs</span>
            </Link>
          </div>
        </div>
      </section>

      {/* ── Unique Client Review Link for Selected Job (Free Trial Only, slim & trim right below top header) ── */}
      {isTrialActive && selectedJobId && selectedJobId !== 'all' && activeJobShortlist && (
        <div className="px-4 pt-3 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 px-3.5 py-2 sm:px-4 rounded-2xl border border-[#E4E7DC] bg-white shadow-2xs">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="size-7 rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215] flex items-center justify-center shrink-0">
                <Share2 size={13} />
              </div>
              <div className="flex items-center gap-2 min-w-0 flex-wrap flex-1">
                <span className="text-[11px] font-bold text-[#111215] shrink-0">
                  Client Review Link
                </span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F8F9F5] text-[#111215] border border-[#E4E7DC] shrink-0 inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  {shortlistedCountForJob} Shortlisted
                </span>
                <span className="text-[11px] text-[#575A51] font-mono truncate bg-[#F8F9F5] border border-[#E4E7DC] px-2.5 py-0.5 rounded-full max-w-full sm:max-w-[340px] select-all">
                  {activeJobShortlist.shortlistUrl}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(activeJobShortlist.shortlistUrl);
                  setLinkCopied(true);
                  setTimeout(() => setLinkCopied(false), 2500);
                }}
                className="inline-flex h-7 items-center gap-1 px-2.5 rounded-full border border-[#E4E7DC] bg-white text-[#111215] hover:bg-[#F8F9F5] text-[11px] font-semibold transition-all cursor-pointer"
              >
                {linkCopied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} className="text-[#575A51]" />}
                <span>{linkCopied ? 'Copied!' : 'Copy Link'}</span>
              </button>

              <a
                href={activeJobShortlist.shortlistUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 px-2.5 rounded-full border border-[#E4E7DC] bg-white text-[#111215] hover:bg-[#F8F9F5] text-[11px] font-semibold transition-all cursor-pointer"
              >
                <ExternalLink size={12} className="text-[#575A51]" />
                <span>Open Portal</span>
              </a>

              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Hi! Here is the live candidate review link for ${activeJobShortlist.jobTitle}: ${activeJobShortlist.shortlistUrl}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-7 items-center gap-1 px-2.5 rounded-full bg-[#111215] hover:bg-[#202227] !text-white text-[11px] font-semibold transition-all"
              >
                <MessageCircle size={12} className="text-[#D4F82C]" />
                <span>WhatsApp</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ── 2. KPI Metrics Bento Grid ── */}
      <section className="px-4 pt-5 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4">
          <div className="rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                Total Applications
              </p>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215]">
                <User className="size-3.5" />
              </div>
            </div>
            <div className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">{stats.total}</div>
            <p className="mt-1 text-[11px] text-[#575A51]">All candidate responses received</p>
          </div>

          <div className="rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                Under Review
              </p>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215]">
                <Clock className="size-3.5 text-blue-600" />
              </div>
            </div>
            <div className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">{stats.underReview}</div>
            <p className="mt-1 text-[11px] text-[#575A51]">New applications awaiting decision</p>
          </div>

          <div className="rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                Shortlisted
              </p>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215]">
                <CheckCircle2 className="size-3.5 text-emerald-600" />
              </div>
            </div>
            <div className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">{stats.shortlisted}</div>
            <p className="mt-1 text-[11px] text-[#575A51]">Candidates selected for interviews</p>
          </div>

          <div className="rounded-2xl border border-[#E4E7DC] bg-white p-4 sm:p-5 shadow-xs transition-all hover:-translate-y-0.5 hover:border-[#111215]/30 hover:shadow-md">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#73766C]">
                Interviews Scheduled
              </p>
              <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215]">
                <Calendar className="size-3.5 text-indigo-600" />
              </div>
            </div>
            <div className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#111215]">{stats.scheduled}</div>
            <p className="mt-1 text-[11px] text-[#575A51]">Scheduled & active interview rounds</p>
          </div>
        </div>
      </section>

      {/* ── 3. Controls & Filter Section ── */}
      <section className="px-4 pt-5 sm:px-6 lg:px-8">
        <div className="rounded-2xl border border-[#E4E7DC] bg-white p-3.5 sm:p-4 shadow-xs space-y-3">
          {/* Row 1: Status Pills + Search */}
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Segmented Filter Pills */}
          <div
            role="tablist"
            aria-label="Filter applications by status"
            className="flex flex-wrap items-center gap-1 rounded-2xl sm:rounded-full border border-[#E4E7DC] bg-[#F8F9F5] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'all' && stageFilter === 'all'}
              onClick={() => handleTabChange('all')}
              className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all focus-visible:outline-none ${
                activeTab === 'all' && stageFilter === 'all'
                  ? '!bg-[#111215] !text-white shadow-xs'
                  : 'text-[#575A51] hover:text-[#111215]'
              }`}
            >
              <span>All</span>
              <span className={`inline-flex items-center justify-center min-w-[18px] h-4.5 px-1.5 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'all' && stageFilter === 'all'
                  ? 'bg-white/20 text-white'
                  : 'bg-white border border-[#E4E7DC] text-[#111215]'
              }`}>
                {stats.total}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'under_review'}
              onClick={() => handleTabChange('under_review')}
              className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all focus-visible:outline-none ${
                activeTab === 'under_review'
                  ? '!bg-[#111215] !text-white shadow-xs'
                  : 'text-[#575A51] hover:text-[#111215]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span>Review</span>
              <span className={`inline-flex items-center justify-center min-w-[18px] h-4.5 px-1.5 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'under_review'
                  ? 'bg-white/20 text-white'
                  : 'bg-white border border-[#E4E7DC] text-[#111215]'
              }`}>
                {stats.underReview}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'shortlisted'}
              onClick={() => handleTabChange('shortlisted')}
              className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all focus-visible:outline-none ${
                activeTab === 'shortlisted'
                  ? '!bg-[#111215] !text-white shadow-xs'
                  : 'text-[#575A51] hover:text-[#111215]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>Shortlisted</span>
              <span className={`inline-flex items-center justify-center min-w-[18px] h-4.5 px-1.5 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'shortlisted'
                  ? 'bg-[#D4F82C] text-[#111215]'
                  : 'bg-white border border-[#E4E7DC] text-[#111215]'
              }`}>
                {stats.shortlisted}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'scheduled'}
              onClick={() => handleTabChange('scheduled')}
              className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all focus-visible:outline-none ${
                activeTab === 'scheduled'
                  ? '!bg-[#111215] !text-white shadow-xs'
                  : 'text-[#575A51] hover:text-[#111215]'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>Interviews</span>
              <span className={`inline-flex items-center justify-center min-w-[18px] h-4.5 px-1.5 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'scheduled'
                  ? 'bg-white/20 text-white'
                  : 'bg-white border border-[#E4E7DC] text-[#111215]'
              }`}>
                {stats.scheduled}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'hired'}
              onClick={() => handleTabChange('hired')}
              className={`inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all focus-visible:outline-none ${
                activeTab === 'hired'
                  ? '!bg-[#111215] !text-white shadow-xs'
                  : 'text-[#575A51] hover:text-[#111215]'
              }`}
            >
              <Award className="w-3.5 h-3.5 text-[#D4F82C] shrink-0" />
              <span>Hired</span>
              <span className={`inline-flex items-center justify-center min-w-[18px] h-4.5 px-1.5 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'hired'
                  ? 'bg-white/20 text-white'
                  : 'bg-white border border-[#E4E7DC] text-[#111215]'
              }`}>
                {stats.hired}
              </span>
            </button>
          </div>

          {/* Search Box (Row 1 Right) */}
            <div className="relative w-full lg:w-[260px] shrink-0">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-3.5 text-[#73766C] pointer-events-none" />
              <input
                type="text"
                placeholder="Search candidates..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-9 w-full rounded-full border border-[#E4E7DC] bg-[#F8F9F5] pl-9 pr-8 text-xs text-[#111215] outline-none placeholder:text-[#73766C] focus:bg-white focus:border-[#111215] transition-all"
                aria-label="Search applicants by name, email, phone, or job number"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#73766C] hover:text-[#111215] transition-colors"
                  aria-label="Clear search"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Filter Dropdowns & Bulk Actions */}
          <div className="flex items-center justify-between gap-2 flex-wrap pt-2.5 border-t border-[#E4E7DC]/70">
            <div className="flex items-center gap-2 flex-wrap">

            {/* Searchable Job Filter Dropdown (hidden when viewing a specific job's Responses route) */}
            {!routeInterviewId && (
            <div className="relative shrink-0" ref={jobDropdownRef}>
              <button
                type="button"
                onClick={() => setIsJobDropdownOpen(!isJobDropdownOpen)}
                className={`h-9 rounded-full border px-3 text-xs outline-none transition-all flex items-center justify-between gap-1.5 max-w-[165px] sm:max-w-[200px] xl:max-w-[220px] cursor-pointer shadow-xs ${
                  selectedJobId
                    ? 'border-[#111215] bg-[#111215] text-white font-semibold'
                    : 'border-[#E4E7DC] bg-white text-[#111215] hover:bg-[#F8F9F5]'
                }`}
                title={selectedJobTitle}
                aria-label="Filter by job role"
              >
                <div className="flex items-center gap-1.5 min-w-0 flex-1 text-left">
                  <Briefcase className={`size-3 shrink-0 ${selectedJobId ? 'text-[#D4F82C]' : 'text-[#73766C]'}`} />
                  <span className="truncate">{selectedJobTitle}</span>
                </div>
                <ChevronDown className={`size-3 shrink-0 transition-transform duration-200 ${selectedJobId ? 'text-white' : 'text-[#73766C]'} ${isJobDropdownOpen ? 'rotate-180' : ''}`} />
              </button>

              {isJobDropdownOpen && (
                <div className="absolute right-0 top-full mt-2 z-50 w-[280px] sm:w-[320px] rounded-2xl border border-[#E4E7DC] bg-white shadow-xl overflow-hidden animate-in fade-in zoom-in-95 duration-100 p-2">
                  <div className="p-1 mb-1.5">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3 text-[#73766C]" />
                      <input
                        ref={jobSearchInputRef}
                        type="text"
                        placeholder="Search jobs..."
                        value={jobSearchQuery}
                        onChange={(e) => setJobSearchQuery(e.target.value)}
                        className="h-8 w-full rounded-xl border border-[#E4E7DC] bg-[#F8F9F5] pl-8 pr-2 text-xs text-[#111215] outline-none focus:bg-white focus:border-[#111215]"
                      />
                    </div>
                  </div>
                  <div className="max-h-[220px] overflow-y-auto space-y-1">
                    <button
                      type="button"
                      onClick={() => { setSelectedJobId('all'); setIsJobDropdownOpen(false); }}
                      className={`w-full text-left px-3 py-2 text-xs rounded-xl flex items-center justify-between transition-colors ${
                        selectedJobId === 'all'
                          ? 'bg-[#111215] text-white font-bold'
                          : 'text-[#111215] hover:bg-[#F8F9F5]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Briefcase className="size-3" />
                        <span>All Jobs</span>
                      </div>
                      {selectedJobId === 'all' && <Check className="size-3 text-[#D4F82C]" />}
                    </button>
                    {jobs
                      .filter(j => !jobSearchQuery.trim() || (j.title || '').toLowerCase().includes(jobSearchQuery.toLowerCase()))
                      .map((j) => (
                        <button
                          key={j.id}
                          type="button"
                          onClick={() => { setSelectedJobId(j.id); setIsJobDropdownOpen(false); }}
                          className={`w-full text-left px-3 py-2 text-xs rounded-xl flex items-center justify-between transition-colors ${
                            selectedJobId === j.id
                              ? 'bg-[#111215] text-white font-bold'
                              : 'text-[#111215] hover:bg-[#F8F9F5]'
                          }`}
                        >
                          <span className="truncate">{j.title || 'Untitled Role'}</span>
                          {selectedJobId === j.id && <Check className="size-3 text-[#D4F82C]" />}
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Source Filter Dropdown (All / External Candidates / Database) */}
            <div className="relative shrink-0">
              <select
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as 'all' | 'external' | 'database')}
                className={`h-9 rounded-full border px-3 text-xs outline-none cursor-pointer max-w-[175px] transition-all shadow-xs ${
                  sourceFilter === 'external'
                    ? 'border-amber-400 bg-amber-100 text-amber-900 font-bold'
                    : sourceFilter === 'database'
                    ? 'border-[#111215] bg-[#111215] text-white font-bold'
                    : 'border-[#E4E7DC] bg-white text-[#111215] hover:bg-[#F8F9F5]'
                }`}
                aria-label="Filter by Candidate Source"
              >
                <option value="all">Source: All Candidates</option>
                <option value="external">External Candidates Only</option>
                <option value="database">Database / Invited</option>
              </select>
            </div>

            {/* Stage Filter Dropdown */}
            <div className="relative shrink-0">
              <select
                value={stageFilter}
                onChange={(e) => handleStageChange(e.target.value)}
                className={`h-9 rounded-full border px-3 text-xs outline-none cursor-pointer max-w-[130px] sm:max-w-[150px] transition-all shadow-xs ${
                  stageFilter !== 'all'
                    ? 'border-[#111215] bg-[#111215] text-white font-bold'
                    : 'border-[#E4E7DC] bg-white text-[#111215] hover:bg-[#F8F9F5]'
                }`}
                aria-label="Filter by ATS Stage"
              >
                <option value="all">Stage: All</option>
                {ATS_PIPELINE_STAGES.map((st) => (
                  <option key={st.key} value={st.key}>{st.label}</option>
                ))}
              </select>
            </div>



            {/* Sort by Match Score Dropdown (Free Trial Only) */}
            {isTrialActive && (
            <div className="relative shrink-0">
              <select
                value={scoreSortOrder}
                onChange={(e) => setScoreSortOrder(e.target.value as any)}
                className={`h-9 rounded-full border px-3 text-xs outline-none cursor-pointer max-w-[160px] sm:max-w-[185px] transition-all shadow-xs ${
                  scoreSortOrder !== 'default'
                    ? 'border-[#8FB305] bg-[#D4F82C] text-[#111215] font-bold'
                    : 'border-[#E4E7DC] bg-white text-[#111215] hover:bg-[#F8F9F5]'
                }`}
                aria-label="Sort Candidates by AI Match Score"
              >
                <option value="default">Sort: Default</option>
                <option value="score_desc">★ Score: Highest First</option>
                <option value="score_asc">Score: Lowest First</option>
              </select>
            </div>
            )}

            {/* Reset Filter Button if active */}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="h-9 inline-flex items-center gap-1 rounded-full border border-[#E4E7DC] bg-white px-3 text-xs font-semibold text-[#575A51] hover:text-[#111215] hover:bg-[#F8F9F5] transition-colors shrink-0 shadow-xs"
                title="Reset all filters"
                aria-label="Reset all filters"
              >
                <RotateCw className="size-3" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}

            {/* Export to Excel (all fields without resume) */}
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={filteredLeads.length === 0}
              className="h-9 inline-flex items-center gap-1.5 rounded-full border border-[#E4E7DC] bg-white px-3.5 text-xs font-semibold text-[#111215] hover:bg-[#F8F9F5] transition-colors shrink-0 shadow-xs cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              title="Export candidate details (without resume) to Excel"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>
                Export Excel{selectedLeadIds.length > 0 ? ` (${selectedLeadIds.length})` : ''}
              </span>
            </button>

            {/* Bulk Actions */}
            {canDeleteLeads && selectedLeadIds.length > 0 && (
              <div className="flex items-center gap-1.5 shrink-0 pl-1 border-l border-[#E4E7DC]">
                <button
                  type="button"
                  onClick={() => {
                    const selectedLeads = leads.filter((l) => selectedLeadIds.includes(l.id));
                    executeDeleteLeads(selectedLeads);
                  }}
                  disabled={isDeletingLeads}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/10 px-3 text-xs font-semibold text-red-600 hover:bg-red-500/20 transition-colors disabled:opacity-50"
                  aria-label={`Delete ${selectedLeadIds.length} selected candidates`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete ({selectedLeadIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedLeadIds([])}
                  className="inline-flex h-9 items-center justify-center px-2 text-xs text-[#575A51] hover:text-[#111215]"
                  aria-label="Deselect all candidates"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}
            </div>
          </div>
        </div>
      </section>

      {/* ── 4. Main Applications Table ── */}
      <div className="px-4 py-5 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-[#E4E7DC] bg-white overflow-hidden shadow-xs transition-colors">
          {!selectedJobId ? (
            <div className="py-16 px-4 text-center">
              <div className="size-12 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] flex items-center justify-center mx-auto mb-3 text-[#111215]">
                <Briefcase className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#111215]">Select a job to view candidate responses</h3>
              <p className="mt-1 text-xs text-[#575A51] max-w-md mx-auto">
                Choose a job role from the filter above or click one below to view its applicants.
              </p>
              {jobs.length > 0 && (
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2 max-w-2xl mx-auto">
                  {jobs.slice(0, 12).map((j) => (
                    <button
                      key={j.id}
                      type="button"
                      onClick={() => setSelectedJobId(j.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] hover:bg-[#111215] hover:text-white hover:border-[#111215] text-xs font-semibold text-[#111215] transition-all cursor-pointer"
                    >
                      <Briefcase className="size-3" />
                      <span>{j.title || 'Untitled Role'}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : filteredLeads.length === 0 ? (
            <div className="py-16 text-center">
              <div className="size-12 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] flex items-center justify-center mx-auto mb-3 text-[#111215]">
                <User className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#111215]">No candidate applications found</h3>
              <p className="mt-1 text-xs text-[#575A51] max-w-sm mx-auto">
                {searchTerm || selectedJobId !== 'all' || stageFilter !== 'all'
                  ? 'No applicants match the selected filters. Try clearing your search or filter options.'
                  : 'When candidates apply for your posted jobs, their full profile and resume will automatically appear here!'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E4E7DC] bg-[#F8F9F5]">
                    <th className="w-10 px-3 py-3 text-center">
                      <button
                        type="button"
                        onClick={handleToggleSelectAll}
                        className="text-[#73766C] hover:text-[#111215] transition-colors"
                      >
                        {filteredLeads.length > 0 && filteredLeads.every((l) => selectedLeadIds.includes(l.id)) ? (
                          <CheckSquare className="size-3.5 text-[#111215]" />
                        ) : (
                          <Square className="size-3.5" />
                        )}
                      </button>
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 uppercase text-[11px] tracking-wider font-bold text-[#73766C]">
                      Candidate Profile
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 uppercase text-[11px] tracking-wider font-bold text-[#73766C]">
                      Applied Role
                    </th>
                    {isTrialActive && (
                    <th className="whitespace-nowrap px-4 py-3 uppercase text-[11px] tracking-wider font-bold text-[#73766C]">
                      AI Match Score
                    </th>
                    )}
                    <th className="whitespace-nowrap px-4 py-3 uppercase text-[11px] tracking-wider font-bold text-[#73766C]">
                      Application Details
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 uppercase text-[11px] tracking-wider font-bold text-[#73766C]">
                      ATS Stage & Status
                    </th>
                    <th className="whitespace-nowrap px-4 py-3 text-right uppercase text-[11px] tracking-wider font-bold text-[#73766C] min-w-[190px]">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4E7DC]">
                  {filteredLeads.map((lead) => {
                    const isSelected = selectedLeadIds.includes(lead.id);
                    const job = jobs.find((j) => j.id === lead.jobId);
                    const jobNum = job?.jobNo || job?.jobNumber || lead.accessCode;
                    const stageConfig = ATS_PIPELINE_STAGES.find((s) => s.key === lead.status) || ATS_PIPELINE_STAGES[0];

                    return (
                      <tr
                        key={lead.id}
                        onClick={() => handleOpenCandidateModal(lead)}
                        className={`transition-colors duration-150 cursor-pointer ${
                          isSelected ? 'bg-gray-100/70 dark:bg-white/[0.04]' : 'hover:bg-gray-50/70 dark:hover:bg-white/[0.02]'
                        }`}
                      >
                        {/* Checkbox */}
                        <td className="px-3 py-3.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => toggleSelectLead(lead.id)}
                            className="text-gray-400 dark:text-[#8f8f8f] hover:text-gray-700 dark:hover:text-white transition-colors cursor-pointer"
                          >
                            {isSelected ? (
                              <CheckSquare className="size-3.5 text-blue-600 dark:text-blue-400" />
                            ) : (
                              <Square className="size-3.5" />
                            )}
                          </button>
                        </td>

                        {/* Candidate Details */}
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <div className="size-9 shrink-0 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] text-xs font-bold text-[#111215] flex items-center justify-center shadow-2xs">
                              {lead.candidateName.charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-sans text-[13px] font-bold tracking-tight text-[#111215] group-hover:text-black transition-colors text-left flex items-center gap-1.5">
                                <span className="truncate">{lead.candidateName}</span>
                              </div>
                              <div className="geist-small text-[11px] text-gray-500 dark:text-[#8f8f8f] truncate font-mono mt-0.5">
                                <a href={`mailto:${lead.candidateEmail}`} className="hover:underline">{lead.candidateEmail}</a>
                              </div>
                              {lead.candidatePhone && (
                                <div className="geist-small text-[10px] text-gray-400 dark:text-[#6b7280] font-mono flex items-center gap-1 mt-0.5">
                                  <Phone className="size-2.5 text-gray-400 dark:text-[#8f8f8f]" />
                                  <a href={`tel:${lead.candidatePhone}`} className="hover:underline">{lead.candidatePhone}</a>
                                </div>
                              )}

                              {(lead.isExternalCandidate || lead.candidateSource === 'external' || lead.source === 'External Candidate Apply' || lead.source === 'external_quick_apply') && (
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                    External Candidate
                                  </span>
                                  {lead.candidateDetails?.location && (
                                    <span className="text-[10px] text-gray-500">📍 {lead.candidateDetails.location}</span>
                                  )}
                                  {lead.candidateDetails?.experience !== undefined && lead.candidateDetails?.experience !== '' && (
                                    <span className="text-[10px] text-gray-500">• {lead.candidateDetails.experience} yrs</span>
                                  )}
                                </div>
                              )}

                              {/* Client Review Portal Decision & Remark Badge */}
                              {(() => {
                                const clientFeedbackData = clientDecisionsMap.get(lead.candidateEmail?.toLowerCase()) || clientDecisionsMap.get(lead.id);
                                if (!clientFeedbackData || !clientFeedbackData.decision || clientFeedbackData.decision === 'pending') {
                                  return null;
                                }
                                return (
                                  <div className="mt-1.5 space-y-1">
                                    <div className="inline-flex items-center gap-1.5">
                                      {clientFeedbackData.decision === 'interested' ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#D4F82C] text-[#111215] border border-[#8FB305]/40 shadow-xs">
                                          👍 Client Selected
                                        </span>
                                      ) : clientFeedbackData.decision === 'hold' ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-300 shadow-xs">
                                          ⏸️ Client On Hold
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300 border border-rose-300 shadow-xs">
                                          👎 Client Declined
                                        </span>
                                      )}
                                      {clientFeedbackData.decidedAt && (
                                        <span className="text-[9px] text-gray-400 font-mono">
                                          {new Date(clientFeedbackData.decidedAt).toLocaleDateString()}
                                        </span>
                                      )}
                                    </div>
                                    {clientFeedbackData.feedback && (
                                      <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-500/20 text-amber-900 dark:text-amber-200 px-2 py-1 rounded text-[10px] italic max-w-[280px] truncate" title={clientFeedbackData.feedback}>
                                        "{clientFeedbackData.feedback}"
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          </div>
                        </td>

                        {/* Applied Job Role */}
                        <td className="px-4 py-3.5">
                          <div className="space-y-0.5">
                            <div className="geist-caption text-xs font-semibold text-gray-900 dark:text-white truncate max-w-[240px] flex items-center gap-1.5">
                              {jobNum && (
                                <span className="text-[10px] font-mono font-semibold px-1 py-0.2 rounded bg-gray-100 dark:bg-white/[0.08] text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-white/[0.08] shrink-0">
                                  #{jobNum}
                                </span>
                              )}
                              <span className="truncate">{lead.jobTitle}</span>
                            </div>
                            <div className="geist-small text-[11px] text-gray-500 dark:text-[#8f8f8f] truncate max-w-[240px]">
                              {lead.companyName}
                            </div>
                            {lead.accessCode && (
                              <div className="geist-small text-[10px] text-gray-400 dark:text-[#6b7280] font-mono">
                                Job Code: <span className="text-gray-600 dark:text-[#d4d4d4] font-medium">{lead.accessCode}</span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* AI Match Score Column (Free Trial Only) */}
                        {isTrialActive && (
                        <td className="px-4 py-3.5">
                          {(() => {
                            const match = getLeadMatchResult(lead);
                            const score = match ? match.overallScore : (lead.matchScore || 0);
                            
                            // Normalize grade string to clean, non-overflowing badge
                            let rawGrade = String(match?.matchGrade || lead.matchGrade || (score >= 80 ? 'Excellent' : score >= 60 ? 'Good Fit' : score >= 40 ? 'Moderate' : 'Low Fit'));
                            let grade = rawGrade;
                            if (rawGrade === 'Exceptional Match' || rawGrade === 'Exceptional Fit') grade = 'Exceptional';
                            else if (rawGrade === 'Excellent Fit') grade = 'Excellent';
                            else if (rawGrade === 'Strong Match') grade = 'Strong';
                            else if (rawGrade === 'Potential Match') grade = 'Moderate';

                            const matchedSkillsCount = match?.skillMatch?.matchedSkills.length ?? 0;
                            const totalReqSkills = match?.skillMatch?.totalRequired ?? 0;

                            const isHigh = score >= 80;
                            const isMedium = score >= 60;
                            const isModerate = score >= 40;

                            const hasScreener = Array.isArray(lead.screeningAnswers) && lead.screeningAnswers.length > 0;
                            const screenerPassed = lead.screenerPassedCount ?? (hasScreener ? lead.screeningAnswers.filter((a: any) => a.isPassed !== false).length : 0);
                            const screenerTotal = lead.screenerTotalCount ?? (hasScreener ? lead.screeningAnswers.length : 0);

                            return (
                              <div className="space-y-1.5 min-w-[150px]">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (match) handleOpenScoreModal(lead, match);
                                  }}
                                  className="group/btn inline-flex items-center gap-1.5 px-2 py-1 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] hover:border-[#111215]/30 hover:bg-white text-left transition-all cursor-pointer"
                                  title="Click to view unbiased AI match evaluation breakdown & screener answers"
                                >
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono font-bold text-[11px] tracking-tight shrink-0 ${
                                      isHigh
                                        ? 'bg-[#D4F82C] text-[#111215]'
                                        : isMedium
                                        ? 'bg-[#111215] text-white'
                                        : 'bg-white border border-[#E4E7DC] text-[#111215]'
                                    }`}
                                  >
                                    {score}%
                                  </span>
                                  <span className="text-[11px] font-semibold text-[#111215] pr-1 shrink-0">
                                    {grade}
                                  </span>
                                </button>

                                <div className="space-y-1 px-0.5">
                                  {totalReqSkills > 0 ? (
                                    <div className="flex items-center gap-1 text-[11px] text-[#575A51] font-medium">
                                      <CheckCircle className={`size-3 shrink-0 ${matchedSkillsCount > 0 ? 'text-emerald-600' : 'text-[#73766C]'}`} />
                                      <span>{matchedSkillsCount}/{totalReqSkills} skills matched</span>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1 text-[11px] text-[#575A51]">
                                      <Zap className="size-3 text-[#8FB305] shrink-0" />
                                      <span>{match?.expMatch?.label || 'Skills & Profile Fit'}</span>
                                    </div>
                                  )}

                                  {hasScreener && screenerTotal > 0 && (
                                    <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#111215] bg-[#F8F9F5] px-2 py-0.5 rounded-full border border-[#E4E7DC] w-fit">
                                      <CheckCircle2 className="size-2.5 text-emerald-600 shrink-0" />
                                      <span>{screenerPassed}/{screenerTotal} Screener Passed</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </td>
                        )}

                        {/* Application Details */}
                        <td className="px-4 py-3.5">
                          <div className="space-y-1">
                            <div className="geist-small text-[11px] text-gray-500 dark:text-[#8f8f8f]">
                              Applied: <span className="text-gray-900 dark:text-white font-medium">{formatDate(lead.appliedAt)}</span>
                            </div>
                            <div className="text-[10px] text-gray-400 dark:text-[#777] font-mono">
                              Source: {lead.source || 'Direct Application'}
                            </div>
                          </div>
                        </td>

                        {/* ATS Stage & Status with Quick Selector */}
                        <td className="px-4 py-3.5" onClick={(e) => e.stopPropagation()}>
                          <div className="flex flex-col gap-1 items-start">
                            <select
                              value={lead.status || 'Under Review'}
                              onChange={(e) => {
                                const chosen = e.target.value;
                                if (chosen === (lead.status || 'Under Review')) return;

                                // Open notification prompt modal
                                setStatusChangePrompt({
                                  lead,
                                  targetStatus: chosen,
                                  previousStatus: lead.status || 'Under Review',
                                });
                                setNotifyMode(lead.candidatePhone ? 'both' : 'email');
                                setStatusPromptNotes('');
                                if (chosen === 'Interview Scheduled') {
                                  const today = new Date().toISOString().split('T')[0];
                                  setStatusPromptDate(today);
                                  setStatusPromptTime('11:00');
                                  setStatusPromptMode('Google Meet');
                                  setStatusPromptLink(lead.interviewLink || '');
                                }
                              }}
                              className={`geist-caption text-xs font-bold rounded-[6px] border px-2.5 py-1 outline-none cursor-pointer transition-colors ${stageConfig.color}`}
                            >
                              {ATS_PIPELINE_STAGES.map((st) => (
                                <option key={st.key} value={st.key} className="bg-white dark:bg-[#111] text-gray-900 dark:text-white font-medium">
                                  {st.label}
                                </option>
                              ))}
                            </select>

                            {lead.scheduledInterview?.date && (
                              <div className="text-[10px] text-indigo-600 dark:text-indigo-400 font-medium flex items-center gap-1">
                                <Calendar size={11} />
                                <span>{lead.scheduledInterview.date} {lead.scheduledInterview.time}</span>
                              </div>
                            )}
                          </div>
                        </td>

                        {/* Actions */}
                        <td className="px-4 py-3.5 text-right whitespace-nowrap min-w-[200px]" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Mask Resume Button */}
                            <button
                              type="button"
                              onClick={() => handleOpenMaskedResume(lead)}
                              className="inline-flex h-7 items-center justify-center gap-1 rounded-full border border-[#E4E7DC] bg-white hover:bg-[#F8F9F5] text-[#111215] px-2.5 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                              title="Masked Resume (Blind Client Copy: Auto-blanks email, phone & web links)"
                            >
                              <Wand2 className="size-3 text-[#575A51] shrink-0" />
                              <span>Mask Resume</span>
                            </button>

                            {/* Copy Job Client Portal Link (Free Trial Only) */}
                            {isTrialActive && (
                            <button
                              type="button"
                              onClick={() => handleCopyJobClientLink(lead.jobId)}
                              className="inline-flex h-7 items-center justify-center gap-1 rounded-full border border-[#E4E7DC] bg-white hover:bg-[#F8F9F5] text-[#111215] px-2.5 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                              title="Copy Client Review Link for this job"
                            >
                              <Share2 className="size-3 text-[#575A51] shrink-0" />
                              <span className="hidden xl:inline">Link</span>
                            </button>
                            )}

                            {/* View Details & Resume Modal Button */}
                            <button
                              type="button"
                              onClick={() => handleOpenCandidateModal(lead)}
                              className="inline-flex h-7 items-center justify-center gap-1 rounded-full bg-[#111215] hover:bg-[#202227] !text-white px-3 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                              title="View full candidate details, ATS status & resume"
                            >
                              <FileText className="size-3 text-[#D4F82C]" />
                              <span>Details</span>
                            </button>

                            {/* Delete */}
                            {canDeleteLeads && (
                              <button
                                type="button"
                                onClick={() => handleDeleteSingleLead(lead)}
                                disabled={isDeletingLeads && deletingLeadId === lead.id}
                                title={`Delete application for ${lead.candidateName}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#E4E7DC] bg-white text-[#73766C] hover:border-red-200 hover:bg-red-50 hover:text-red-600 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                              >
                                {isDeletingLeads && deletingLeadId === lead.id ? (
                                  <RotateCw className="size-3 animate-spin" />
                                ) : (
                                  <Trash2 className="size-3" />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ── 5. Full Candidate Details & Resume Modal (Side-by-Side Layout) ── */}
      {selectedCandidateDetail && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/70 p-2 sm:p-4 backdrop-blur-md animate-in fade-in duration-150"
          onClick={() => setSelectedCandidateDetail(null)}
        >
          <div
            className="w-full max-w-[96vw] xl:max-w-7xl h-[92vh] flex flex-col rounded-2xl border border-gray-200 dark:border-white/[0.14] bg-white dark:bg-[#0c0c0e] text-slate-900 dark:text-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Top Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-gray-200 dark:border-white/[0.11] bg-gray-50/80 dark:bg-[#111114]">
              <div className="flex items-center gap-3">
                <div className="size-11 rounded-2xl bg-[#111215] text-[#D4F82C] flex items-center justify-center font-bold text-base shadow-xs shrink-0">
                  {selectedCandidateDetail.candidateName.charAt(0).toUpperCase()}
                </div>
                <div>
                  <h3 className="font-bold text-base sm:text-lg text-[#111215] flex flex-wrap items-center gap-2">
                    <span>{selectedCandidateDetail.candidateName}</span>
                    {isTrialActive && (() => {
                      const match = getLeadMatchResult(selectedCandidateDetail);
                      const score = match ? match.overallScore : (selectedCandidateDetail.matchScore || 0);
                      const grade = match?.matchGrade || selectedCandidateDetail.matchGrade || (score >= 80 ? 'Excellent Fit' : score >= 60 ? 'Good Fit' : 'Moderate Fit');
                      return (
                        <button
                          type="button"
                          onClick={() => match && handleOpenScoreModal(selectedCandidateDetail, match)}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-[#F8F9F5] text-[#111215] border border-[#E4E7DC] hover:bg-white cursor-pointer transition-all"
                          title="Click to view full unbiased scoring breakdown & screener answers"
                        >
                          <span className="px-1.5 py-0.2 rounded-full bg-[#D4F82C] text-[#111215] font-mono font-bold text-[11px]">{score}%</span>
                          <span>{grade}</span>
                          <span className="underline ml-0.5 text-[10px] text-[#575A51]">View Scoring</span>
                        </button>
                      );
                    })()}
                  </h3>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    <span className="flex items-center gap-1 font-mono">
                      <Mail size={12} />
                      <a href={`mailto:${selectedCandidateDetail.candidateEmail}`} className="hover:underline">{selectedCandidateDetail.candidateEmail}</a>
                    </span>
                    {selectedCandidateDetail.candidatePhone && (
                      <span className="flex items-center gap-1 font-mono">
                        <Phone size={12} />
                        <a href={`tel:${selectedCandidateDetail.candidatePhone}`} className="hover:underline">{selectedCandidateDetail.candidatePhone}</a>
                      </span>
                    )}
                    <span className="flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                      <Briefcase size={12} />
                      <span>{selectedCandidateDetail.jobTitle}</span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Close Button */}
              <button
                type="button"
                onClick={() => setSelectedCandidateDetail(null)}
                className="size-8 rounded-lg border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-white/[0.04] text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.08] flex items-center justify-center transition-colors"
                title="Close Modal"
              >
                <X size={16} />
              </button>
            </div>

            {/* Organized Side-by-Side Modal Body: Left (Stage + Profile) | Right (Full-Height Resume) */}
            <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
              {/* Left Pane: Stage Controls, Schedule Form, Client Feedback & ATS Profile */}
              <div className="w-full lg:w-[46%] xl:w-[44%] flex flex-col min-h-0 overflow-y-auto border-b lg:border-b-0 lg:border-r border-gray-200 dark:border-white/[0.08] bg-gray-50/40 dark:bg-[#08080a]">
                {/* ATS Status Changer Banner */}
                <div className="px-4 py-3.5 bg-gray-100/80 dark:bg-[#151518] border-b border-gray-200 dark:border-white/[0.08]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    ATS Stage:
                  </span>
                  <select
                    value={newStatusSelection}
                    onChange={(e) => setNewStatusSelection(e.target.value)}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg border border-gray-300 dark:border-white/[0.15] bg-white dark:bg-[#09090b] text-slate-900 dark:text-white outline-none cursor-pointer"
                  >
                    {ATS_PIPELINE_STAGES.map((st) => (
                      <option key={st.key} value={st.key}>
                        {st.label}
                      </option>
                    ))}
                  </select>
                </div>

                {newStatusSelection !== 'Interview Scheduled' && (
                  isTrialActive ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={notifyCandidateEmail}
                        onChange={(e) => setNotifyCandidateEmail(e.target.checked)}
                        className="rounded border-gray-300 dark:border-white/20 text-emerald-600 focus:ring-emerald-500 size-4 cursor-pointer"
                      />
                      <span className="flex items-center gap-1">
                        <Mail className="size-3 text-blue-500" />
                        <span>Email</span>
                      </span>
                    </label>

                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={notifyCandidateWhatsApp}
                        onChange={(e) => handleToggleWhatsAppNotify(e.target.checked)}
                        className="rounded border-gray-300 dark:border-white/20 text-emerald-600 focus:ring-emerald-500 size-4 cursor-pointer"
                      />
                      <span className="flex items-center gap-1">
                        <MessageCircle className="size-3 text-emerald-500" />
                        <span>WhatsApp</span>
                      </span>
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateStatus(selectedCandidateDetail, newStatusSelection, {
                          notifyByEmail: false,
                          notifyByWhatsApp: false,
                          recruiterNotes: recruiterNotesInput,
                        });
                      }}
                      disabled={isUpdatingStatus}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-white/10 hover:bg-gray-100 dark:hover:bg-white/[0.05] text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                      title="Update status silently without notifying candidate"
                    >
                      <BellOff size={13} />
                      <span>No Notify</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateStatus(selectedCandidateDetail, newStatusSelection, {
                          notifyByEmail: notifyCandidateEmail,
                          notifyByWhatsApp: notifyCandidateWhatsApp,
                          recruiterNotes: recruiterNotesInput,
                        });
                      }}
                      disabled={isUpdatingStatus}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {isUpdatingStatus ? <RotateCw size={13} className="animate-spin" /> : <Check size={13} />}
                      <span>Update & Notify</span>
                    </button>
                  </div>
                  ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateStatus(selectedCandidateDetail, newStatusSelection, {
                          notifyByEmail: false,
                          notifyByWhatsApp: false,
                          recruiterNotes: recruiterNotesInput,
                        });
                      }}
                      disabled={isUpdatingStatus}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-white/10 hover:bg-gray-100 dark:hover:bg-white/[0.05] text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      <Check size={13} />
                      <span>Save Stage</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateStatus(selectedCandidateDetail, newStatusSelection, {
                          notifyByEmail: false,
                          notifyByWhatsApp: false,
                          recruiterNotes: recruiterNotesInput,
                        });
                        const rawPhone = String(selectedCandidateDetail.candidatePhone || '').replace(/\D/g, '');
                        const waPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
                        const msg = `Hello ${selectedCandidateDetail.candidateName},\n\nYour application status for ${selectedCandidateDetail.jobTitle} has been updated to: ${newStatusSelection}.\n${recruiterNotesInput ? `\nNote: ${recruiterNotesInput}\n` : ''}\nBest regards,\nHiring Team`;
                        window.open(
                          waPhone
                            ? `https://web.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(msg)}`
                            : `https://wa.me/?text=${encodeURIComponent(msg)}`,
                          '_blank'
                        );
                      }}
                      disabled={isUpdatingStatus}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      <MessageCircle size={13} />
                      <span>WhatsApp Web</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateStatus(selectedCandidateDetail, newStatusSelection, {
                          notifyByEmail: false,
                          notifyByWhatsApp: false,
                          recruiterNotes: recruiterNotesInput,
                        });
                        const subject = `Application Update: ${selectedCandidateDetail.jobTitle} — ${newStatusSelection}`;
                        const body = `Hello ${selectedCandidateDetail.candidateName},\n\nYour application status for ${selectedCandidateDetail.jobTitle} has been updated to: ${newStatusSelection}.\n${recruiterNotesInput ? `\nNote: ${recruiterNotesInput}\n` : ''}\nBest regards,\nHiring Team`;
                        const to = selectedCandidateDetail.candidateEmail ? encodeURIComponent(selectedCandidateDetail.candidateEmail) : '';
                        window.location.href = `mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
                      }}
                      disabled={isUpdatingStatus}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      <Mail size={13} />
                      <span>Email Draft</span>
                    </button>
                  </div>
                  )
                )}
              </div>

              {/* Extra Schedule Fields if "Interview Scheduled" is selected */}
              {newStatusSelection === 'Interview Scheduled' && (
                <div className="mt-3.5 pt-3.5 border-t border-gray-200 dark:border-white/[0.08] flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#111215]">
                      <Calendar size={14} className="text-[#8FB305]" />
                      <span>Interview Schedule Details</span>
                    </div>
                    <span className="text-[11px] text-[#73766C]">
                      Fields will be saved and sent to candidate via email notification
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {/* Contact Person Name */}
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Contact Person Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Sarah Jenkins (Lead Recruiter)"
                        value={scheduleContactPerson}
                        onChange={(e) => setScheduleContactPerson(e.target.value)}
                        className="w-full text-xs h-8 px-2.5 rounded-md border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#09090b] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      />
                    </div>

                    {/* Interview Date */}
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Interview Date <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="date"
                        value={scheduleDate}
                        onChange={(e) => setScheduleDate(e.target.value)}
                        className="w-full text-xs h-8 px-2.5 rounded-md border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#09090b] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      />
                    </div>

                    {/* Interview Location */}
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Interview Location / Venue <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Office 4th Floor, Tech Park / Remote"
                        value={scheduleLocation}
                        onChange={(e) => setScheduleLocation(e.target.value)}
                        className="w-full text-xs h-8 px-2.5 rounded-md border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#09090b] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      />
                    </div>

                    {/* Time */}
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Interview Time <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="time"
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                        className="w-full text-xs h-8 px-2.5 rounded-md border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#09090b] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      />
                    </div>

                    {/* Mode */}
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Interview Mode
                      </label>
                      <select
                        value={scheduleMode}
                        onChange={(e) => setScheduleMode(e.target.value)}
                        className="w-full text-xs h-8 px-2 rounded-md border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#09090b] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      >
                        <option value="Google Meet">Google Meet</option>
                        <option value="Zoom Meeting">Zoom Meeting</option>
                        <option value="Phone Interview">Phone Interview</option>
                        <option value="In-person Office">In-person Office</option>
                      </select>
                    </div>

                    {/* Meeting Link */}
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                        Meeting Link (if online)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. https://meet.google.com/xyz"
                        value={scheduleLink}
                        onChange={(e) => setScheduleLink(e.target.value)}
                        className="w-full text-xs h-8 px-2.5 rounded-md border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#09090b] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  {/* Notes / Instructions */}
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      Instructions / Notes for Candidate (Optional)
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Please join 5 minutes early with your ID and portfolio ready"
                      value={scheduleNotes}
                      onChange={(e) => setScheduleNotes(e.target.value)}
                      className="w-full text-xs h-8 px-2.5 rounded-md border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#09090b] text-slate-900 dark:text-white outline-none focus:border-indigo-500"
                    />
                  </div>

                  {/* Schedule Action Button Row */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-4">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={notifyCandidateEmail}
                          onChange={(e) => setNotifyCandidateEmail(e.target.checked)}
                          className="rounded border-gray-300 dark:border-white/20 text-indigo-600 focus:ring-indigo-500 size-4 cursor-pointer"
                        />
                        <span className="flex items-center gap-1">
                          <Mail className="size-3 text-blue-500" />
                          <span>Email Notification</span>
                        </span>
                      </label>

                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={notifyCandidateWhatsApp}
                          onChange={(e) => handleToggleWhatsAppNotify(e.target.checked)}
                          className="rounded border-gray-300 dark:border-white/20 text-emerald-600 focus:ring-emerald-500 size-4 cursor-pointer"
                        />
                        <span className="flex items-center gap-1">
                          <MessageCircle className="size-3 text-emerald-500" />
                          <span>WhatsApp Notification</span>
                        </span>
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const schedulePayload = {
                          contactPerson: scheduleContactPerson,
                          date: scheduleDate,
                          time: scheduleTime,
                          mode: scheduleMode,
                          location: scheduleLocation,
                          link: scheduleLink,
                          notes: scheduleNotes,
                        };

                        handleUpdateStatus(selectedCandidateDetail, 'Interview Scheduled', {
                          notifyByEmail: notifyCandidateEmail,
                          notifyByWhatsApp: notifyCandidateWhatsApp,
                          scheduleDetails: schedulePayload,
                          recruiterNotes: recruiterNotesInput,
                        });
                      }}
                      disabled={isUpdatingStatus}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#111215] hover:bg-[#202227] !text-white text-xs font-bold shadow-xs transition-all disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      {isUpdatingStatus ? <RotateCw size={13} className="animate-spin" /> : <Calendar size={13} className="text-[#D4F82C]" />}
                      <span>Schedule Interview & Save</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

                {/* Left Pane Profile & Feedback Content */}
                <div className="p-4 sm:p-5 space-y-4">
              {/* ── CLIENT REVIEW PORTAL FEEDBACK CARD ── */}
              {(() => {
                const clientFeedbackData = clientDecisionsMap.get(selectedCandidateDetail.candidateEmail?.toLowerCase()) || clientDecisionsMap.get(selectedCandidateDetail.id);
                if (!clientFeedbackData || !clientFeedbackData.decision || clientFeedbackData.decision === 'pending') {
                  return null;
                }
                return (
                  <div className={`p-4 rounded-xl border space-y-2.5 ${
                    clientFeedbackData.decision === 'interested'
                      ? 'bg-emerald-50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-500/20 text-emerald-950 dark:text-emerald-200'
                      : clientFeedbackData.decision === 'hold'
                      ? 'bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-500/20 text-amber-950 dark:text-amber-200'
                      : 'bg-rose-50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-500/20 text-rose-950 dark:text-rose-200'
                  }`}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-base">
                          {clientFeedbackData.decision === 'interested' ? '👍' : clientFeedbackData.decision === 'hold' ? '⏸️' : '👎'}
                        </span>
                        <div>
                          <h4 className="text-[10px] font-bold uppercase tracking-wider opacity-75">
                            Client Portal Review Decision
                          </h4>
                          <p className="text-xs font-bold">
                            {clientFeedbackData.decision === 'interested'
                              ? 'Candidate Selected (Interview Requested)'
                              : clientFeedbackData.decision === 'hold'
                              ? 'Candidate Placed On Hold'
                              : 'Candidate Declined by Client'}
                          </p>
                        </div>
                      </div>
                      {clientFeedbackData.decidedAt && (
                        <span className="text-[10px] opacity-70 font-mono">
                          {new Date(clientFeedbackData.decidedAt).toLocaleDateString()}
                        </span>
                      )}
                    </div>

                    {clientFeedbackData.feedback && (
                      <div className="bg-white/80 dark:bg-black/30 p-2.5 rounded-lg border border-black/5 dark:border-white/5 space-y-1">
                        <span className="text-[10px] font-bold uppercase tracking-wider opacity-75 block">
                          Client Remark / Note:
                        </span>
                        <p className="text-xs font-medium italic">
                          "{clientFeedbackData.feedback}"
                        </p>
                      </div>
                    )}
                  </div>
                );
              })()}

              {isLoadingCandidateProfile ? (
                <div className="h-48 flex flex-col items-center justify-center gap-2 text-gray-400">
                  <RotateCw className="size-6 animate-spin text-emerald-500" />
                  <span className="text-xs">Loading candidate profile & resume...</span>
                </div>
              ) : (
                /* Profile Details (always visible on left column) */
                <div className="space-y-4">
                  {/* AI Match Overview Card (Free Trial Only) */}
                  {isTrialActive && (() => {
                    const match = getLeadMatchResult(selectedCandidateDetail);
                    if (!match) return null;
                    return (
                      <div className="p-4 rounded-2xl border border-[#E4E7DC] bg-white flex flex-wrap items-center justify-between gap-3 shadow-2xs">
                        <div className="flex items-center gap-3">
                          <div className="size-11 rounded-xl bg-[#D4F82C] text-[#111215] font-mono font-black text-sm flex items-center justify-center shrink-0">
                            {match.overallScore}%
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-xs text-[#111215]">Role Match: {match.matchGrade}</span>
                              <span className="text-[10px] text-[#575A51] font-semibold flex items-center gap-1">
                                <Scale size={11} className="text-[#8FB305]" /> 100% Unbiased Merit
                              </span>
                            </div>
                            <p className="text-[11px] text-[#73766C] mt-0.5">
                              {match.skillMatch.ratioText} • {match.expMatch.label} • {match.eduMatch.label}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenScoreModal(selectedCandidateDetail, match)}
                          className="px-3 py-1.5 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] hover:bg-[#111215] hover:!text-white text-[#111215] text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5"
                        >
                          <Sparkles size={12} />
                          <span>View Full Score Breakdown</span>
                        </button>
                      </div>
                    );
                  })()}

                  {/* Quick Apply Screener Verification Card */}
                  {selectedCandidateDetail.screeningAnswers && selectedCandidateDetail.screeningAnswers.length > 0 && (
                    <div className="p-4 rounded-2xl border border-[#E4E7DC] bg-white space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-[#111215] text-[#D4F82C] flex items-center justify-center font-black text-xs">
                            <CheckCircle2 size={16} />
                          </div>
                          <div>
                            <h4 className="text-xs font-bold text-[#111215] flex items-center gap-1.5 flex-wrap">
                              <span>Quick Apply Screener Answers</span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#F8F9F5] border border-[#E4E7DC] text-[#575A51] font-bold uppercase tracking-wider">
                                {selectedCandidateDetail.screeningAnswers.length} Questions
                              </span>
                            </h4>
                            <p className="text-[11px] text-[#73766C]">
                              Candidate responses to screener questions submitted during Quick Apply.
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-[#D4F82C] text-[#111215] flex items-center gap-1.5">
                          <CheckCircle2 size={12} />
                          <span>{selectedCandidateDetail.screenerPassedCount ?? selectedCandidateDetail.screeningAnswers.length}/{selectedCandidateDetail.screeningAnswers.length} Criteria Passed</span>
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                        {selectedCandidateDetail.screeningAnswers.map((ans: any, idx: number) => {
                          const questionText = ans.question || `Question ${idx + 1}`;
                          const answerValue = ans.answer !== undefined && ans.answer !== null ? String(ans.answer) : 'N/A';
                          const isYes = answerValue.toLowerCase() === 'yes' || ans.isPassed === true;
                          const isNo = answerValue.toLowerCase() === 'no' || ans.isPassed === false;
                          const category = ans.category || (ans.type === 'number' ? 'Experience' : ans.type === 'yes_no' ? 'Requirement' : 'General');

                          return (
                            <div key={idx} className="p-3.5 rounded-xl bg-white dark:bg-[#111114] border border-gray-200 dark:border-white/[0.1] space-y-2 shadow-2xs hover:border-blue-400/50 transition-colors">
                              <div className="flex items-start justify-between gap-2">
                                <span className="text-xs text-slate-800 dark:text-slate-200 font-semibold leading-snug break-words flex-1">
                                  <span className="font-black text-blue-600 dark:text-blue-400 mr-1.5">Q{idx + 1}.</span>
                                  {questionText}
                                </span>
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-400 uppercase shrink-0">
                                  {category}
                                </span>
                              </div>

                              <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-white/5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                  Candidate Answer
                                </span>
                                <span className={`text-xs font-bold px-2.5 py-1 rounded-md flex items-center gap-1.5 shadow-2xs ${
                                  isYes
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-500/20'
                                    : isNo
                                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-500/20'
                                    : 'bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-500/20'
                                }`}>
                                  {isYes && <Check size={12} className="text-emerald-600 dark:text-emerald-400" />}
                                  {isNo && <X size={12} className="text-rose-600 dark:text-rose-400" />}
                                  <span>{answerValue}</span>
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Stats Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-[#111114]">
                      <span className="text-[10px] font-bold uppercase text-gray-500 dark:text-gray-400 flex items-center gap-1 mb-1">
                        <Briefcase size={12} /> Total Experience
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {String(selectedCandidateDetail.candidateDetails?.experience || '0')} Years
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-[#111114]">
                      <span className="text-[10px] font-bold uppercase text-gray-500 dark:text-gray-400 flex items-center gap-1 mb-1">
                        <GraduationCap size={12} /> Education / Degree
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate block">
                        {typeof selectedCandidateDetail.candidateDetails?.education === 'string'
                          ? selectedCandidateDetail.candidateDetails.education
                          : Array.isArray(selectedCandidateDetail.candidateDetails?.education)
                          ? selectedCandidateDetail.candidateDetails.education[0]?.degree || 'Graduate'
                          : 'Graduate'}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-[#111114]">
                      <span className="text-[10px] font-bold uppercase text-gray-500 dark:text-gray-400 flex items-center gap-1 mb-1">
                        <MapPin size={12} /> Present City
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate block">
                        {selectedCandidateDetail.candidateDetails?.location || 'Not Specified'}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-xl border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-[#111114]">
                      <span className="text-[10px] font-bold uppercase text-gray-500 dark:text-gray-400 flex items-center gap-1 mb-1">
                        <Clock size={12} /> Notice Period
                      </span>
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {selectedCandidateDetail.candidateDetails?.noticePeriod || 'Immediate'}
                      </span>
                    </div>
                  </div>

                  {/* Skills Cloud */}
                  <div className="p-4 rounded-xl border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-[#111114]">
                    <h4 className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400 mb-2.5 flex items-center gap-1.5">
                      <Tag size={13} />
                      <span>Candidate Skills</span>
                    </h4>
                    {selectedCandidateDetail.candidateDetails?.skills && selectedCandidateDetail.candidateDetails.skills.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {selectedCandidateDetail.candidateDetails.skills.map((skill: string, idx: number) => (
                          <span
                            key={idx}
                            className="px-2.5 py-1 rounded-md text-xs font-semibold bg-gray-100 dark:bg-white/[0.07] text-slate-800 dark:text-slate-200 border border-gray-200 dark:border-white/[0.08]"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400 italic">No specific skills listed</span>
                    )}
                  </div>

                  {/* Candidate Summary */}
                  {selectedCandidateDetail.candidateDetails?.summary && (
                    <div className="p-4 rounded-xl border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-[#111114]">
                      <h4 className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400 mb-1.5">
                        Professional Summary
                      </h4>
                      <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
                        {selectedCandidateDetail.candidateDetails.summary}
                      </p>
                    </div>
                  )}

                  {/* Recruiter Notes / Instructions */}
                  <div className="p-4 rounded-xl border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-[#111114]">
                    <h4 className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400 mb-2">
                      Recruiter Private Notes
                    </h4>
                    <textarea
                      rows={3}
                      value={recruiterNotesInput}
                      onChange={(e) => setRecruiterNotesInput(e.target.value)}
                      placeholder="Add recruiter feedback, interview evaluations, or next step notes..."
                      className="w-full text-xs p-2.5 rounded-lg border border-gray-300 dark:border-white/[0.1] bg-gray-50 dark:bg-[#070709] text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              )}
                </div>
              </div>

              {/* Right Pane: Side-by-Side Full-Height Resume Document */}
              <div className="w-full lg:w-[54%] xl:w-[56%] flex flex-col min-h-[420px] lg:min-h-0 bg-gray-100/60 dark:bg-[#050507]">
                <div className="px-4 py-2.5 border-b border-[#E4E7DC] bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#111215]">
                    <FileText size={14} className="text-[#8FB305]" />
                    <span>Resume Document</span>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleOpenMaskedResume(selectedCandidateDetail)}
                      className="inline-flex h-7 items-center gap-1.5 text-[11px] font-semibold px-3 rounded-full border border-[#E4E7DC] bg-white hover:bg-[#F8F9F5] text-[#111215] transition-colors cursor-pointer"
                      title="Masked Resume (Blind Client Copy: Auto-blanks email, phone & web links)"
                    >
                      <Wand2 size={12} className="text-[#575A51] shrink-0" />
                      <span>Masked Resume</span>
                    </button>

                    {isTrialActive && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedCandidateDetail) {
                          handleCopyJobClientLink(selectedCandidateDetail.jobId);
                        }
                      }}
                      className="inline-flex h-7 items-center gap-1.5 text-[11px] font-semibold px-3 rounded-full border border-[#E4E7DC] bg-white hover:bg-[#F8F9F5] text-[#111215] transition-colors cursor-pointer"
                      title="Copy Client Review Link for this job"
                    >
                      <Share2 size={12} className="text-[#575A51] shrink-0" />
                      <span>Copy Client Link</span>
                    </button>
                    )}

                    {selectedCandidateDetail.resumeUrl && (
                      <a
                        href={selectedCandidateDetail.resumeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-7 items-center gap-1.5 text-[11px] font-semibold px-3 rounded-full bg-[#111215] hover:bg-[#202227] !text-white transition-colors"
                      >
                        <ExternalLink size={12} className="text-[#D4F82C]" />
                        <span>Open in New Tab</span>
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex-1 min-h-0 p-3 flex flex-col">
                  <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-gray-200 dark:border-white/[0.1] bg-white dark:bg-[#000] overflow-hidden shadow-xs">
                    {selectedCandidateDetail.resumeUrl ? (
                      <iframe
                        src={
                          selectedCandidateDetail.resumeUrl.endsWith('.docx')
                            ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(selectedCandidateDetail.resumeUrl)}`
                            : selectedCandidateDetail.resumeUrl
                        }
                        className="w-full h-full flex-1 border-0"
                        title="Candidate Resume"
                      />
                    ) : (
                      <div className="p-8 text-center my-auto">
                        <FileText className="size-12 mx-auto text-gray-300 dark:text-gray-600 mb-3" />
                        <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
                          Resume document file not uploaded
                        </h4>
                        <p className="text-xs text-gray-500 dark:text-gray-400 max-w-md mx-auto mt-1">
                          Candidate applied with profile credentials. Review education, experience, and skills on the left panel.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between px-5 py-3 border-t border-gray-200 dark:border-white/[0.08] bg-gray-50 dark:bg-[#111114]">
              <div className="text-xs text-gray-500 dark:text-gray-400">
                Application received on {formatDate(selectedCandidateDetail.appliedAt)}
              </div>
              <div className="flex items-center gap-2">
                {canDeleteLeads && (
                  <button
                    type="button"
                    onClick={() => handleDeleteSingleLead(selectedCandidateDetail)}
                    disabled={isDeletingLeads}
                    className="px-3 py-1.5 rounded-lg border border-red-500/30 bg-red-50 dark:bg-red-500/10 text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-500/20 transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    title="Permanently delete this application"
                  >
                    <Trash2 size={13} />
                    <span>Delete Application</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedCandidateDetail(null)}
                  className="px-4 py-1.5 rounded-lg border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-white/[0.05] text-xs font-bold hover:bg-gray-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp QR Connect Modal */}
      <WhatsAppConnectModal
        isOpen={isWhatsAppModalOpen}
        onClose={() => setIsWhatsAppModalOpen(false)}
      />

      {/* ── Status Change Notification Prompt Modal ── */}
      {statusChangePrompt && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm animate-in fade-in duration-150"
          onClick={() => setStatusChangePrompt(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-gray-200 dark:border-white/[0.14] bg-white dark:bg-[#0c0c0e] text-slate-900 dark:text-white shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-white/[0.1] bg-gray-50/80 dark:bg-[#111114]">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 text-white flex items-center justify-center shadow-md shadow-emerald-500/20">
                  <Send size={16} />
                </div>
                <div>
                  <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                    Update Candidate Status
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    Choose whether to notify via WhatsApp, Email, or update silently
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStatusChangePrompt(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4 max-h-[80vh] overflow-y-auto">
              {/* Candidate & Stage Change Summary Card */}
              <div className="rounded-xl border border-gray-200 dark:border-white/[0.08] bg-gray-50/50 dark:bg-white/[0.02] p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="size-8 rounded-full bg-emerald-600/20 text-emerald-600 dark:text-emerald-400 font-bold text-xs flex items-center justify-center">
                      {statusChangePrompt.lead.candidateName.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        {statusChangePrompt.lead.candidateName}
                      </h4>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        {statusChangePrompt.lead.jobTitle} • {statusChangePrompt.lead.companyName}
                      </p>
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-gray-500 dark:text-gray-400 text-right">
                    {statusChangePrompt.lead.candidatePhone || 'No Phone'}
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2 pt-2 border-t border-gray-200 dark:border-white/[0.06]">
                  <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-[5px] border ${
                    ATS_PIPELINE_STAGES.find((s) => s.key === statusChangePrompt.previousStatus)?.color || 'border-gray-500/30'
                  }`}>
                    {statusChangePrompt.previousStatus}
                  </span>
                  <ArrowRight size={13} className="text-gray-400" />
                  <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-[5px] border ${
                    ATS_PIPELINE_STAGES.find((s) => s.key === statusChangePrompt.targetStatus)?.color || 'border-emerald-500/30'
                  }`}>
                    {statusChangePrompt.targetStatus}
                  </span>
                </div>
              </div>

              {/* Interview Details if "Interview Scheduled" is chosen */}
              {statusChangePrompt.targetStatus === 'Interview Scheduled' && (
                <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3.5 flex flex-col gap-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    <Calendar size={14} />
                    <span>Interview Schedule Details</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="text-[10px] uppercase font-bold text-gray-500 dark:text-gray-400 block mb-1">
                        Date
                      </label>
                      <input
                        type="date"
                        value={statusPromptDate}
                        onChange={(e) => setStatusPromptDate(e.target.value)}
                        className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#111] text-slate-900 dark:text-white outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase font-bold text-gray-500 dark:text-gray-400 block mb-1">
                        Time
                      </label>
                      <input
                        type="time"
                        value={statusPromptTime}
                        onChange={(e) => setStatusPromptTime(e.target.value)}
                        className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#111] text-slate-900 dark:text-white outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase font-bold text-gray-500 dark:text-gray-400 block mb-1">
                      Meeting Link / Location
                    </label>
                    <input
                      type="text"
                      value={statusPromptLink}
                      onChange={(e) => setStatusPromptLink(e.target.value)}
                      placeholder="https://meet.google.com/... or office location"
                      className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#111] text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Rejection / Not Shortlisted Reason */}
              {(statusChangePrompt.targetStatus === 'Rejected' || statusChangePrompt.targetStatus === 'On Hold') && (
                <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3.5 space-y-2">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400 block">
                    Reason for {statusChangePrompt.targetStatus === 'Rejected' ? 'Rejection / Not Shortlisted' : 'Hold'} (Visible in Candidate Login)
                  </label>
                  <input
                    type="text"
                    value={statusPromptReason}
                    onChange={(e) => setStatusPromptReason(e.target.value)}
                    placeholder="e.g. Skill mismatch, Salary expectation high, Experience below requirement..."
                    className="w-full text-xs px-3 py-2 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-[#111] text-slate-900 dark:text-white outline-none focus:border-rose-500"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'Skill mismatch',
                      'Experience below requirement',
                      'Salary expectation high',
                      'Location mismatch',
                      'Position filled',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setStatusPromptReason(preset)}
                        className="px-2 py-0.5 rounded-full text-[10px] font-semibold border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 cursor-pointer"
                      >
                        + {preset}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Notification Channel Selection Cards */}
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 block mb-2">
                  Select Notification Option
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {/* 1. WhatsApp & Email (Both) */}
                  <div
                    onClick={() => setNotifyMode('both')}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                      notifyMode === 'both'
                        ? 'border-emerald-500 bg-emerald-500/10 shadow-sm'
                        : 'border-gray-200 dark:border-white/[0.08] hover:border-gray-300 dark:hover:border-white/[0.15] bg-gray-50/50 dark:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`size-8 rounded-lg flex items-center justify-center ${
                        notifyMode === 'both' ? 'bg-emerald-500 text-white' : 'bg-emerald-500/20 text-emerald-500'
                      }`}>
                        <Sparkles size={16} />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white">
                            WhatsApp & Email
                          </span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                            Both Channels
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                          Dispatches WhatsApp template to phone and branded ATS status email
                        </p>
                      </div>
                    </div>
                    <div className={`size-4 rounded-full border flex items-center justify-center ${
                      notifyMode === 'both' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-gray-400 dark:border-white/30'
                    }`}>
                      {notifyMode === 'both' && <Check size={10} strokeWidth={3} />}
                    </div>
                  </div>

                  {/* 2. WhatsApp Only */}
                  <div
                    onClick={() => setNotifyMode('whatsapp')}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                      notifyMode === 'whatsapp'
                        ? 'border-emerald-500 bg-emerald-500/10 shadow-sm'
                        : 'border-gray-200 dark:border-white/[0.08] hover:border-gray-300 dark:hover:border-white/[0.15] bg-gray-50/50 dark:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`size-8 rounded-lg flex items-center justify-center ${
                        notifyMode === 'whatsapp' ? 'bg-emerald-500 text-white' : 'bg-emerald-500/20 text-emerald-500'
                      }`}>
                        <MessageCircle size={16} />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          WhatsApp Message Only
                        </span>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">
                          {statusChangePrompt.lead.candidatePhone || 'No phone number available'}
                        </p>
                      </div>
                    </div>
                    <div className={`size-4 rounded-full border flex items-center justify-center ${
                      notifyMode === 'whatsapp' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-gray-400 dark:border-white/30'
                    }`}>
                      {notifyMode === 'whatsapp' && <Check size={10} strokeWidth={3} />}
                    </div>
                  </div>

                  {/* 3. Email Only */}
                  <div
                    onClick={() => setNotifyMode('email')}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                      notifyMode === 'email'
                        ? 'border-blue-500 bg-blue-500/10 shadow-sm'
                        : 'border-gray-200 dark:border-white/[0.08] hover:border-gray-300 dark:hover:border-white/[0.15] bg-gray-50/50 dark:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`size-8 rounded-lg flex items-center justify-center ${
                        notifyMode === 'email' ? 'bg-blue-500 text-white' : 'bg-blue-500/20 text-blue-500'
                      }`}>
                        <Mail size={16} />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          Email Notification Only
                        </span>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">
                          {statusChangePrompt.lead.candidateEmail}
                        </p>
                      </div>
                    </div>
                    <div className={`size-4 rounded-full border flex items-center justify-center ${
                      notifyMode === 'email' ? 'border-blue-500 bg-blue-500 text-white' : 'border-gray-400 dark:border-white/30'
                    }`}>
                      {notifyMode === 'email' && <Check size={10} strokeWidth={3} />}
                    </div>
                  </div>

                  {/* 4. No Notify (Update Silently) */}
                  <div
                    onClick={() => setNotifyMode('none')}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                      notifyMode === 'none'
                        ? 'border-gray-400 dark:border-white/40 bg-gray-200/50 dark:bg-white/[0.07] shadow-sm'
                        : 'border-gray-200 dark:border-white/[0.08] hover:border-gray-300 dark:hover:border-white/[0.15] bg-gray-50/50 dark:bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`size-8 rounded-lg flex items-center justify-center ${
                        notifyMode === 'none' ? 'bg-gray-700 dark:bg-white/20 text-white' : 'bg-gray-200 dark:bg-white/10 text-gray-500'
                      }`}>
                        <BellOff size={16} />
                      </div>
                      <div>
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          No Notification (Update Silently)
                        </span>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">
                          Update ATS pipeline stage in database without sending any notifications
                        </p>
                      </div>
                    </div>
                    <div className={`size-4 rounded-full border flex items-center justify-center ${
                      notifyMode === 'none' ? 'border-gray-600 dark:border-white bg-gray-700 dark:bg-white text-white dark:text-black' : 'border-gray-400 dark:border-white/30'
                    }`}>
                      {notifyMode === 'none' && <Check size={10} strokeWidth={3} />}
                    </div>
                  </div>
                </div>
              </div>

              {/* Optional Recruiter Notes */}
              {notifyMode !== 'none' && (
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 block mb-1">
                    Add Personal Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={statusPromptNotes}
                    onChange={(e) => setStatusPromptNotes(e.target.value)}
                    placeholder="e.g. Please bring an updated copy of your portfolio..."
                    className="w-full text-xs px-3 py-2 rounded-lg border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-[#111] text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                  />
                </div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="flex items-center justify-between px-5 py-3.5 border-t border-gray-200 dark:border-white/[0.1] bg-gray-50/80 dark:bg-[#111114]">
              <button
                type="button"
                onClick={() => setStatusChangePrompt(null)}
                className="px-3.5 py-2 rounded-lg border border-gray-300 dark:border-white/[0.12] bg-white dark:bg-white/[0.05] text-xs font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                Cancel
              </button>

              <div className="flex items-center gap-2">
                {notifyMode !== 'none' && (
                  <button
                    type="button"
                    onClick={() => handleConfirmStatusChange('none')}
                    disabled={isUpdatingStatus}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 dark:border-white/[0.12] text-xs font-semibold text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <BellOff size={13} />
                    <span>No Notify</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleConfirmStatusChange()}
                  disabled={isUpdatingStatus}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white transition-all shadow-md cursor-pointer disabled:opacity-50 ${
                    notifyMode === 'none'
                      ? 'bg-slate-800 dark:bg-white/20 hover:bg-slate-700'
                      : 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-600/20'
                  }`}
                >
                  {isUpdatingStatus ? (
                    <RotateCw size={13} className="animate-spin" />
                  ) : notifyMode === 'none' ? (
                    <Check size={13} />
                  ) : (
                    <Send size={13} />
                  )}
                  <span>
                    {notifyMode === 'none'
                      ? 'Update Status (No Notify)'
                      : notifyMode === 'both'
                      ? 'Notify (WhatsApp & Email)'
                      : notifyMode === 'whatsapp'
                      ? 'Notify via WhatsApp'
                      : 'Notify via Email'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Candidate AI Match Score Analysis Modal with Side-by-Side Resume Comparison ── */}
      {scoreModalData && (() => {
        const cleanEmail = (scoreModalData.lead.candidateEmail || '').toLowerCase().trim();
        const cleanPhone = (scoreModalData.lead.candidatePhone || '').replace(/[^0-9]/g, '').slice(-10);
        const dumpCandidate = (cleanEmail ? candidateProfilesMap.get(cleanEmail) : null) || 
                              (cleanPhone ? candidateProfilesMap.get(cleanPhone) : null) || {};
        const resolvedResumeUrl = scoreModalData.lead.resumeUrl || 
                                  dumpCandidate.resumeUrl || 
                                  dumpCandidate.fileUrl || 
                                  dumpCandidate.profile?.resumeUrl || 
                                  scoreModalData.lead.candidateDetails?.resumeUrl || '';
        const details = scoreModalData.lead.candidateDetails || dumpCandidate.profile || dumpCandidate || {};
        const extractedText = details.extractedText || dumpCandidate.resumeText || dumpCandidate.extractedText || details.summary || dumpCandidate.summary || '';
        const candidateSkills: string[] = Array.from(new Set([
          ...(Array.isArray(details.skills) ? details.skills : []),
          ...(Array.isArray(dumpCandidate.skills) ? dumpCandidate.skills : []),
          ...(Array.isArray(scoreModalData.lead.skills) ? scoreModalData.lead.skills : [])
        ].map(s => String(s).trim()).filter(Boolean)));
        const candidateEdu = details.education || dumpCandidate.education || dumpCandidate.highestEducation || scoreModalData.lead.education || 'Not specified';
        const candidateExp = details.experience ?? dumpCandidate.experience ?? dumpCandidate.totalExperienceYears ?? scoreModalData.lead.experience ?? 'Fresher / 0';
        const candidateSummary = details.summary || dumpCandidate.summary || '';

        return (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-md animate-fadeIn"
            onClick={() => setScoreModalData(null)}
          >
            <div
              className={`w-full max-h-[94vh] flex flex-col rounded-3xl border border-[#E4E7DC] dark:border-white/[0.12] bg-[#FAFBF8] dark:bg-[#0E0F12] text-[#111215] dark:text-white shadow-2xl overflow-hidden font-sans transition-all duration-300 ${
                showSideResume ? 'max-w-6xl xl:max-w-7xl' : 'max-w-2xl'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="size-10 rounded-2xl bg-[#111215] text-[#D4F82C] border border-[#8FB305]/40 flex items-center justify-center shadow-xs shrink-0">
                    <Sparkles size={18} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-base text-[#111215] dark:text-white truncate">
                      Candidate AI Match Score Analysis
                    </h3>
                    <div className="flex items-center gap-1.5 text-xs text-[#575A51] dark:text-[#9DA195] mt-0.5 truncate">
                      <span>Applied Role:</span>
                      <span className="font-semibold text-[#111215] dark:text-white truncate">
                        {scoreModalData.lead.jobTitle}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0 ml-3">
                  {/* Side-by-Side Resume Toggle Button */}
                  <button
                    type="button"
                    onClick={() => setShowSideResume((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer border shadow-2xs ${
                      showSideResume
                        ? 'bg-[#111215] text-[#D4F82C] dark:bg-[#D4F82C] dark:text-[#111215] border-[#8FB305]/60 shadow-sm'
                        : 'bg-[#FAFBF8] dark:bg-white/[0.05] text-[#575A51] dark:text-[#9DA195] border-[#E4E7DC] dark:border-white/[0.1] hover:text-[#111215] dark:hover:text-white hover:border-[#8FB305]/50'
                    }`}
                    title={showSideResume ? 'Hide side-by-side resume comparison' : 'View candidate resume side-by-side for comparison'}
                  >
                    <FileText size={14} className={showSideResume ? 'text-[#D4F82C] dark:text-[#111215]' : 'text-[#8FB305] dark:text-[#D4F82C]'} />
                    <span>{showSideResume ? 'Hide Side Resume' : 'Compare with Resume'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setScoreModalData(null)}
                    className="size-8 rounded-full border border-[#E4E7DC] dark:border-white/[0.1] bg-white dark:bg-white/[0.05] text-[#575A51] dark:text-[#9DA195] hover:text-[#111215] dark:hover:text-white hover:bg-[#F8F9F5] dark:hover:bg-white/[0.1] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    aria-label="Close modal"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* Modal Body: Single Column or Side-by-Side Split View */}
              <div className={`flex-1 min-h-0 overflow-hidden ${showSideResume ? 'grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#E4E7DC] dark:divide-white/[0.08]' : ''}`}>
                {/* Left Column: AI Match Score Analysis Breakdown */}
                <div className="p-6 overflow-y-auto max-h-[calc(94vh-130px)] space-y-4.5 text-xs">
                  {/* Score Hero Banner */}
                  <div className="p-5 rounded-2xl border border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shadow-xs space-y-3.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="size-16 rounded-2xl bg-[#111215] text-[#D4F82C] border border-[#8FB305]/40 flex flex-col items-center justify-center shadow-sm shrink-0">
                          <span className="font-mono text-2xl font-black text-[#D4F82C] leading-none">
                            {scoreModalData.result.overallScore}%
                          </span>
                          <span className="text-[9px] font-bold tracking-wider text-white/70 uppercase mt-1">MATCH</span>
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base font-bold text-[#111215] dark:text-white truncate">
                              {scoreModalData.lead.candidateName}
                            </span>
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${
                                scoreModalData.result.overallScore >= 80
                                  ? 'bg-[#D4F82C] text-[#111215] border-[#8FB305]/40'
                                  : scoreModalData.result.overallScore >= 60
                                  ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                                  : scoreModalData.result.overallScore >= 40
                                  ? 'bg-blue-500/10 text-blue-800 dark:text-blue-300 border-blue-500/30'
                                  : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30'
                              }`}
                            >
                              {scoreModalData.result.matchGrade}
                            </span>
                          </div>
                          <p className="text-xs text-[#575A51] dark:text-[#9DA195]">
                            Algorithmic alignment with job requirements & candidate CV
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Progress Bar Indicator */}
                    <div className="space-y-1">
                      <div className="w-full h-2 rounded-full bg-[#E4E7DC] dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            scoreModalData.result.overallScore >= 80
                              ? 'bg-[#8FB305]'
                              : scoreModalData.result.overallScore >= 60
                              ? 'bg-emerald-500'
                              : scoreModalData.result.overallScore >= 40
                              ? 'bg-blue-500'
                              : 'bg-amber-500'
                          }`}
                          style={{ width: `${Math.max(scoreModalData.result.overallScore, 4)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Assessment Dimensions */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between px-1">
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#575A51] dark:text-[#9DA195]">
                        Evaluation Breakdown
                      </h4>
                      <span className="text-[10px] font-semibold text-[#575A51] dark:text-[#9DA195]">
                        {Array.isArray(scoreModalData.lead.screeningAnswers) && scoreModalData.lead.screeningAnswers.length > 0
                          ? '5 Core Dimensions (Inc. Screener)'
                          : '4 Core Dimensions'}
                      </span>
                    </div>

                    {/* Dimension 1: Technical Skills */}
                    <div className="p-4 rounded-2xl border border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shadow-xs space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="size-6 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <CheckCircle2 size={14} />
                          </div>
                          <span className="font-bold text-sm text-[#111215] dark:text-white">
                            Technical Skills Alignment
                          </span>
                        </div>
                        <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                          {scoreModalData.result.skillMatch.score}% ({scoreModalData.result.skillMatch.ratioText})
                        </span>
                      </div>

                      {scoreModalData.result.skillMatch.matchedSkills.length > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 tracking-wider">
                            Matched Skills:
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {scoreModalData.result.skillMatch.matchedSkills.map((s, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/25"
                              >
                                <Check size={11} className="text-emerald-600 dark:text-emerald-400" />
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {scoreModalData.result.skillMatch.missingSkills.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <span className="text-[10px] uppercase font-bold text-amber-700 dark:text-amber-400 tracking-wider">
                            Missing / Unverified Skills:
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {scoreModalData.result.skillMatch.missingSkills.map((s, idx) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/25"
                              >
                                {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Dimension 2: Experience */}
                    <div className="p-4 rounded-2xl border border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <div className="size-6 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                            <Briefcase size={14} />
                          </div>
                          <span className="font-bold text-sm text-[#111215] dark:text-white">
                            Experience & Seniority Fit
                          </span>
                        </div>
                        <p className="text-xs text-[#575A51] dark:text-[#9DA195] pl-8">
                          Required: <span className="text-[#111215] dark:text-white font-semibold">{scoreModalData.result.expMatch.requiredExp}</span> • Candidate: <span className="text-[#111215] dark:text-white font-semibold">{scoreModalData.result.expMatch.candidateExp} Yrs</span>
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-xl text-xs font-bold border shrink-0 sm:self-center ${
                          scoreModalData.result.expMatch.isMatch
                            ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/25'
                            : 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25'
                        }`}
                      >
                        {scoreModalData.result.expMatch.label}
                      </span>
                    </div>

                    {/* Dimension 3: Education */}
                    <div className="p-4 rounded-2xl border border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <div className="size-6 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                            <GraduationCap size={14} />
                          </div>
                          <span className="font-bold text-sm text-[#111215] dark:text-white">
                            Academic & Qualification Fit
                          </span>
                        </div>
                        <p className="text-xs text-[#575A51] dark:text-[#9DA195] pl-8">
                          Required: <span className="text-[#111215] dark:text-white font-semibold">{scoreModalData.result.eduMatch.requiredEdu}</span> • Candidate: <span className="text-[#111215] dark:text-white font-semibold">{scoreModalData.result.eduMatch.candidateEdu}</span>
                        </p>
                      </div>
                      <span
                        className={`px-3 py-1 rounded-xl text-xs font-bold border shrink-0 sm:self-center ${
                          scoreModalData.result.eduMatch.isMatch
                            ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/25'
                            : 'bg-blue-500/10 text-blue-800 dark:text-blue-300 border-blue-500/25'
                        }`}
                      >
                        {scoreModalData.result.eduMatch.label}
                      </span>
                    </div>

                    {/* Dimension 4: Location */}
                    <div className="p-4 rounded-2xl border border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <div className="size-6 rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                            <MapPin size={14} />
                          </div>
                          <span className="font-bold text-sm text-[#111215] dark:text-white">
                            Work Location & Mode Fit
                          </span>
                        </div>
                        <p className="text-xs text-[#575A51] dark:text-[#9DA195] pl-8">
                          {scoreModalData.result.locationMatch.details}
                        </p>
                      </div>
                      <span className="px-3 py-1 rounded-xl text-xs font-bold bg-teal-500/10 text-teal-800 dark:text-teal-300 border border-teal-500/25 shrink-0 sm:self-center">
                        {scoreModalData.result.locationMatch.label}
                      </span>
                    </div>

                    {/* Dimension 5: Quick Apply Screener Verification */}
                    {Array.isArray(scoreModalData.lead.screeningAnswers) && scoreModalData.lead.screeningAnswers.length > 0 && (
                      <div className="p-4 rounded-2xl border border-blue-500/25 bg-blue-500/5 dark:bg-blue-500/10 shadow-xs space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <div className="size-6 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                              <CheckCircle2 size={14} />
                            </div>
                            <span className="font-bold text-sm text-[#111215] dark:text-white">
                              Quick Apply Screener Answers
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-800 dark:text-blue-300 uppercase tracking-wider">
                              {scoreModalData.lead.screeningAnswers.length} Questions
                            </span>
                          </div>

                          <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/25 flex items-center gap-1 shrink-0">
                            <CheckCircle2 size={12} className="text-emerald-600 dark:text-emerald-400" />
                            <span>
                              {scoreModalData.lead.screenerPassedCount ?? scoreModalData.lead.screeningAnswers.filter((a: any) => a.isPassed !== false).length}/{scoreModalData.lead.screeningAnswers.length} Criteria Passed
                            </span>
                          </span>
                        </div>

                        {/* List of Questions and Answers */}
                        <div className="grid grid-cols-1 gap-2.5 pt-1">
                          {scoreModalData.lead.screeningAnswers.map((ans: any, idx: number) => {
                            const questionText = ans.question || `Question ${idx + 1}`;
                            const answerValue = ans.answer !== undefined && ans.answer !== null ? String(ans.answer) : 'N/A';
                            const isPassed = ans.isPassed !== false;
                            const category = ans.category || (ans.type === 'number' ? 'Experience' : ans.type === 'yes_no' ? 'Skills' : 'Notice Period');

                            return (
                              <div
                                key={idx}
                                className="p-3 rounded-xl bg-white dark:bg-[#15161A] border border-[#E4E7DC] dark:border-white/10 space-y-2 shadow-2xs"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="text-xs font-bold text-[#111215] dark:text-white leading-snug flex-1">
                                    <span className="text-blue-600 dark:text-blue-400 font-black mr-1.5">Q{idx + 1}.</span>
                                    {questionText}
                                  </span>
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#F8F9F5] dark:bg-white/10 text-[#575A51] dark:text-neutral-400 uppercase shrink-0">
                                    {category}
                                  </span>
                                </div>

                                <div className="flex items-center justify-between pt-1.5 border-t border-[#E4E7DC]/60 dark:border-white/5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[10px] uppercase font-bold text-[#73766C] dark:text-neutral-400">
                                      Candidate Answer:
                                    </span>
                                    <span className="text-xs font-black text-[#111215] dark:text-white">
                                      {answerValue}
                                    </span>
                                  </div>

                                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    isPassed
                                      ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-500/25'
                                  }`}>
                                    {isPassed ? <Check size={10} className="stroke-[3]" /> : <X size={10} className="stroke-[3]" />}
                                    <span>{isPassed ? 'Meets Requirement' : 'Does Not Meet'}</span>
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Objective AI Transparency Card */}
                  <div className="p-4 rounded-2xl border border-[#8FB305]/30 bg-[#F8F9F5] dark:bg-white/[0.02] text-xs text-[#575A51] dark:text-[#9DA195] flex items-start gap-3">
                    <ShieldCheck size={18} className="text-[#8FB305] dark:text-[#D4F82C] shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      <strong className="font-bold text-[#111215] dark:text-white">Objective AI Guarantee:</strong> Evaluated strictly on job description criteria against verified candidate CV information (skills, experience years, education). Demographic attributes (age, gender, ethnicity, pedigree) are mathematically zero-weighted.
                    </p>
                  </div>
                </div>

                {/* Right Column: Side-by-Side Candidate Resume Viewer */}
                {showSideResume && (
                  <div className="flex flex-col h-full max-h-[calc(94vh-130px)] bg-white dark:bg-[#121316] overflow-hidden">
                    {/* Resume Panel Sub-Header */}
                    <div className="flex items-center justify-between px-5 py-3 border-b border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shrink-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText size={16} className="text-[#8FB305] dark:text-[#D4F82C] shrink-0" />
                        <div className="min-w-0">
                          <span className="font-bold text-xs text-[#111215] dark:text-white block truncate">
                            Candidate Resume Document
                          </span>
                          <span className="text-[10px] text-[#575A51] dark:text-[#9DA195] block truncate">
                            {resolvedResumeUrl ? 'Live CV verification & side-by-side comparison' : 'Profile credentials'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {resolvedResumeUrl && (
                          <a
                            href={resolvedResumeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E4E7DC] dark:border-white/[0.1] bg-[#FAFBF8] dark:bg-white/[0.04] text-xs font-semibold text-[#575A51] dark:text-[#9DA195] hover:text-[#111215] dark:hover:text-white hover:border-[#8FB305]/40 transition-colors shadow-2xs"
                            title="Open original resume in full tab"
                          >
                            <ExternalLink size={12} />
                            <span>Open Tab</span>
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Resume Panel Content - Seamless Edge-to-Edge Document View */}
                    {resolvedResumeUrl ? (
                      <div className="flex-1 w-full h-full min-h-[540px] bg-white overflow-hidden flex flex-col">
                        <iframe
                          src={
                            resolvedResumeUrl.endsWith('.docx')
                              ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(resolvedResumeUrl)}`
                              : resolvedResumeUrl
                          }
                          className="w-full h-full flex-1 border-0 bg-white"
                          title="Candidate Resume Document"
                        />
                      </div>
                    ) : (
                      /* Fallback view only if no resume file was uploaded */
                      <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-[#F8F9F5] dark:bg-[#07080A]">
                        <div className="p-8 text-center rounded-2xl border border-dashed border-[#E4E7DC] dark:border-white/[0.1] bg-white dark:bg-white/[0.02]">
                          <FileText className="size-10 mx-auto text-[#575A51] opacity-40 mb-2" />
                          <h5 className="font-bold text-xs text-[#111215] dark:text-white">
                            Resume Document Not Uploaded
                          </h5>
                          <p className="text-[11px] text-[#575A51] dark:text-[#9DA195] max-w-xs mx-auto mt-1">
                            Candidate applied with verified profile credentials.
                          </p>
                        </div>

                        {candidateSummary && (
                          <div className="p-4 rounded-2xl border border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shadow-xs space-y-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#575A51] dark:text-[#9DA195]">
                              Professional Summary
                            </span>
                            <p className="text-xs text-[#111215] dark:text-white leading-relaxed">
                              {candidateSummary}
                            </p>
                          </div>
                        )}

                        {candidateSkills.length > 0 && (
                          <div className="p-4 rounded-2xl border border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shadow-xs space-y-2">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-[#575A51] dark:text-[#9DA195]">
                              Candidate Skills ({candidateSkills.length})
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {candidateSkills.map((s, idx) => (
                                <span
                                  key={idx}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-[#F8F9F5] dark:bg-white/[0.04] text-[#111215] dark:text-white border border-[#E4E7DC] dark:border-white/[0.08]"
                                >
                                  {s}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between px-6 py-4 border-t border-[#E4E7DC] dark:border-white/[0.08] bg-white dark:bg-[#121316] shrink-0">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScoreModalData(null)}
                    className="px-4 py-2.5 rounded-xl border border-[#E4E7DC] dark:border-white/[0.12] bg-[#FAFBF8] dark:bg-white/[0.05] text-xs font-bold text-[#111215] dark:text-white hover:bg-[#F0F2EB] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                  >
                    Close
                  </button>

                  {/* Footer Side-by-Side Resume Toggle */}
                  <button
                    type="button"
                    onClick={() => setShowSideResume((prev) => !prev)}
                    className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
                      showSideResume
                        ? 'bg-[#111215] text-[#D4F82C] dark:bg-[#D4F82C] dark:text-[#111215] border-[#8FB305]/60'
                        : 'bg-white dark:bg-white/[0.05] text-[#575A51] dark:text-[#9DA195] border-[#E4E7DC] dark:border-white/[0.1] hover:text-[#111215]'
                    }`}
                  >
                    <FileText size={13} />
                    <span>{showSideResume ? 'Close Split Resume' : 'Compare with Resume (Split View)'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const lead = scoreModalData.lead;
                    setScoreModalData(null);
                    handleOpenCandidateModal(lead);
                  }}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#111215] text-[#D4F82C] dark:bg-[#D4F82C] dark:text-[#111215] hover:opacity-95 font-bold text-xs border border-[#8FB305]/40 shadow-sm transition-all cursor-pointer"
                >
                  <FileText size={14} />
                  <span>Open Full Candidate Profile & Resume</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Morph / Masked Resume (Blind Client Copy) Modal */}
      <MorphResumeModal
        candidate={morphResumeCandidate}
        isOpen={Boolean(morphResumeCandidate)}
        onClose={() => setMorphResumeCandidate(null)}
      />
    </div>
  );
}
