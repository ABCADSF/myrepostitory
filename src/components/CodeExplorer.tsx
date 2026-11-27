import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import rootBuildGradleRaw from '../../android/build.gradle.kts?raw';
import buildGradleRaw from '../../android/app/build.gradle.kts?raw';
import settingsGradleRaw from '../../android/settings.gradle.kts?raw';
import manifestRaw from '../../android/app/src/main/AndroidManifest.xml?raw';
import capabilityManagerRaw from '../../android/app/src/main/java/com/distancemeter/app/DeviceCapabilityManager.kt?raw';
import sensorCalculatorRaw from '../../android/app/src/main/java/com/distancemeter/app/SensorDistanceCalculator.kt?raw';
import mainActivityRaw from '../../android/app/src/main/java/com/distancemeter/app/MainActivity.kt?raw';

interface CodeFile {
  id: string;
  filename: string;
  path: string;
  language: string;
  summary: string;
  content: string;
}

const CODE_FILES: CodeFile[] = [
  {
    id: 'main',
    filename: 'MainActivity.kt',
    path: 'android/app/src/main/java/com/distancemeter/app/MainActivity.kt',
    language: 'Kotlin + Jetpack Compose',
    summary: 'Ekran główny w Jetpack Compose z podglądem CameraX, celownikiem i poziomicą akcelerometru.',
    content: mainActivityRaw,
  },
  {
    id: 'sensor',
    filename: 'SensorDistanceCalculator.kt',
    path: 'android/app/src/main/java/com/distancemeter/app/SensorDistanceCalculator.kt',
    language: 'Kotlin + SensorManager',
    summary: 'Systemowy SensorManager (akcelerometr do pomiaru kąta nachylenia + opcjonalny magnetometr) i trygonometria A→B.',
    content: sensorCalculatorRaw,
  },
  {
    id: 'capability',
    filename: 'DeviceCapabilityManager.kt',
    path: 'android/app/src/main/java/com/distancemeter/app/DeviceCapabilityManager.kt',
    language: 'Kotlin',
    summary: 'Wykrywanie SDK_INT, pamięci RAM oraz opcjonalnego wsparcia ARCore bez blokowania budżetowych telefonów.',
    content: capabilityManagerRaw,
  },
  {
    id: 'root-gradle',
    filename: 'build.gradle.kts (Projekt)',
    path: 'android/build.gradle.kts',
    language: 'Gradle Kotlin DSL',
    summary: 'Główny plik projektu definiujący wersje pluginów Android Gradle Plugin, Kotlin i Compose.',
    content: rootBuildGradleRaw,
  },
  {
    id: 'gradle',
    filename: 'app/build.gradle.kts',
    path: 'android/app/build.gradle.kts',
    language: 'Gradle Kotlin DSL',
    summary: 'Konfiguracja minSdk = 21, compileSdk = 37, targetSdk = 36 oraz zależności CameraX i Compose.',
    content: buildGradleRaw,
  },
  {
    id: 'manifest',
    filename: 'AndroidManifest.xml',
    path: 'android/app/src/main/AndroidManifest.xml',
    language: 'XML',
    summary: 'Uprawnienie kamery oraz com.google.ar.core ustawione jako optional.',
    content: manifestRaw,
  },
  {
    id: 'settings',
    filename: 'settings.gradle.kts',
    path: 'android/settings.gradle.kts',
    language: 'Gradle Kotlin DSL',
    summary: 'Konfiguracja repozytoriów projektu Android Studio i modułu :app.',
    content: settingsGradleRaw,
  },
];

export const CodeExplorer: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string>(CODE_FILES[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeFile = CODE_FILES.find((f) => f.id === selectedId) ?? CODE_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedId(activeFile.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      setCopiedId(null);
    }
  };

  const handleDownload = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = activeFile.path.split('/').pop() ?? activeFile.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-6" aria-label="Kod źródłowy Kotlin i Jetpack Compose">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-white">
          Natywny kod Android: Kotlin, Jetpack Compose, CameraX i SensorManager
        </h2>
        <p className="text-sm text-zinc-400 mt-1 max-w-3xl">
          Kompletny projekt gotowy do wklejenia w Android Studio (minSdk 21, compileSdk 37, targetSdk 36) z obsługą kamery CameraX i akcelerometru.
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Pliki źródłowe Kotlin">
        {CODE_FILES.map((file) => {
          const isActive = file.id === activeFile.id;
          return (
            <button
              key={file.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSelectedId(file.id)}
              className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-medium border whitespace-nowrap ${
                isActive
                  ? 'bg-[#FFD60A] text-black border-[#FFD60A]'
                  : 'bg-[#1C1C1E] text-zinc-300 border-white/10 hover:bg-[#2C2C2E]'
              }`}
            >
              {file.filename}
            </button>
          );
        })}
      </div>

      <div className="rounded-3xl border border-white/10 bg-[#1C1C1E] overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-white/10 bg-[#242426]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-mono-num text-sm font-semibold text-white break-all">
                {activeFile.path}
              </span>
              <span aria-hidden="true" className="text-zinc-500">·</span>
              <span className="text-xs text-zinc-400">{activeFile.language}</span>
            </div>
            <p className="text-xs text-zinc-400 mt-1">{activeFile.summary}</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border border-white/15 bg-[#2C2C2E] text-xs font-medium text-white hover:bg-[#3A3A3C] whitespace-nowrap"
            >
              {copiedId === activeFile.id ? (
                <>
                  <Check className="w-4 h-4 text-[#30D158]" aria-hidden="true" />
                  <span>Skopiowano</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>Kopiuj kod</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[#FFD60A] text-black text-xs font-semibold hover:bg-[#FFE042] whitespace-nowrap"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Pobierz</span>
            </button>
          </div>
        </div>

        <pre className="p-5 overflow-x-auto text-xs leading-relaxed font-mono-num bg-black text-zinc-100 max-h-[580px]">
          <code>{activeFile.content}</code>
        </pre>
      </div>
    </section>
  );
};
