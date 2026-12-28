import React from 'react';
import { Check, Pipette } from 'lucide-react';
import { AREA_COLOR_PRESETS, deriveAreaPaletteFromHex } from '@daybook/core';

interface AreaColorPaletteProps {
  selectedColor: string;
  onSelect: (palette: { color: string; cardBgLight: string; cardBgDark: string }) => void;
  compact?: boolean;
  usedColors?: string[];
}

export const AreaColorPalette: React.FC<AreaColorPaletteProps> = ({
  selectedColor,
  onSelect,
  compact = false,
  usedColors = [],
}) => {
  const normalizedSelected = selectedColor.trim().toLowerCase();
  const usedSet = new Set(usedColors.map((c) => c.trim().toLowerCase()));
  const matchesPreset = AREA_COLOR_PRESETS.some(
    (p) => p.color.toLowerCase() === normalizedSelected,
  );
  const swatchSize = compact ? 'h-6 w-6' : 'h-7 w-7';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {AREA_COLOR_PRESETS.map((preset) => {
        const active = preset.color.toLowerCase() === normalizedSelected;
        const usedByOther = !active && usedSet.has(preset.color.toLowerCase());
        return (
          <button
            key={preset.name}
            type="button"
            title={`${preset.name} (${preset.color})${usedByOther ? ' · 已被其他领域使用' : ''}`}
            aria-label={preset.name}
            aria-pressed={active}
            onClick={() =>
              onSelect({
                color: preset.color,
                cardBgLight: preset.cardBgLight,
                cardBgDark: preset.cardBgDark,
              })
            }
            className={`${swatchSize} relative flex shrink-0 items-center justify-center rounded-full border-2 transition hover:scale-110 cursor-pointer ${
              active
                ? 'scale-110 ring-2 ring-[var(--ink-primary)] ring-offset-1 ring-offset-[var(--bg-card)]'
                : usedByOther
                  ? 'opacity-50 hover:opacity-100'
                  : ''
            }`}
            style={{
              backgroundColor: preset.color,
              borderColor: preset.cardBgLight,
            }}
          >
            {active && <Check className="h-3.5 w-3.5 text-white stroke-[3] drop-shadow-xs" />}
            {usedByOther && (
              <span
                aria-hidden="true"
                className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-white bg-[var(--ink-muted)]"
              />
            )}
          </button>
        );
      })}

      {/* Custom color picker for unlimited contrast choices */}
      <label
        title="自定义任意颜色"
        className={`${swatchSize} relative flex shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-dashed transition hover:scale-110 ${
          !matchesPreset
            ? 'scale-110 ring-2 ring-[var(--ink-primary)] ring-offset-1 ring-offset-[var(--bg-card)]'
            : 'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--ink-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
        }`}
        style={
          !matchesPreset
            ? { backgroundColor: selectedColor, borderStyle: 'solid', borderColor: '#fff', color: '#fff' }
            : undefined
        }
      >
        <Pipette className="h-3.5 w-3.5" />
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(selectedColor) ? selectedColor : '#1D4ED8'}
          onChange={(e) => onSelect(deriveAreaPaletteFromHex(e.target.value))}
          className="sr-only"
          aria-label="自定义领域颜色"
        />
      </label>
    </div>
  );
};
