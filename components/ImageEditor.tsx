
import React, { useState, useRef, useEffect } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../lib/translations';
import { SlidersIcon, RotateCwIcon, Wand2Icon, SaveIcon, XIcon, RefreshCwIcon, MagicWandIcon } from './IconComponents';
import { editImageWithAI } from '../services/geminiService';
import { useUsageTracker } from '../useUsageTracker';

interface ImageEditorProps {
    imageUrl: string;
    onSave: (newImageUrl: string) => void;
    onCancel: () => void;
}

type Tab = 'adjust' | 'ai';
const ENABLE_PAID_AI_EDITING = process.env.ENABLE_PAID_AI_EDITING === 'true';

interface FilterSettings {
    brightness: number; // 0-200, default 100
    contrast: number; // 0-200, default 100
    saturation: number; // 0-200, default 100
    grayscale: number; // 0-100, default 0
    sepia: number; // 0-100, default 0
    blur: number; // 0-20, default 0
    rotation: number; // 0, 90, 180, 270
}

const ImageEditor: React.FC<ImageEditorProps> = ({ imageUrl, onSave, onCancel }) => {
    const { language } = useLanguage();
    const t = translations[language].presentation; // We'll add keys here in translations.ts later
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [activeTab, setActiveTab] = useState<Tab>('adjust');
    const [isTainted, setIsTainted] = useState(false);
    
    // Manual Settings State
    const [filters, setFilters] = useState<FilterSettings>({
        brightness: 100,
        contrast: 100,
        saturation: 100,
        grayscale: 0,
        sepia: 0,
        blur: 0,
        rotation: 0
    });

    // AI Edit State
    const [aiPrompt, setAiPrompt] = useState('');
    const [isAiProcessing, setIsAiProcessing] = useState(false);
    const [currentImageSrc, setCurrentImageSrc] = useState(imageUrl); // Track current working image
    const [aiError, setAiError] = useState<string | null>(null);
    
    const { canGenerateImage, incrementCount } = useUsageTracker();

    // --- CANVAS RENDERING ---
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const img = new Image();
        // Request anonymous access to external images to avoid Tainted Canvas
        img.crossOrigin = "anonymous"; 
        img.src = currentImageSrc;
        
        img.onload = () => {
            setIsTainted(false);
            // Handle Rotation Dimensions
            const isRotated90or270 = filters.rotation === 90 || filters.rotation === 270;
            canvas.width = isRotated90or270 ? img.height : img.width;
            canvas.height = isRotated90or270 ? img.width : img.height;

            // Clear
            ctx.clearRect(0, 0, canvas.width, canvas.height);

            // Apply Filters
            ctx.filter = `brightness(${filters.brightness}%) contrast(${filters.contrast}%) saturate(${filters.saturation}%) grayscale(${filters.grayscale}%) sepia(${filters.sepia}%) blur(${filters.blur}px)`;
            
            // Draw with Rotation
            ctx.save();
            ctx.translate(canvas.width / 2, canvas.height / 2);
            ctx.rotate((filters.rotation * Math.PI) / 180);
            ctx.drawImage(img, -img.width / 2, -img.height / 2);
            ctx.restore();
        };

        img.onerror = () => {
            // Fallback: If anonymous loading fails, try loading without CORS.
            // This displays the image but will TAINT the canvas (preventing export).
            img.crossOrigin = null; 
            img.src = currentImageSrc;
            setIsTainted(true);
        };
    }, [currentImageSrc, filters]);

    // --- ACTIONS ---

    const handleSave = () => {
        if (isTainted) {
            alert("Security Restriction: This web image is copyright protected by its host and cannot be edited or saved. Please find a different image or upload one manually.");
            return;
        }
        const canvas = canvasRef.current;
        if (canvas) {
            try {
                onSave(canvas.toDataURL('image/png'));
            } catch (e) {
                console.error(e);
                alert("Could not save image due to browser security restrictions on this specific file.");
            }
        }
    };

    const handleRotate = () => {
        setFilters(prev => ({ ...prev, rotation: (prev.rotation + 90) % 360 }));
    };
    
    const handleResetFilters = () => {
        setFilters({
            brightness: 100,
            contrast: 100,
            saturation: 100,
            grayscale: 0,
            sepia: 0,
            blur: 0,
            rotation: 0
        });
    };

    const handleAiEdit = async () => {
        if (!ENABLE_PAID_AI_EDITING) {
            setAiError("Paid AI editing is disabled in this build.");
            return;
        }
        if (isTainted) {
            setAiError("Cannot edit this web image due to security/copyright restrictions.");
            return;
        }
        if (!aiPrompt.trim()) return;
        if (!canGenerateImage) {
            setAiError("Daily image limit reached.");
            return;
        }

        setIsAiProcessing(true);
        setAiError(null);

        try {
            // Get current canvas state as base
            const canvas = canvasRef.current;
            if (!canvas) throw new Error("Canvas not ready");
            const currentBase64 = canvas.toDataURL('image/png');

            const newImage = await editImageWithAI(currentBase64, aiPrompt);
            incrementCount('images');
            
            // Update source to new AI image, reset filters as they are "baked in" or irrelevant now
            setCurrentImageSrc(newImage);
            handleResetFilters();
            setAiPrompt('');
        } catch (e: any) {
            setAiError("AI Editing failed. The image might be protected or the prompt too complex.");
        } finally {
            setIsAiProcessing(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={(e) => e.stopPropagation()}>
            <div className="bg-surface w-full max-w-4xl h-[90vh] rounded-2xl shadow-2xl flex flex-col md:flex-row overflow-hidden" onClick={(e) => e.stopPropagation()}>
                
                {/* PREVIEW AREA */}
                <div className="flex-1 bg-black/50 relative flex items-center justify-center p-4 overflow-hidden">
                    <canvas 
                        ref={canvasRef} 
                        className="max-w-full max-h-full object-contain shadow-lg"
                    />
                     {isAiProcessing && (
                        <div className="absolute inset-0 bg-black/50 flex flex-col items-center justify-center text-white backdrop-blur-sm">
                            <div className="w-12 h-12 border-4 border-t-4 border-white/20 border-t-brand rounded-full animate-spin mb-4"></div>
                            <p className="font-semibold animate-pulse">AI is working its magic...</p>
                        </div>
                    )}
                    {isTainted && (
                        <div className="absolute top-4 left-4 right-4 bg-yellow-600/90 text-white p-3 rounded-lg text-xs backdrop-blur-sm">
                            ⚠️ <strong>View Only:</strong> This image is from a secured website. You can view it, but editing and saving are disabled by the browser's security policy.
                        </div>
                    )}
                </div>

                {/* CONTROLS AREA */}
                <div className="w-full md:w-80 bg-surface border-l border-themed flex flex-col">
                    <div className="p-4 border-b border-themed flex justify-between items-center">
                        <h3 className="font-bold text-primary">Photo Editor</h3>
                        <button onClick={onCancel} className="text-secondary hover:text-red-500">
                            <XIcon className="w-6 h-6" />
                        </button>
                    </div>

                    {/* TABS */}
                    <div className="flex border-b border-themed">
                        <button 
                            onClick={() => setActiveTab('adjust')}
                            className={`flex-1 py-3 text-sm font-semibold flex items-center justify-center gap-2 ${activeTab === 'adjust' ? 'text-brand border-b-2 border-brand bg-brand-light/20' : 'text-secondary hover:bg-black/5'}`}
                        >
                            <SlidersIcon className="w-4 h-4" /> Adjust
                        </button>
                        {ENABLE_PAID_AI_EDITING && (
                            <button 
                                onClick={() => setActiveTab('ai')}
                                className={`flex-1 py-3 text-sm font-semibold flex items-center justify-center gap-2 ${activeTab === 'ai' ? 'text-brand border-b-2 border-brand bg-brand-light/20' : 'text-secondary hover:bg-black/5'}`}
                            >
                                <Wand2Icon className="w-4 h-4" /> AI Edit
                            </button>
                        )}
                    </div>

                    <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
                        {activeTab === 'adjust' || !ENABLE_PAID_AI_EDITING ? (
                            <div className="space-y-6">
                                {/* ROTATION */}
                                <div className="flex justify-between items-center">
                                    <span className="text-sm font-medium text-secondary">Rotation</span>
                                    <button onClick={handleRotate} className="p-2 bg-surface border border-themed rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700 transition" title="Rotate 90°">
                                        <RotateCwIcon className="w-5 h-5 text-primary" />
                                    </button>
                                </div>

                                <div className="h-px bg-themed w-full"></div>

                                {/* SLIDERS */}
                                {[
                                    { label: 'Brightness', key: 'brightness', min: 0, max: 200 },
                                    { label: 'Contrast', key: 'contrast', min: 0, max: 200 },
                                    { label: 'Saturation', key: 'saturation', min: 0, max: 200 },
                                    { label: 'Blur', key: 'blur', min: 0, max: 20 },
                                    { label: 'Sepia', key: 'sepia', min: 0, max: 100 },
                                ].map((setting) => (
                                    <div key={setting.key}>
                                        <div className="flex justify-between mb-1">
                                            <label className="text-xs font-semibold text-secondary uppercase">{setting.label}</label>
                                            <span className="text-xs text-primary">{filters[setting.key as keyof FilterSettings]}</span>
                                        </div>
                                        <input 
                                            type="range" 
                                            min={setting.min} 
                                            max={setting.max} 
                                            value={filters[setting.key as keyof FilterSettings]}
                                            onChange={(e) => setFilters({...filters, [setting.key]: Number(e.target.value)})}
                                            disabled={isTainted}
                                            className={`w-full h-1 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-brand ${isTainted ? 'opacity-50 cursor-not-allowed' : ''}`}
                                        />
                                    </div>
                                ))}

                                <div className="h-px bg-themed w-full"></div>
                                <button onClick={handleResetFilters} className="w-full py-2 text-sm text-secondary border border-themed rounded-lg hover:bg-gray-100 dark:hover:bg-slate-700 flex items-center justify-center gap-2">
                                    <RefreshCwIcon className="w-4 h-4" /> Reset Adjustments
                                </button>
                            </div>
                        ) : (
                            <div className="space-y-4">
                                <div className="bg-brand-light/30 p-4 rounded-xl border border-brand/20">
                                    <div className="flex items-center gap-2 mb-2 text-brand font-bold">
                                        <MagicWandIcon className="w-5 h-5" />
                                        <span>Generative Edit</span>
                                    </div>
                                    <p className="text-xs text-secondary leading-relaxed">
                                        Describe how you want to change the image. The AI will regenerate it based on your instructions.
                                    </p>
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-primary mb-2">Instructions</label>
                                    <textarea 
                                        value={aiPrompt}
                                        onChange={(e) => setAiPrompt(e.target.value)}
                                        placeholder='e.g., "Make it look like a pencil sketch", "Add a sunset background", "Remove the object"'
                                        className="w-full h-32 p-3 text-sm bg-surface border border-themed rounded-lg focus:ring-2 focus:ring-brand outline-none resize-none"
                                    />
                                </div>

                                {aiError && <p className="text-xs text-red-500 bg-red-50 p-2 rounded">{aiError}</p>}

                                <button 
                                    onClick={handleAiEdit}
                                    disabled={!aiPrompt.trim() || isAiProcessing || isTainted}
                                    className="w-full py-3 bg-brand text-brand-contrast rounded-xl font-bold shadow-neumorphic-outset hover:shadow-neumorphic-inset transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                >
                                    <Wand2Icon className="w-5 h-5" />
                                    {isAiProcessing ? 'Processing...' : 'Generate Edit'}
                                </button>
                                <p className="text-[10px] text-center text-secondary">Note: This counts towards your daily image quota.</p>
                            </div>
                        )}
                    </div>

                    {/* BOTTOM ACTIONS */}
                    <div className="p-4 border-t border-themed bg-surface flex gap-3">
                        <button 
                            onClick={onCancel}
                            className="flex-1 py-3 text-sm font-semibold text-secondary bg-surface border border-themed rounded-xl hover:bg-gray-100 dark:hover:bg-slate-700 transition"
                        >
                            Cancel
                        </button>
                        <button 
                            onClick={handleSave}
                            disabled={isTainted}
                            className="flex-1 py-3 text-sm font-bold text-white bg-green-600 rounded-xl hover:bg-green-700 shadow-md transition flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <SaveIcon className="w-4 h-4" /> Save Changes
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ImageEditor;
