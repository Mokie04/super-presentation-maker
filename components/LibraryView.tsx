
import React from 'react';
import { SavedPresentation } from '../types';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../lib/translations';
import { FileTextIcon, XIcon, ArrowRightIcon, CalendarDaysIcon } from './IconComponents';

interface LibraryViewProps {
    presentations: SavedPresentation[];
    onOpen: (presentation: SavedPresentation) => void;
    onDelete: (id: string) => void;
    onGoHome: () => void;
}

const LibraryView: React.FC<LibraryViewProps> = ({ presentations, onOpen, onDelete, onGoHome }) => {
    const { language } = useLanguage();
    const t = translations[language].library;

    const formatDate = (timestamp: number) => {
        return new Date(timestamp).toLocaleDateString(language === 'FIL' ? 'tl-PH' : 'en-US', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    };

    if (presentations.length === 0) {
        return (
            <div className="w-full max-w-4xl mx-auto flex flex-col items-center justify-center p-12 bg-surface rounded-2xl shadow-neumorphic-outset animate-fade-in text-center min-h-[400px]">
                <div className="p-6 bg-surface rounded-full shadow-neumorphic-inset mb-6">
                    <FileTextIcon className="w-16 h-16 text-secondary opacity-50" />
                </div>
                <h2 className="text-2xl font-bold text-primary mb-2">{t.emptyTitle}</h2>
                <p className="text-secondary mb-8">{t.emptySubtitle}</p>
                <button 
                    onClick={onGoHome}
                    className="px-6 py-3 bg-brand text-brand-contrast rounded-xl shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all font-semibold"
                >
                    {translations[language].header.home}
                </button>
            </div>
        );
    }

    return (
        <div className="w-full max-w-6xl mx-auto animate-fade-in">
            <div className="flex justify-between items-center mb-8">
                <h2 className="text-3xl font-bold text-primary">{t.title}</h2>
                <button 
                    onClick={onGoHome}
                    className="px-4 py-2 bg-surface text-secondary rounded-lg shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all text-sm font-semibold"
                >
                    {translations[language].header.home}
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {presentations.map((item) => (
                    <div key={item.id} className="bg-surface p-6 rounded-2xl shadow-neumorphic-outset hover:translate-y-[-2px] transition-transform duration-200 flex flex-col relative group">
                        
                        <div className="flex items-start justify-between mb-4">
                            <div className="p-3 bg-brand-light rounded-xl shadow-neumorphic-inset">
                                <FileTextIcon className="w-6 h-6 text-brand" />
                            </div>
                            <span className="text-xs font-semibold px-2 py-1 bg-surface rounded-full shadow-neumorphic-inset text-secondary">
                                {item.template}
                            </span>
                        </div>

                        <h3 className="text-lg font-bold text-primary mb-2 line-clamp-2 min-h-[3.5rem]">
                            {item.title}
                        </h3>

                        <div className="flex items-center gap-2 text-xs text-secondary mb-6">
                            <CalendarDaysIcon className="w-4 h-4" />
                            <span>{formatDate(item.dateSaved)}</span>
                            <span className="mx-1">•</span>
                            <span>{t.slidesCount.replace('{count}', item.slideCount.toString())}</span>
                        </div>

                        <div className="mt-auto flex gap-3">
                            <button 
                                onClick={() => onOpen(item)}
                                className="flex-1 py-2 bg-brand text-brand-contrast rounded-lg shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all text-sm font-semibold flex items-center justify-center gap-2"
                            >
                                {t.openButton} <ArrowRightIcon className="w-4 h-4" />
                            </button>
                            <button 
                                onClick={() => {
                                    if(confirm(t.confirmDelete)) onDelete(item.id);
                                }}
                                className="p-2 bg-surface text-red-500 rounded-lg shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all"
                                title={t.deleteButton}
                            >
                                <XIcon className="w-5 h-5" />
                            </button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default LibraryView;
