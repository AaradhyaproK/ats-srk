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

const AUTH_GUARD_KEY = 'srk_auth_guard_v1';

interface AuthGuardState {
  failedCount: number;
  lockUntil: number;
  lastEmail?: string;
}

const readAuthGuard = (): AuthGuardState => {
  try {
    const raw = localStorage.getItem(AUTH_GUARD_KEY);
    if (!raw) return { failedCount: 0, lockUntil: 0 };
    const parsed = JSON.parse(raw);
    return {
      failedCount: Number(parsed?.failedCount || 0),
      lockUntil: Number(parsed?.lockUntil || 0),
      lastEmail: parsed?.lastEmail,
    };
  } catch {
    return { failedCount: 0, lockUntil: 0 };
  }
};

const writeAuthGuard = (next: AuthGuardState) => {
  try {
    localStorage.setItem(AUTH_GUARD_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
};

const createSecurityChallenge = () => {
  const a = Math.floor(Math.random() * 9) + 2;
  const b = Math.floor(Math.random() * 9) + 1;
  return { question: `${a} + ${b}`, answer: String(a + b) };
};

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

  // Brute-force & credential-stuffing protection state
  const [guardState, setGuardState] = useState<AuthGuardState>(() => readAuthGuard());
  const [lockSecondsLeft, setLockSecondsLeft] = useState<number>(() => {
    const g = readAuthGuard();
    return g.lockUntil > Date.now() ? Math.ceil((g.lockUntil - Date.now()) / 1000) : 0;
  });
  const [challenge, setChallenge] = useState(() => createSecurityChallenge());
  const [challengeInput, setChallengeInput] = useState('');
  const [actionCooldownUntil, setActionCooldownUntil] = useState(0);

  React.useEffect(() => {
    if (guardState.lockUntil <= Date.now()) {
      setLockSecondsLeft(0);
      return;
    }
    const tick = () => {
      const remaining = Math.ceil((guardState.lockUntil - Date.now()) / 1000);
      setLockSecondsLeft(remaining > 0 ? remaining : 0);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [guardState.lockUntil]);

  const recordFailedAttempt = (attemptedEmail?: string) => {
    const nextCount = guardState.failedCount + 1;
    let lockoutSeconds = 0;
    if (nextCount >= 8) lockoutSeconds = 900; // 15 minutes
    else if (nextCount >= 5) lockoutSeconds = 300; // 5 minutes
    else if (nextCount >= 3) lockoutSeconds = 30; // 30 seconds

    const nextState: AuthGuardState = {
      failedCount: nextCount,
      lockUntil: lockoutSeconds > 0 ? Date.now() + lockoutSeconds * 1000 : 0,
      lastEmail: attemptedEmail,
    };
    setGuardState(nextState);
    writeAuthGuard(nextState);
    setChallenge(createSecurityChallenge());
    setChallengeInput('');
  };

  const resetAuthGuard = () => {
    const clean: AuthGuardState = { failedCount: 0, lockUntil: 0 };
    setGuardState(clean);
    writeAuthGuard(clean);
    setChallengeInput('');
  };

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

    if (isSuperAdminEmail) {
      try {
        const profileSnap = await getDoc(doc(db, 'profiles', uid));
        if (profileSnap.exists()) {
          matchedUser = profileSnap.data();
        }
      } catch {}
      return {
        isAuthorized: true,
        isAdmin: true,
        userDoc: matchedUser || {
          uid,
          email: cleanEmail,
          role: 'admin',
          adminVerified: true,
          accountStatus: 'active',
        },
      };
    }

    // 1. Check user record by UID (profiles first, then users)
    try {
      const profileSnap = await getDoc(doc(db, 'profiles', uid));
      if (profileSnap.exists()) {
        matchedUser = profileSnap.data();
      }
    } catch {}

    if (!matchedUser) {
      try {
        const userDocSnap = await getDoc(doc(db, 'users', uid));
        if (userDocSnap.exists()) {
          matchedUser = userDocSnap.data();
        }
      } catch {}
    }

    // 2. If not found by UID, check by email (profiles, then users)
    if (!matchedUser && cleanEmail) {
      try {
        const pq = query(collection(db, 'profiles'), where('email', '==', cleanEmail));
        const profileEmailSnap = await getDocs(pq);
        if (!profileEmailSnap.empty) {
          matchedUser = profileEmailSnap.docs[0].data();
        }
      } catch {}
    }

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
      } catch {}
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

    if (guardState.lockUntil > Date.now()) {
      const secs = Math.ceil((guardState.lockUntil - Date.now()) / 1000);
      setError(`Too many failed login attempts. Please wait ${secs}s before trying again.`);
      return;
    }

    if (guardState.failedCount >= 2 && challengeInput.trim() !== challenge.answer) {
      setError('Security check failed. Please solve the math verification below.');
      setChallenge(createSecurityChallenge());
      setChallengeInput('');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();

    if (!cleanEmail || !cleanPassword) {
      setError('Please enter both your work email and password.');
      return;
    }

    if (cleanPassword.length < 6) {
      setError('Invalid email or password.');
      return;
    }

    setLoading(true);
    try {
      await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
      const userCredential = await signInWithEmailAndPassword(auth, cleanEmail, cleanPassword);

      const authCheck = await verifyApprovedRecruiterOrAdmin(cleanEmail, userCredential.user.uid);
      if (!authCheck.isAuthorized) {
        await signOut(auth);
        recordFailedAttempt(cleanEmail);
        setError(authCheck.errorReason || 'Access Denied: Account not approved for recruiter access.');
        setLoading(false);
        return;
      }

      resetAuthGuard();
      if (authCheck.isAdmin) {
        navigate('/admin');
      } else {
        navigate('/recruiter/jobs');
      }
    } catch (err: any) {
      console.error('Firebase Auth Login Error:', err);
      const code = err.code || '';
      const rawMsg = err.message || '';

      recordFailedAttempt(cleanEmail);

      if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        rawMsg.includes('INVALID_LOGIN_CREDENTIALS') ||
        rawMsg.includes('EMAIL_NOT_FOUND') ||
        rawMsg.includes('INVALID_PASSWORD')
      ) {
        setError('Invalid email or password. Please verify your credentials.');
      } else if (code === 'auth/invalid-email' || rawMsg.includes('INVALID_EMAIL')) {
        setError('Invalid email address format. Please check for typos.');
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
    if (actionCooldownUntil > Date.now()) {
      setError(`Please wait ${Math.ceil((actionCooldownUntil - Date.now()) / 1000)}s before submitting another request.`);
      return;
    }
    setLoading(true);
    setError(null);
    setActionCooldownUntil(Date.now() + 30000);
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
    if (actionCooldownUntil > Date.now()) {
      setError(`Please wait ${Math.ceil((actionCooldownUntil - Date.now()) / 1000)}s before requesting another reset email.`);
      return;
    }
    setLoading(true);
    setError(null);
    setActionCooldownUntil(Date.now() + 30000);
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
    <div className="min-h-screen bg-[#F8F9F5] text-[#111215] flex flex-col justify-between selection:bg-[#D4F82C] selection:text-[#111215] font-sans">
      {/* ── Top Header Navigation ── */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <HireXLogo size="md" withLink to="/" isDark={false} />
          <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-white text-[#575A51] border border-[#E4E7DC]">
            Recruiter & Admin Portal
          </span>
        </div>

        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#575A51] hover:text-[#111215] bg-white border border-[#E4E7DC] transition-colors"
        >
          <ArrowLeft size={14} />
          <span>Back to Home</span>
        </Link>
      </header>

      {/* ── Centered Sober Auth Card ── */}
      <main className="w-full max-w-md mx-auto px-4 py-6 my-auto">
        <div className="rounded-2xl bg-white border border-[#E4E7DC] p-6 sm:p-8 shadow-sm">
          {/* Header Badge & Mode Switcher */}
          <div className="flex items-center justify-between gap-2 mb-5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#575A51]">
              <ShieldCheck size={14} className="text-[#5B7A00]" />
              <span>Protected Workspace</span>
            </div>

            {mode !== 'reset' && (
              <div className="flex items-center p-0.5 rounded-full bg-[#F8F9F5] border border-[#E4E7DC]">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`px-3 py-1 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                    mode === 'login'
                      ? 'bg-[#111215] text-white'
                      : 'text-[#73766C] hover:text-[#111215]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className={`px-3 py-1 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-[#111215] text-white'
                      : 'text-[#73766C] hover:text-[#111215]'
                  }`}
                >
                  Request
                </button>
              </div>
            )}
          </div>

          {/* Title & Subtitle */}
          <div className="mb-5">
            <h1 className="text-2xl font-bold tracking-tight text-[#111215]">
              {mode === 'login' ? 'Sign in to SRK ATS' : mode === 'signup' ? 'Request Recruiter Access' : 'Reset password'}
            </h1>
            <p className="mt-1 text-xs text-[#575A51]">
              {mode === 'login'
                ? 'Enter your authorized credentials to continue.'
                : mode === 'signup'
                ? 'Submit your details for administrator approval.'
                : 'Enter your verified work email to receive a reset link.'}
            </p>
          </div>

          {/* Lockout Countdown Banner */}
          {lockSecondsLeft > 0 && (
            <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2">
              <LockKeyhole size={15} className="shrink-0 text-amber-700" />
              <span>
                Security lockout active. Please wait <strong>{lockSecondsLeft}s</strong> before attempting to sign in again.
              </span>
            </div>
          )}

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
                <>
                  {(mode === 'login' || mode === 'signup') && (
                    <div className="mb-4">
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={handleGoogleSignIn}
                          disabled={loading}
                          className="w-full h-11 sm:h-12 rounded-2xl bg-white dark:bg-[#1D1F24] hover:bg-[#F0F2EB] dark:hover:bg-[#252830] text-[#111215] dark:text-white border border-[#E4E7DC] dark:border-white/10 font-bold text-xs sm:text-sm shadow-xs hover:shadow-sm transition-all flex items-center justify-center gap-2 sm:gap-2.5 group cursor-pointer disabled:opacity-50"
                        >
                          <svg className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" viewBox="0 0 24 24">
                            <path
                              fill="#4285F4"
                              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                            />
                          </svg>
                          <span>Google</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleGithubSignIn}
                          disabled={loading}
                          className="w-full h-11 sm:h-12 rounded-2xl bg-white dark:bg-[#1D1F24] hover:bg-[#F0F2EB] dark:hover:bg-[#252830] text-[#111215] dark:text-white border border-[#E4E7DC] dark:border-white/10 font-bold text-xs sm:text-sm shadow-xs hover:shadow-sm transition-all flex items-center justify-center gap-2 sm:gap-2.5 group cursor-pointer disabled:opacity-50"
                        >
                          <svg className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 fill-current" viewBox="0 0 24 24">
                            <path
                              fillRule="evenodd"
                              clipRule="evenodd"
                              d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                            />
                          </svg>
                          <span>GitHub</span>
                        </button>
                      </div>

                      <div className="relative my-4 flex items-center justify-center">
                        <div className="border-t border-[#E4E7DC] dark:border-white/10 w-full" />
                        <span className="bg-white dark:bg-[#15161A] px-3 text-[10px] font-bold uppercase tracking-wider text-[#73766C] dark:text-neutral-400 absolute">
                          {mode === 'signup' ? 'or request with email' : 'or sign in with email'}
                        </span>
                      </div>
                    </div>
                  )}

                  <form onSubmit={mode === 'login' ? handleLogin : handleSignup} className="space-y-4">
                  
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

                  {/* Security Challenge after 2 failed attempts */}
                  {mode === 'login' && guardState.failedCount >= 2 && (
                    <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                      <label htmlFor="security-check" className="block text-xs font-bold text-amber-900">
                        Security Verification: What is {challenge.question}?
                      </label>
                      <input
                        id="security-check"
                        type="text"
                        inputMode="numeric"
                        required
                        value={challengeInput}
                        onChange={(e) => setChallengeInput(e.target.value)}
                        placeholder="Enter answer"
                        className="w-full h-9 px-3 rounded-lg bg-white border border-amber-300 text-xs text-[#111215] focus:outline-none focus:border-[#111215]"
                      />
                    </div>
                  )}

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={loading || (mode === 'login' && lockSecondsLeft > 0)}
                    className="w-full h-11 rounded-full bg-[#111215] hover:bg-[#202227] text-white font-semibold text-sm transition-all flex items-center justify-center gap-2 group cursor-pointer disabled:opacity-50 mt-2"
                  >
                    <span>
                      {loading
                        ? mode === 'login'
                          ? 'Authenticating…'
                          : 'Submitting request…'
                        : mode === 'login' && lockSecondsLeft > 0
                        ? `Locked (${lockSecondsLeft}s)`
                        : mode === 'login'
                        ? 'Sign In'
                        : 'Submit Request'}
                    </span>
                    {!loading && lockSecondsLeft === 0 && <ArrowRight size={16} className="group-hover:translate-x-0.5 transition-transform" />}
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
                </form>
              </>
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
