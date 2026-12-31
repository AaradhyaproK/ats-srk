import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  Camera,
  CheckCircle2,
  Eraser,
  ExternalLink,
  FileCheck2,
  Loader2,
  PenTool,
  AlertCircle,
  ArrowRight,
  Copy,
  Check,
  KeyRound,
  X,
} from 'lucide-react';
import { db } from '../services/firebase';
import { uploadToCloudinary } from '../services/api';
import {
  compressPhotoFileToJpeg,
  compressSignatureCanvas,
  generateCompressedEnrollmentPdf,
} from '../services/enrollmentService';

export const EnrollmentSignaturePage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<Record<string, any> | null>(null);
  const [formFields, setFormFields] = useState<Record<string, string>>({});
  const [photoJpeg, setPhotoJpeg] = useState<string>('');
  const [consentChecked, setConsentChecked] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitStep, setSubmitStep] = useState('');
  const [showOnboardPopup, setShowOnboardPopup] = useState(false);
  const [copiedLoginInfo, setCopiedLoginInfo] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const isDrawingRef = useRef(false);

  useEffect(() => {
    const loadCandidate = async () => {
      if (!token) {
        setError('Invalid or missing enrollment signature link.');
        setLoading(false);
        return;
      }
      try {
        const snap = await getDocs(
          query(collection(db, 'resumeDumpCandidates'), where('signatureToken', '==', token), limit(1))
        );
        if (snap.empty) {
          setError('This enrollment signature link is invalid or has expired.');
          setLoading(false);
          return;
        }
        const docSnap = snap.docs[0];
        const data = docSnap.data();
        const merged = { id: docSnap.id, ...(data.profile || {}), ...data };
        setCandidate(merged);

        const eduStr =
          merged.highestEducation ||
          (Array.isArray(merged.education)
            ? merged.education
                .map((e: any) => [e?.degree, e?.institution, e?.year].filter(Boolean).join(' - '))
                .filter(Boolean)
                .join(', ')
            : '');

        setFormFields({
          name: merged.name || '',
          phone: merged.phone || '',
          whatsappNo: merged.whatsappNo || merged.phone || '',
          residentialAddress: merged.residentialAddress || merged.location || '',
          reference1Name: merged.reference1Name || '',
          reference1Mobile: merged.reference1Mobile || '',
          reference2Name: merged.reference2Name || '',
          reference2Mobile: merged.reference2Mobile || '',
          dob: merged.dob || merged.dateOfBirth || '',
          gender: merged.gender || 'Male',
          maritalStatus: merged.maritalStatus || 'Unmarried',
          email: merged.email || '',
          highestEducation: eduStr,
          otherCourses: merged.otherCourses || (Array.isArray(merged.skills) ? merged.skills.slice(0, 8).join(', ') : ''),
          currentCompanyName: merged.currentCompanyName || merged.company || '',
          currentTitle: merged.currentTitle || merged.designation || '',
          currentSalary: merged.currentSalary || '',
          expectedSalary: merged.expectedSalary || '',
          noticePeriod: merged.noticePeriod || '',
          referenceGivenBy: merged.referenceGivenBy || '',
        });
      } catch (err: any) {
        setError(err?.message || 'Could not load candidate enrollment record.');
      } finally {
        setLoading(false);
      }
    };
    loadCandidate();
  }, [token]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#111215';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, [loading, candidate?.isEnrollmentSigned]);

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture(e.pointerId);
    const { x, y } = getPointerPos(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    isDrawingRef.current = true;
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getPointerPos(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    isDrawingRef.current = false;
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressPhotoFileToJpeg(file);
      setPhotoJpeg(compressed);
    } catch {
      setError('Could not process photo. Please choose a valid JPG/PNG image.');
    }
  };

  const handleSubmitSignature = async () => {
    if (!candidate || !canvasRef.current) return;
    if (!hasDrawn) {
      setError('Please draw your Candidate Signature before submitting.');
      return;
    }
    if (!consentChecked) {
      setError('Please check the consent declaration box to continue.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const mergedCandidate = {
        ...candidate,
        ...formFields,
        dateOfBirth: formFields.dob || candidate.dateOfBirth || '',
      };

      setSubmitStep('Compressing signature & generating SRK Enrollment PDF...');
      const signedAtIso = new Date().toISOString();
      const compressedSig = compressSignatureCanvas(canvasRef.current);
      const pdfBlob = generateCompressedEnrollmentPdf(
        mergedCandidate,
        compressedSig,
        signedAtIso,
        photoJpeg || undefined
      );
      const safeEnroll = String(candidate.enrollmentNumber || candidate.id).replace(/[^a-zA-Z0-9_-]/g, '_');
      const pdfFile = new File([pdfBlob], `SRK_Enrollment_${safeEnroll}.pdf`, {
        type: 'application/pdf',
      });

      setSubmitStep('Uploading compressed PDF to secure Cloudinary storage...');
      const pdfUrl = await uploadToCloudinary(pdfFile, 'auto');

      setSubmitStep('Activating your Enrollment ID...');
      const updatePayload = {
        ...formFields,
        dateOfBirth: formFields.dob || '',
        enrollmentStatus: 'active',
        isEnrollmentSigned: true,
        enrollmentSignedAt: serverTimestamp(),
        enrollmentSignedAtIso: signedAtIso,
        enrollmentConsentPdfUrl: pdfUrl,
        updatedAt: serverTimestamp(),
      };

      await setDoc(doc(db, 'resumeDumpCandidates', candidate.id), updatePayload, { merge: true });
      await setDoc(doc(db, 'resumeDump', candidate.id), updatePayload, { merge: true }).catch(() => null);

      setCandidate((prev) => (prev ? { ...prev, ...updatePayload } : prev));
      setShowOnboardPopup(true);
    } catch (err: any) {
      console.error('Enrollment signature error:', err);
      setError(err?.message || 'Failed to save signature and consent PDF. Please try again.');
    } finally {
      setSubmitting(false);
      setSubmitStep('');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F8F9F5] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-[#575A51]">
          <Loader2 className="w-8 h-8 animate-spin text-[#111215]" />
          <p className="text-sm font-semibold">Loading SRK Candidate Enrollment Form...</p>
        </div>
      </div>
    );
  }

  if (error && !candidate) {
    return (
      <div className="min-h-screen bg-[#F8F9F5] flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-3xl border border-rose-200 bg-white p-6 text-center space-y-3 shadow-sm">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h1 className="text-lg font-black text-[#111215]">Invalid Signature Link</h1>
          <p className="text-xs text-[#575A51]">{error}</p>
        </div>
      </div>
    );
  }

  if (!candidate) return null;

  const isSigned = Boolean(candidate.isEnrollmentSigned && candidate.enrollmentConsentPdfUrl);
  const candidateLoginUrl = `${window.location.origin}/candidate`;
  const candidateEmail = String(formFields.email || candidate.email || '').trim();
  const candidateEnrollNo = String(candidate.enrollmentNumber || '').trim();
  const rawMobile = String(formFields.whatsappNo || formFields.phone || candidate.whatsappNo || candidate.phone || '').replace(/\D/g, '');
  const candidatePasswordMobile = rawMobile.length > 10 ? rawMobile.slice(-10) : rawMobile;
  const loginInfoText = [
    `SRK Candidate Portal Login Details`,
    `Login Link: ${candidateLoginUrl}`,
    `Register / Enrollment No: ${candidateEnrollNo || 'N/A'}`,
    `Email: ${candidateEmail || 'N/A'}`,
    `Password (Mobile No): ${candidatePasswordMobile || 'Your registered mobile number'}`,
  ].join('\n');

  const today = new Date();
  const todayStr = `${String(today.getDate()).padStart(2, '0')} / ${String(today.getMonth() + 1).padStart(
    2,
    '0'
  )} / ${today.getFullYear()}`;

  return (
    <div className="min-h-screen bg-[#F8F9F5] text-[#111215] py-6 px-3 sm:px-4">
      <div className="max-w-3xl mx-auto space-y-5">
        {isSigned ? (
          <div className="rounded-3xl border border-emerald-200 bg-white p-6 sm:p-8 space-y-5 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-black text-[#111215]">
                  SRK Enrollment Activated &amp; Consent Signed
                </h2>
                <p className="text-xs text-[#575A51] mt-1">
                  Your Enrollment Number{' '}
                  <strong className="font-mono text-[#111215]">{candidate.enrollmentNumber}</strong> is now active. You
                  can log in to the Candidate Portal using your Email or Register Number and your Mobile Number as password.
                </p>
              </div>
            </div>

            {/* Login Credentials Box */}
            <div className="rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111215]">
                  <KeyRound className="w-3.5 h-3.5 text-[#5B7A00]" />
                  Candidate Login Credentials
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(loginInfoText);
                    setCopiedLoginInfo(true);
                    setTimeout(() => setCopiedLoginInfo(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E4E7DC] bg-white px-2.5 py-1 text-[11px] font-bold text-[#111215] hover:bg-[#E4E7DC]/50 cursor-pointer"
                >
                  {copiedLoginInfo ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedLoginInfo ? 'Copied!' : 'Copy Details'}</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl bg-white border border-[#E4E7DC] px-3 py-2">
                  <div className="text-[10px] font-bold uppercase text-[#73766C]">Register / Enrollment No</div>
                  <div className="font-mono font-bold text-[#111215] mt-0.5">{candidateEnrollNo || 'N/A'}</div>
                </div>
                <div className="rounded-xl bg-white border border-[#E4E7DC] px-3 py-2">
                  <div className="text-[10px] font-bold uppercase text-[#73766C]">Email ID</div>
                  <div className="font-medium text-[#111215] truncate mt-0.5">{candidateEmail || 'Not provided'}</div>
                </div>
                <div className="rounded-xl bg-white border border-[#E4E7DC] px-3 py-2">
                  <div className="text-[10px] font-bold uppercase text-[#73766C]">Password (Mobile No)</div>
                  <div className="font-mono font-bold text-[#111215] mt-0.5">{candidatePasswordMobile || 'Registered Mobile'}</div>
                </div>
                <div className="rounded-xl bg-white border border-[#E4E7DC] px-3 py-2">
                  <div className="text-[10px] font-bold uppercase text-[#73766C]">Login Link</div>
                  <Link to="/candidate" className="font-semibold text-emerald-700 hover:underline truncate block mt-0.5">
                    {candidateLoginUrl}
                  </Link>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to="/candidate"
                className="inline-flex items-center gap-2 rounded-full bg-[#111215] text-white px-5 py-2.5 text-xs font-bold hover:bg-[#202227] transition-colors"
              >
                <span>Go to Candidate Login</span>
                <ArrowRight className="w-4 h-4 text-[#D4F82C]" />
              </Link>
              {candidate.enrollmentConsentPdfUrl && (
                <a
                  href={candidate.enrollmentConsentPdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E4E7DC] bg-[#F8F9F5] text-[#111215] px-4 py-2.5 text-xs font-bold hover:bg-[#E4E7DC]/60 transition-colors"
                >
                  <FileCheck2 className="w-4 h-4 text-emerald-600" />
                  <span>View Signed SRK Form PDF</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {/* Post-Sign Onboard Popup Modal */}
            {showOnboardPopup && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
                <div className="w-full max-w-md rounded-3xl border border-[#E4E7DC] bg-white p-6 shadow-2xl space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-600 flex items-center justify-center">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-black text-[#111215]">Enrollment Signed &amp; Active!</h3>
                        <p className="text-[11px] text-[#575A51]">Save your Candidate Portal login credentials below</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowOnboardPopup(false)}
                      className="p-1.5 rounded-full text-[#73766C] hover:bg-[#F8F9F5] hover:text-[#111215] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="rounded-2xl border border-[#E4E7DC] bg-[#F8F9F5] p-4 space-y-2.5 text-xs">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-[#73766C]">Register / Enrollment Number</span>
                      <div className="font-mono font-black text-sm text-[#111215]">{candidateEnrollNo || 'N/A'}</div>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-[#73766C]">Email ID</span>
                      <div className="font-semibold text-[#111215]">{candidateEmail || 'Not provided'}</div>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-[#73766C]">Password (Mobile Number)</span>
                      <div className="font-mono font-bold text-[#111215]">{candidatePasswordMobile || 'Registered Mobile'}</div>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-[#73766C]">Candidate Login Link</span>
                      <Link to="/candidate" className="block font-semibold text-emerald-700 hover:underline break-all">
                        {candidateLoginUrl}
                      </Link>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(loginInfoText);
                        setCopiedLoginInfo(true);
                        setTimeout(() => setCopiedLoginInfo(false), 2000);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full border border-[#E4E7DC] bg-white px-4 py-2.5 text-xs font-bold text-[#111215] hover:bg-[#F8F9F5] cursor-pointer"
                    >
                      {copiedLoginInfo ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedLoginInfo ? 'Copied!' : 'Copy Details'}</span>
                    </button>
                    <Link
                      to="/candidate"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#111215] text-white px-4 py-2.5 text-xs font-bold hover:bg-[#202227]"
                    >
                      <span>Login Now</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#D4F82C]" />
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-[#111215] bg-white p-5 sm:p-8 shadow-sm space-y-5">
            {/* Paper Form Header */}
            <div className="text-center border-b border-[#E4E7DC] pb-4">
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-[#111215]">
                SRK Training Centre &amp; Job Placement
              </h1>
              <div className="mt-4 flex items-center justify-between gap-4">
                <div className="text-left">
                  <img
                    src="/srk-logo.png"
                    alt="SRK Multiservices"
                    className="h-10 sm:h-11 w-auto object-contain"
                  />
                  <div className="text-xs font-semibold text-[#575A51] mt-0.5">Multiservices</div>
                </div>
                <div className="text-base sm:text-lg font-black text-[#111215]">Candidate Details</div>
                <div>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handlePhotoUpload}
                  />
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="w-20 h-24 rounded-xl border-2 border-[#111215] flex flex-col items-center justify-center overflow-hidden bg-[#F8F9F5] hover:bg-[#E4E7DC]/50 transition-colors cursor-pointer"
                    title="Click to upload passport photo"
                  >
                    {photoJpeg || candidate.photoUrl ? (
                      <img
                        src={photoJpeg || candidate.photoUrl}
                        alt="Candidate"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        <Camera className="w-4 h-4 text-[#575A51]" />
                        <span className="text-[10px] font-bold text-[#111215] mt-1">PHOTO</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Enrollment No. Box */}
              <div className="mt-3 flex items-center gap-2">
                <span className="text-xs font-bold text-[#111215]">Enrollment No.</span>
                <span className="inline-flex items-center px-3.5 py-1 rounded-lg border-2 border-[#111215] bg-[#F8F9F5] font-mono text-xs font-black text-[#111215]">
                  {candidate.enrollmentNumber || 'PENDING'}
                </span>
              </div>
            </div>

            {/* Paper Form Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              <div className="sm:col-span-2">
                <label className="font-bold text-[#111215] block mb-1">Candidate Name :-</label>
                <input
                  type="text"
                  value={formFields.name || ''}
                  onChange={(e) => setFormFields({ ...formFields, name: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-[#111215] block mb-1">Mobile No. :-</label>
                <input
                  type="tel"
                  value={formFields.phone || ''}
                  onChange={(e) => setFormFields({ ...formFields, phone: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-[#111215] block mb-1">WhatsApp No. :-</label>
                <input
                  type="tel"
                  value={formFields.whatsappNo || ''}
                  onChange={(e) => setFormFields({ ...formFields, whatsappNo: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-[#111215] block mb-1">Residential Address -</label>
                <input
                  type="text"
                  value={formFields.residentialAddress || ''}
                  onChange={(e) => setFormFields({ ...formFields, residentialAddress: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-[#111215] block mb-1">Reference Name 1 :-</label>
                <input
                  type="text"
                  value={formFields.reference1Name || ''}
                  onChange={(e) => setFormFields({ ...formFields, reference1Name: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-[#111215] block mb-1">Mobile No. :-</label>
                <input
                  type="tel"
                  value={formFields.reference1Mobile || ''}
                  onChange={(e) => setFormFields({ ...formFields, reference1Mobile: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-[#111215] block mb-1">Reference Name 2 :-</label>
                <input
                  type="text"
                  value={formFields.reference2Name || ''}
                  onChange={(e) => setFormFields({ ...formFields, reference2Name: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-[#111215] block mb-1">Mobile No. :-</label>
                <input
                  type="tel"
                  value={formFields.reference2Mobile || ''}
                  onChange={(e) => setFormFields({ ...formFields, reference2Mobile: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-[#111215] block mb-1">Date of Birth -</label>
                <input
                  type="date"
                  value={formFields.dob || ''}
                  onChange={(e) => setFormFields({ ...formFields, dob: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-[#111215] block mb-1">Experience / Fresher</label>
                <div className="py-1 border-b border-[#73766C] font-semibold">
                  {Number(candidate.totalExperienceYears || 0)} Years / {Number(candidate.experienceMonths || 0)} Months
                </div>
              </div>

              <div>
                <label className="font-bold text-[#111215] block mb-1">Gender :- Male / Female</label>
                <select
                  value={formFields.gender || 'Male'}
                  onChange={(e) => setFormFields({ ...formFields, gender: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] outline-none"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-[#111215] block mb-1">Marital Status :- Married / Unmarried</label>
                <select
                  value={formFields.maritalStatus || 'Unmarried'}
                  onChange={(e) => setFormFields({ ...formFields, maritalStatus: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] outline-none"
                >
                  <option value="Unmarried">Unmarried</option>
                  <option value="Married">Married</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-[#111215] block mb-1">E-mail Id :-</label>
                <input
                  type="email"
                  value={formFields.email || ''}
                  onChange={(e) => setFormFields({ ...formFields, email: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-[#111215] block mb-1">Educational Details :-</label>
                <input
                  type="text"
                  value={formFields.highestEducation || ''}
                  onChange={(e) => setFormFields({ ...formFields, highestEducation: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="font-bold text-[#111215] block mb-1">Other Courses :-</label>
                <input
                  type="text"
                  value={formFields.otherCourses || ''}
                  onChange={(e) => setFormFields({ ...formFields, otherCourses: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-[#111215] block mb-1">Current Company -</label>
                <input
                  type="text"
                  value={formFields.currentCompanyName || ''}
                  onChange={(e) => setFormFields({ ...formFields, currentCompanyName: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-[#111215] block mb-1">Job Profile -</label>
                <input
                  type="text"
                  value={formFields.currentTitle || ''}
                  onChange={(e) => setFormFields({ ...formFields, currentTitle: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-[#111215] block mb-1">Current Salary/CTC -</label>
                <input
                  type="text"
                  value={formFields.currentSalary || ''}
                  onChange={(e) => setFormFields({ ...formFields, currentSalary: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-[#111215] block mb-1">Expected Salary/CTC -</label>
                <input
                  type="text"
                  value={formFields.expectedSalary || ''}
                  onChange={(e) => setFormFields({ ...formFields, expectedSalary: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>

              <div>
                <label className="font-bold text-[#111215] block mb-1">Notice Period -</label>
                <input
                  type="text"
                  value={formFields.noticePeriod || ''}
                  onChange={(e) => setFormFields({ ...formFields, noticePeriod: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>
              <div>
                <label className="font-bold text-[#111215] block mb-1">Reference Given By -</label>
                <input
                  type="text"
                  value={formFields.referenceGivenBy || ''}
                  onChange={(e) => setFormFields({ ...formFields, referenceGivenBy: e.target.value })}
                  className="w-full border-b border-[#73766C] bg-transparent py-1 text-xs font-semibold text-[#111215] focus:border-[#111215] outline-none"
                />
              </div>
            </div>

            {/* Terms and Conditions Section */}
            <div className="rounded-2xl border-2 border-[#111215] bg-[#F8F9F5] p-4 sm:p-6 space-y-3">
              <h2 className="text-base sm:text-lg font-black text-center text-[#111215]">
                Terms and Conditions: (Read Carefully)
              </h2>
              <ol className="space-y-2 text-xs text-[#111215] leading-relaxed">
                <li>
                  <strong>1.</strong> Enrollment Validity period is{' '}
                  <span className="inline-block border border-[#111215] bg-white px-2.5 py-0.5 font-bold rounded">
                    {candidate.enrollmentPlan || '1 Year Enrollment'}
                  </span>
                </li>
                <li>
                  <strong>2.</strong> In Enrollment period will give Unlimited interview calls to the candidate, If candidate collect the call letter &amp; not attend given interview will charge Rs.200/- as penalty for 1 interview.
                </li>
                <li>
                  <strong>3.</strong> SRK Placement will not be responsible for candidate failure in interview because candidate Selection depend on his/her own abilities as well as education, experience, personality, efforts, knowledge, etc.
                </li>
                <li>
                  <strong>4.</strong> Job appointment would be as per company rules.
                </li>
                <li>
                  <strong>5.</strong> After selection of candidate SRK charges 50% of monthly CTC so the candidate have to pay this amount after selection before joining.
                </li>
                <li>
                  <strong>6.</strong> If Company / Employer pay Consultancy/Placement charges then Candidate must work at least 6 months after joining the company, and Candidate have to pay decided service charge to SRK Multiservices before joining <strong>if Applicable</strong>.
                </li>
                <li>
                  <strong>7.</strong> After joining the Company if the Company Terminate the candidate after joining because of his/her inappropriate behaviour/Insubordination/Lack of technical knowledge/experience, And if the company pay salary to candidate then he/she have to pay decided consultancy or placement charges to the SRK Multiservices.
                </li>
                <li>
                  <strong>8.</strong> If Candidate left the job after Joining / refused to join after accept the offer then, candidate have to pay decided amount to SRK Multiservices.
                </li>
                <li>
                  <strong>9.</strong> Enrollment, Consultancy &amp; Service charges are not refundable in any case.
                </li>
              </ol>
              <div className="pt-2 border-t border-[#E4E7DC] text-[11px] text-[#575A51] leading-relaxed">
                If there is any false payment commitment from my side, I am agree to deduct Consultancy charges and paid to SRK Multiservices from my current/ pending salary receivable from M/s _____________ which will be appointed by SRK Multiservices. Your single signature below applies to both pages of the Consent Form.
              </div>
            </div>

            {/* Signature Pad & Dated */}
            <div className="pt-4 border-t border-[#E4E7DC] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#111215]">Dated : {todayStr}</span>
                <button
                  type="button"
                  onClick={clearSignature}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#575A51] hover:text-[#111215] px-2.5 py-1 rounded-lg border border-[#E4E7DC] hover:bg-[#F8F9F5] cursor-pointer"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>Clear Signature</span>
                </button>
              </div>

              <div className="rounded-2xl border-2 border-dashed border-[#C2C5BA] bg-white overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={680}
                  height={180}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                  className="w-full h-40 touch-none cursor-crosshair block"
                />
              </div>
              <div className="text-right text-xs font-bold text-[#111215] flex items-center justify-end gap-1.5">
                <PenTool className="w-3.5 h-3.5" />
                <span>Candidate Signature</span>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-[#575A51] cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded accent-[#111215]"
                />
                <span>
                  I confirm that all details above are true and authorize SRK Training Centre &amp; Job Placement to store my signed form and activate my Enrollment ID (<strong className="font-mono text-[#111215]">{candidate.enrollmentNumber}</strong>) for Candidate Portal login.
                </span>
              </label>

              {error && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
                  {error}
                </div>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmitSignature}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-[#111215] hover:bg-[#202227] text-white px-6 py-3 text-xs font-bold shadow-sm transition-all disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#D4F82C]" />
                    <span>{submitStep || 'Saving...'}</span>
                  </>
                ) : (
                  <>
                    <FileCheck2 className="w-4 h-4 text-[#D4F82C]" />
                    <span>Sign &amp; Generate SRK Enrollment PDF</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default EnrollmentSignaturePage;
