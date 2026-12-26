import { useEffect, useState } from 'react';
import {
  FreeTrialState,
  computeDaysRemaining,
  computeIsTrialActive,
  getDefaultTrialState,
  subscribeToFreeTrial,
} from '../services/freeTrialService';

export const useFreeTrial = () => {
  const [trialState, setTrialState] = useState<FreeTrialState>(getDefaultTrialState);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const unsub = subscribeToFreeTrial(
      (nextState) => {
        setTrialState(nextState);
        setLoading(false);
      },
      () => {
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const isTrialActive = computeIsTrialActive(trialState);
  const daysRemaining = computeDaysRemaining(trialState);

  return {
    trialState,
    isTrialActive,
    daysRemaining,
    loading,
  };
};
