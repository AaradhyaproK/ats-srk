import React, { useState, useEffect, useRef } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../services/firebase';
import { useParams, useNavigate } from 'react-router-dom';
import { useMessageBox } from '../components/MessageBox';
import { useTheme } from '../context/ThemeContext';
import { cleanAndCropSignatureCanvas, uploadSignatureDataUrlToCloudinary } from '../services/enrollmentService';
import { useAuth } from '../context/AuthContext';
import { isPrimaryRecruiter } from '../utils/recruiterPermissions';
import { sendWhatsAppMessage } from '../services/waSenderService';
import WhatsAppConnectModal from '../components/WhatsAppConnectModal';
import { User, Phone, Mail, Key, ShieldCheck, QrCode, Save, Send, Sparkles, CheckCircle2, AlertTriangle, PenTool, Upload, Trash2, BadgeCheck, Users, ArrowRight } from 'lucide-react';

export const SKILL_OPTIONS = [
  "HTML", "CSS", "React", "Node.js", "JavaScript", "TypeScript", "Java",
  "Python", "C++", "C#", "MongoDB", "SQL", "PostgreSQL", "Firebase",
  "AWS", "Docker", "Git", "TensorFlow", "DSA", "Data Analysis",
  "Machine Learning", "Next.js", "Vue.js", "Angular", "Express.js",
  "Redux", "Tailwind CSS", "SASS", "GraphQL", "Linux"
];

export const JOB_CATEGORIES = [
  "Software Development", "Data Science & Analytics", "Design & Creative",
  "Marketing & Sales", "Finance & Accounting", "Human Resources",
  "Engineering", "Product Management", "Customer Support",
  "Legal", "Healthcare", "Education", "Operations & Admin"
];

const Profile: React.FC = () => {
  const { isDark } = useTheme();
  const { userProfile, refreshProfile } = useAuth();
  const isPrimary = isPrimaryRecruiter(userProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savingSignature, setSavingSignature] = useState(false);
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const messageBox = useMessageBox();
  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sigFileInputRef = useRef<HTMLInputElement | null>(null);
  const isDrawingRef = useRef(false);
  const [hasDrawnSignature, setHasDrawnSignature] = useState(false);

  const [formData, setFormData] = useState({
    displayName: '',
    email: '',
    displayEmail: '',
    phoneNumber: '',
    photoURL: '',
    whatsappSessionId: '',
    whatsappSessionPasscode: '',
    recruiterSignature: ''
  });

  // WhatsApp Testing States
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState('Hello! This is a test message from InterviewXpert WhatsApp system.');
  const [savingWaCredentials, setSavingWaCredentials] = useState(false);
  const [testingWa, setTestingWa] = useState(false);
  const [isWhatsAppModalOpen, setIsWhatsAppModalOpen] = useState(false);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChanged(async (user) => {
      const loggedInUser = user;
      const profileUserId = userId || loggedInUser?.uid;

      if (profileUserId) {
        try {
          const profileDocRef = doc(db, 'profiles', profileUserId);
          const userDocRef = doc(db, 'users', profileUserId);

          const [profileDocSnap, userDocSnap] = await Promise.all([
            getDoc(profileDocRef),
            getDoc(userDocRef)
          ]);

          const profileInfo = profileDocSnap.exists() ? profileDocSnap.data() : {};
          const userInfo = userDocSnap.exists() ? userDocSnap.data() : {};

          setFormData({
            displayName: profileInfo.displayName || userInfo.fullname || userInfo.displayName || '',
            email: userInfo.email || profileInfo.email || loggedInUser?.email || '',
            displayEmail: profileInfo.displayEmail || userInfo.displayEmail || '',
            phoneNumber: profileInfo.phoneNumber || userInfo.phone || userInfo.phoneNumber || '',
            photoURL: profileInfo.photoURL || userInfo.profilePhotoURL || '',
            whatsappSessionId: profileInfo.whatsappSessionId || userInfo.whatsappSessionId || '',
            whatsappSessionPasscode: profileInfo.whatsappSessionPasscode || userInfo.whatsappSessionPasscode || '',
            recruiterSignature: profileInfo.recruiterSignature || userInfo.recruiterSignature || ''
          });
        } catch (err) {
          console.error("Error fetching profile:", err);
        }
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, [userId]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) {
      messageBox.showError('User authentication required');
      return;
    }

    setSaving(true);
    try {
      const uploadedSigUrl = formData.recruiterSignature
        ? await uploadSignatureDataUrlToCloudinary(formData.recruiterSignature)
        : '';
      if (uploadedSigUrl !== formData.recruiterSignature) {
        setFormData((prev) => ({ ...prev, recruiterSignature: uploadedSigUrl }));
      }
      const updatedData = {
        displayName: formData.displayName.trim(),
        fullname: formData.displayName.trim(),
        displayEmail: formData.displayEmail.trim(),
        phoneNumber: formData.phoneNumber.trim(),
        phone: formData.phoneNumber.trim(),
        whatsappSessionId: formData.whatsappSessionId.trim(),
        whatsappSessionPasscode: formData.whatsappSessionPasscode.trim(),
        recruiterSignature: uploadedSigUrl,
        updatedAt: new Date().toISOString()
      };

      await Promise.all([
        setDoc(doc(db, 'profiles', user.uid), updatedData, { merge: true }),
        setDoc(doc(db, 'users', user.uid), updatedData, { merge: true })
      ]);
      await refreshProfile();

      messageBox.showSuccess('✅ Profile details saved successfully!');
    } catch (err: any) {
      console.error('Error saving profile:', err);
      messageBox.showError(`Failed to save profile: ${err?.message || 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSignatureImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      messageBox.showError('Please upload a PNG, JPG, or WebP signature image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 1200;
        const maxH = 480;
        const ratio = Math.min(maxW / img.width, maxH / img.height, 1);
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = cleanAndCropSignatureCanvas(canvas);
        setFormData((prev) => ({ ...prev, recruiterSignature: dataUrl }));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const getCanvasCoords = (canvas: HTMLCanvasElement, e: React.MouseEvent | React.TouchEvent) => {
    const rect = canvas.getBoundingClientRect();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleSigStart = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    isDrawingRef.current = true;
    const { x, y } = getCanvasCoords(canvas, e);
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handleSigMove = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isDrawingRef.current) return;
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCanvasCoords(canvas, e);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#111215';
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasDrawnSignature(true);
  };

  const handleSigEnd = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    const canvas = sigCanvasRef.current;
    if (canvas && hasDrawnSignature) {
      setFormData((prev) => ({ ...prev, recruiterSignature: cleanAndCropSignatureCanvas(canvas) }));
    }
  };

  const handleClearSigPad = () => {
    const canvas = sigCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasDrawnSignature(false);
  };

  const handleSaveSignature = async (sigOverride?: string) => {
    const user = auth.currentUser;
    if (!user) {
      messageBox.showError('User authentication required');
      return;
    }
    const sigToSave = sigOverride !== undefined ? sigOverride : formData.recruiterSignature;
    setSavingSignature(true);
    try {
      const uploadedSigUrl = sigToSave ? await uploadSignatureDataUrlToCloudinary(sigToSave) : '';
      if (uploadedSigUrl !== formData.recruiterSignature && sigToSave) {
        setFormData((prev) => ({ ...prev, recruiterSignature: uploadedSigUrl }));
      }
      const sigData = {
        recruiterSignature: uploadedSigUrl,
        updatedAt: new Date().toISOString(),
      };
      await Promise.all([
        setDoc(doc(db, 'profiles', user.uid), sigData, { merge: true }),
        setDoc(doc(db, 'users', user.uid), sigData, { merge: true }),
      ]);
      await refreshProfile();
      messageBox.showSuccess(
        sigToSave
          ? '✅ Recruiter signature saved! It will appear on all payment receipts with the SRK Verified badge.'
          : '✅ Recruiter signature removed.'
      );
    } catch (err: any) {
      console.error('Error saving signature:', err);
      messageBox.showError(`Failed to save signature: ${err?.message || 'Unknown error'}`);
    } finally {
      setSavingSignature(false);
    }
  };

  const handleSaveWaCredentials = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setSavingWaCredentials(true);
    try {
      const waData = {
        whatsappSessionId: formData.whatsappSessionId.trim(),
        whatsappSessionPasscode: formData.whatsappSessionPasscode.trim(),
        updatedAt: new Date().toISOString()
      };

      await Promise.all([
        setDoc(doc(db, 'profiles', user.uid), waData, { merge: true }),
        setDoc(doc(db, 'users', user.uid), waData, { merge: true })
      ]);
      messageBox.showSuccess('✅ WhatsApp Session Credentials saved successfully!');
    } catch (err: any) {
      console.error("Error saving WhatsApp credentials:", err);
      messageBox.showError("Failed to save WhatsApp credentials.");
    } finally {
      setSavingWaCredentials(false);
    }
  };

  const handleTestWaMessage = async () => {
    if (!testPhone.trim()) {
      messageBox.showError("Please enter a valid mobile number with country code for testing (e.g. 919876543210)");
      return;
    }

    setTestingWa(true);
    try {
      const res = await sendWhatsAppMessage(
        testPhone.trim(),
        testMessage.trim()
      );

      if (res.success) {
        messageBox.showSuccess(`🎉 WhatsApp test message dispatched successfully to ${testPhone.trim()}!`);
      } else {
        messageBox.showError(`❌ Test Failed: ${res.error || 'Failed to send WhatsApp message'}`);
      }
    } catch (err: any) {
      console.error("WhatsApp testing error:", err);
      messageBox.showError(`Test Failed: ${err.message || 'Network error'}`);
    } finally {
      setTestingWa(false);
    }
  };

  if (loading) {
    return (
      <div className={`flex min-h-[70vh] items-center justify-center ${isDark ? 'bg-[#000]' : 'bg-slate-50'}`}>
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-emerald-500 border-t-transparent"></div>
          <span className={`text-sm font-semibold ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>Loading Profile...</span>
        </div>
      </div>
    );
  }

  const isWaConfigured = Boolean(formData.whatsappSessionId.trim() && formData.whatsappSessionPasscode.trim());

  return (
    <div className={`min-h-screen py-10 px-4 sm:px-6 lg:px-8 font-sans transition-colors ${
      isDark ? 'bg-[#000] text-white' : 'bg-slate-50 text-slate-900'
    }`}>
      <div className="max-w-3xl mx-auto space-y-8">
        
        {/* Profile Card Header */}
        <div className={`rounded-3xl border p-6 sm:p-8 shadow-xl flex flex-col sm:flex-row items-center gap-6 ${
          isDark ? 'bg-[#000] border-white/[0.11]' : 'bg-white border-slate-200'
        }`}>
          <div className="relative">
            {formData.photoURL ? (
              <img
                src={formData.photoURL}
                alt={formData.displayName}
                className="w-20 h-20 rounded-2xl object-cover border-2 border-emerald-500 shadow-md"
              />
            ) : (
              <div className="w-20 h-20 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-500 text-white font-extrabold text-3xl flex items-center justify-center shadow-lg">
                {(formData.displayName || 'U').charAt(0).toUpperCase()}
              </div>
            )}
            <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 border-2 border-black flex items-center justify-center">
              <CheckCircle2 size={12} className="text-white" />
            </span>
          </div>

          <div className="text-center sm:text-left space-y-1 flex-1">
            <h1 className={`text-2xl font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>
              {formData.displayName || 'Account Profile'}
            </h1>
            <p className={`text-xs flex items-center justify-center sm:justify-start gap-1.5 font-medium ${
              isDark ? 'text-slate-400' : 'text-slate-500'
            }`}>
              <Mail size={14} className="text-emerald-500" />
              <span>{formData.email || 'No email provided'}</span>
              {formData.displayEmail.trim() && (
                <span className="ml-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                  Display Mail: {formData.displayEmail.trim()}
                </span>
              )}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <span className={`px-3 py-1 rounded-xl text-[11px] font-bold border inline-flex items-center gap-1.5 ${
                isWaConfigured
                  ? isDark
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  : isDark
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                    : 'bg-amber-50 border-amber-300 text-amber-700'
              }`}>
                {isWaConfigured ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                <span>{isWaConfigured ? 'WhatsApp Configured' : 'WhatsApp Setup Pending'}</span>
              </span>
              {isPrimary && (
                <button
                  type="button"
                  onClick={() => navigate('/recruiter/team')}
                  className="px-3 py-1 rounded-xl text-[11px] font-bold bg-[#111215] text-white hover:bg-[#202227] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Users size={13} className="text-[#D4F82C]" />
                  <span>Manage Sub-Recruiters &amp; Feature Access</span>
                  <ArrowRight size={12} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* SECTION 1: Personal Account Info Form */}
        <div className={`rounded-3xl border p-6 sm:p-8 shadow-xl space-y-6 ${
          isDark ? 'bg-[#000] border-white/[0.11]' : 'bg-white border-slate-200'
        }`}>
          <div className={`flex items-center gap-3 border-b pb-4 ${isDark ? 'border-white/[0.11]' : 'border-slate-100'}`}>
            <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${
              isDark ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-emerald-50 border-emerald-200 text-emerald-600'
            }`}>
              <User size={20} />
            </div>
            <div>
              <h2 className={`text-lg font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>Personal Account Details</h2>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Manage your name and contact phone number</p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Full Name */}
              <div className="space-y-1.5">
                <label className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  <User size={14} className="text-emerald-500" />
                  Full Name
                </label>
                <input
                  type="text"
                  name="displayName"
                  required
                  placeholder="Enter your full name"
                  value={formData.displayName}
                  onChange={handleChange}
                  className={`w-full h-11 px-4 text-xs font-semibold rounded-2xl border outline-none transition-colors ${
                    isDark 
                      ? 'bg-white/[0.03] border-white/[0.13] text-white focus:border-emerald-400' 
                      : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-500'
                  }`}
                />
              </div>

              {/* Mobile Phone Number */}
              <div className="space-y-1.5">
                <label className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  <Phone size={14} className="text-emerald-500" />
                  Mobile Number
                </label>
                <input
                  type="text"
                  name="phoneNumber"
                  required
                  placeholder="e.g. 9823188483"
                  value={formData.phoneNumber}
                  onChange={handleChange}
                  className={`w-full h-11 px-4 text-xs font-semibold rounded-2xl border outline-none transition-colors ${
                    isDark 
                      ? 'bg-white/[0.03] border-white/[0.13] text-white focus:border-emerald-400' 
                      : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-500'
                  }`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* Display Email (Editable for Messages & Invites) */}
              <div className="space-y-1.5">
                <label className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  <Mail size={14} className="text-emerald-500" />
                  Display Email (For Messages &amp; Invites)
                </label>
                <input
                  type="email"
                  name="displayEmail"
                  placeholder={formData.email || 'e.g. hr@srkmultiservices.com'}
                  value={formData.displayEmail}
                  onChange={handleChange}
                  className={`w-full h-11 px-4 text-xs font-semibold rounded-2xl border outline-none transition-colors ${
                    isDark
                      ? 'bg-white/[0.03] border-white/[0.13] text-white focus:border-emerald-400'
                      : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-500'
                  }`}
                />
                <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Shared in candidate messages, invites &amp; portals: <span className="font-semibold text-emerald-700">{formData.displayEmail.trim() || formData.email || 'Not set'}</span>
                </p>
              </div>

              {/* Email (Readonly) */}
              <div className="space-y-1.5">
                <label className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? 'text-slate-500' : 'text-slate-400'
                }`}>
                  <Mail size={14} className="text-gray-400" />
                  Login Email (Account Reference)
                </label>
                <input
                  type="email"
                  readOnly
                  disabled
                  value={formData.email}
                  className={`w-full h-11 px-4 text-xs font-mono rounded-2xl border cursor-not-allowed ${
                    isDark ? 'bg-white/[0.02] border-white/[0.08] text-slate-500' : 'bg-slate-100 border-slate-200 text-slate-500'
                  }`}
                />
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-all flex items-center gap-2 shadow-lg shadow-emerald-600/25 disabled:opacity-50 cursor-pointer"
              >
                <Save size={16} />
                <span>{saving ? 'Saving Profile...' : 'Save Profile Details'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* SECTION 2: Recruiter Signature for Payment Receipts */}
        <div className={`rounded-3xl border p-6 sm:p-8 shadow-xl space-y-6 ${
          isDark ? 'bg-[#000] border-white/[0.11]' : 'bg-white border-slate-200'
        }`}>
          <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4 ${
            isDark ? 'border-white/[0.11]' : 'border-slate-100'
          }`}>
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${
                isDark ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-emerald-50 border-emerald-200 text-emerald-600'
              }`}>
                <PenTool size={20} />
              </div>
              <div>
                <h2 className={`text-lg font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>Authorised Recruiter Signature</h2>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                  Upload or draw your signature once — it will automatically appear on all payment receipts with the SRK Verified badge.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
              <BadgeCheck size={14} className="text-emerald-600" />
              <span>SRK Verified Receipt Stamp</span>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Upload or Draw */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className={`text-xs font-bold uppercase tracking-wider ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                  Upload or Draw Signature
                </span>
                <div className="flex items-center gap-2">
                  <input
                    ref={sigFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleSignatureImageUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => sigFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                  >
                    <Upload size={13} />
                    <span>Upload Image</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClearSigPad}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer ${
                      isDark ? 'border-white/15 text-slate-300 hover:bg-white/5' : 'border-slate-300 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Clear Pad
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white overflow-hidden">
                <canvas
                  ref={sigCanvasRef}
                  width={420}
                  height={140}
                  onMouseDown={handleSigStart}
                  onMouseMove={handleSigMove}
                  onMouseUp={handleSigEnd}
                  onMouseLeave={handleSigEnd}
                  onTouchStart={handleSigStart}
                  onTouchMove={handleSigMove}
                  onTouchEnd={handleSigEnd}
                  className="w-full h-32 cursor-crosshair touch-none block"
                />
              </div>
              <p className={`text-[11px] ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                Tip: Upload a transparent PNG or sign cleanly in the box above using your mouse or trackpad.
              </p>
            </div>

            {/* Live Receipt Stamp Preview */}
            <div className="space-y-3">
              <span className={`text-xs font-bold uppercase tracking-wider block ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                Receipt Signatory Preview
              </span>
              <div className="rounded-2xl border border-[#E4E7DC] bg-[#FCFBF7] p-5 flex flex-col items-center justify-center text-center min-h-[156px]">
                <p className="text-xs font-bold text-[#111215]">SRK Placement &amp; Multiservices</p>
                <div className="h-14 flex items-center justify-center my-1.5">
                  {formData.recruiterSignature ? (
                    <img
                      src={formData.recruiterSignature}
                      alt="Recruiter Signature Preview"
                      className="max-h-12 max-w-[180px] object-contain"
                    />
                  ) : (
                    <span className="text-[11px] italic text-slate-400">No signature uploaded yet</span>
                  )}
                </div>
                <div className="w-40 border-t border-[#111215]/40 pt-1">
                  <p className="text-[11px] font-semibold text-[#111215]">Authorised signatory</p>
                </div>
                <span className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-500/40 text-emerald-700 text-[10px] font-extrabold tracking-wide">
                  <BadgeCheck size={12} className="text-emerald-600" />
                  <span>SRK VERIFIED</span>
                </span>
              </div>

              <div className="flex items-center justify-end gap-2">
                {formData.recruiterSignature && (
                  <button
                    type="button"
                    onClick={() => {
                      setFormData((prev) => ({ ...prev, recruiterSignature: '' }));
                      handleClearSigPad();
                      handleSaveSignature('');
                    }}
                    disabled={savingSignature}
                    className="px-4 py-2 rounded-2xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    <span>Remove</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSaveSignature()}
                  disabled={savingSignature}
                  className="px-5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg shadow-emerald-600/20 cursor-pointer disabled:opacity-50"
                >
                  <Save size={14} />
                  <span>{savingSignature ? 'Saving...' : 'Save Signature'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* SECTION 3: WhatsApp Session & Task Manager Credentials */}
        <div className={`rounded-3xl border p-6 sm:p-8 shadow-xl space-y-6 ${
          isDark ? 'bg-[#000] border-white/[0.11]' : 'bg-white border-slate-200'
        }`}>
          <div className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4 ${
            isDark ? 'border-white/[0.11]' : 'border-slate-100'
          }`}>
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center ${
                isDark ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-emerald-50 border-emerald-200 text-emerald-600'
              }`}>
                <i className="fab fa-whatsapp text-xl"></i>
              </div>
              <div>
                <h2 className={`text-lg font-extrabold ${isDark ? 'text-white' : 'text-slate-900'}`}>WhatsApp API Credentials</h2>
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Configure WhatsApp session credentials for candidate invitations</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsWhatsAppModalOpen(true)}
              className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 cursor-pointer"
            >
              <QrCode size={16} />
              <span>Show QR Code to Scan</span>
            </button>
          </div>

          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* WhatsApp Session ID */}
              <div className="space-y-1.5">
                <label className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  <Key size={14} className="text-emerald-500" />
                  WhatsApp Session ID
                </label>
                <input
                  type="text"
                  name="whatsappSessionId"
                  placeholder="Enter Session ID (e.g. sess_167890abcdef_123456)"
                  value={formData.whatsappSessionId}
                  onChange={handleChange}
                  className={`w-full h-11 px-4 text-xs font-mono rounded-2xl border outline-none transition-colors ${
                    isDark 
                      ? 'bg-white/[0.03] border-white/[0.13] text-white focus:border-emerald-400' 
                      : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-500'
                  }`}
                />
              </div>

              {/* WhatsApp Session Passcode */}
              <div className="space-y-1.5">
                <label className={`text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 ${
                  isDark ? 'text-slate-300' : 'text-slate-700'
                }`}>
                  <ShieldCheck size={14} className="text-emerald-500" />
                  WhatsApp Session Passcode
                </label>
                <input
                  type="password"
                  name="whatsappSessionPasscode"
                  placeholder="Enter Session Passcode"
                  value={formData.whatsappSessionPasscode}
                  onChange={handleChange}
                  className={`w-full h-11 px-4 text-xs font-mono rounded-2xl border outline-none transition-colors ${
                    isDark 
                      ? 'bg-white/[0.03] border-white/[0.13] text-white focus:border-emerald-400' 
                      : 'bg-slate-50 border-slate-300 text-slate-900 focus:border-emerald-500'
                  }`}
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveWaCredentials}
                disabled={savingWaCredentials}
                className={`px-6 py-2.5 rounded-2xl text-xs font-extrabold transition-all flex items-center gap-2 cursor-pointer ${
                  isDark ? 'bg-white text-black hover:bg-[#eaeaea]' : 'bg-slate-900 text-white hover:bg-slate-800'
                } disabled:opacity-50`}
              >
                <Save size={16} />
                <span>{savingWaCredentials ? 'Saving Credentials...' : 'Save WhatsApp Credentials'}</span>
              </button>
            </div>

            {/* Live WhatsApp Testing Tool */}
            <div className={`mt-6 pt-6 border-t space-y-4 ${isDark ? 'border-white/[0.11]' : 'border-slate-100'}`}>
              <div className={`flex items-center gap-2 text-xs font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>
                <Sparkles size={16} className="text-emerald-500" />
                <span>Live WhatsApp Testing Tool</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-1">
                  <input
                    type="text"
                    placeholder="Recipient mobile (e.g. 9823188483)"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    className={`w-full h-10 px-3 text-xs font-mono rounded-xl border outline-none transition-colors ${
                      isDark ? 'bg-white/[0.03] border-white/[0.13] text-white focus:border-emerald-400' : 'bg-white border-slate-300 text-slate-900 focus:border-emerald-500'
                    }`}
                  />
                </div>
                <div className="sm:col-span-2 flex gap-2">
                  <input
                    type="text"
                    placeholder="Test message content"
                    value={testMessage}
                    onChange={(e) => setTestMessage(e.target.value)}
                    className={`flex-1 h-10 px-3 text-xs rounded-xl border outline-none transition-colors ${
                      isDark ? 'bg-white/[0.03] border-white/[0.13] text-white focus:border-emerald-400' : 'bg-white border-slate-300 text-slate-900 focus:border-emerald-500'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={handleTestWaMessage}
                    disabled={testingWa}
                    className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all flex items-center gap-1.5 shadow-md disabled:opacity-50 shrink-0 cursor-pointer"
                  >
                    <Send size={14} className={testingWa ? 'animate-spin' : ''} />
                    <span>{testingWa ? 'Sending...' : 'Send Test'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

      </div>

      {/* WhatsApp QR Code Connect Modal */}
      <WhatsAppConnectModal
        isOpen={isWhatsAppModalOpen}
        onClose={() => setIsWhatsAppModalOpen(false)}
      />
    </div>
  );
};

export default Profile;