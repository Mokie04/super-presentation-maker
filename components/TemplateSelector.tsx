
import React from 'react';
import { TemplateName } from '../types';
import { BriefcaseIcon, PaintbrushIcon, LibraryIcon, MinusIcon } from './IconComponents';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../lib/translations';

interface TemplateSelectorProps {
  selected: TemplateName;
  onSelect: (template: TemplateName) => void;
}

const TemplateSelector: React.FC<TemplateSelectorProps> = ({ selected, onSelect }) => {
    const { language } = useLanguage();
    // FIX: The 'templates' key is now correctly defined in the translations object.
    const t = translations[language].templates;

    const templates: { name: TemplateName; icon: React.ReactNode; description: string }[] = [
        { name: 'Professional', icon: <BriefcaseIcon className="w-7 h-7" />, description: t.professional.description },
        { name: 'Creative', icon: <PaintbrushIcon className="w-7 h-7" />, description: t.creative.description },
        { name: 'Academic', icon: <LibraryIcon className="w-7 h-7" />, description: t.academic.description },
        { name: 'Minimalist', icon: <MinusIcon className="w-7 h-7" />, description: t.minimalist.description },
    ];

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            {templates.map((template) => (
                <div
                    key={template.name}
                    onClick={() => onSelect(template.name)}
                    className={`p-4 rounded-2xl cursor-pointer transition-all duration-200 text-center ${
                        selected === template.name
                        ? 'bg-brand-light shadow-neumorphic-outset'
                        : 'bg-surface shadow-neumorphic-inset opacity-70 hover:opacity-100'
                    }`}
                >
                    <div className={`mx-auto w-14 h-14 rounded-full flex items-center justify-center text-brand mb-3 ${
                         selected === template.name ? 'shadow-neumorphic-inset' : 'shadow-neumorphic-outset'
                    }`}>
                        {template.icon}
                    </div>
                    <h4 className="font-semibold text-primary text-base">{t[template.name.toLowerCase() as keyof typeof t].title}</h4>
                    <p className="text-xs text-secondary mt-1">{template.description}</p>
                </div>
            ))}
        </div>
    );
};

export default TemplateSelector;
