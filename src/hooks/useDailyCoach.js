import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { generateDailyCoachInsight } from "../services/dailyCoachService";
import createCoachContextHash from "../utils/createCoachContextHash";
import { AIRefreshManager } from "../services/ai/AIRefreshManager";
import { updateCoachMemory } from "../services/ai/AICoachMemory";

export default function useDailyCoach({
  coachData,
  dailyCoach,
  setAppData,
  cloudReady,
  workoutCompletedToday,
}) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");
  const managerRef = useRef(null);
  if (!managerRef.current) managerRef.current = new AIRefreshManager();
  const manager = managerRef.current;
  const latestRef = useRef(null);
  const lifecycleRef = useRef({ mounted: false, epoch: 0 });
  const activeRef = useRef(null);

  const ready = Boolean(
    cloudReady && coachData?.onboardingProfile &&
    Object.keys(coachData.onboardingProfile).length > 0
  );
  const contextHash = createCoachContextHash(coachData || {});
  const cachedHash = dailyCoach?.contextHash;

  useLayoutEffect(() => {
    lifecycleRef.current.mounted = true;
    return () => {
      lifecycleRef.current.mounted = false;
      lifecycleRef.current.epoch += 1;
      manager.cancel();
    };
  }, [manager]);

  // Update the snapshot after every committed render, without restarting
  // the debounce merely because coachData has a new object identity.
  useLayoutEffect(() => {
    const previous = latestRef.current;
    if (previous && previous.ready !== ready) {
      lifecycleRef.current.epoch += 1;
      manager.cancel();
      setIsGenerating(false);
      setError("");
    }
    latestRef.current = {
      ready, coachData, contextHash, cachedHash, setAppData,
      workoutCompletedToday,
    };
  });

  const executeRefresh = useCallback(async (forceRefresh = false) => {
    const snapshot = latestRef.current;
    const lifecycle = lifecycleRef.current;
    if (!lifecycle.mounted || !snapshot?.ready) return;
    if (!forceRefresh && snapshot.cachedHash === snapshot.contextHash) return;

    const epoch = lifecycle.epoch;
    const requestHash = snapshot.contextHash;
    const request = { hash: requestHash, epoch };
    activeRef.current = request;

    const isCurrent = () => {
      const latest = latestRef.current;
      return lifecycleRef.current.mounted &&
        lifecycleRef.current.epoch === epoch &&
        latest?.ready && latest.contextHash === requestHash;
    };

    setIsGenerating(true);
    setError("");

    try {
      const insight = await generateDailyCoachInsight(snapshot.coachData);
      if (!isCurrent()) return;

      snapshot.setAppData((prev) => {
        // A queued React update can run after a newer context is committed.
        if (!isCurrent()) return prev;
        const memory = updateCoachMemory(prev, {
          ...insight,
          workoutCompletedToday:
            snapshot.coachData?.workoutCompletedToday ??
            snapshot.workoutCompletedToday ?? false,
        });

        return {
          ...prev,
          dailyCoach: { ...insight, contextHash: requestHash },
          ...memory,
        };
      });
    } catch (err) {
      if (!isCurrent()) return;
      console.error(err);
      setError(err?.message || "Unable to generate today's focus.");
    } finally {
      if (activeRef.current === request) activeRef.current = null;
      if (lifecycleRef.current.mounted && lifecycleRef.current.epoch === epoch) {
        setIsGenerating(false);
      }
    }
  }, []);

  const refresh = useCallback((forceRefresh = false) => {
    const latest = latestRef.current;
    if (!lifecycleRef.current.mounted || !latest?.ready) return;
    const active = activeRef.current;
    if (active?.hash === latest.contextHash &&
        active.epoch === lifecycleRef.current.epoch) {
      // A request for this exact context is already running.
      return;
    }
    if (!forceRefresh && latest.cachedHash === latest.contextHash) return;
    return manager.run(() => executeRefresh(Boolean(forceRefresh)));
  }, [manager, executeRefresh]);

  useEffect(() => {
    if (!ready || cachedHash === contextHash) {
      manager.cancel();
      return;
    }
    const active = activeRef.current;
    if (active?.hash === contextHash &&
        active.epoch === lifecycleRef.current.epoch) {
      manager.cancel();
      return;
    }
    manager.schedule(() => executeRefresh(false));
    return () => manager.cancel();
  }, [manager, executeRefresh, ready, contextHash, cachedHash]);

  return { isGenerating, error, refresh };
}
