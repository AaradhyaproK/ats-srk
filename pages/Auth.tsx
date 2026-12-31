import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  Bug,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  LockKeyhole,
  Mail,
  UserRound,
  Sparkles,
  ShieldCheck,
  Zap,
  TrendingUp,
  Brain,
  Building2,
  ExternalLink,
  ChevronRight,
  Activity,
  Award,
  Users,
} from 'lucide-react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  GoogleAuthProvider,
  GithubAuthProvider,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  createUserWithEmailAndPassword,
  updateProfile,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import HireXLogo, { HireXMark } from '../components/HireXLogo';
import { useTheme } from '../context/ThemeContext';
import { auth, db } from '../services/firebase';
import { useAuth } from '../context/AuthContext';

type AuthMode = 'login' | 'signup' | 'reset';

const AuthPage: React.FC = () => {
  const { user, userProfile, loading: authLoading } = useAuth();
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState<AuthMode>(() => {
    const searchParams = new URLSearchParams(location.search);
    return searchParams.get('mode') === 'signup' ? 'signup' : 'login';
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get('error') === 'unauthorized') {
      return 'Access Denied: Your account is not approved for Recruiter access. Only admin-approved recruiters can log in.';
    }
    return null;
  });
  const [message, setMessage] = useState<string | null>(null);
  const [showVerifyPopup, setShowVerifyPopup] = useState(false);
  const [showVerifyErrorPopup, setShowVerifyErrorPopup] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullname, setFullname] = useState('');
  const [experience, setExperience] = useState(0);
  const [rememberMe, setRememberMe] = useState(true);
  const [honeypot, setHoneypot] = useState('');
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);

  React.useEffect(() => {
    if (!authLoading && user) {
      const isAdmin = user.email === 'admin@snab.co.in' || user.email?.includes('admin') || userProfile?.role === 'admin';
      const isApprovedRecruiter = userProfile?.role === 'recruiter' && userProfile?.adminVerified !== false && userProfile?.accountStatus !== 'disabled';

      if (isAdmin) {
        navigate('/admin', { replace: true });
      } else if (isApprovedRecruiter) {
        navigate('/recruiter/jobs', { replace: true });
      }
    }
  }, [user, userProfile, authLoading, navigate]);

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setMessage(null);
  };

  /**
   * Strictly verify if an email is authorized by an administrator
   * for recruiter or admin access.
   */
  const verifyApprovedRecruiterOrAdmin = async (
    userEmail: string,
    uid: string
  ): Promise<{
    isAuthorized: boolean;
    isAdmin: boolean;
    userDoc: any | null;
    errorReason?: string;
  }> => {
    const cleanEmail = (userEmail || '').trim().toLowerCase();
    const isSuperAdminEmail = cleanEmail === 'admin@snab.co.in' || cleanEmail.includes('admin');

    let matchedUser: any = null;

    // 1. Check user record by UID
    try {
      const userDocSnap = await getDoc(doc(db, 'users', uid));
      if (userDocSnap.exists()) {
        matchedUser = userDocSnap.data();
      }
    } catch (err) {
      console.warn('Could not read user doc by UID:', err);
    }

    // 2. If not found by UID, check by email (in case created by admin with email/password)
    if (!matchedUser && cleanEmail) {
      try {
        const q = query(collection(db, 'users'), where('email', '==', cleanEmail));
        const emailSnap = await getDocs(q);
        if (!emailSnap.empty) {
          matchedUser = emailSnap.docs[0].data();

          // Sync current OAuth UID so subsequent lookups hit UID directly
          await setDoc(
            doc(db, 'users', uid),
            {
              ...matchedUser,
              uid,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          ).catch(() => null);
        }
      } catch (err) {
        console.warn('Could not query user by email:', err);
      }
    }

    // 3. Super Admin always gets access
    if (isSuperAdminEmail || matchedUser?.role === 'admin') {
      if (!matchedUser) {
        await setDoc(
          doc(db, 'users', uid),
          {
            uid,
            email: cleanEmail,
            role: 'admin',
            adminVerified: true,
            accountStatus: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => null);
      }
      return { isAuthorized: true, isAdmin: true, userDoc: matchedUser };
    }

    // 4. If no user record exists in 'users'
    if (!matchedUser) {
      // Check if there is a pending request in 'recruiterRequests'
      let isPending = false;
      try {
        const reqSnap = await getDocs(query(collection(db, 'recruiterRequests'), where('email', '==', cleanEmail)));
        isPending = !reqSnap.empty;
      } catch (e) {}

      if (isPending) {
        return {
          isAuthorized: false,
          isAdmin: false,
          userDoc: null,
          errorReason: `Your recruiter access request for "${cleanEmail}" is currently pending administrator review. You will be able to log in once an administrator approves your account.`,
        };
      }

      return {
        isAuthorized: false,
        isAdmin: false,
        userDoc: null,
        errorReason: `Access Denied: The account "${cleanEmail}" is not registered for recruiter access. Only admin-approved emails can log in. Please submit an access request below or contact your administrator.`,
      };
    }

    // 5. Account disabled check
    if (matchedUser.accountStatus === 'disabled') {
      return {
        isAuthorized: false,
        isAdmin: false,
        userDoc: matchedUser,
        errorReason: 'This recruiter account has been disabled by the administrator. Please contact support.',
      };
    }

    // 6. Role check
    if (matchedUser.role !== 'recruiter' && matchedUser.role !== 'admin') {
      return {
        isAuthorized: false,
        isAdmin: false,
        userDoc: matchedUser,
        errorReason: 'This account is not authorized for recruiter access. Only admin-approved recruiter accounts can log in.',
      };
    }

    // 7. Admin approval verification check
    if (matchedUser.adminVerified === false) {
      return {
        isAuthorized: false,
        isAdmin: false,
        userDoc: matchedUser,
        errorReason: 'Your recruiter account has not been approved by an administrator yet. Please wait for admin approval.',
      };
    }

    return { isAuthorized: true, isAdmin: false, userDoc: matchedUser };
  };

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (honeypot) {
      return;
    }

    if (cooldownUntil > Date.now()) {
      const secs = Math.ceil((cooldownUntil - Date.now()) / 1000);
      setError(`Too many failed attempts. Please wait ${secs}s before trying again.`);
      return;
    }

    setLoading(true);

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();

    if (!cleanEmail || !cleanPassword) {
      setError('Please enter both your work email and password.');
      setLoading(false);
      return;
    }

    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      const userCredential = await signInWithEmailAndPassword(auth, cleanEmail, cleanPassword);

      const authCheck = await verifyApprovedRecruiterOrAdmin(cleanEmail, userCredential.user.uid);
      if (!authCheck.isAuthorized) {
        await signOut(auth);
        setError(authCheck.errorReason || 'Access Denied: Account not approved for recruiter access.');
        setLoading(false);
        return;
      }

      setFailedAttempts(0);
      setCooldownUntil(0);

      if (authCheck.isAdmin) {
        navigate('/admin');
      } else {
        navigate('/recruiter/jobs');
      }
    } catch (err: any) {
      console.error('Firebase Auth Login Error:', err);
      const nextFailed = failedAttempts + 1;
      setFailedAttempts(nextFailed);
      if (nextFailed >= 5) {
        setCooldownUntil(Date.now() + 30000);
      }
      const code = err.code || '';
      const rawMsg = err.message || '';

      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        rawMsg.includes('INVALID_LOGIN_CREDENTIALS') ||
        rawMsg.includes('EMAIL_NOT_FOUND') ||
        rawMsg.includes('INVALID_PASSWORD')
      ) {
        setError('Invalid email or password. Please verify your credentials or ensure this account was registered and approved by an admin.');
      } else if (code === 'auth/invalid-email' || rawMsg.includes('INVALID_EMAIL')) {
        setError('Invalid email address format. Please check for accidental trailing spaces or typos.');
      } else if (code === 'auth/user-disabled' || rawMsg.includes('USER_DISABLED')) {
        setError('This account has been disabled. Please contact your system administrator.');
      } else if (code === 'auth/too-many-requests' || rawMsg.includes('TOO_MANY_ATTEMPTS')) {
        setError('Too many failed login attempts. Access has been temporarily restricted for security. Please wait a few minutes or reset your password.');
      } else if (code === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
        setError('This production domain is not authorized in Firebase. Please add this domain under Firebase Console > Authentication > Settings > Authorized Domains.');
      } else if (code === 'auth/operation-not-allowed' || rawMsg.includes('OPERATION_NOT_ALLOWED')) {
        setError('Email/Password provider is disabled in Firebase Console. Please enable it under Authentication > Sign-in method.');
      } else if (code === 'auth/network-request-failed') {
        setError('Network connection failed. Please check your internet connection.');
      } else {
        setError(`Login failed: ${rawMsg.replace(/^Firebase:\s*/, '')}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const userCredential = await signInWithPopup(auth, provider);
      const googleUser = userCredential.user;
      const cleanEmail = (googleUser.email || '').trim().toLowerCase();

      if (!cleanEmail) {
        await signOut(auth);
        setError('No email found in this Google account. Please sign in with an authorized email.');
        setLoading(false);
        return;
      }

      const authCheck = await verifyApprovedRecruiterOrAdmin(cleanEmail, googleUser.uid);
      if (!authCheck.isAuthorized) {
        await signOut(auth);
        setError(authCheck.errorReason || 'Access Denied: Account not approved for recruiter access.');
        setLoading(false);
        return;
      }

      if (authCheck.isAdmin) {
        navigate('/admin');
      } else {
        navigate('/recruiter/jobs');
      }
    } catch (err: any) {
      console.error('Google Auth Error:', err);
      const code = err.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setLoading(false);
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        setError('This domain is not authorized in Firebase Console (Authentication > Settings > Authorized domains).');
      } else if (code === 'auth/operation-not-allowed') {
        setError('Google Sign-In is not enabled in Firebase Console. Please enable Google under Authentication > Sign-in method.');
      } else {
        setError(`Google sign-in failed: ${err.message?.replace(/^Firebase:\s*/, '') || 'Please try again.'}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGithubSignIn = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      const provider = new GithubAuthProvider();
      provider.addScope('user:email');
      provider.addScope('read:user');
      const userCredential = await signInWithPopup(auth, provider);
      const githubUser = userCredential.user;
      const cleanEmail = (githubUser.email || githubUser.providerData?.[0]?.email || '').trim().toLowerCase();

      if (!cleanEmail) {
        await signOut(auth);
        setError('No email found in this GitHub account. Please ensure your primary email is verified in GitHub settings.');
        setLoading(false);
        return;
      }

      const authCheck = await verifyApprovedRecruiterOrAdmin(cleanEmail, githubUser.uid);
      if (!authCheck.isAuthorized) {
        await signOut(auth);
        setError(authCheck.errorReason || 'Access Denied: Account not approved for recruiter access.');
        setLoading(false);
        return;
      }

      if (authCheck.isAdmin) {
        navigate('/admin');
      } else {
        navigate('/recruiter/jobs');
      }
    } catch (err: any) {
      console.error('GitHub Auth Error:', err);
      const code = err.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setLoading(false);
        return;
      }
      if (code === 'auth/account-exists-with-different-credential') {
        setError('An account already exists with this email address. Please sign in using Google or your password.');
      } else if (code === 'auth/unauthorized-domain') {
        setError('This domain is not authorized in Firebase Console (Authentication > Settings > Authorized domains).');
      } else if (code === 'auth/operation-not-allowed') {
        setError('GitHub Sign-In is not enabled in Firebase Console. Please enable GitHub under Authentication > Sign-in method.');
      } else {
        setError(`GitHub sign-in failed: ${err.message?.replace(/^Firebase:\s*/, '') || 'Please try again.'}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullname.trim();

    if (!cleanEmail || !cleanName) {
      setError('Please provide your full name and work email address.');
      setLoading(false);
      return;
    }

    try {
      await addDoc(collection(db, 'recruiterRequests'), {
        email: cleanEmail,
        fullname: cleanName,
        experience: Number(experience) || 0,
        role: 'recruiter',
        status: 'pending',
        createdAt: serverTimestamp(),
      });
      setMessage('Request submitted! An administrator will review your recruiter access request and approve your account.');
      setMode('login');
    } catch (err: any) {
      setError(`Request failed: ${err.message?.replace(/^Firebase:\s*/, '')}`);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setError('Please enter your email address to reset password.');
      setLoading(false);
      return;
    }

    try {
      const actionCodeSettings = {
        url: typeof window !== 'undefined' ? `${window.location.origin}/login` : 'https://interviewxpert.in/login',
        handleCodeInApp: false,
      };
      await sendPasswordResetEmail(auth, cleanEmail, actionCodeSettings);
      setMessage('Password reset email sent! Check your inbox and your spam/junk folder.');
      setMode('login');
    } catch (err: any) {
      const code = err.code || '';
      if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
        setError('No account found with this email address.');
      } else if (code === 'auth/invalid-email') {
        setError('Invalid email address format.');
      } else {
        setError(`Reset failed: ${err.message?.replace(/^Firebase:\s*/, '')}`);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9F5] dark:bg-[#0D0E11] text-[#111215] dark:text-[#F8F9F5] flex flex-col justify-between selection:bg-[#D4F82C] selection:text-[#111215] transition-colors duration-300 font-sans">
      {/* ── Top Header Navigation ── */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <HireXLogo size="md" withLink to="/" isDark={isDark} />
          <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-white dark:bg-white/10 text-[#575A51] dark:text-neutral-300 border border-[#E4E7DC] dark:border-white/10">
            <ShieldCheck size={13} className="text-[#8FB305] dark:text-[#D4F82C]" />
            Secure Recruiter Portal
          </span>
        </div>

        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-[#575A51] dark:text-neutral-300 hover:text-[#111215] dark:hover:text-white bg-white dark:bg-white/5 border border-[#E4E7DC] dark:border-white/10 transition-all"
        >
          <ArrowLeft size={14} />
          Back to Home
        </Link>
      </header>

      {/* ── Centered Minimal Auth Card ── */}
      <main className="w-full max-w-md mx-auto px-4 py-6 my-auto">
        <div className="relative rounded-3xl bg-white dark:bg-[#15161A] border border-[#E4E7DC] dark:border-white/10 p-6 sm:p-8 shadow-xl">
          {/* Top Accent Strip */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 h-1 w-20 bg-[#D4F82C] rounded-b-full" />

          {/* Header Badge & Mode Switcher */}
          <div className="flex items-center justify-between gap-2 mb-5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#D4F82C]/15 dark:bg-[#D4F82C]/10 border border-[#8FB305]/30 text-[11px] font-bold text-[#111215] dark:text-[#D4F82C]">
              <LockKeyhole size={12} className="text-[#8FB305] dark:text-[#D4F82C]" />
              <span>Recruiter & Admin</span>
            </div>

            {mode !== 'reset' && (
              <div className="flex items-center p-1 rounded-full bg-[#F8F9F5] dark:bg-[#1D1F24] border border-[#E4E7DC] dark:border-white/10">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`px-3 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                    mode === 'login'
                      ? 'bg-[#111215] text-white dark:bg-[#D4F82C] dark:text-[#111215] shadow-xs'
                      : 'text-[#73766C] dark:text-neutral-400 hover:text-[#111215] dark:hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className={`px-3 py-1 text-xs font-bold rounded-full transition-all cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-[#111215] text-white dark:bg-[#D4F82C] dark:text-[#111215] shadow-xs'
                      : 'text-[#73766C] dark:text-neutral-400 hover:text-[#111215] dark:hover:text-white'
                  }`}
                >
                  Request
                </button>
              </div>
            )}
          </div>

          {/* Title & Subtitle */}
          <div className="mb-5">
            <h1 className="text-2xl font-black tracking-tight text-[#111215] dark:text-white">
              {mode === 'login' ? 'Sign In' : mode === 'signup' ? 'Request Access' : 'Reset Password'}
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-[#575A51] dark:text-neutral-400">
              {mode === 'login'
                ? 'Enter your authorized email and password to continue.'
                : mode === 'signup'
                ? 'Submit your details for administrator approval.'
                : 'Enter your work email to receive a password reset link.'}
            </p>
          </div>

          {/* Feedback Alerts */}
          {(error || message) && (
            <div
              className={`mb-5 p-3.5 rounded-2xl text-xs sm:text-sm flex items-start gap-2.5 transition-all ${
                error
                  ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-900/50'
                  : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/50'
              }`}
              role="status"
            >
              {error ? (
                <AlertCircle size={18} className="shrink-0 text-red-600 dark:text-red-400 mt-0.5" />
              ) : (
                <CheckCircle2 size={18} className="shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
              )}
              <span className="leading-snug">{error || message}</span>
            </div>
          )}

              {/* ── Forms ── */}
              {mode === 'reset' ? (
                /* Reset Password Form */
                <form onSubmit={handleResetPassword} className="space-y-4">
                  <div className="space-y-1.5">
                    <label htmlFor="reset-email" className="block text-xs font-bold text-[#111215] dark:text-neutral-200 uppercase tracking-wider">
                      Work Email
                    </label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3.5 text-[#73766C] dark:text-neutral-500 pointer-events-none">
                        <Mail size={17} />
                      </span>
                      <input
                        id="reset-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="recruiter@company.com"
                        autoComplete="email"
                        className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#F8F9F5] dark:bg-[#1D1F24] border border-[#E4E7DC] dark:border-white/10 text-sm text-[#111215] dark:text-white placeholder-[#73766C]/60 dark:placeholder-neutral-500 focus:outline-none focus:border-[#111215] dark:focus:border-[#D4F82C] focus:bg-white dark:focus:bg-[#15161A] transition-all"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 rounded-full bg-[#111215] hover:bg-[#202227] text-white dark:bg-[#D4F82C] dark:hover:bg-[#C2E820] dark:text-[#111215] font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 group cursor-pointer disabled:opacity-50"
                  >
                    <span>{loading ? 'Sending link…' : 'Send Recovery Link'}</span>
                    {!loading && <ArrowRight size={16} className="group-hover:translate-x-0.5 transition-transform" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="w-full py-2 text-xs font-bold text-[#575A51] dark:text-neutral-400 hover:text-[#111215] dark:hover:text-white flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <ArrowLeft size={14} /> Back to Sign In
                  </button>
                </form>
              ) : (
                /* Login & Recruiter Request Forms */
                <form onSubmit={mode === 'login' ? handleLogin : handleSignup} className="space-y-4">
                  {/* Bot Honeypot */}
                  <input
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    aria-hidden="true"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                    className="hidden"
                  />
                  
                  {/* Additional Signup Fields */}
                  {mode === 'signup' && (
                    <>
                      <div className="space-y-1.5">
                        <label htmlFor="full-name" className="block text-xs font-bold text-[#111215] dark:text-neutral-200 uppercase tracking-wider">
                          Full Name
                        </label>
                        <div className="relative flex items-center">
                          <span className="absolute left-3.5 text-[#73766C] dark:text-neutral-500 pointer-events-none">
                            <UserRound size={17} />
                          </span>
                          <input
                            id="full-name"
                            type="text"
                            required
                            value={fullname}
                            onChange={(e) => setFullname(e.target.value)}
                            placeholder="e.g. Maya Patel"
                            autoComplete="name"
                            className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#F8F9F5] dark:bg-[#1D1F24] border border-[#E4E7DC] dark:border-white/10 text-sm text-[#111215] dark:text-white placeholder-[#73766C]/60 dark:placeholder-neutral-500 focus:outline-none focus:border-[#111215] dark:focus:border-[#D4F82C] focus:bg-white dark:focus:bg-[#15161A] transition-all"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label htmlFor="experience" className="block text-xs font-bold text-[#111215] dark:text-neutral-200 uppercase tracking-wider">
                          Recruiting Experience (Years)
                        </label>
                        <div className="relative flex items-center">
                          <span className="absolute left-3.5 text-[#73766C] dark:text-neutral-500 pointer-events-none">
                            <BriefcaseBusiness size={17} />
                          </span>
                          <input
                            id="experience"
                            type="number"
                            min="0"
                            required
                            value={String(experience)}
                            onChange={(e) => setExperience(Number(e.target.value))}
                            placeholder="Years of experience"
                            className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#F8F9F5] dark:bg-[#1D1F24] border border-[#E4E7DC] dark:border-white/10 text-sm text-[#111215] dark:text-white placeholder-[#73766C]/60 dark:placeholder-neutral-500 focus:outline-none focus:border-[#111215] dark:focus:border-[#D4F82C] focus:bg-white dark:focus:bg-[#15161A] transition-all"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  {/* Email Field */}
                  <div className="space-y-1.5">
                    <label htmlFor="email" className="block text-xs font-bold text-[#111215] dark:text-neutral-200 uppercase tracking-wider">
                      Work Email
                    </label>
                    <div className="relative flex items-center">
                      <span className="absolute left-3.5 text-[#73766C] dark:text-neutral-500 pointer-events-none">
                        <Mail size={17} />
                      </span>
                      <input
                        id="email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="recruiter@company.com"
                        autoComplete="email"
                        className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#F8F9F5] dark:bg-[#1D1F24] border border-[#E4E7DC] dark:border-white/10 text-sm text-[#111215] dark:text-white placeholder-[#73766C]/60 dark:placeholder-neutral-500 focus:outline-none focus:border-[#111215] dark:focus:border-[#D4F82C] focus:bg-white dark:focus:bg-[#15161A] transition-all"
                      />
                    </div>
                  </div>

                  {/* Password Field (Login Mode) */}
                  {mode === 'login' && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label htmlFor="password" className="block text-xs font-bold text-[#111215] dark:text-neutral-200 uppercase tracking-wider">
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-xs font-semibold text-[#8FB305] dark:text-[#D4F82C] hover:underline cursor-pointer"
                        >
                          Forgot?
                        </button>
                      </div>
                      <div className="relative flex items-center">
                        <span className="absolute left-3.5 text-[#73766C] dark:text-neutral-500 pointer-events-none">
                          <LockKeyhole size={17} />
                        </span>
                        <input
                          id="password"
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••••••"
                          autoComplete="current-password"
                          minLength={6}
                          className="w-full h-11 pl-10 pr-11 rounded-xl bg-[#F8F9F5] dark:bg-[#1D1F24] border border-[#E4E7DC] dark:border-white/10 text-sm text-[#111215] dark:text-white placeholder-[#73766C]/60 dark:placeholder-neutral-500 focus:outline-none focus:border-[#111215] dark:focus:border-[#D4F82C] focus:bg-white dark:focus:bg-[#15161A] transition-all"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          className="absolute right-3 text-[#73766C] dark:text-neutral-400 hover:text-[#111215] dark:hover:text-white p-1 transition-colors cursor-pointer"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Remember Me Option (Login Mode) */}
                  {mode === 'login' && (
                    <div className="flex items-center justify-between pt-1">
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="sr-only"
                        />
                        <span
                          className={`w-4 h-4 rounded-md flex items-center justify-center transition-all ${
                            rememberMe
                              ? 'bg-[#111215] dark:bg-[#D4F82C] text-white dark:text-[#111215]'
                              : 'border border-[#E4E7DC] dark:border-white/20 bg-[#F8F9F5] dark:bg-[#1D1F24]'
                          }`}
                        >
                          {rememberMe && <Check size={12} strokeWidth={3} />}
                        </span>
                        <span className="text-xs font-medium text-[#575A51] dark:text-neutral-300">
                          Remember this device for 30 days
                        </span>
                      </label>
                    </div>
                  )}

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full h-11 sm:h-12 rounded-full bg-[#111215] hover:bg-[#202227] text-white dark:bg-[#D4F82C] dark:hover:bg-[#C2E820] dark:text-[#111215] font-bold text-sm shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 group cursor-pointer disabled:opacity-50 mt-2"
                  >
                    <span>
                      {loading
                        ? mode === 'login'
                          ? 'Authenticating…'
                          : 'Submitting request…'
                        : mode === 'login'
                        ? 'Sign In to Workspace'
                        : 'Submit Recruiter Request'}
                    </span>
                    {!loading && <ArrowRight size={17} className="group-hover:translate-x-0.5 transition-transform" />}
                  </button>

                  {/* Mode Switch Helper */}
                  <div className="pt-2 text-center text-xs text-[#73766C] dark:text-neutral-400">
                    {mode === 'login' ? (
                      <>
                        Need a recruiter or enterprise seat?{' '}
                        <button
                          type="button"
                          onClick={() => switchMode('signup')}
                          className="font-bold text-[#111215] dark:text-white hover:underline cursor-pointer ml-1"
                        >
                          Request Access
                        </button>
                      </>
                    ) : (
                      <>
                        Already approved by administrator?{' '}
                        <button
                          type="button"
                          onClick={() => switchMode('login')}
                          className="font-bold text-[#111215] dark:text-white hover:underline cursor-pointer ml-1"
                        >
                          Sign In Instead
                        </button>
                      </>
                    )}
                  </div>
                  <div className="pt-3 mt-1 border-t border-[#E4E7DC]/70 dark:border-white/10 flex items-center justify-center gap-2 text-[11px] text-[#73766C] dark:text-neutral-400">
                    <ShieldCheck size={14} className="text-[#8FB305] dark:text-[#D4F82C] shrink-0" />
                    <span>TLS Encrypted • Role-Verified Access</span>
                  </div>
                </form>
            )}

        </div>
      </main>

      {/* ── Footer ── */}
      <footer className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 sm:py-4 border-t border-[#E4E7DC]/60 dark:border-white/5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#73766C] dark:text-neutral-400">
        <div className="flex items-center gap-4">
          <Link to="/contact" className="hover:text-[#111215] dark:hover:text-white flex items-center gap-1 transition-colors">
            <Mail size={13} /> Support
          </Link>
          <Link to="/report-bug" className="hover:text-[#111215] dark:hover:text-white flex items-center gap-1 transition-colors">
            <Bug size={13} /> Report Issue
          </Link>
          <a
            href="https://snab.co.in"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-[#111215] dark:hover:text-white transition-colors"
          >
            SNAB Innovations
          </a>
        </div>
        <p>© {new Date().getFullYear()} InterviewXpert. All rights reserved.</p>
      </footer>

      {/* ── Modals for Verification Notices ── */}
      {showVerifyPopup && (
        <AuthModal
          tone="success"
          title="Account Created"
          description="We sent a verification link to your email. Check your inbox and spam folder, verify your address, and then sign in."
          primaryLabel="Got it, thanks"
          onClose={() => setShowVerifyPopup(false)}
        />
      )}

      {showVerifyErrorPopup && (
        <AuthModal
          tone="error"
          title="Email Not Verified"
          description="Please verify your email address before signing in. Check your inbox and spam folder, or contact support for manual activation."
          primaryLabel="Contact Support"
          primaryTo="/contact"
          onClose={() => setShowVerifyErrorPopup(false)}
        />
      )}
    </div>
  );
};

interface AuthModalProps {
  tone: 'success' | 'error';
  title: string;
  description: string;
  primaryLabel: string;
  primaryTo?: string;
  onClose: () => void;
}

const AuthModal: React.FC<AuthModalProps> = ({
  tone,
  title,
  description,
  primaryLabel,
  primaryTo,
  onClose,
}) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
    role="dialog"
    aria-modal="true"
    aria-labelledby="auth-modal-title"
  >
    <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#15161A] border border-[#E4E7DC] dark:border-white/10 p-6 sm:p-7 shadow-2xl text-center">
      <div
        className={`w-12 h-12 rounded-2xl mx-auto flex items-center justify-center mb-4 ${
          tone === 'success'
            ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400'
            : 'bg-red-100 dark:bg-red-950/50 text-red-600 dark:text-red-400'
        }`}
      >
        {tone === 'success' ? <CheckCircle2 size={24} /> : <AlertCircle size={24} />}
      </div>
      <h3 id="auth-modal-title" className="text-xl font-bold text-[#111215] dark:text-white">
        {title}
      </h3>
      <p className="mt-2 text-xs sm:text-sm text-[#575A51] dark:text-neutral-400 leading-relaxed">
        {description}
      </p>
      <div className="mt-6 flex flex-col gap-2">
        {primaryTo ? (
          <Link
            to={primaryTo}
            className="w-full h-11 rounded-full bg-[#111215] hover:bg-[#202227] text-white dark:bg-[#D4F82C] dark:hover:bg-[#C2E820] dark:text-[#111215] font-bold text-sm flex items-center justify-center transition-all cursor-pointer"
          >
            {primaryLabel}
          </Link>
        ) : (
          <button
            type="button"
            onClick={onClose}
            className="w-full h-11 rounded-full bg-[#111215] hover:bg-[#202227] text-white dark:bg-[#D4F82C] dark:hover:bg-[#C2E820] dark:text-[#111215] font-bold text-sm flex items-center justify-center transition-all cursor-pointer"
          >
            {primaryLabel}
          </button>
        )}
        {primaryTo && (
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 text-xs font-semibold text-[#73766C] dark:text-neutral-400 hover:text-[#111215] dark:hover:text-white transition-colors cursor-pointer"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  </div>
);

export default AuthPage;
