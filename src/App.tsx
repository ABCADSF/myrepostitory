import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Settings, Sparkles, Trash2 } from 'lucide-react';
import { CodeExplorer } from './components/CodeExplorer';
import { SettingsModal } from './components/SettingsModal';
import {
  ViewfinderCanvas,
  ViewfinderHandle,
} from './components/ViewfinderCanvas';
import {
  calculateDistanceBetween,
  computeInclinationFromGravity,
  computeSlopePercent,
  formatMeasurement,
  GroundPoint,
  MeasurementRecord,
  projectGroundPoint,
  shortestAngleDiffDeg,
} from './utils/measurement';

type ActiveTab = 'meter' | 'code';

interface AiDistanceEstimate {
  subject: string;
  distanceMeters: number;
  distanceCm: number;
  estimatedSubjectHeightCm: number;
  confidence: string;
  explanation: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('meter');
  const [phoneHeightCm, setPhoneHeightCm] = useState(140);
  const [focalLengthMm, setFocalLengthMm] = useState(26);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [tiltFromNadirDeg, setTiltFromNadirDeg] = useState(55);
  const [rollDeg, setRollDeg] = useState(0);
  const [pitchTareOffsetDeg, setPitchTareOffsetDeg] = useState(0);
  const [azimuthDeg, setAzimuthDeg] = useState(0);

  const [accelerometerActive, setAccelerometerActive] = useState(false);
  const [sensorNotice, setSensorNotice] = useState<string | null>(null);
  const motionReceivedRef = useRef(false);

  const [pointA, setPointA] = useState<GroundPoint | null>(null);
  const [pointB, setPointB] = useState<GroundPoint | null>(null);
  const [history, setHistory] = useState<MeasurementRecord[]>([]);

  const viewfinderRef = useRef<ViewfinderHandle | null>(null);
  const [photoSrc, setPhotoSrc] = useState<string | null>(null);
  const [aiEstimate, setAiEstimate] = useState<AiDistanceEstimate | null>(null);
  const [isEstimatingAi, setIsEstimatingAi] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiNeedsNewTab, setAiNeedsNewTab] = useState(false);

  // Obsługa rzeczywistego akcelerometru telefonu w przeglądarce (DeviceMotionEvent + DeviceOrientationEvent)
  useEffect(() => {
    if (!accelerometerActive) {
      setSensorNotice(null);
      return;
    }

    motionReceivedRef.current = false;
    let smoothedTilt = tiltFromNadirDeg;
    let smoothedRoll = rollDeg;

    const handleMotion = (event: DeviceMotionEvent) => {
      const acc = event.accelerationIncludingGravity;
      if (!acc || acc.x === null || acc.y === null || acc.z === null) return;

      const inc = computeInclinationFromGravity(acc.x, acc.y, acc.z);
      if (!inc) return;

      motionReceivedRef.current = true;
      setSensorNotice(null);

      const alpha = 0.22;
      smoothedTilt += alpha * (inc.tiltFromNadirDeg - smoothedTilt);
      smoothedRoll += alpha * (inc.rollDeg - smoothedRoll);

      setTiltFromNadirDeg(Number(smoothedTilt.toFixed(1)));
      setRollDeg(Number(smoothedRoll.toFixed(1)));
    };

    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
        motionReceivedRef.current = true;
        setAzimuthDeg((360 - event.alpha) % 360);
      }
    };

    window.addEventListener('devicemotion', handleMotion);
    window.addEventListener('deviceorientation', handleOrientation);

    const timer = window.setTimeout(() => {
      if (!motionReceivedRef.current) {
        setSensorNotice('Brak sprzętowego akcelerometru w tym urządzeniu — użyj suwaków lub przeciągnij podgląd.');
      }
    }, 1200);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('devicemotion', handleMotion);
      window.removeEventListener('deviceorientation', handleOrientation);
    };
  }, [accelerometerActive]);

  const handleToggleAccelerometer = async () => {
    if (accelerometerActive) {
      setAccelerometerActive(false);
      return;
    }

    const maybeDeviceMotion = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof maybeDeviceMotion?.requestPermission === 'function') {
      try {
        const res = await maybeDeviceMotion.requestPermission();
        if (res !== 'granted') {
          setSensorNotice('Odmówiono dostępu do czujników ruchu.');
          return;
        }
      } catch {
        setSensorNotice('Nie udało się uzyskać dostępu do akcelerometru.');
        return;
      }
    }

    setAccelerometerActive(true);
  };

  const pitchFromHorizonDeg = 90 - tiltFromNadirDeg;
  const relativePitchDeg = pitchFromHorizonDeg - pitchTareOffsetDeg;
  const relativeSlopePct = computeSlopePercent(relativePitchDeg);

  const liveAimPoint = useMemo(
    () => projectGroundPoint(phoneHeightCm, tiltFromNadirDeg, azimuthDeg),
    [phoneHeightCm, tiltFromNadirDeg, azimuthDeg]
  );

  const activeDistanceMeters = useMemo(() => {
    if (pointA && pointB) {
      return calculateDistanceBetween(pointA, pointB);
    }
    if (pointA && liveAimPoint) {
      return calculateDistanceBetween(pointA, liveAimPoint);
    }
    return null;
  }, [pointA, pointB, liveAimPoint]);

  const formattedDistance = useMemo(
    () => (activeDistanceMeters !== null ? formatMeasurement(activeDistanceMeters) : null),
    [activeDistanceMeters]
  );

  const deltaAzimuth = useMemo(() => {
    if (!pointA) return 0;
    const target = pointB ?? liveAimPoint;
    if (!target) return 0;
    return shortestAngleDiffDeg(pointA.azimuthDeg, target.azimuthDeg);
  }, [pointA, pointB, liveAimPoint]);

  const handleAddPoint = () => {
    if (!liveAimPoint) return;
    if (!pointA) {
      setPointA(liveAimPoint);
      setPointB(null);
      return;
    }
    if (!pointB) {
      setPointB(liveAimPoint);
      const dist = calculateDistanceBetween(pointA, liveAimPoint);
      const fmt = formatMeasurement(dist);
      const record: MeasurementRecord = {
        id: `${Date.now()}`,
        label: `Pomiar #${history.length + 1}`,
        distanceMeters: dist,
        distanceCm: fmt.cmValue,
        deltaAzimuthDeg: shortestAngleDiffDeg(pointA.azimuthDeg, liveAimPoint.azimuthDeg),
        createdAt: new Date().toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      };
      setHistory((prev) => [record, ...prev].slice(0, 8));
      return;
    }
    setPointA(liveAimPoint);
    setPointB(null);
  };

  const handleReset = () => {
    setPointA(null);
    setPointB(null);
  };

  const handleToggleTare = () => {
    if (Math.abs(pitchTareOffsetDeg) > 0.05) {
      setPitchTareOffsetDeg(0);
    } else {
      setPitchTareOffsetDeg(pitchFromHorizonDeg);
    }
  };

  const runAiEstimation = async () => {
    // Próba odblokowania ciasteczek sesyjnych w ramce iframe (Firefox Enhanced Tracking Protection)
    if (typeof window !== 'undefined' && window.self !== window.top && typeof document.requestStorageAccess === 'function') {
      try {
        await document.requestStorageAccess();
      } catch {
        // Jeśli przeglądarka zablokuje Storage Access, obsłużymy przekierowanie poniżej
      }
    }

    const captured = await viewfinderRef.current?.captureFrameBase64();
    if (!captured) {
      viewfinderRef.current?.enableCamera();
      setAiNeedsNewTab(false);
      setAiError('Najpierw włącz kamerę (lub wgraj zdjęcie), a następnie kliknij „Zmierz AI”, aby zmierzyć odległość.');
      return;
    }

    setIsEstimatingAi(true);
    setAiError(null);
    setAiNeedsNewTab(false);
    try {
      const response = await fetch('/api/estimate-distance', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          imageBase64: captured.base64,
          mimeType: captured.mimeType,
          focalLengthMm,
          phoneHeightCm,
          pitchDeg: relativePitchDeg,
        }),
      });
      const rawText = await response.text();
      const contentType = response.headers.get('content-type') ?? '';
      let data: Partial<AiDistanceEstimate> & { error?: string } = {};
      if (rawText) {
        try {
          data = JSON.parse(rawText) as Partial<AiDistanceEstimate> & { error?: string };
        } catch {
          const looksLikeHtml = rawText.trimStart().startsWith('<') || contentType.includes('text/html');
          if (looksLikeHtml) {
            const isAppIndexHtml = rawText.includes('Miernik Odległości') || rawText.includes('/src/main.tsx');
            setAiNeedsNewTab(true);
            if (isAppIndexHtml) {
              throw new Error(
                'Ten adres działa bez serwera API (serwer zwrócił index.html zamiast /api/estimate-distance). Otwórz podgląd roboczy aplikacji (ais-dev) lub opublikuj ją ponownie.'
              );
            }
            throw new Error(
              'Firefox lub ustawienia prywatności zablokowały ciasteczko sesyjne w ramce podglądu. Kliknij przycisk poniżej, aby otworzyć aplikację bezpośrednio w nowej karcie.'
            );
          }
          throw new Error(`Serwer zwrócił nieprawidłowy format odpowiedzi (HTTP ${response.status}).`);
        }
      }
      if (!response.ok) {
        throw new Error(data.error || `Błąd serwera (${response.status}) podczas analizy obrazu AI.`);
      }
      if (typeof data.distanceMeters !== 'number' || !Number.isFinite(data.distanceMeters)) {
        throw new Error('Brak poprawnego wyniku odległości w odpowiedzi serwera. Odśwież stronę (F5) i spróbuj ponownie.');
      }
      setAiEstimate(data as AiDistanceEstimate);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Nie udało się połączyć z usługą AI.');
    } finally {
      setIsEstimatingAi(false);
    }
  };

  const aiDistanceLabel = aiEstimate
    ? `${aiEstimate.distanceMeters.toFixed(2)} m (${aiEstimate.subject})`
    : null;

  return (
    <div className="min-h-screen flex flex-col bg-black text-white">
      {/* Górny pasek nawigacji (3 strefy, styl iOS dark) */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-black/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('meter');
            }}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Miarka
          </a>

          <nav className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium" aria-label="Nawigacja główna">
            <button
              type="button"
              onClick={() => setActiveTab('meter')}
              className={`py-1.5 border-b-2 whitespace-nowrap shrink-0 ${
                activeTab === 'meter'
                  ? 'border-[#FFD60A] text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              Miernik
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('code')}
              className={`py-1.5 border-b-2 whitespace-nowrap shrink-0 ${
                activeTab === 'code'
                  ? 'border-[#FFD60A] text-white'
                  : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              Kod Kotlin
            </button>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              aria-label="Ustawienia"
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 min-h-[40px] text-xs font-semibold rounded-full bg-[#1C1C1E] text-white border border-white/15 hover:bg-[#2C2C2E] whitespace-nowrap shrink-0"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">H: {phoneHeightCm} cm</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-5 sm:py-7">
        {activeTab === 'meter' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Główna kolumna: Wizjer iPhone Miarka */}
            <div className="lg:col-span-8 space-y-4">
              <ViewfinderCanvas
                ref={viewfinderRef}
                phoneHeightCm={phoneHeightCm}
                focalLengthMm={focalLengthMm}
                tiltFromNadirDeg={tiltFromNadirDeg}
                pitchFromHorizonDeg={relativePitchDeg}
                rollDeg={rollDeg}
                azimuthDeg={azimuthDeg}
                onAimChange={(nextTilt, nextAz) => {
                  setTiltFromNadirDeg(nextTilt);
                  setAzimuthDeg(nextAz);
                }}
                pointA={pointA}
                pointB={pointB}
                liveAimPoint={liveAimPoint}
                onAddPoint={handleAddPoint}
                onReset={handleReset}
                onEstimateWithAi={() => void runAiEstimation()}
                isEstimatingAi={isEstimatingAi}
                accelerometerActive={accelerometerActive}
                onToggleAccelerometer={() => void handleToggleAccelerometer()}
                sensorNotice={sensorNotice}
                photoSrc={photoSrc}
                onPhotoSrcChange={(src) => {
                  setPhotoSrc(src);
                  if (!src) setAiEstimate(null);
                }}
                aiDistanceLabel={aiDistanceLabel}
              />

              {/* Dyskretna regulacja kątów dla testów na komputerze */}
              <div className="rounded-3xl border border-white/10 bg-[#1C1C1E] p-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <label htmlFor="aim-tilt-slider" className="text-zinc-400">
                        Nachylenie (od pionu)
                      </label>
                      <span className="font-mono-num font-semibold text-white">{tiltFromNadirDeg.toFixed(1)}°</span>
                    </div>
                    <input
                      id="aim-tilt-slider"
                      type="range"
                      min={5}
                      max={88}
                      step={0.5}
                      value={tiltFromNadirDeg}
                      onChange={(e) => setTiltFromNadirDeg(Number(e.target.value))}
                      className="w-full accent-[#FFD60A] cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <label htmlFor="aim-roll-slider" className="text-zinc-400">
                        Poziomica (Roll)
                      </label>
                      <span className="font-mono-num font-semibold text-white">{rollDeg.toFixed(1)}°</span>
                    </div>
                    <input
                      id="aim-roll-slider"
                      type="range"
                      min={-30}
                      max={30}
                      step={0.5}
                      value={rollDeg}
                      onChange={(e) => setRollDeg(Number(e.target.value))}
                      className="w-full accent-[#30D158] cursor-pointer"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <label htmlFor="aim-az-slider" className="text-zinc-400">
                        Obrót w poziomie
                      </label>
                      <span className="font-mono-num font-semibold text-white">{azimuthDeg.toFixed(0)}°</span>
                    </div>
                    <input
                      id="aim-az-slider"
                      type="range"
                      min={0}
                      max={359}
                      step={1}
                      value={azimuthDeg}
                      onChange={(e) => setAzimuthDeg(Number(e.target.value))}
                      className="w-full accent-[#FFD60A] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Prawa kolumna: AI Estymacja Odległości + Wynik A→B + Poziomica + Historia */}
            <div className="lg:col-span-4 space-y-4">
              {/* Karta Pomiar AI (z obrazu kamery) */}
              <section className="rounded-3xl border border-white/10 bg-[#1C1C1E] p-5 space-y-3" aria-label="Szacowanie odległości AI">
                <div>
                  <h2 className="text-sm font-semibold text-white">Odległość z kamery (AI)</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Skieruj kamerę na osobę lub obiekt i zmierz dystans z obrazu bez podawania wysokości.
                  </p>
                </div>

                {aiEstimate ? (
                  <div className="rounded-2xl bg-[#2C2C2E] p-4 space-y-2" data-testid="ai-estimate-result">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-[#FFD60A]">{aiEstimate.subject}</span>
                      <span className="text-[11px] text-zinc-400">Pewność: {aiEstimate.confidence}</span>
                    </div>
                    <div className="flex items-baseline gap-2.5">
                      <span className="font-mono-num text-3xl font-bold text-white">
                        {aiEstimate.distanceMeters.toFixed(2)} m
                      </span>
                      <span className="font-mono-num text-sm text-zinc-300">
                        ({aiEstimate.distanceCm} cm)
                      </span>
                    </div>
                    <p className="text-xs text-zinc-300 leading-relaxed">{aiEstimate.explanation}</p>
                  </div>
                ) : aiError ? (
                  <div
                    data-testid="ai-error"
                    className="rounded-2xl bg-amber-500/15 border border-amber-500/40 p-3 text-xs text-amber-200 leading-relaxed break-words overflow-hidden space-y-2.5"
                  >
                    <p>{aiError}</p>
                    {aiNeedsNewTab && (
                      <a
                        href={typeof window !== 'undefined' ? window.location.href : '/'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-1.5 w-full px-3 py-2 min-h-[38px] rounded-xl bg-white text-black font-semibold hover:bg-zinc-200"
                      >
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Otwórz aplikację w nowej karcie</span>
                      </a>
                    )}
                  </div>
                ) : null}

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => void runAiEstimation()}
                    disabled={isEstimatingAi}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-2xl bg-[#FFD60A] text-black text-xs font-bold hover:bg-[#FFE042] disabled:opacity-60 whitespace-nowrap"
                  >
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                    <span>{isEstimatingAi ? 'Analizuję obraz z kamery...' : 'Analizuj z kamery'}</span>
                  </button>
                </div>
              </section>

              {/* Karta Odległość A -> B */}
              <section className="rounded-3xl border border-white/10 bg-[#1C1C1E] p-5" aria-label="Wynik pomiaru">
                <div className="text-xs font-medium text-zinc-400">
                  {pointB
                    ? 'Zmierzona odległość (A → B)'
                    : pointA
                    ? 'Odległość na żywo (A → celownik)'
                    : 'Dystans od telefonu do celu'}
                </div>

                {formattedDistance ? (
                  <div className="mt-2">
                    <div
                      className="font-mono-num text-4xl font-bold tracking-tight text-[#FFD60A]"
                      data-testid="distance-meters"
                    >
                      {formattedDistance.metersLabel}
                    </div>
                    <div
                      className="font-mono-num text-base font-semibold text-zinc-300 mt-1"
                      data-testid="distance-cm"
                    >
                      {formattedDistance.cmLabel}
                    </div>
                  </div>
                ) : liveAimPoint ? (
                  <div className="mt-2">
                    <div className="font-mono-num text-3xl font-bold tracking-tight text-white">
                      {formatMeasurement(liveAimPoint.horizontalDistanceMeters).metersLabel}
                    </div>
                    <div className="font-mono-num text-xs text-zinc-400 mt-1">
                      {formatMeasurement(liveAimPoint.horizontalDistanceMeters).cmLabel} przy H = {phoneHeightCm} cm · Naciśnij +
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 text-sm font-medium text-[#FFD60A]">
                    Skieruj celownik niżej, aby zmierzyć punkt na podłożu.
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 pt-4 mt-4 border-t border-white/10 text-xs">
                  <div>
                    <div className="text-zinc-400">Punkt A</div>
                    <div className="font-mono-num font-semibold text-white mt-0.5">
                      {pointA ? `${pointA.horizontalDistanceMeters.toFixed(2)} m · ${pointA.azimuthDeg.toFixed(0)}°` : 'Nieustawiony'}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-400">{pointB ? 'Punkt B' : 'Kąt A → cel'}</div>
                    <div className="font-mono-num font-semibold text-white mt-0.5">
                      {pointB
                        ? `${pointB.horizontalDistanceMeters.toFixed(2)} m · ${pointB.azimuthDeg.toFixed(0)}°`
                        : pointA
                        ? `${deltaAzimuth.toFixed(1)}°`
                        : 'Oczekuje na A'}
                    </div>
                  </div>
                </div>
              </section>

              {/* Karta Nachylenia z Akcelerometru */}
              <section className="rounded-3xl border border-white/10 bg-[#1C1C1E] p-5 space-y-3" aria-label="Nachylenie z akcelerometru">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-white">Nachylenie (Akcelerometr)</h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      {Math.abs(pitchTareOffsetDeg) > 0.05
                        ? `Względne (offset ${pitchTareOffsetDeg.toFixed(1)}°)`
                        : 'Kąt od poziomu i spadek'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleTare}
                    className={`px-3 py-1.5 min-h-[34px] rounded-full text-xs font-semibold whitespace-nowrap ${
                      Math.abs(pitchTareOffsetDeg) > 0.05
                        ? 'bg-[#FFD60A] text-black'
                        : 'bg-[#2C2C2E] text-white hover:bg-[#3A3A3C]'
                    }`}
                  >
                    {Math.abs(pitchTareOffsetDeg) > 0.05 ? 'Reset 0°' : 'Taruj 0°'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="p-2.5 rounded-2xl bg-[#2C2C2E]">
                    <div className="text-[11px] text-zinc-400">Kąt</div>
                    <div className="font-mono-num text-base font-bold text-white mt-0.5" data-testid="inclination-deg">
                      {relativePitchDeg.toFixed(1)}°
                    </div>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-[#2C2C2E]">
                    <div className="text-[11px] text-zinc-400">Spadek</div>
                    <div className="font-mono-num text-base font-bold text-white mt-0.5" data-testid="inclination-slope">
                      {relativeSlopePct.toFixed(0)}%
                    </div>
                  </div>
                  <div className="p-2.5 rounded-2xl bg-[#2C2C2E]">
                    <div className="text-[11px] text-zinc-400">Poziomica</div>
                    <div
                      className={`font-mono-num text-base font-bold mt-0.5 ${
                        Math.abs(rollDeg) <= 2 ? 'text-[#30D158]' : 'text-white'
                      }`}
                      data-testid="inclination-roll"
                    >
                      {rollDeg.toFixed(1)}°
                    </div>
                  </div>
                </div>
              </section>

              {/* Historia pomiarów */}
              <section className="rounded-3xl border border-white/10 bg-[#1C1C1E] p-5" aria-label="Historia pomiarów">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm font-semibold text-white">Pomiary</h2>
                  {history.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setHistory([])}
                      className="text-xs text-zinc-400 hover:text-white"
                    >
                      Wyczyść
                    </button>
                  )}
                </div>

                {history.length === 0 ? (
                  <p className="text-xs text-zinc-400">
                    Naciśnij +, aby oznaczyć Punkt A i Punkt B na ekranie kamery.
                  </p>
                ) : (
                  <ul className="divide-y divide-white/10">
                    {history.map((item) => (
                      <li key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-medium text-white">{item.label}</div>
                          <div className="text-zinc-400">
                            {item.createdAt} · Δ {item.deltaAzimuthDeg.toFixed(0)}°
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono-num font-semibold text-[#FFD60A]">
                            {item.distanceMeters.toFixed(2)} m ({item.distanceCm} cm)
                          </span>
                          <button
                            type="button"
                            aria-label={`Usuń ${item.label}`}
                            onClick={() => setHistory((prev) => prev.filter((r) => r.id !== item.id))}
                            className="p-1.5 text-zinc-400 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        ) : (
          <CodeExplorer />
        )}
      </main>

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        phoneHeightCm={phoneHeightCm}
        onPhoneHeightChange={setPhoneHeightCm}
        focalLengthMm={focalLengthMm}
        onFocalLengthChange={setFocalLengthMm}
      />
    </div>
  );
}
