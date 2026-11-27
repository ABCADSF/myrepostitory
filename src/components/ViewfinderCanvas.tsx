import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Activity, Camera, ImagePlus, Plus, RotateCcw, Sparkles } from 'lucide-react';
import {
  calculateDistanceBetween,
  formatMeasurement,
  GroundPoint,
  isAimValidForGround,
  projectWorldPointToScreen,
} from '../utils/measurement';

export interface ViewfinderHandle {
  captureFrameBase64: () => Promise<{ base64: string; mimeType: 'image/jpeg' } | null>;
  enableCamera: () => void;
}

interface ViewfinderCanvasProps {
  phoneHeightCm: number;
  focalLengthMm: number;
  tiltFromNadirDeg: number;
  pitchFromHorizonDeg: number;
  rollDeg: number;
  azimuthDeg: number;
  onAimChange: (tiltDeg: number, azimuthDeg: number) => void;
  pointA: GroundPoint | null;
  pointB: GroundPoint | null;
  liveAimPoint: GroundPoint | null;
  onAddPoint: () => void;
  onReset: () => void;
  onEstimateWithAi: () => void;
  isEstimatingAi: boolean;
  accelerometerActive: boolean;
  onToggleAccelerometer: () => void;
  sensorNotice: string | null;
  photoSrc: string | null;
  onPhotoSrcChange: (src: string | null) => void;
  aiDistanceLabel: string | null;
}

export const ViewfinderCanvas = forwardRef<ViewfinderHandle, ViewfinderCanvasProps>(
  (
    {
      phoneHeightCm,
      focalLengthMm,
      tiltFromNadirDeg,
      pitchFromHorizonDeg,
      rollDeg,
      azimuthDeg,
      onAimChange,
      pointA,
      pointB,
      liveAimPoint,
      onAddPoint,
      onReset,
      onEstimateWithAi,
      isEstimatingAi,
      accelerometerActive,
      onToggleAccelerometer,
      sensorNotice,
      photoSrc,
      onPhotoSrcChange,
      aiDistanceLabel,
    },
    ref
  ) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const photoImgRef = useRef<HTMLImageElement | null>(null);
    const fileInputRef = useRef<HTMLInputElement | null>(null);

    const [cameraActive, setCameraActive] = useState(
      () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
    );
    const [cameraError, setCameraError] = useState<string | null>(null);
    const silentCameraAttemptRef = useRef(true);
    const [isDragging, setIsDragging] = useState(false);
    const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
    const dragStartRef = useRef<{ x: number; y: number; tilt: number; az: number } | null>(null);

    const aimValid = isAimValidForGround(tiltFromNadirDeg);

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const updateSize = () => {
        const rect = container.getBoundingClientRect();
        const w = Math.max(300, Math.floor(rect.width));
        const h = Math.max(280, Math.floor(rect.height));
        setViewportSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      };

      updateSize();
      const observer = new ResizeObserver(updateSize);
      observer.observe(container);
      return () => observer.disconnect();
    }, []);

    // Udostępnia zrzut aktualnego kadru wyłącznie z kamery na żywo lub wgranego zdjęcia dla Gemini AI
    useImperativeHandle(ref, () => ({
      enableCamera: () => {
        silentCameraAttemptRef.current = false;
        onPhotoSrcChange(null);
        setCameraError(null);
        setCameraActive(true);
      },
      captureFrameBase64: async () => {
        const video = videoRef.current;
        const img = photoImgRef.current;

        const offscreen = document.createElement('canvas');
        let sourceWidth = 960;
        let sourceHeight = 720;

        if (cameraActive && video && video.videoWidth > 0 && video.videoHeight > 0) {
          sourceWidth = Math.min(960, video.videoWidth);
          sourceHeight = Math.round((video.videoHeight / video.videoWidth) * sourceWidth);
          offscreen.width = sourceWidth;
          offscreen.height = sourceHeight;
          const ctx = offscreen.getContext('2d');
          if (!ctx) return null;
          ctx.drawImage(video, 0, 0, sourceWidth, sourceHeight);
        } else if (photoSrc && img && img.complete && img.naturalWidth > 0) {
          sourceWidth = Math.min(960, img.naturalWidth);
          sourceHeight = Math.round((img.naturalHeight / img.naturalWidth) * sourceWidth);
          offscreen.width = sourceWidth;
          offscreen.height = sourceHeight;
          const ctx = offscreen.getContext('2d');
          if (!ctx) return null;
          ctx.drawImage(img, 0, 0, sourceWidth, sourceHeight);
        } else {
          return null;
        }

        const dataUrl = offscreen.toDataURL('image/jpeg', 0.8);
        const base64 = dataUrl.split(',')[1] ?? '';
        if (!base64) return null;
        return { base64, mimeType: 'image/jpeg' };
      },
    }));

    // Obsługa kamery na żywo (getUserMedia)
    useEffect(() => {
      let stream: MediaStream | null = null;
      let cancelled = false;

      async function startCamera() {
        if (!cameraActive) {
          if (videoRef.current) {
            videoRef.current.srcObject = null;
          }
          return;
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          if (!silentCameraAttemptRef.current) {
            setCameraError('Brak dostępu do kamery w tej przeglądarce.');
          }
          setCameraActive(false);
          return;
        }
        try {
          setCameraError(null);
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
          }
        } catch {
          if (!silentCameraAttemptRef.current) {
            setCameraError('Brak dostępu do kamery. Sprawdź uprawnienia w przeglądarce lub wgraj zdjęcie.');
          }
          setCameraActive(false);
        } finally {
          silentCameraAttemptRef.current = false;
        }
      }

      startCamera();

      return () => {
        cancelled = true;
        if (stream) {
          stream.getTracks().forEach((t) => t.stop());
        }
      };
    }, [cameraActive]);

    // Obsługa strzałek klawiatury
    useEffect(() => {
      const handleKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
          return;
        }
        const step = e.shiftKey ? 4 : 1.5;
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          onAimChange(Math.min(88, tiltFromNadirDeg + step), azimuthDeg);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          onAimChange(Math.max(5, tiltFromNadirDeg - step), azimuthDeg);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onAimChange(tiltFromNadirDeg, (azimuthDeg - step + 360) % 360);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          onAimChange(tiltFromNadirDeg, (azimuthDeg + step) % 360);
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }, [tiltFromNadirDeg, azimuthDeg, onAimChange]);

    // Renderowanie nakładki w stylu iPhone Miarka (siatka lub wideo/zdjęcie + żółta linia + biała pigułka + celownik)
    useEffect(() => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const rect = container.getBoundingClientRect();
      const width = viewportSize.width || Math.max(300, Math.floor(rect.width));
      const height = viewportSize.height || Math.max(280, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // 1. Siatka podłogi 3D (gdy ani kamera na żywo, ani zdjęcie nie jest włączone)
      if (!cameraActive && !photoSrc) {
        const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
        bgGrad.addColorStop(0, '#09090B');
        bgGrad.addColorStop(0.55, '#141417');
        bgGrad.addColorStop(1, '#050506');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, width, height);

        ctx.lineWidth = 1;
        const gridRange = 8;
        const step = 1.0;

        const drawFloorSegment = (x1: number, z1: number, x2: number, z2: number, major: boolean) => {
          const p1 = projectWorldPointToScreen(
            { xMeters: x1, zMeters: z1 },
            phoneHeightCm,
            tiltFromNadirDeg,
            azimuthDeg,
            focalLengthMm,
            width,
            height
          );
          const p2 = projectWorldPointToScreen(
            { xMeters: x2, zMeters: z2 },
            phoneHeightCm,
            tiltFromNadirDeg,
            azimuthDeg,
            focalLengthMm,
            width,
            height
          );
          if (!p1.inFront || !p2.inFront) return;
          ctx.strokeStyle = major ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.08)';
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p2.x, p2.y);
          ctx.stroke();
        };

        for (let gx = -gridRange; gx <= gridRange; gx += step) {
          for (let gz = -gridRange; gz < gridRange; gz += 1) {
            drawFloorSegment(gx, gz, gx, gz + 1, gx === 0);
          }
        }
        for (let gz = -gridRange; gz <= gridRange; gz += step) {
          for (let gx = -gridRange; gx < gridRange; gx += 1) {
            drawFloorSegment(gx, gz, gx + 1, gz, gz === 0);
          }
        }
      }

      // 2. Linia pomiarowa w stylu Apple Miarka (#FFD60A żółty + biała kapsułka wyniku)
      const screenA = pointA
        ? projectWorldPointToScreen(pointA, phoneHeightCm, tiltFromNadirDeg, azimuthDeg, focalLengthMm, width, height)
        : null;
      const targetPoint = pointB ?? liveAimPoint;
      const screenTarget = targetPoint
        ? projectWorldPointToScreen(targetPoint, phoneHeightCm, tiltFromNadirDeg, azimuthDeg, focalLengthMm, width, height)
        : null;

      if (pointA && targetPoint && screenA?.inFront && screenTarget?.inFront) {
        ctx.save();
        ctx.strokeStyle = pointB ? '#FFFFFF' : '#FFD60A';
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        if (!pointB) {
          ctx.setLineDash([7, 7]);
        }
        ctx.beginPath();
        ctx.moveTo(screenA.x, screenA.y);
        ctx.lineTo(screenTarget.x, screenTarget.y);
        ctx.stroke();
        ctx.restore();

        const segDist = calculateDistanceBetween(pointA, targetPoint);
        const { metersLabel, cmLabel } = formatMeasurement(segDist);
        const midX = (screenA.x + screenTarget.x) / 2;
        const midY = (screenA.y + screenTarget.y) / 2;
        const badgeText = segDist < 1 ? cmLabel : metersLabel;

        ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
        const textWidth = ctx.measureText(badgeText).width;
        const boxW = textWidth + 22;
        const boxH = 30;
        const badgeCenterY = Math.min(midY, screenTarget.y - 44) - boxH / 2;
        const clampedBadgeY = Math.max(82 + boxH / 2, badgeCenterY);

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.roundRect(midX - boxW / 2, clampedBadgeY - boxH / 2, boxW, boxH, 15);
        ctx.fill();

        ctx.fillStyle = '#09090B';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, midX, clampedBadgeY);
      }

      // 3. Okrągłe punkty końcowe (styl iPhone Miarka)
      const drawAppleEndpoint = (screen: { x: number; y: number; inFront: boolean } | null, isActiveYellow: boolean) => {
        if (!screen || !screen.inFront) return;
        ctx.save();
        ctx.fillStyle = isActiveYellow ? '#FFD60A' : '#FFFFFF';
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(screen.x, screen.y, 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      };

      drawAppleEndpoint(screenA, !pointB);
      if (pointB) {
        drawAppleEndpoint(screenTarget, false);
      }

      // 4. Charakterystyczny celownik iPhone Miarka (czyste białe koło + kropka w środku + poziomica)
      const cx = width / 2;
      const cy = height / 2;
      const reticleColor = pointA && !pointB ? '#FFD60A' : '#FFFFFF';
      const outerR = 24;

      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.stroke();

      // Wskaźnik przechyłu bocznego z akcelerometru (Apple zielony gdy równo)
      const clampedRollRad = (Math.max(-45, Math.min(45, -rollDeg)) * Math.PI) / 180;
      const levelColor = Math.abs(rollDeg) <= 2 ? '#30D158' : 'rgba(255, 255, 255, 0.5)';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(clampedRollRad);
      ctx.strokeStyle = levelColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-(outerR + 20), 0);
      ctx.lineTo(-(outerR + 8), 0);
      ctx.moveTo(outerR + 8, 0);
      ctx.lineTo(outerR + 20, 0);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = reticleColor;
      ctx.beginPath();
      ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      ctx.fill();

      // Kapsułka z wynikiem AI lub dystansem na żywo tuż pod celownikiem
      const hudLabel = aiDistanceLabel
        ? `AI: ${aiDistanceLabel}`
        : !pointA && liveAimPoint
        ? `${liveAimPoint.horizontalDistanceMeters.toFixed(2)} m · ${pitchFromHorizonDeg.toFixed(1)}°`
        : `${pitchFromHorizonDeg.toFixed(1)}°`;
      ctx.font = '600 12px "JetBrains Mono", monospace';
      const hudW = ctx.measureText(hudLabel).width + 18;
      const hudY = cy + outerR + 26;
      ctx.fillStyle = aiDistanceLabel ? 'rgba(255, 214, 10, 0.95)' : 'rgba(18, 18, 20, 0.78)';
      ctx.beginPath();
      ctx.roundRect(cx - hudW / 2, hudY - 13, hudW, 26, 13);
      ctx.fill();
      ctx.fillStyle = aiDistanceLabel ? '#000000' : '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(hudLabel, cx, hudY);

      ctx.restore();
      ctx.restore();
    }, [
      phoneHeightCm,
      focalLengthMm,
      tiltFromNadirDeg,
      pitchFromHorizonDeg,
      rollDeg,
      azimuthDeg,
      pointA,
      pointB,
      liveAimPoint,
      cameraActive,
      photoSrc,
      aiDistanceLabel,
      viewportSize,
    ]);

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if ((e.target as HTMLElement | null)?.closest('button, input, a')) {
        return;
      }
      setIsDragging(true);
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        tilt: tiltFromNadirDeg,
        az: azimuthDeg,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDragging || !dragStartRef.current) return;
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      const nextAz = (dragStartRef.current.az - dx * 0.18 + 360) % 360;
      const nextTilt = Math.max(5, Math.min(88, dragStartRef.current.tilt + dy * 0.16));
      onAimChange(nextTilt, nextAz);
    };

    const handlePointerUp = () => {
      setIsDragging(false);
      dragStartRef.current = null;
    };

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setCameraActive(false);
          onPhotoSrcChange(reader.result);
        }
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    };

    const noticeText = !aimValid && !photoSrc && !cameraActive
      ? 'Skieruj celownik niżej, aby wyznaczyć punkt na podłożu'
      : cameraError ?? sensorNotice;

    return (
      <div
        ref={containerRef}
        className={`relative w-full h-[460px] sm:h-[540px] lg:h-[600px] rounded-[28px] overflow-hidden select-none bg-black border border-white/10 shadow-2xl ${
          isDragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        data-testid="viewfinder-viewport"
        data-aim-valid={aimValid ? 'true' : 'false'}
        data-has-a={pointA ? 'true' : 'false'}
        data-has-b={pointB ? 'true' : 'false'}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleFileUpload}
        />

        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
        />

        {photoSrc && !cameraActive && (
          <img
            ref={photoImgRef}
            src={photoSrc}
            alt="Podgląd kadru do pomiaru odległości"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}

        <canvas
          ref={canvasRef}
          data-testid="viewfinder-canvas"
          className="absolute inset-0 w-full h-full"
        />

        {/* Górny pasek w stylu iPhone Miarka */}
        <div className="absolute top-0 inset-x-0 flex items-center justify-between gap-2 px-3 sm:px-5 pt-3.5 pb-6 bg-gradient-to-b from-black/75 via-black/35 to-transparent pointer-events-none">
          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onReset();
              }}
              className="px-3.5 py-1.5 min-h-[36px] rounded-full bg-black/55 backdrop-blur-md text-xs font-medium text-white border border-white/15 hover:bg-black/75 whitespace-nowrap"
            >
              Wyczyść
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleAccelerometer();
              }}
              aria-label="Akcelerometr"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full backdrop-blur-md text-xs font-medium border whitespace-nowrap ${
                accelerometerActive
                  ? 'bg-[#30D158] text-black border-[#30D158]'
                  : 'bg-black/55 text-white border-white/15 hover:bg-black/75'
              }`}
            >
              <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="font-mono-num">{pitchFromHorizonDeg.toFixed(1)}°</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                silentCameraAttemptRef.current = false;
                onPhotoSrcChange(null);
                setCameraActive((prev) => !prev);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full backdrop-blur-md text-xs font-medium border whitespace-nowrap ${
                cameraActive
                  ? 'bg-[#0A84FF] text-white border-[#0A84FF]'
                  : 'bg-black/55 text-white border-white/15 hover:bg-black/75'
              }`}
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{cameraActive ? 'Wyłącz' : 'Włącz kamerę'}</span>
            </button>
          </div>
        </div>

        {/* Komunikat walidacji lub czujników */}
        {noticeText && (
          <div className="absolute bottom-28 inset-x-4 flex justify-center pointer-events-none">
            <div className="px-4 py-2 rounded-full bg-black/80 backdrop-blur-md border border-[#FFD60A]/50 text-[#FFD60A] text-xs font-medium text-center">
              {noticeText}
            </div>
          </div>
        )}

        {/* Dolny panel w stylu iPhone Miarka (Wgraj zdjęcie | Okrągły przycisk + | Zmierz AI) */}
        <div className="absolute bottom-0 inset-x-0 px-3 sm:px-6 pt-8 pb-4 sm:pb-5 bg-gradient-to-t from-black/85 via-black/45 to-transparent grid grid-cols-3 items-center gap-2 pointer-events-none">
          <div className="flex items-center justify-start gap-1.5 sm:gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 sm:py-2.5 min-h-[40px] sm:min-h-[44px] rounded-full bg-white/15 backdrop-blur-md text-white text-xs font-medium hover:bg-white/25 whitespace-nowrap"
              title="Wgraj zdjęcie do pomiaru AI"
            >
              <ImagePlus className="w-4 h-4" aria-hidden="true" />
              <span>Zdjęcie</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onReset();
              }}
              aria-label="Resetuj punkty"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/15 backdrop-blur-md text-white inline-flex items-center justify-center hover:bg-white/25 shrink-0"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Główny okrągły przycisk "+" identyczny jak w iPhone Miarka */}
          <div className="flex justify-center pointer-events-none">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddPoint();
              }}
              disabled={!liveAimPoint}
              aria-label={!pointA ? 'Ustaw Punkt A' : !pointB ? 'Ustaw Punkt B' : 'Nowy pomiar (A → B)'}
              className="pointer-events-auto w-[62px] h-[62px] sm:w-[72px] sm:h-[72px] rounded-full border-[3px] border-white p-1.5 flex items-center justify-center transition-transform active:scale-95 disabled:opacity-40 shrink-0"
            >
              <span className="w-full h-full rounded-full bg-white text-black flex items-center justify-center shadow-lg">
                <Plus className="w-6 h-6 sm:w-7 sm:h-7 stroke-[2.5]" aria-hidden="true" />
              </span>
            </button>
          </div>

          {/* Przycisk Zmierz AI */}
          <div className="pointer-events-auto flex justify-end">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEstimateWithAi();
              }}
              disabled={isEstimatingAi}
              className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 sm:py-2.5 min-h-[40px] sm:min-h-[44px] rounded-full bg-[#FFD60A] text-black text-xs font-bold hover:bg-[#FFE042] disabled:opacity-60 whitespace-nowrap shadow-lg"
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span>{isEstimatingAi ? 'Analizuję...' : 'Zmierz AI'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
);

ViewfinderCanvas.displayName = 'ViewfinderCanvas';
