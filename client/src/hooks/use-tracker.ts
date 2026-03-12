import { useState, useRef, useEffect, useCallback } from 'react';
import { RoutePoint } from '@shared/schema';
import { compressRouteForStorage } from "@/lib/route-compress";

export interface LapSplit {
  lapNumber: number;    // 1, 2, 3, ...
  lapTimeSeconds: number; // time for this specific km
  cumulativeSeconds: number; // total elapsed time at this km mark
}

// Accept only reasonably accurate points
const MAX_ACCEPTED_ACCURACY_M = 35;

// Reduce frequency of accepted points
const MIN_TIME_BETWEEN_POINTS_MS = 2000;     // accept at most every 2s
const MIN_DISTANCE_BETWEEN_POINTS_M = 5;     // or every 5m (whichever comes later)

// Reject unrealistic jumps
const MAX_JUMP_DISTANCE_M = 80;              // keep your current protection
const MAX_RUN_SPEED_MPS = 8;                 // ~28.8 km/h

// Reduce React re-renders (map + UI)
const UI_UPDATE_INTERVAL_MS = 500;           // update UI max 2 Hz

function haversine(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDebugTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export function useRunTracker() {
  const [isActive, setIsActive] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [route, setRoute] = useState<RoutePoint[]>([]);
  const [currentPosition, setCurrentPosition] = useState<[number, number] | null>(null);
  const [distance, setDistance] = useState(0);
  const [duration, setDuration] = useState(0);
  const [currentPace, setCurrentPace] = useState(0);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [lapSplits, setLapSplits] = useState<LapSplit[]>([]);

  const watchId = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pausedRef = useRef(false);
  const distanceRef = useRef(0);
  const routeRef = useRef<RoutePoint[]>([]);
  const startTimeRef = useRef<number>(0);
  const durationRef = useRef(0);
  const lastAcceptedTsRef = useRef<number>(0);
  const lastUiTsRef = useRef<number>(0);
  const mountedRef = useRef(true);
  const lastLapKmRef = useRef(0);
  const lastLapDurationRef = useRef(0);
  
  useEffect(() => { pausedRef.current = isPaused; }, [isPaused]);

  useEffect(() => {
    if (isActive && !isPaused) {
      timerRef.current = setInterval(() => {
        setDuration(d => {
          const next = d + 1;
          durationRef.current = next;
          return next;
        });
      }, 1000);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [isActive, isPaused]);

  const clearWatch = useCallback(() => {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
  }, []);

  const attachWatch = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGpsError('GPS is not supported on this device');
      return;
    }
    clearWatch();
    setGpsError(null);

    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (!mountedRef.current) return;

        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        const nowTs = pos.timestamp;

        // Throttle UI marker updates
        if (nowTs - lastUiTsRef.current >= UI_UPDATE_INTERVAL_MS) {
          lastUiTsRef.current = nowTs;
          setCurrentPosition([latitude, longitude]);
          setGpsError(null);
        }

        if (pausedRef.current) return;

        // Drop noisy points
        if (accuracy == null || accuracy > MAX_ACCEPTED_ACCURACY_M) return;

        const prev = routeRef.current;
        const last = prev.length > 0 ? prev[prev.length - 1] : null;

        if (last) {
          const dtMs = nowTs - last.timestamp;
          const dM = haversine(last.latitude, last.longitude, latitude, longitude);

          // Ignore GPS spikes
          if (dM > MAX_JUMP_DISTANCE_M) return;

          // Time + distance gate
          if (dtMs < MIN_TIME_BETWEEN_POINTS_MS && dM < MIN_DISTANCE_BETWEEN_POINTS_M) return;

          // Speed sanity check
          const computedSpeed = dtMs > 0 ? dM / (dtMs / 1000) : (speed ?? 0);
          if (computedSpeed > MAX_RUN_SPEED_MPS) return;

          distanceRef.current += dM;
          setDistance(distanceRef.current);

          // Lap split detection: check if we crossed a new km boundary
          const currentKm = Math.floor(distanceRef.current / 1000);
          if (currentKm > lastLapKmRef.current) {
            const cumulativeTime = durationRef.current;
            const lapTime = cumulativeTime - lastLapDurationRef.current;
            const newLap: LapSplit = {
              lapNumber: currentKm,
              lapTimeSeconds: lapTime,
              cumulativeSeconds: cumulativeTime,
            };
            lastLapKmRef.current = currentKm;
            lastLapDurationRef.current = cumulativeTime;
            setLapSplits(prev => [...prev, newLap]);

            const lapMin = Math.floor(lapTime / 60);
            const lapSec = lapTime % 60;
            console.debug(
              `[LAP ${currentKm}] 1km lap time: ${lapMin}:${lapSec.toString().padStart(2, '0')} | ` +
              `Total: ${formatDebugTime(cumulativeTime)} | Distance: ${(distanceRef.current / 1000).toFixed(2)} km`
            );
          }

          if (computedSpeed > 0.3) {
            setCurrentPace((1000 / computedSpeed) / 60);
          }
        }

        const point: RoutePoint = {
          latitude,
          longitude,
          timestamp: nowTs,
          accuracy,
          speed,
          heading,
        };

        routeRef.current = [...prev, point];

        // Throttle map polyline re-render
        if (nowTs - lastRouteUiTsRef.current >= UI_UPDATE_INTERVAL_MS) {
          lastRouteUiTsRef.current = nowTs;
          setRoute(routeRef.current);
        }
      },
      (err) => {
        if (!mountedRef.current) return;
        if (err.code === 1) setGpsError("Location access denied. Please enable GPS permissions.");
        else if (err.code === 2) setGpsError("GPS signal unavailable. Move to an open area.");
        else setGpsError("GPS timed out. Retrying...");
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    );
  }, [clearWatch]);

  const getRunData = useCallback(() => {
    const d = distanceRef.current;
    const r = compressRouteForStorage(routeRef.current);
    const dur = durationRef.current;
    return {
      startTime: new Date(startTimeRef.current),
      endTime: new Date(),
      duration: dur,
      distance: d,
      route: r,
      avgPace: d > 0 ? (dur / 60) / (d / 1000) : 0,
      status: 'completed' as const
    };
  }, []);

  const startRun = useCallback(() => {
    routeRef.current = [];
    distanceRef.current = 0;
    durationRef.current = 0;
    pausedRef.current = false;
    startTimeRef.current = Date.now();
    lastLapKmRef.current = 0;
    lastLapDurationRef.current = 0;
    setRoute([]);
    setDistance(0);
    setDuration(0);
    setCurrentPace(0);
    setLapSplits([]);
    setIsPaused(false);
    setIsActive(true);
    attachWatch();
  }, [attachWatch]);

  const pauseRun = useCallback(() => {
    setIsPaused(true);
    pausedRef.current = true;
    clearWatch();
  }, [clearWatch]);
  
  const resumeRun = useCallback(() => {
    setIsPaused(false);
    pausedRef.current = false;
    attachWatch();
  }, [attachWatch]);
  
  const stopRun = useCallback(() => {
    setIsActive(false);
    setIsPaused(false);
    clearWatch();
    if (timerRef.current) clearInterval(timerRef.current);
    return getRunData();
  }, [clearWatch, getRunData]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearWatch();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [clearWatch]);

  return {
    isActive, isPaused, distance, duration,
    currentPace, route, currentPosition, gpsError, lapSplits,
    startRun, pauseRun, resumeRun, stopRun, getRunData
  };
}
