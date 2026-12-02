import React, { useRef } from 'react';
import { Check, Copy, FileUp, Radar, ShieldAlert } from 'lucide-react';
import type { Language } from '../types/chaos';
import { TRANSLATIONS } from '../i18n/translations';

interface HeaderBarProps {
  lang: Language;
  onToggleLang: () => void;
  onImportJsonl: (rawText: string, fileName: string) => void;
  onCopyReport: () => void;
  copiedReport: boolean;
  importError: string | null;
}

export const HeaderBar: React.FC<HeaderBarProps> = ({
  lang,
  onToggleLang,
  onImportJsonl,
  onCopyReport,
  copiedReport,
  importError,
}) => {
  const t = TRANSLATIONS[lang];
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onImportJsonl(text, file.name);
    e.target.value = '';
  };

  return (
    <header className="border-b border-emerald-500/20 bg-[#070d18]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/10 shadow-[0_0_16px_rgba(16,185,129,0.2)]">
            <Radar className="h-5 w-5 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-slate-50 sm:text-lg">
                {t.brandTitle}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                <ShieldAlert className="h-3 w-3" />
                {t.localBoundaryBadge}
              </span>
            </div>
            <p className="truncate text-xs text-slate-400">{t.brandSubtitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {importError && (
            <span className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300">
              {importError}
            </span>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept=".jsonl,.json,.txt"
            onChange={handleFileChange}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:border-cyan-400/60 hover:bg-cyan-500/20 cursor-pointer"
          >
            <FileUp className="h-3.5 w-3.5" />
            {t.importJsonl}
          </button>

          <button
            type="button"
            onClick={onCopyReport}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-200 cursor-pointer"
          >
            {copiedReport ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                {t.copiedReport}
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-slate-400" />
                {t.exportReport}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleLang}
            data-testid="lang-toggle"
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-500/40 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/15 cursor-pointer"
          >
            <span className={lang === 'zh' ? 'text-emerald-300' : 'text-slate-500'}>中文</span>
            <span className="text-slate-600">/</span>
            <span className={lang === 'en' ? 'text-emerald-300' : 'text-slate-500'}>EN</span>
          </button>
        </div>
      </div>
    </header>
  );
};
