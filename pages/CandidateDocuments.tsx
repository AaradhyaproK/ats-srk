import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  MessageSquare,
  Receipt,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { db } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { getRecruiterDisplayEmail } from '../utils/recruiterPermissions';
import { dedupeCandidatesByIdentity } from '../services/candidateIdentity';
import {
  buildCandidateOnboardMessage,
  generateRegistrationReceiptPdf,
  removeSignatureBackgroundFromDataUrl,
} from '../services/enrollmentService';

const CANDIDATES_PER_PAGE = 10;
const DOCS_CACHE_KEY = 'srk_candidates_pool_cache_v1';
const DOCS_CACHE_TTL_MS = 5 * 60 * 1000;

interface CandidateDocRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  whatsappNo?: string;
  enrollmentNumber?: string;
  currentTitle?: string;
  location?: string;
  highestEducation?: string;
  education?: any[];
  totalExperienceYears?: number;
  registrationAmount?: string;
  paymentMode?: string;
  enrollmentStatus?: string;
  isEnrollmentSigned?: boolean;
  enrollmentConsentPdfUrl?: string;
  signatureToken?: string;
  createdAt?: any;
  createdAtIso?: string;
  [key: string]: any;
}

const CandidateDocuments: React.FC = () => {
  const { userProfile } = useAuth();
  const [candidates, setCandidates] = useState<CandidateDocRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [consentFilter, setConsentFilter] = useState<'all' | 'signed' | 'pending'>('all');
  const [planFilter, setPlanFilter] = useState<'all' | '1yr' | 'lifetime'>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const creatorSigCacheRef = useRef<Record<string, string>>({});
  const [receiptModalCandidate, setReceiptModalCandidate] = useState<CandidateDocRecord | null>(null);
  const [receiptPdfUrl, setReceiptPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadCandidates = async (forceRefresh = false) => {
      if (!forceRefresh) {
        try {
          const cachedRaw = sessionStorage.getItem(DOCS_CACHE_KEY);
          if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached?.ts && Date.now() - cached.ts < DOCS_CACHE_TTL_MS && Array.isArray(cached.items)) {
              setCandidates(cached.items);
              setLoading(false);
              return;
            }
          }
        } catch {
          // ignore cache parse errors
        }
      }

      setLoading(true);
      try {
        const snap = await getDocs(query(collection(db, 'resumeDumpCandidates'), limit(150)));
        const rawList: CandidateDocRecord[] = snap.docs.map((d) => {
          const data = d.data() || {};
          const prof = data.profile && typeof data.profile === 'object' ? data.profile : {};
          return {
            ...prof,
            ...data,
            id: d.id,
            name: data.name || prof.name || 'Candidate',
            email: data.email || prof.email || '',
            phone: data.phone || prof.phone || data.whatsappNo || prof.whatsappNo || '',
          };
        });

        const deduped = dedupeCandidatesByIdentity(rawList as any) as CandidateDocRecord[];
        deduped.sort((a, b) => {
          const ta =
            a.createdAt?.toMillis?.() ||
            (a.createdAtIso ? new Date(a.createdAtIso).getTime() : 0) ||
            0;
          const tb =
            b.createdAt?.toMillis?.() ||
            (b.createdAtIso ? new Date(b.createdAtIso).getTime() : 0) ||
            0;
          return tb - ta;
        });

        try {
          sessionStorage.setItem(
            DOCS_CACHE_KEY,
            JSON.stringify({ ts: Date.now(), items: deduped })
          );
        } catch {
          // ignore storage quota errors
        }

        if (active) setCandidates(deduped);
      } catch (err) {
        console.error('Error loading candidate documents:', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadCandidates();
    return () => {
      active = false;
    };
  }, []);

  const handleManualRefresh = async () => {
    try {
      sessionStorage.removeItem(DOCS_CACHE_KEY);
    } catch {
      // ignore
    }
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, 'resumeDumpCandidates'), limit(150)));
      const rawList: CandidateDocRecord[] = snap.docs.map((d) => {
        const data = d.data() || {};
        const prof = data.profile && typeof data.profile === 'object' ? data.profile : {};
        return {
          ...prof,
          ...data,
          id: d.id,
          name: data.name || prof.name || 'Candidate',
          email: data.email || prof.email || '',
          phone: data.phone || prof.phone || data.whatsappNo || prof.whatsappNo || '',
        };
      });
      const deduped = dedupeCandidatesByIdentity(rawList as any) as CandidateDocRecord[];
      deduped.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() || (a.createdAtIso ? new Date(a.createdAtIso).getTime() : 0) || 0;
        const tb = b.createdAt?.toMillis?.() || (b.createdAtIso ? new Date(b.createdAtIso).getTime() : 0) || 0;
        return tb - ta;
      });
      try {
        sessionStorage.setItem(DOCS_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: deduped }));
      } catch {
        // ignore
      }
      setCandidates(deduped);
    } catch (err) {
      console.error('Error refreshing candidate documents:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredCandidates = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return candidates.filter((c) => {
      // Non-enrolled (General Pool) candidates do not have Fee Receipts or Consent Forms
      if (
        c.candidateType === 'non_enrolled' ||
        c.isEnrolled === false ||
        c.enrollmentStatus === 'non_enrolled'
      ) {
        return false;
      }

      const isSigned = Boolean(c.enrollmentConsentPdfUrl || c.isEnrollmentSigned);
      if (consentFilter === 'signed' && !isSigned) return false;
      if (consentFilter === 'pending' && isSigned) return false;

      if (planFilter !== 'all') {
        const planStr = String(c.enrollmentPlan || (c as any).profile?.enrollmentPlan || '').toLowerCase();
        const isLifetime = planStr.includes('lifetime');
        if (planFilter === '1yr' && isLifetime) return false;
        if (planFilter === 'lifetime' && !isLifetime) return false;
      }

      if (!q) return true;
      const haystack = [
        c.name,
        c.enrollmentNumber,
        c.email,
        c.phone,
        c.whatsappNo,
        c.currentTitle,
        c.location,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [candidates, searchTerm, consentFilter, planFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, consentFilter, planFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredCandidates.length / CANDIDATES_PER_PAGE));
  const paginatedCandidates = useMemo(() => {
    const start = (currentPage - 1) * CANDIDATES_PER_PAGE;
    return filteredCandidates.slice(start, start + CANDIDATES_PER_PAGE);
  }, [filteredCandidates, currentPage]);

  const resolveCandidateReceiptSignature = async (candidate: CandidateDocRecord): Promise<string> => {
    const creatorUid = String((candidate as any)?.createdBy?.uid || (candidate as any)?.recruiterUID || '').trim();
    let creatorSig = '';

    if (creatorUid) {
      if (creatorUid === userProfile?.uid && userProfile?.recruiterSignature) {
        creatorSig = userProfile.recruiterSignature;
      } else if (creatorUid in creatorSigCacheRef.current) {
        creatorSig = creatorSigCacheRef.current[creatorUid];
      } else {
        try {
          const [profSnap, userSnap] = await Promise.all([
            getDoc(doc(db, 'profiles', creatorUid)).catch(() => null),
            getDoc(doc(db, 'users', creatorUid)).catch(() => null),
          ]);
          const sigFromProfile =
            (profSnap?.exists() ? profSnap.data()?.recruiterSignature : '') ||
            (userSnap?.exists() ? userSnap.data()?.recruiterSignature : '') ||
            '';
          creatorSigCacheRef.current[creatorUid] = sigFromProfile;
          creatorSig = sigFromProfile;
        } catch {
          creatorSig = '';
        }
      }
    }

    const rawSig = creatorSig || candidate.recruiterSignature || userProfile?.recruiterSignature || '';
    return removeSignatureBackgroundFromDataUrl(rawSig);
  };

  const handleOpenReceipt = async (candidate: CandidateDocRecord) => {
    if (receiptPdfUrl) URL.revokeObjectURL(receiptPdfUrl);
    const cleanedSig = await resolveCandidateReceiptSignature(candidate);
    const blob = generateRegistrationReceiptPdf({
      ...candidate,
      recruiterSignature: cleanedSig,
    });
    const url = URL.createObjectURL(blob);
    setReceiptPdfUrl(url);
    setReceiptModalCandidate(candidate);
  };

  const handleDownloadReceipt = async (candidate: CandidateDocRecord) => {
    const cleanedSig = await resolveCandidateReceiptSignature(candidate);
    const blob = generateRegistrationReceiptPdf({
      ...candidate,
      recruiterSignature: cleanedSig,
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SRK_Receipt_${candidate.enrollmentNumber || candidate.name || 'Candidate'}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleMarkOfflineSigned = async (candidate: CandidateDocRecord) => {
    try {
      await updateDoc(doc(db, 'resumeDumpCandidates', candidate.id), {
        isEnrollmentSigned: true,
        enrollmentStatus: 'active',
        signedOffline: true,
        signatureToken: '',
        updatedAt: serverTimestamp(),
      });
      setCandidates((prev) => {
        const next = prev.map((c) =>
          c.id === candidate.id
            ? { ...c, isEnrollmentSigned: true, enrollmentStatus: 'active', signedOffline: true, signatureToken: '' }
            : c
        );
        try {
          sessionStorage.setItem(DOCS_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: next }));
        } catch {}
        return next;
      });
    } catch (err) {
      console.error('Failed to mark offline signed:', err);
    }
  };

  const handleCloseReceiptModal = () => {
    if (receiptPdfUrl) URL.revokeObjectURL(receiptPdfUrl);
    setReceiptPdfUrl(null);
    setReceiptModalCandidate(null);
  };

  const signedCount = useMemo(
    () => candidates.filter((c) => Boolean(c.enrollmentConsentPdfUrl || c.isEnrollmentSigned)).length,
    [candidates]
  );

  return (
    <div className="min-h-screen bg-[#F8F9F5] text-[#111215] font-sans">
      {/* Top Header */}
      <section className="px-4 pt-6 pb-2 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E4E7DC] bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#575A51]">
              <span className="h-2 w-2 rounded-full bg-[#D4F82C]" />
              <span>05 • Candidate Documents</span>
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-[#111215]">
              Receipts &amp; Consent Forms
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#575A51]">
              View or download official SRK fee receipts and signed enrollment consent forms for all candidates.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-[260px]">
              <Search className="absolute left-3.5 top-1/2 size-3.5 -translate-y-1/2 text-[#73766C]" strokeWidth={1.8} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search name, ID, phone, email..."
                className="h-9 w-full rounded-full border border-[#E4E7DC] bg-white pl-9 pr-3 text-xs text-[#111215] outline-none placeholder:text-[#73766C] focus:border-[#111215] shadow-xs"
              />
            </div>

            <div className="inline-flex items-center rounded-full border border-[#E4E7DC] bg-[#F8F9F5] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setConsentFilter('all')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                  consentFilter === 'all' ? 'bg-[#111215] text-white' : 'text-[#575A51] hover:text-[#111215]'
                }`}
              >
                All ({candidates.length})
              </button>
              <button
                type="button"
                onClick={() => setConsentFilter('signed')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                  consentFilter === 'signed' ? 'bg-[#111215] text-white' : 'text-[#575A51] hover:text-[#111215]'
                }`}
              >
                Signed ({signedCount})
              </button>
              <button
                type="button"
                onClick={() => setConsentFilter('pending')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                  consentFilter === 'pending' ? 'bg-[#111215] text-white' : 'text-[#575A51] hover:text-[#111215]'
                }`}
              >
                Pending ({Math.max(0, candidates.length - signedCount)})
              </button>
            </div>

            <div className="inline-flex items-center rounded-full border border-[#E4E7DC] bg-[#F8F9F5] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPlanFilter('all')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                  planFilter === 'all' ? 'bg-[#111215] text-white' : 'text-[#575A51] hover:text-[#111215]'
                }`}
              >
                All Plans
              </button>
              <button
                type="button"
                onClick={() => setPlanFilter('1yr')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                  planFilter === '1yr' ? 'bg-[#111215] text-white' : 'text-[#575A51] hover:text-[#111215]'
                }`}
              >
                1 Year
              </button>
              <button
                type="button"
                onClick={() => setPlanFilter('lifetime')}
                className={`px-3 py-1 rounded-full font-semibold transition-colors cursor-pointer ${
                  planFilter === 'lifetime' ? 'bg-[#111215] text-white' : 'text-[#575A51] hover:text-[#111215]'
                }`}
              >
                Lifetime
              </button>
            </div>

            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E4E7DC] bg-white px-3 text-xs font-semibold text-[#111215] hover:bg-[#F8F9F5] disabled:opacity-50 cursor-pointer shadow-xs"
              title="Refresh documents from database"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </section>

      {/* Main Table */}
      <section className="px-4 py-6 sm:px-6 lg:px-8">
        <div className="overflow-hidden rounded-2xl border border-[#E4E7DC] bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E4E7DC] bg-[#F8F9F5] text-[10px] font-bold uppercase tracking-wider text-[#73766C]">
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Candidate</th>
                  <th className="px-4 py-3">Enrollment ID</th>
                  <th className="px-4 py-3">Phone &amp; Email</th>
                  <th className="px-4 py-3">Enrollment Amount</th>
                  <th className="px-4 py-3">Fee Receipt</th>
                  <th className="px-4 py-3">Consent Form</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4E7DC] text-xs">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-[#73766C]">
                      Loading candidate documents...
                    </td>
                  </tr>
                ) : paginatedCandidates.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-[#73766C]">
                      No candidates found matching your filter.
                    </td>
                  </tr>
                ) : (
                  paginatedCandidates.map((candidate, idx) => {
                    const rowNumber = (currentPage - 1) * CANDIDATES_PER_PAGE + idx + 1;
                    const regAmount = candidate.registrationAmount || (candidate as any).profile?.registrationAmount;
                    const payMode = candidate.paymentMode || (candidate as any).profile?.paymentMode || 'Cash';
                    const rawPlan = String((candidate as any).enrollmentPlan || (candidate as any).profile?.enrollmentPlan || '').trim();
                    const isLifetimePlan = rawPlan.toLowerCase().includes('lifetime');
                    const enrollPlan = rawPlan || '1 Year Enrollment';

                    const enrollStartRaw =
                      candidate.enrollmentSignedAtIso ||
                      candidate.createdAtIso ||
                      candidate.createdAt?.toDate?.()?.toISOString?.() ||
                      candidate.createdAt;
                    const enrollStartMs = enrollStartRaw ? new Date(enrollStartRaw).getTime() : NaN;
                    const enrollEndDate = !isLifetimePlan && !isNaN(enrollStartMs)
                      ? (() => {
                          const d = new Date(enrollStartMs);
                          d.setFullYear(d.getFullYear() + 1);
                          return d;
                        })()
                      : null;
                    const isOneYearExpired = Boolean(
                      enrollEndDate && Date.now() >= enrollEndDate.getTime()
                    );
                    const formattedEndDate = enrollEndDate
                      ? enrollEndDate.toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })
                      : '';

                    const signLink = candidate.signatureToken
                      ? `${window.location.origin}/enrollment-sign/${candidate.signatureToken}`
                      : '';
                    const candPhone = candidate.whatsappNo || candidate.phone || '';
                    const rawPhone = String(candPhone).replace(/\D/g, '');
                    const waPhone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;

                    return (
                      <tr
                        key={candidate.id}
                        className={`transition-colors ${
                          isOneYearExpired
                            ? 'bg-red-50/50 hover:bg-red-50/80'
                            : 'hover:bg-[#F8F9F5]/70'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono text-[11px] text-[#73766C]">
                          {rowNumber}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`font-bold ${isOneYearExpired ? 'text-red-700' : 'text-[#111215]'}`}>
                              {candidate.name}
                            </span>
                            {isOneYearExpired && (
                              <span className="rounded-full bg-red-100 border border-red-300 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                1 Yr Expired
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#575A51] mt-0.5 truncate max-w-[240px]">
                            {candidate.currentTitle || 'Candidate Profile'}
                            {candidate.location ? ` • ${candidate.location}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`font-mono text-xs font-semibold ${isOneYearExpired ? 'text-red-700' : 'text-[#111215]'}`}>
                            {candidate.enrollmentNumber || '—'}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#111215]">{candPhone || '—'}</div>
                          <div className="text-[11px] text-[#575A51] truncate max-w-[210px]">
                            {candidate.email || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {regAmount ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-[#111215]">₹{regAmount}</span>
                              <span className="rounded-full bg-[#F8F9F5] border border-[#E4E7DC] px-2 py-0.5 text-[10px] font-semibold text-[#575A51]">
                                {payMode}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  isOneYearExpired
                                    ? 'bg-red-600 text-white'
                                    : 'bg-[#111215] text-[#D4F82C]'
                                }`}
                              >
                                {isOneYearExpired ? `${enrollPlan} • Expired` : enrollPlan}
                              </span>
                            </div>
                          ) : (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                isOneYearExpired
                                  ? 'bg-red-600 text-white'
                                  : 'bg-[#111215] text-[#D4F82C]'
                              }`}
                            >
                              {isOneYearExpired ? `${enrollPlan} • Expired` : enrollPlan}
                            </span>
                          )}
                          {formattedEndDate && (
                            <div className={`text-[10px] font-semibold mt-1 ${isOneYearExpired ? 'text-red-600' : 'text-[#575A51]'}`}>
                              {isOneYearExpired ? `Ended: ${formattedEndDate}` : `Ends: ${formattedEndDate}`}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenReceipt(candidate)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#E4E7DC] bg-white px-2.5 text-[11px] font-semibold text-[#111215] hover:bg-[#F8F9F5] cursor-pointer"
                            >
                              <Receipt size={12} className="text-[#5B7A00]" />
                              <span>View Receipt</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDownloadReceipt(candidate)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#111215] text-white hover:bg-[#202227] cursor-pointer"
                              title="Download Fee Receipt PDF"
                            >
                              <Download size={12} className="text-[#D4F82C]" />
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {candidate.enrollmentConsentPdfUrl ? (
                            <div className="flex items-center gap-1.5">
                              <a
                                href={candidate.enrollmentConsentPdfUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                              >
                                <FileCheck2 size={12} />
                                <span>Consent PDF</span>
                                <ExternalLink size={10} />
                              </a>
                            </div>
                          ) : candidate.isEnrollmentSigned || (candidate as any).signedOffline ? (
                            <span className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-800">
                              <Check size={12} />
                              <span>Offline Signed</span>
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                Pending Sign
                              </span>
                              <button
                                type="button"
                                onClick={() => handleMarkOfflineSigned(candidate)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#E4E7DC] bg-white px-2 text-[10px] font-semibold text-[#111215] hover:bg-[#F8F9F5] cursor-pointer"
                                title="Mark as signed offline on paper (no online signature or PDF needed)"
                              >
                                <Check size={11} className="text-emerald-600" />
                                <span>Offline Sign</span>
                              </button>
                              {signLink && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(signLink);
                                      setCopiedId(candidate.id);
                                      setTimeout(() => setCopiedId(null), 2000);
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#E4E7DC] bg-white px-2 text-[10px] font-semibold text-[#111215] hover:bg-[#F8F9F5] cursor-pointer"
                                    title="Copy signature link"
                                  >
                                    {copiedId === candidate.id ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                                    <span>{copiedId === candidate.id ? 'Copied' : 'Copy'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const msg = buildCandidateOnboardMessage({
                                        name: candidate.name,
                                        email: candidate.email,
                                        phone: candPhone,
                                        enrollmentNumber: candidate.enrollmentNumber,
                                        signatureLink: signLink,
                                        contactEmail: getRecruiterDisplayEmail(userProfile, user?.email),
                                      });
                                      window.open(
                                        waPhone
                                          ? `https://web.whatsapp.com/send?phone=${waPhone}&text=${encodeURIComponent(msg)}`
                                          : `https://wa.me/?text=${encodeURIComponent(msg)}`,
                                        '_blank'
                                      );
                                    }}
                                    className="inline-flex h-7 items-center gap-1 rounded-lg bg-emerald-600 px-2 text-[10px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                                    title="Send onboard + signature link on WhatsApp"
                                  >
                                    <MessageSquare size={11} />
                                    <span>WA</span>
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 10-per-page Pagination Controls */}
          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E7DC] bg-[#F8F9F5] px-4 py-3 sm:px-6">
              <span className="text-xs text-[#575A51]">
                Page <strong className="text-[#111215]">{currentPage}</strong> of{' '}
                <strong className="text-[#111215]">{totalPages}</strong> ({filteredCandidates.length} candidates • 10 per page)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="h-8 rounded-full border border-[#E4E7DC] bg-white px-3 text-xs font-semibold text-[#111215] hover:bg-[#F8F9F5] disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .slice(Math.max(0, currentPage - 3), Math.min(totalPages, currentPage + 2))
                  .map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      className={`h-8 min-w-[32px] rounded-full px-2.5 text-xs font-bold cursor-pointer ${
                        currentPage === pageNum
                          ? 'bg-[#111215] text-white'
                          : 'border border-[#E4E7DC] bg-white text-[#575A51] hover:text-[#111215]'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="h-8 rounded-full border border-[#E4E7DC] bg-white px-3 text-xs font-semibold text-[#111215] hover:bg-[#F8F9F5] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Live Fee Receipt PDF Preview Modal */}
      {receiptModalCandidate &&
        receiptPdfUrl &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
            onClick={handleCloseReceiptModal}
          >
            <div
              className="flex h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E4E7DC] bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#E4E7DC] px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <FileText size={18} className="text-[#5B7A00]" />
                  <div>
                    <h3 className="text-sm font-bold text-[#111215]">
                      SRK Registration Receipt — {receiptModalCandidate.name}
                    </h3>
                    <p className="text-[11px] text-[#575A51]">
                      Enrollment No: {receiptModalCandidate.enrollmentNumber || 'N/A'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadReceipt(receiptModalCandidate)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#111215] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#202227] cursor-pointer"
                  >
                    <Download size={13} className="text-[#D4F82C]" />
                    <span>Download PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseReceiptModal}
                    className="rounded-full p-1.5 text-[#73766C] hover:bg-[#F8F9F5] hover:text-[#111215] cursor-pointer"
                  >
                    <X size={16} />
                  </button>
                </div>
              </div>
              <iframe
                src={receiptPdfUrl}
                title="SRK Fee Receipt PDF"
                className="flex-1 w-full bg-[#F8F9F5]"
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export default CandidateDocuments;
