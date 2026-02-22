
import React from 'react';
import { MagicWandIcon, ImageIcon, BookOpenIcon, LibraryIcon } from './IconComponents';
import ThemeSwitcher from './ThemeSwitcher';
import LanguageSwitcher from './LanguageSwitcher';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../lib/translations';

interface HeaderProps {
  usage: {
    generations: number;
    images: number;
    limits: {
        generations: number;
        images: number;
    }
  };
  onLibraryClick: () => void;
  onHomeClick: () => void;
}

const QuotaIndicator: React.FC<{ icon: React.ReactNode; label: string; count: number; limit: number; }> = ({ icon, label, count, limit }) => {
    const itemsLeft = Math.max(0, limit - count);
    const percentage = limit > 0 ? (itemsLeft / limit) * 100 : 0;

    let barColor = 'bg-brand';
    if (percentage <= 25) barColor = 'bg-yellow-500';
    if (percentage <= 10) barColor = 'bg-red-500';

    return (
        <div className="flex items-center gap-2 text-xs font-semibold text-secondary bg-surface px-3 py-2 rounded-lg shadow-neumorphic-inset hidden md:flex" title={`${itemsLeft} ${label.toLowerCase()} remaining today.`}>
            {icon}
            <div className="flex flex-col items-center w-12 sm:w-16">
                <span className="text-primary">{itemsLeft} / {limit}</span>
                <div className="w-full h-1 bg-surface rounded-full shadow-neumorphic-inset mt-0.5">
                    <div className={`h-full rounded-full ${barColor}`} style={{ width: `${percentage}%` }}></div>
                </div>
            </div>
        </div>
    );
};


const Header: React.FC<HeaderProps> = ({ usage, onLibraryClick, onHomeClick }) => {
  const { language } = useLanguage();
  const t = translations[language].header;

  return (
    <header className="sticky top-0 z-50 w-full flex justify-center pt-2 sm:pt-4 px-2 sm:px-4">
      <div className="w-full max-w-7xl bg-surface rounded-2xl shadow-neumorphic-outset-sm flex flex-col sm:flex-row items-center justify-between p-3 sm:p-4 gap-3">
        {/* Left Side: Logo */}
        <div 
            className="flex items-center gap-2 w-full sm:w-auto justify-center sm:justify-start cursor-pointer group"
            onClick={onHomeClick}
        >
            <div className="p-2 bg-surface rounded-full shadow-neumorphic-outset-sm group-hover:shadow-neumorphic-inset transition-all">
                <MagicWandIcon className="w-5 h-5 text-brand" />
            </div>
            <span className="font-bold text-primary tracking-tight text-xl sm:text-2xl">
              SAYUNA AI <span className="text-brand hidden sm:inline">Presentation Maker</span>
            </span>
        </div>

        {/* Right Side: Controls */}
        <div className="flex items-center justify-center gap-2 sm:gap-3 flex-wrap">
          <button 
            onClick={onLibraryClick}
            className="flex items-center gap-2 px-3 py-2 bg-surface rounded-lg shadow-neumorphic-outset-sm hover:shadow-neumorphic-inset transition-all text-xs font-bold text-primary"
          >
              <LibraryIcon className="w-4 h-4 text-brand" />
              <span className="hidden sm:inline">{t.library}</span>
          </button>

          <div className="h-6 w-px bg-slate-300 dark:bg-slate-700 mx-1 hidden md:block"></div>

          <QuotaIndicator
              icon={<BookOpenIcon className="w-4 h-4 text-brand" />}
              label={t.generationsQuota}
              count={usage.generations}
              limit={usage.limits.generations}
          />
          <QuotaIndicator
              icon={<ImageIcon className="w-4 h-4 text-brand" />}
              label={t.imagesQuota}
              count={usage.images}
              limit={usage.limits.images}
          />
          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            <ThemeSwitcher />
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
