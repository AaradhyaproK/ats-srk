import { doc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export const FREE_TRIAL_DURATION_DAYS = 30;
export const FREE_TRIAL_DURATION_MS = FREE_TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000;

export interface FreeTrialState {
  active: boolean;
  manuallyEnded: boolean;
  trialStartedAt: number;
  trialEndsAt: number;
  endedAt: number | null;
  updatedBy?: string;
}

const TRIAL_DOC_REF = () => doc(db, 'settings', 'freeTrial');

export const getDefaultTrialState = (): FreeTrialState => {
  const now = Date.now();
  return {
    active: true,
    manuallyEnded: false,
    trialStartedAt: now,
    trialEndsAt: now + FREE_TRIAL_DURATION_MS,
    endedAt: null,
  };
};

export const computeIsTrialActive = (state: FreeTrialState | null | undefined): boolean => {
  if (!state) return true; // Default 1-month trial active until ended or expired
  if (!state.active || state.manuallyEnded) return false;
  if (typeof state.trialEndsAt === 'number' && Date.now() >= state.trialEndsAt) return false;
  return true;
};

export const computeDaysRemaining = (state: FreeTrialState | null | undefined): number => {
  if (!state || !computeIsTrialActive(state)) return 0;
  return Math.max(0, Math.ceil((state.trialEndsAt - Date.now()) / (24 * 60 * 60 * 1000)));
};

export const subscribeToFreeTrial = (
  onUpdate: (state: FreeTrialState) => void,
  onError?: (err: Error) => void
) => {
  return onSnapshot(
    TRIAL_DOC_REF(),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(getDefaultTrialState());
        return;
      }
      const data = snap.data() as Partial<FreeTrialState>;
      const now = Date.now();
      onUpdate({
        active: data.active !== false,
        manuallyEnded: Boolean(data.manuallyEnded),
        trialStartedAt: typeof data.trialStartedAt === 'number' ? data.trialStartedAt : now,
        trialEndsAt: typeof data.trialEndsAt === 'number' ? data.trialEndsAt : now + FREE_TRIAL_DURATION_MS,
        endedAt: typeof data.endedAt === 'number' ? data.endedAt : null,
        updatedBy: data.updatedBy,
      });
    },
    (err) => {
      if (onError) onError(err);
    }
  );
};

export const startFreeTrial = async (adminEmail = 'admin'): Promise<void> => {
  const now = Date.now();
  await setDoc(
    TRIAL_DOC_REF(),
    {
      active: true,
      manuallyEnded: false,
      trialStartedAt: now,
      trialEndsAt: now + FREE_TRIAL_DURATION_MS,
      endedAt: null,
      updatedBy: adminEmail,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
};

export const endFreeTrial = async (adminEmail = 'admin'): Promise<void> => {
  const now = Date.now();
  await setDoc(
    TRIAL_DOC_REF(),
    {
      active: false,
      manuallyEnded: true,
      endedAt: now,
      updatedBy: adminEmail,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
};
