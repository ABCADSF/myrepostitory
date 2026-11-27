import React from 'react';
import { X } from 'lucide-react';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  phoneHeightCm: number;
  onPhoneHeightChange: (cm: number) => void;
  focalLengthMm: number;
  onFocalLengthChange: (mm: number) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  phoneHeightCm,
  onPhoneHeightChange,
  focalLengthMm,
  onFocalLengthChange,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-dialog-title"
    >
      <div className="w-full max-w-md rounded-3xl border border-white/10 p-6 bg-[#1C1C1E] text-white shadow-2xl">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <h2 id="settings-dialog-title" className="text-lg font-semibold">
              Kalibracja kamery
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Wysokość trzymania telefonu i ogniskowa obiektywu
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij ustawienia"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full text-zinc-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-6 py-5">
          <div>
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="height-slider" className="text-sm font-medium">
                Wysokość trzymania telefonu
              </label>
              <span className="font-mono-num text-sm font-semibold text-[#FFD60A]">
                {phoneHeightCm} cm ({(phoneHeightCm / 100).toFixed(2)} m)
              </span>
            </div>
            <input
              id="height-slider"
              type="range"
              min={60}
              max={220}
              step={1}
              value={phoneHeightCm}
              onChange={(e) => onPhoneHeightChange(Number(e.target.value))}
              className="w-full accent-[#FFD60A] cursor-pointer"
            />
            <div className="flex flex-wrap gap-2 mt-3">
              {[
                { label: '110 cm (siedząc)', value: 110 },
                { label: '140 cm (w dłoni)', value: 140 },
                { label: '165 cm (wysokość oczu)', value: 165 },
              ].map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => onPhoneHeightChange(preset.value)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-xl border whitespace-nowrap ${
                    phoneHeightCm === preset.value
                      ? 'bg-[#FFD60A] text-black border-[#FFD60A]'
                      : 'bg-[#2C2C2E] text-zinc-200 border-white/10 hover:bg-[#3A3A3C]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="focal-slider" className="text-sm font-medium">
                Ogniskowa obiektywu (35mm eq.)
              </label>
              <span className="font-mono-num text-sm font-semibold text-white">
                {focalLengthMm} mm
              </span>
            </div>
            <input
              id="focal-slider"
              type="range"
              min={18}
              max={50}
              step={1}
              value={focalLengthMm}
              onChange={(e) => onFocalLengthChange(Number(e.target.value))}
              className="w-full accent-[#FFD60A] cursor-pointer"
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 min-h-[44px] rounded-2xl bg-[#FFD60A] text-black text-sm font-semibold hover:bg-[#FFE042] whitespace-nowrap"
          >
            Gotowe
          </button>
        </div>
      </div>
    </div>
  );
};
