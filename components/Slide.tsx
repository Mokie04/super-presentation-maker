
import React, { useState, useRef, useEffect } from 'react';
import { Slide, TextOverlay } from '../types';
import { ImageIcon, RefreshCwIcon, UploadCloudIcon, FileTextIcon, XIcon, MagicWandIcon, MinusIcon, Edit2Icon } from './IconComponents';
import { useLanguage } from '../contexts/LanguageContext';
import { translations } from '../lib/translations';
import ImageEditor from './ImageEditor';

interface SlideProps {
  slide: Slide;
  slideIndex: number;
  direction: 'next' | 'prev' | null;
  onRegenerateImage: (slideIndex: number, newPrompt: string) => void;
  onUploadImage: (slideIndex: number, file: File) => void;
  onUpdateSlide?: (updatedSlide: Slide) => void;
}

// Simple handle component for the 4 corners
const ResizeHandle: React.FC<{
    position: 'tl' | 'tr' | 'bl' | 'br';
    onMouseDown: (e: React.MouseEvent) => void;
}> = ({ position, onMouseDown }) => {
    const cursor = (position === 'tl' || position === 'br') ? 'nwse-resize' : 'nesw-resize';
    const classes = {
        tl: '-top-1.5 -left-1.5',
        tr: '-top-1.5 -right-1.5',
        bl: '-bottom-1.5 -left-1.5',
        br: '-bottom-1.5 -right-1.5'
    };
    return (
        <div
            className={`absolute w-3 h-3 bg-white border border-brand rounded-full z-20 ${classes[position]}`}
            style={{ cursor }}
            onMouseDown={(e) => { e.stopPropagation(); onMouseDown(e); }}
        />
    );
};

const SlideComponent: React.FC<SlideProps> = ({ slide, slideIndex, direction, onRegenerateImage, onUploadImage, onUpdateSlide }) => {
  const [isEditingPrompt, setIsEditingPrompt] = useState(false);
  const [showImageEditor, setShowImageEditor] = useState(false);
  const [currentPrompt, setCurrentPrompt] = useState(slide.imagePrompt || '');
  const [manualPrompt, setManualPrompt] = useState('');
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const { language } = useLanguage();
  const t = translations[language].presentation;
  
  // -- Active Operation State --
  // We use this to track if we are currently dragging or resizing something
  interface ActiveOperation {
      type: 'drag' | 'resize';
      id: string;
      startX: number;
      startY: number;
      // Initial values when operation started
      initialXPct: number;
      initialYPct: number;
      initialWidth: number;
      initialHeight: number;
      // For resizing, which corner?
      corner?: 'tl' | 'tr' | 'bl' | 'br';
  }
  const [activeOp, setActiveOp] = useState<ActiveOperation | null>(null);
  const [activePatchId, setActivePatchId] = useState<string | null>(null);

  const animationClass = direction === 'next' 
    ? 'animate-slide-in-from-right' 
    : direction === 'prev' 
    ? 'animate-slide-in-from-left'
    : '';

  // --- Handlers ---
  const handleRegenerate = () => { onRegenerateImage(slideIndex, currentPrompt); setIsEditingPrompt(false); };
  const handleManualGenerate = () => { if(!manualPrompt.trim()) return; onRegenerateImage(slideIndex, manualPrompt); };
  const handleUploadClick = () => { uploadInputRef.current?.click(); };
  const handleActivateSplitView = () => { if(onUpdateSlide) onUpdateSlide({...slide, imagePrompt: "Enter image description..."}); };
  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => { if (e.target.files && e.target.files[0]) onUploadImage(slideIndex, e.target.files[0]); };
  
  // --- Editor Handlers ---
  const handleSaveEditedImage = (newUrl: string) => {
      if(onUpdateSlide) {
          onUpdateSlide({ ...slide, imageUrl: newUrl });
      }
      setShowImageEditor(false);
  };

  // --- Overlay Management ---

  const handleAddPatch = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!onUpdateSlide) return;
    const newId = Date.now().toString();
    const newPatch: TextOverlay = {
        id: newId,
        text: t.defaultLabelText,
        x: 50,
        y: 50,
        width: 120, // Default width in px
        height: 40, // Default height in px
        fontSize: 16,
        color: '#000000',
        background: 'white'
    };
    onUpdateSlide({ ...slide, textOverlays: [...(slide.textOverlays || []), newPatch] });
    setActivePatchId(newId);
  };

  const handleRemovePatch = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onUpdateSlide) return;
    onUpdateSlide({ ...slide, textOverlays: (slide.textOverlays || []).filter(o => o.id !== id) });
    setActivePatchId(null);
  };

  const handleUpdatePatch = (id: string, updates: Partial<TextOverlay>) => {
    if (!onUpdateSlide) return;
    onUpdateSlide({ ...slide, textOverlays: (slide.textOverlays || []).map(o => o.id === id ? { ...o, ...updates } : o) });
  };

  // --- Drag & Resize Logic ---

  const handleOverlayMouseDown = (e: React.MouseEvent, patch: TextOverlay, type: 'drag' | 'resize', corner?: 'tl' | 'tr' | 'bl' | 'br') => {
      e.preventDefault(); // Prevent text selection initiation
      e.stopPropagation();
      
      setActivePatchId(patch.id);
      
      // We need accurate dimensions. 
      // If width/height are missing (legacy), grab them from DOM or set defaults
      const el = (e.currentTarget.parentElement as HTMLElement);
      const currentW = patch.width || el.offsetWidth || 120;
      const currentH = patch.height || el.offsetHeight || 40;

      setActiveOp({
          type,
          id: patch.id,
          startX: e.clientX,
          startY: e.clientY,
          initialXPct: patch.x,
          initialYPct: patch.y,
          initialWidth: currentW,
          initialHeight: currentH,
          corner
      });
  };

  // Global Mouse Move (Window)
  useEffect(() => {
    if (!activeOp || !imageContainerRef.current || !onUpdateSlide) return;

    const handleWindowMouseMove = (e: MouseEvent) => {
        const containerRect = imageContainerRef.current!.getBoundingClientRect();
        const deltaX = e.clientX - activeOp.startX;
        const deltaY = e.clientY - activeOp.startY;

        const currentOverlays = slide.textOverlays || [];
        const patchIndex = currentOverlays.findIndex(p => p.id === activeOp.id);
        if (patchIndex === -1) return;
        const patch = currentOverlays[patchIndex];

        let updates: Partial<TextOverlay> = {};

        if (activeOp.type === 'drag') {
            // Calculate new percentage position
            // We drag based on pixels moved, converted to percentage of container
            const deltaXStr = (deltaX / containerRect.width) * 100;
            const deltaYStr = (deltaY / containerRect.height) * 100;

            let newX = activeOp.initialXPct + deltaXStr;
            let newY = activeOp.initialYPct + deltaYStr;
            
            // Loose Clamping (allow slight edge overflow but not loss)
            newX = Math.max(0, Math.min(100, newX));
            newY = Math.max(0, Math.min(100, newY));

            updates = { x: newX, y: newY };

        } else if (activeOp.type === 'resize' && activeOp.corner) {
            // Resize Logic
            // Note: Position (x,y) is the CENTER of the box in our data model.
            // Width/Height are in pixels.
            // When we resize, we might need to adjust Center X/Y depending on corner.
            
            // 1. Calculate the new proposed edges in pixels relative to center start
            const oldHalfW = activeOp.initialWidth / 2;
            const oldHalfH = activeOp.initialHeight / 2;
            
            // Helper to get pixel change based on corner
            let dW = 0; 
            let dH = 0;
            
            // Simple approach: Update Width/Height, then re-center
            // But dragging TL corner means Bottom-Right stays fixed.
            
            // Let's operate in pixels relative to container for a moment
            const startLeftPx = (activeOp.initialXPct / 100) * containerRect.width - oldHalfW;
            const startTopPx = (activeOp.initialYPct / 100) * containerRect.height - oldHalfH;
            
            let newLeftPx = startLeftPx;
            let newTopPx = startTopPx;
            let newWidth = activeOp.initialWidth;
            let newHeight = activeOp.initialHeight;
            
            switch (activeOp.corner) {
                case 'br':
                    newWidth = Math.max(50, activeOp.initialWidth + deltaX);
                    newHeight = Math.max(30, activeOp.initialHeight + deltaY);
                    break;
                case 'bl':
                    newWidth = Math.max(50, activeOp.initialWidth - deltaX);
                    newLeftPx = startLeftPx + (activeOp.initialWidth - newWidth); // Shift left
                    newHeight = Math.max(30, activeOp.initialHeight + deltaY);
                    break;
                case 'tr':
                    newWidth = Math.max(50, activeOp.initialWidth + deltaX);
                    newHeight = Math.max(30, activeOp.initialHeight - deltaY);
                    newTopPx = startTopPx + (activeOp.initialHeight - newHeight); // Shift up
                    break;
                case 'tl':
                    newWidth = Math.max(50, activeOp.initialWidth - deltaX);
                    newLeftPx = startLeftPx + (activeOp.initialWidth - newWidth);
                    newHeight = Math.max(30, activeOp.initialHeight - deltaY);
                    newTopPx = startTopPx + (activeOp.initialHeight - newHeight);
                    break;
            }
            
            // Convert back to Center % and Width/Height Px
            const newCenterXPx = newLeftPx + (newWidth / 2);
            const newCenterYPx = newTopPx + (newHeight / 2);
            
            updates = {
                width: newWidth,
                height: newHeight,
                x: (newCenterXPx / containerRect.width) * 100,
                y: (newCenterYPx / containerRect.height) * 100
            };
        }
        
        // Optimistic UI update
        const updatedList = [...currentOverlays];
        updatedList[patchIndex] = { ...patch, ...updates };
        onUpdateSlide({ ...slide, textOverlays: updatedList });
    };

    const handleWindowMouseUp = () => {
        setActiveOp(null);
    };

    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
        window.removeEventListener('mousemove', handleWindowMouseMove);
        window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [activeOp, slide, onUpdateSlide]);


  const hasImageLayout = !!slide.imageUrl || !!slide.imagePrompt;
  const hasContent = slide.content && slide.content.length > 0 && slide.content.some(c => c.trim() !== '');

  const parseMarkdown = (text: string) => {
    const parts = text.split(/(\*\*.*?\*\*)/g).filter(Boolean);
    return parts.map((part, i) => {
        const isBold = part.startsWith('**') && part.endsWith('**');
        const content = isBold ? part.slice(2, -2) : part;

        const chemicalRegex = /([A-Z][a-z]?)(\d+)/g;
        const subParts: React.ReactNode[] = [];
        let lastIndex = 0;
        let match;
        const keyPrefix = `part-${i}`;

        while ((match = chemicalRegex.exec(content)) !== null) {
            if (match.index > lastIndex) {
                subParts.push(content.substring(lastIndex, match.index));
            }
            const [_, element, number] = match;
            subParts.push(<span key={`${keyPrefix}-${lastIndex}`}>{element}<sub>{number}</sub></span>);
            lastIndex = chemicalRegex.lastIndex;
        }

        if (lastIndex < content.length) {
            subParts.push(content.substring(lastIndex));
        }

        if (isBold) {
            return <strong key={keyPrefix} className="font-bold text-brand">{subParts}</strong>;
        }
        return <React.Fragment key={keyPrefix}>{subParts}</React.Fragment>;
    });
  };

  // Add patch by clicking on the image bg (if not clicking an existing one)
  const handleBgClick = (e: React.MouseEvent) => {
      // If clicking toolbar/buttons, ignore
      if ((e.target as HTMLElement).closest('button, input, textarea, .overlay-container')) return;
      if (activeOp) return; 

      if (!imageContainerRef.current || !onUpdateSlide) return;

      const rect = imageContainerRef.current.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;

      const newId = Date.now().toString();
      const newPatch: TextOverlay = {
          id: newId,
          text: t.defaultLabelText,
          x, y,
          width: 120, height: 40,
          fontSize: 14, color: '#000000', background: 'white'
      };
      onUpdateSlide({ ...slide, textOverlays: [...(slide.textOverlays || []), newPatch] });
      setActivePatchId(newId);
  };

  return (
    <div className={`w-full bg-surface rounded-2xl shadow-neumorphic-outset flex flex-col md:flex-row overflow-hidden md:aspect-[16/9] md:h-full ${animationClass} relative`}>
      {hasImageLayout && (
        <div 
            className="w-full h-64 md:h-full md:w-1/2 flex-shrink-0 relative group select-none" 
            style={{backgroundColor: 'var(--shadow-dark)'}}
            ref={imageContainerRef}
            onClick={handleBgClick}
        >
          {slide.imageUrl === 'loading' ? (
            <div className="w-full h-full flex flex-col items-center justify-center text-secondary">
                <div className="w-12 h-12 border-4 border-t-4 border-themed border-t-brand rounded-full animate-spin"></div>
                <span className="text-sm mt-4">{t.generatingButton}</span>
            </div>
          ) : slide.imageUrl === 'error' ? (
             <div className="w-full h-full flex flex-col items-center justify-center text-secondary p-4 text-center">
                <ImageIcon className="w-16 h-16 mb-4 text-red-500" />
                <span className="text-base font-semibold text-primary">{t.imageErrorTitle}</span>
                <span className="text-xs mt-1">{t.imageErrorSubtitle}</span>
            </div>
          ) : slide.imageUrl === 'limit_reached' ? (
             <div className="w-full h-full flex flex-col items-center justify-center text-secondary p-4 text-center">
                <ImageIcon className="w-16 h-16 mb-4 text-yellow-500" />
                <span className="text-base font-semibold text-primary">{t.imageLimitReachedTitle}</span>
                <span className="text-xs mt-1">{t.imageLimitReachedSubtitle}</span>
            </div>
          ) : slide.imageUrl ? (
            <>
                <img src={slide.imageUrl} alt={slide.title} className="w-full h-full object-cover pointer-events-none" />
                
                <div className="absolute top-2 left-2 bg-black/50 text-white text-[10px] px-2 py-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                    {t.clickToAddLabel}
                </div>

                {slide.textOverlays?.map((patch) => {
                    const isSelected = activePatchId === patch.id;
                    const fontSize = patch.fontSize || 14;
                    const bgClass = patch.background === 'white' ? 'bg-white' : (patch.background === 'black' ? 'bg-black text-white' : 'bg-transparent text-white drop-shadow-md');
                    const colorStyle = patch.color ? { color: patch.color } : {};
                    const w = patch.width || 120;
                    const h = patch.height || 40;

                    return (
                        <div
                            key={patch.id}
                            className={`absolute flex flex-col items-center overlay-container ${isSelected ? 'z-50' : 'z-10'}`}
                            style={{
                                left: `${patch.x}%`, top: `${patch.y}%`,
                                width: `${w}px`, height: `${h}px`,
                                transform: 'translate(-50%, -50%)',
                            }}
                            onMouseDown={(e) => handleOverlayMouseDown(e, patch, 'drag')}
                            onClick={(e) => { e.stopPropagation(); setActivePatchId(patch.id); }}
                        >
                            {/* Toolbar */}
                            {isSelected && (
                                <div className="overlay-toolbar absolute -top-12 flex items-center gap-1 bg-surface border border-themed shadow-lg rounded-lg p-1 z-50 mb-2 whitespace-nowrap" onMouseDown={(e) => e.stopPropagation()}>
                                    <button className="p-1 hover:bg-gray-200 dark:hover:bg-slate-700 rounded" onClick={() => handleUpdatePatch(patch.id, { fontSize: Math.max(10, fontSize - 2) })} title="Decrease Font"><MinusIcon className="w-3 h-3" /></button>
                                    <span className="text-[10px] w-4 text-center">{fontSize}</span>
                                    <button className="p-1 hover:bg-gray-200 dark:hover:bg-slate-700 rounded" onClick={() => handleUpdatePatch(patch.id, { fontSize: Math.min(64, fontSize + 2) })} title="Increase Font"><div className="w-3 h-3 flex items-center justify-center font-bold text-xs">+</div></button>
                                    <div className="w-px h-3 bg-gray-300 mx-1"></div>
                                    <div className="flex gap-1">
                                        {['#000000', '#FFFFFF', '#ef4444', '#4f46e5'].map(c => (
                                            <button key={c} className={`w-4 h-4 rounded-full border border-gray-300 ${patch.color === c ? 'ring-2 ring-brand' : ''}`} style={{ backgroundColor: c }} onClick={() => handleUpdatePatch(patch.id, { color: c })} />
                                        ))}
                                    </div>
                                    <div className="w-px h-3 bg-gray-300 mx-1"></div>
                                    <button className={`px-1 text-[10px] rounded border ${patch.background === 'transparent' ? 'bg-gray-200' : ''}`} onClick={() => handleUpdatePatch(patch.id, { background: 'transparent' })} title="Transparent">T</button>
                                    <button className={`px-1 text-[10px] rounded border bg-white text-black ${patch.background === 'white' ? 'ring-1 ring-brand' : ''}`} onClick={() => handleUpdatePatch(patch.id, { background: 'white' })} title="White">W</button>
                                    <button className={`px-1 text-[10px] rounded border bg-black text-white ${patch.background === 'black' ? 'ring-1 ring-white' : ''}`} onClick={() => handleUpdatePatch(patch.id, { background: 'black' })} title="Black">B</button>
                                    <div className="w-px h-3 bg-gray-300 mx-1"></div>
                                    <button onClick={(e) => handleRemovePatch(patch.id, e)} className="p-1 text-red-500 hover:bg-red-50 rounded" title={t.removeLabel}><XIcon className="w-3 h-3" /></button>
                                </div>
                            )}

                            {/* The Text Box */}
                            <div className={`w-full h-full relative ${bgClass} ${isSelected ? 'ring-1 ring-brand cursor-move' : 'cursor-pointer hover:ring-1 hover:ring-white/50'}`}>
                                <textarea 
                                    value={patch.text}
                                    onChange={(e) => handleUpdatePatch(patch.id, { text: e.target.value })}
                                    onKeyDown={(e) => e.stopPropagation()} // Critical Fix: Prevent space bar nav
                                    onMouseDown={(e) => e.stopPropagation()} // Allow clicking into text to focus
                                    onFocus={() => setActivePatchId(patch.id)}
                                    style={{ fontSize: `${fontSize}px`, ...colorStyle }}
                                    className="w-full h-full bg-transparent border-none outline-none resize-none p-2 text-center"
                                    spellCheck={false}
                                />
                                
                                {/* Resize Handles (Only when selected) */}
                                {isSelected && (
                                    <>
                                        <ResizeHandle position="tl" onMouseDown={(e) => handleOverlayMouseDown(e, patch, 'resize', 'tl')} />
                                        <ResizeHandle position="tr" onMouseDown={(e) => handleOverlayMouseDown(e, patch, 'resize', 'tr')} />
                                        <ResizeHandle position="bl" onMouseDown={(e) => handleOverlayMouseDown(e, patch, 'resize', 'bl')} />
                                        <ResizeHandle position="br" onMouseDown={(e) => handleOverlayMouseDown(e, patch, 'resize', 'br')} />
                                    </>
                                )}
                            </div>
                        </div>
                    );
                })}
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-6 bg-slate-100 dark:bg-slate-800 text-center cursor-default" onClick={(e) => e.stopPropagation()}>
                <div className="w-full max-w-sm">
                    <h3 className="text-lg font-bold text-primary mb-2">{t.addVisualTitle}</h3>
                    <p className="text-xs text-secondary mb-4">{t.addVisualSubtitle}</p>
                    <textarea 
                        className="w-full p-3 rounded-lg bg-surface border border-themed text-sm shadow-inner focus:ring-2 focus:ring-brand outline-none resize-none mb-3"
                        rows={3}
                        placeholder={t.imagePromptPlaceholder}
                        value={manualPrompt}
                        onChange={(e) => setManualPrompt(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                    />
                    <div className="flex gap-2 justify-center">
                        <button onClick={handleManualGenerate} className="px-4 py-2 bg-brand text-brand-contrast rounded-lg text-sm font-semibold shadow-md hover:shadow-lg transition-all flex items-center gap-2"><MagicWandIcon className="w-4 h-4" /> {t.generateButton}</button>
                         <button onClick={handleUploadClick} className="px-4 py-2 bg-surface text-primary rounded-lg text-sm font-semibold shadow-md hover:shadow-lg transition-all flex items-center gap-2"><UploadCloudIcon className="w-4 h-4" /> {t.uploadButton}</button>
                    </div>
                </div>
            </div>
          )}

           {/* Hover Menu */}
           {slide.imageUrl && slide.imageUrl !== 'loading' && slide.imageUrl !== 'error' && (
                <div className={`absolute bottom-4 left-1/2 transform -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-2 ${activeOp ? 'pointer-events-none opacity-0' : ''} ${isEditingPrompt ? 'opacity-0 pointer-events-none' : ''}`}>
                        <button onClick={(e) => { e.stopPropagation(); setShowImageEditor(true); }} className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-primary rounded-lg shadow-lg bg-surface border border-themed hover:bg-brand-light transition-all"><Edit2Icon className="w-3 h-3" /> {t.editPhotoButton}</button>
                        <button onClick={(e) => { e.stopPropagation(); setIsEditingPrompt(true); }} className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-primary rounded-lg shadow-lg bg-surface border border-themed hover:bg-brand-light transition-all"><RefreshCwIcon className="w-3 h-3" /> {t.editPromptButton}</button>
                        <button onClick={handleAddPatch} className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-primary rounded-lg shadow-lg bg-surface border border-themed hover:bg-brand-light transition-all"><FileTextIcon className="w-3 h-3" /> {t.addLabelButton}</button>
                        <button onClick={(e) => { e.stopPropagation(); handleUploadClick(); }} className="flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-primary rounded-lg shadow-lg bg-surface border border-themed hover:bg-brand-light transition-all"><UploadCloudIcon className="w-3 h-3" /> {t.replaceButton}</button>
                </div>
            )}
            
            <input type="file" ref={uploadInputRef} onChange={handleFileSelected} className="hidden" accept="image/*" />

            {/* FULL SCREEN IMAGE EDITOR MODAL */}
            {showImageEditor && slide.imageUrl && (
                <ImageEditor 
                    imageUrl={slide.imageUrl} 
                    onSave={handleSaveEditedImage} 
                    onCancel={() => setShowImageEditor(false)} 
                />
            )}

            {isEditingPrompt && (
                <div className="absolute inset-0 bg-black/90 p-6 flex flex-col justify-center items-center backdrop-blur-md z-20" onClick={(e) => e.stopPropagation()}>
                    <h4 className="text-white font-bold mb-2">{t.editPromptTitle}</h4>
                    <p className="text-gray-400 text-xs mb-4 text-center max-w-xs">{t.editPromptTip}</p>
                    <textarea
                        value={currentPrompt}
                        onChange={(e) => setCurrentPrompt(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="w-full h-32 p-3 bg-slate-800 text-white rounded-lg border border-slate-600 focus:outline-none focus:ring-2 focus:ring-brand mb-4 text-sm"
                        placeholder={t.enterNewPromptPlaceholder}
                    />
                    <div className="flex gap-3">
                        <button onClick={() => setIsEditingPrompt(false)} className="px-6 py-2 text-sm font-semibold text-slate-300 bg-slate-700 hover:bg-slate-600 rounded-lg transition-colors">{t.cancelButton}</button>
                        <button onClick={handleRegenerate} className="px-6 py-2 text-sm font-semibold text-white bg-brand hover:bg-opacity-90 rounded-lg transition-colors shadow-lg">{t.generateNewImageButton}</button>
                    </div>
                </div>
            )}
        </div>
      )}
      
      {/* TEXT CONTENT COLUMN */}
      <div className={`${hasImageLayout ? 'w-full md:w-1/2' : 'w-full'} h-auto md:h-full p-6 md:p-12 flex flex-col ${!hasContent ? 'justify-center' : ''} overflow-hidden relative`}>
        {!hasImageLayout && (
             <button onClick={handleActivateSplitView} className="absolute top-4 right-4 p-2 rounded-full bg-surface shadow-neumorphic-outset hover:shadow-neumorphic-inset text-secondary hover:text-brand transition-all" title="Add Image to Slide"><ImageIcon className="w-5 h-5" /></button>
        )}
        <h2 className={`font-bold text-brand flex-shrink-0 leading-tight ${hasContent ? 'text-2xl md:text-5xl mb-4' : 'text-3xl md:text-7xl text-center'}`}>{slide.title}</h2>
        {hasContent && <div className="w-16 md:w-24 h-1 md:h-1.5 bg-brand rounded-full mb-4 md:mb-8"></div>}
        {hasContent && (
          <div className="flex-1 min-h-0 overflow-visible md:overflow-y-auto custom-scrollbar md:-mr-6 md:pr-4">
            <ul className="space-y-3 md:space-y-4 w-full">
              {slide.content.map((point, index) => {
                const isOrderedList = /^[A-E0-9]+\./.test(point);
                return (
                  <li key={index} className="text-lg md:text-2xl text-primary flex items-start leading-relaxed">
                    {!isOrderedList && <span className="text-brand mr-3 md:mr-4 mt-1.5 flex-shrink-0">•</span>}
                    <span className="whitespace-pre-wrap">{parseMarkdown(point)}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background-color: var(--shadow-dark); border-radius: 20px; }
      `}</style>
    </div>
  );
};

export default SlideComponent;
