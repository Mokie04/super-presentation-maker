
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { Presentation, LessonBlueprint, DayPlan, Slide, TemplateName, TextOverlay, SavedPresentation } from './types';
import { createK12LessonBlueprint, generateK12SlidesForDay, generateImageFromPrompt, generateCollegeLectureSlides, generateK12SingleLessonSlides } from './services/geminiService';
import SlideComponent from './components/Slide';
import Loader from './components/Loader';
import { MagicWandIcon, ArrowLeftIcon, ArrowRightIcon, RefreshCwIcon, BookOpenIcon, UploadCloudIcon, DownloadIcon, FileTextIcon, MaximizeIcon, MinimizeIcon, CheckCircle2Icon, CalendarDaysIcon, PresentationIcon, GraduationCapIcon } from './components/IconComponents';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import html2canvas from 'html2canvas';
import { useTheme } from './contexts/ThemeContext';
import Header from './components/Header';
import Footer from './components/Footer';
import TemplateSelector from './components/TemplateSelector';
import { useLanguage } from './contexts/LanguageContext';
import { translations } from './lib/translations';
import { useUsageTracker } from './useUsageTracker';
import { usePresentationLibrary } from './usePresentationLibrary';
import LibraryView from './components/LibraryView';

// Set worker path for pdf.js
pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs`;

type AppStep = 'input' | 'planning' | 'presenting' | 'library';
type TransitionDirection = 'next' | 'prev' | null;
type LessonFormat = 'K-12' | 'MATATAG' | '5Es Model' | '4As Model';
type TeachingLevel = 'K-12' | 'College';
type DepEdMode = 'weekly' | 'single';

/**
 * Processes a string to identify parts of chemical formulas that need subscripting.
 * @param text The input string.
 * @returns An array of objects, each with a `text` segment and a boolean `sub` indicating if it should be a subscript.
 */
function processTextForPptx(text: string): { text: string; sub: boolean }[] {
    if (!text) return [];
    const chemicalRegex = /([A-Z][a-z]?)(\d+)/g;

    if (!chemicalRegex.test(text)) {
        return [{ text, sub: false }];
    }
    chemicalRegex.lastIndex = 0;

    const parts: { text: string; sub: boolean }[] = [];
    let lastIndex = 0;
    let match;

    while ((match = chemicalRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parts.push({ text: text.substring(lastIndex, match.index), sub: false });
        }
        const [_, element, number] = match;
        parts.push({ text: element, sub: false });
        parts.push({ text: number, sub: true });
        lastIndex = chemicalRegex.lastIndex;
    }

    if (lastIndex < text.length) {
        parts.push({ text: text.substring(lastIndex), sub: false });
    }

    return parts;
}

const calculateFontSize = (textLength: number): number => {
  if (textLength < 200) return 22;
  if (textLength < 400) return 20;
  if (textLength < 600) return 18;
  return 16; // Minimum font size
};


const App: React.FC = () => {
  const [dllContent, setDllContent] = useState<string>('');
  const [pdfImages, setPdfImages] = useState<string[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [topicContext, setTopicContext] = useState<string>('');
  const [objectivesContext, setObjectivesContext] = useState<string>('');
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [lessonBlueprint, setLessonBlueprint] = useState<LessonBlueprint | null>(null);
  const [currentSlide, setCurrentSlide] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadingMessage, setLoadingMessage] = useState<string>('');
  const [loadingDuration, setLoadingDuration] = useState<number>(30);
  const [loadingProgress, setLoadingProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [appStep, setAppStep] = useState<AppStep>('input');
  
  const [selectedFormat, setSelectedFormat] = useState<LessonFormat>('K-12');
  const [teachingLevel, setTeachingLevel] = useState<TeachingLevel>('K-12');
  const [depEdMode, setDepEdMode] = useState<DepEdMode>('weekly');
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateName>('Professional');
  
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportMessage, setExportMessage] = useState<string>('');
  const [isSavingToLibrary, setIsSavingToLibrary] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');

  const [transitionDirection, setTransitionDirection] = useState<TransitionDirection>(null);
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);

  const { theme } = useTheme();
  const { language } = useLanguage();
  const t = translations[language];
  const { generations, images, limits, incrementCount, canGenerate, canGenerateImage } = useUsageTracker();
  const { savedPresentations, savePresentation, deletePresentation, storageError } = usePresentationLibrary();

  const handleApiError = (e: unknown) => {
    const errorMessage = (e as Error).message;
    console.error(e);

    // Specific check for when all keys are exhausted.
    if (errorMessage.includes("RATE_LIMIT_EXCEEDED")) {
        setError("The application's API usage quota has been exceeded. Please check the billing plan.");
        return; // Important to return here to avoid fallback messages.
    }
    
    if (errorMessage.includes("API key is missing")) {
        setError("The application's API key is missing from its configuration. Please contact the administrator.");
    } else if (errorMessage.includes('API key not valid')) {
        setError("The application's API key is invalid. Please contact the administrator.");
    } else if (errorMessage.includes('permission') || errorMessage.includes('billing') || errorMessage.includes('quota')) {
        setError("An API key has a permission or billing issue. Please contact the administrator.");
    } else {
        setError(`An unexpected error occurred: ${errorMessage}`);
    }
  };
  
  // ... processSlidesForTables and processSlidesForImages functions remain unchanged ...
  const processSlidesForTables = async (slides: Slide[]): Promise<Slide[]> => {
    const updatedSlides = [];

    const computedStyle = getComputedStyle(document.body);
    const bgColor = computedStyle.getPropertyValue('--bg-surface').trim();
    const textColor = computedStyle.getPropertyValue('--text-primary').trim();
    const headerBg = computedStyle.getPropertyValue('--brand-light').trim();
    const headerText = computedStyle.getPropertyValue('--brand').trim();
    const borderColor = computedStyle.getPropertyValue('--border-color').trim();
    const headerBorderBottom = computedStyle.getPropertyValue('--brand').trim();
    
    const container = document.createElement('div');
    container.style.position = 'absolute';
    container.style.left = '-9999px';
    container.style.top = '-9999px';
    container.style.width = '1280px';
    container.style.height = '720px';
    container.style.backgroundColor = bgColor;
    container.style.display = 'flex';
    container.style.alignItems = 'center';
    container.style.justifyContent = 'center';
    container.style.padding = '40px';
    document.body.appendChild(container);

    for (const slide of slides) {
        let newSlide = { ...slide };
        let tableFound = false;
        const newContent = [];

        for (const item of slide.content) {
            if (item.trim().startsWith('|') && item.includes('\n') && (item.includes('---|') || item.includes(':---'))) {
                tableFound = true;
                const lines = item.trim().split('\n');
                let html = `<table style="width:100%; border-collapse: collapse; font-family: 'Poppins', sans-serif; font-size: 24px; color: ${textColor};">`;
                let isHeader = true;

                for (let i = 0; i < lines.length; i++) {
                     const line = lines[i].trim();
                     if (!line.startsWith('|')) continue;
                     if (line.includes('---')) {
                         isHeader = false;
                         continue;
                     }
                     const cells = line.split('|').filter(c => c !== '');
                     html += '<tr>';
                     cells.forEach(cell => {
                         if (isHeader) {
                             html += `<th style="border-bottom: 3px solid ${headerBorderBottom}; padding: 16px; text-align: left; background-color: ${headerBg}; color: ${headerText}; font-weight: 600;">${cell.trim()}</th>`;
                         } else {
                             html += `<td style="border-bottom: 1px solid ${borderColor}; padding: 16px;">${cell.trim()}</td>`;
                         }
                     });
                     html += '</tr>';
                }
                html += '</table>';
                container.innerHTML = `<div style="width: 100%;">${html}</div>`;
                
                try {
                    const canvas = await html2canvas(container, { backgroundColor: bgColor, scale: 1 });
                    newSlide.imageUrl = canvas.toDataURL('image/png');
                    newSlide.imagePrompt = '';
                } catch (err) {
                    console.error("Failed to convert table to image", err);
                    newContent.push(item);
                }
            } else {
                newContent.push(item);
            }
        }
        if (tableFound) {
            newSlide.content = newContent;
        }
        updatedSlides.push(newSlide);
    }
    document.body.removeChild(container);
    return updatedSlides;
  };

  const processSlidesForImages = async (slidesWithPrompts: Slide[], language: 'EN' | 'FIL'): Promise<Slide[]> => {
    // Config: Fetch images for ALL slides that require them (PARALLEL FETCHING)
    
    // Filter slides that actually need images
    const slidesNeedingImages = slidesWithPrompts.map((slide, index) => ({ slide, index })).filter(({ slide }) => 
        !slide.imageUrl && 
        slide.imagePrompt && 
        slide.imagePrompt.trim() !== "" && 
        slide.imagePrompt !== "Enter image description..."
    );

    const totalImagesToAttempt = slidesNeedingImages.length;
    let imagesCompleted = 0;
    
    if (totalImagesToAttempt > 0) {
        setLoadingProgress(0);
        // Note: We've removed the strict 'limits.images' check here because searching Wikimedia is free/cheap/fast.
    } 

    // Create an array of promises to fetch images in parallel
    const imagePromises = slidesWithPrompts.map(async (slide) => {
        const needsImage = !slide.imageUrl && 
             slide.imagePrompt && 
             slide.imagePrompt.trim() !== "" && 
             slide.imagePrompt !== "Enter image description...";

        if (!needsImage) {
            return slide;
        }

        // It's a search now, so we don't strictly enforce the "AI Image Limit" for the initial fetch.
        // We only track "Generative Edits" as expensive AI operations.
        
        try {
            const imageUrl = await generateImageFromPrompt(slide.imagePrompt!, slide.imageStyle, language);
            
            // Update progress
            imagesCompleted++;
            if (totalImagesToAttempt > 0) {
                const progress = (imagesCompleted / totalImagesToAttempt) * 100;
                setLoadingProgress(progress);
                setLoadingMessage(t.presentation.loadingImages.replace('{current}', imagesCompleted.toString()).replace('{total}', totalImagesToAttempt.toString()));
            }

            return { ...slide, imageUrl };
        } catch (imgError) {
            console.error(`Failed to fetch image for prompt: "${slide.imagePrompt}"`, imgError);
            return { ...slide, imageUrl: 'error' };
        }
    });

    // Wait for all image fetches to complete
    const finalSlides = await Promise.all(imagePromises);
    return finalSlides;
  };

  const handleCreatePlan = useCallback(async () => {
    setError(null);
    const content = dllContent.trim() || topicContext.trim();

    try {
        // College Flow
        if (teachingLevel === 'College') {
            if (!topicContext.trim() || !objectivesContext.trim()) {
                setError(t.presentation.errorNoCollegeTopic);
                return;
            }

            if (!canGenerate) {
                setError(t.presentation.errorGenerationLimit);
                return;
            }

            setIsLoading(true);
            incrementCount('generations');
            setLoadingDuration(45);
            setLoadingMessage(t.presentation.loadingLecture);
            const fullPresentation = await generateCollegeLectureSlides(topicContext, objectivesContext, language, selectedTemplate, (msg) => setLoadingMessage(msg));
            setLoadingMessage(t.presentation.loadingTables);
            const slidesWithTables = await processSlidesForTables(fullPresentation.slides);
            const finalSlides = await processSlidesForImages(slidesWithTables, language);

            setPresentation({ ...fullPresentation, slides: finalSlides });
            setCurrentSlide(0);
            setAppStep('presenting');
        } 
        // DepEd Flows
        else if (teachingLevel === 'K-12') {
            if (!content && (!pdfImages || pdfImages.length === 0)) {
                setError(t.presentation.errorNoFileOrTopic);
                return;
            }

            // DepEd Single Lesson Flow
            if (depEdMode === 'single') {
                if (!canGenerate) {
                    setError(t.presentation.errorGenerationLimit);
                    return;
                }

                setIsLoading(true);
                incrementCount('generations');
                setLoadingDuration(40);
                setLoadingMessage(t.presentation.loadingSingleLesson);
                const fullPresentation = await generateK12SingleLessonSlides(content, pdfImages, selectedFormat, language, selectedTemplate, (msg) => setLoadingMessage(msg));
                setLoadingMessage(t.presentation.loadingTables);
                const slidesWithTables = await processSlidesForTables(fullPresentation.slides);
                const finalSlides = await processSlidesForImages(slidesWithTables, language);

                setPresentation({ ...fullPresentation, slides: finalSlides });
                setCurrentSlide(0);
                setAppStep('presenting');
            }
            // DepEd Weekly Plan Flow (default)
            else if (depEdMode === 'weekly') {
                // DO NOT increment count for blueprint creation
                setIsLoading(true);
                setLoadingDuration(20);
                setLoadingMessage(t.presentation.loadingBlueprint);
                const blueprint = await createK12LessonBlueprint(content, pdfImages, selectedFormat, language);
                const blueprintWithStatus = {
                    ...blueprint,
                    days: blueprint.days.map(d => ({...d, generationStatus: 'pending' as const}))
                };
                setLessonBlueprint(blueprintWithStatus);
                
                const initialSlides = [
                    {
                        title: blueprint.mainTitle,
                        content: [
                            `${t.presentation.subject}: ${blueprint.subject}`, 
                            `${t.presentation.gradeLevel}: ${blueprint.gradeLevel}`, 
                            `${t.presentation.quarter}: ${blueprint.quarter}`
                        ],
                        speakerNotes: t.presentation.introductionNotes
                    },
                    {
                        title: t.presentation.learningObjectives,
                        content: blueprint.studentFacingObjectives,
                        speakerNotes: t.presentation.objectivesNotes
                    }
                ];

                const processedInitialSlides = await processSlidesForImages(initialSlides, language);

                setPresentation({
                    title: blueprint.mainTitle,
                    slides: processedInitialSlides
                });

                setAppStep('planning');
            }
        }
    } catch (e) {
        handleApiError(e);
        setAppStep('input');
    } finally {
        setIsLoading(false);
        setLoadingProgress(null);
    }
  }, [dllContent, pdfImages, topicContext, objectivesContext, teachingLevel, depEdMode, selectedFormat, language, t, canGenerate, incrementCount, selectedTemplate]);

  const handleGenerateDailySlides = useCallback(async (dayIndex: number) => {
    if (!lessonBlueprint) return;

    if (!canGenerate) {
      setError(t.presentation.errorGenerationLimit);
      return;
    }
    
    setLessonBlueprint(prev => {
        if (!prev) return null;
        const newDays = [...prev.days];
        newDays[dayIndex].generationStatus = 'loading';
        return {...prev, days: newDays};
    });

    setIsLoading(true);
    setError(null);
    incrementCount('generations');
    
    try {
        const dayToGenerate = lessonBlueprint.days[dayIndex];
        setLoadingMessage(t.presentation.loadingDailySlides.replace('{dayNumber}', dayToGenerate.dayNumber.toString()));
        
        const content = dllContent.trim() || topicContext.trim();
        const dailySlides = await generateK12SlidesForDay(dayToGenerate, lessonBlueprint, content, pdfImages, selectedFormat, language, selectedTemplate);
        
        setLoadingMessage(t.presentation.loadingTables);
        const slidesWithTables = await processSlidesForTables(dailySlides);
        
        const finalSlides = await processSlidesForImages(slidesWithTables, language);

        const slideIndexOfNewDay = presentation?.slides.length ?? 0;

        setPresentation(prev => ({
            title: prev?.title ?? lessonBlueprint.mainTitle,
            slides: [...(prev?.slides ?? []), ...finalSlides]
        }));
        
        setLessonBlueprint(prev => {
            if (!prev) return null;
            const newDays = [...prev.days];
            newDays[dayIndex].generationStatus = 'done';
            return {...prev, days: newDays};
        });

        setCurrentSlide(slideIndexOfNewDay);
        setAppStep('presenting');

    } catch (e) {
        handleApiError(e);
        setLessonBlueprint(prev => {
            if (!prev) return null;
            const newDays = [...prev.days];
            newDays[dayIndex].generationStatus = 'pending';
            return {...prev, days: newDays};
        });
    } finally {
        setIsLoading(false);
        setLoadingProgress(null);
    }
  }, [lessonBlueprint, dllContent, pdfImages, topicContext, selectedFormat, theme, presentation, language, t, canGenerate, incrementCount, selectedTemplate]);

  const handleSaveToLibrary = () => {
      if (!presentation) return;
      setIsSavingToLibrary(true);
      const success = savePresentation(presentation, selectedTemplate);
      
      if (success) {
          setSaveSuccessMsg(t.presentation.savedSuccess);
          setTimeout(() => setSaveSuccessMsg(''), 3000);
      } else if (storageError === 'storageFull') {
          alert(t.library.storageFull);
      }
      setIsSavingToLibrary(false);
  };

  const handleOpenFromLibrary = (saved: SavedPresentation) => {
      setPresentation(saved.data);
      // Try to determine context from saved data roughly, or default
      setSelectedTemplate(saved.template);
      setCurrentSlide(0);
      setAppStep('presenting');
  };

  const handleNextSlide = useCallback(() => {
    if (presentation && currentSlide < presentation.slides.length - 1) {
      setTransitionDirection('next');
      setCurrentSlide(prev => prev + 1);
    }
  }, [presentation, currentSlide]);

  const handlePrevSlide = useCallback(() => {
    if (currentSlide > 0) {
      setTransitionDirection('prev');
      setCurrentSlide(prev => prev - 1);
    }
  }, [currentSlide]);
  
  useEffect(() => {
    if (appStep !== 'presenting' || !presentation) return;
    const handleKeyDown = (e: KeyboardEvent) => {
        // Fix: Ignore keydown if the user is typing in an input or textarea
        if ((e.target as HTMLElement).matches('input, textarea, [contenteditable]')) {
            return;
        }

        if (e.key === 'ArrowRight' || e.key === ' ') {
            e.preventDefault();
            handleNextSlide();
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            handlePrevSlide();
        } else if (e.key === 'Escape') {
            setIsFullScreen(false);
        }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [appStep, presentation, handleNextSlide, handlePrevSlide]);
  
  const handleUpdateSpeakerNotes = (newNotes: string) => {
    if (!presentation) return;
    const updatedSlides = [...presentation.slides];
    updatedSlides[currentSlide] = { ...updatedSlides[currentSlide], speakerNotes: newNotes };
    setPresentation({ ...presentation, slides: updatedSlides });
  };
  
  const handleUpdateSlide = useCallback((updatedSlide: Slide) => {
     setPresentation(prev => {
        if (!prev) return null;
        const newSlides = [...prev.slides];
        newSlides[currentSlide] = updatedSlide;
        return { ...prev, slides: newSlides };
     });
  }, [currentSlide]);

  const handleReset = () => {
    setPresentation(null);
    setLessonBlueprint(null);
    setDllContent('');
    setPdfImages([]);
    setFileName(null);
    setCurrentSlide(0);
    setError(null);
    setTopicContext('');
    setObjectivesContext('');
    setAppStep('input');
    setIsFullScreen(false);
    if (fileInputRef.current) {
        fileInputRef.current.value = '';
    }
  };
  
  // ... readFile function unchanged ...
  const readFile = async (file: File) => {
    const fileExtension = ('.' + file.name.split('.').pop()?.toLowerCase()) || '';
    const validExtensions = ['.txt', '.md', '.pdf', '.docx'];

    if (!validExtensions.includes(fileExtension)) {
        setError(t.presentation.errorFileUpload);
        return;
    }

    setLoadingDuration(5);
    setLoadingMessage(t.presentation.loadingDocument); // UPDATED
    setIsLoading(true);
    setError(null);
    setFileName(file.name);
    setPdfImages([]);

    try {
        let text = '';
        if (fileExtension === '.pdf') {
            const arrayBuffer = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            
            for (let i = 1; i <= pdf.numPages; i++) {
                const page = await pdf.getPage(i);
                const content = await page.getTextContent();
                
                // Enhanced text extraction
                const items = content.items.filter((item): item is any => 'str' in item);
                items.sort((a, b) => {
                    const yDiff = b.transform[5] - a.transform[5];
                    if (Math.abs(yDiff) > 5) return yDiff; 
                    return a.transform[4] - b.transform[4];
                });

                let lastY = -1;
                let pageText = '';
                for (const item of items) {
                    const currentY = item.transform[5];
                    if (lastY !== -1 && Math.abs(currentY - lastY) > 5) {
                        pageText += '\n'; 
                    } else if (lastY !== -1) {
                        pageText += ' ';
                    }
                    pageText += item.str;
                    lastY = currentY;
                }
                text += pageText + '\n\n';
            }

            // Fallback for scanned PDFs (image extraction)
            if (text.trim().length < 50) {
                 const images: string[] = [];
                 for (let i = 1; i <= pdf.numPages; i++) {
                     const page = await pdf.getPage(i);
                     const viewport = page.getViewport({ scale: 1.5 });
                     const canvas = document.createElement('canvas');
                     const context = canvas.getContext('2d');
                     if (context) {
                         canvas.height = viewport.height;
                         canvas.width = viewport.width;
                         await page.render({ canvasContext: context, viewport }).promise;
                         images.push(canvas.toDataURL('image/jpeg', 0.8));
                     }
                 }
                 if (images.length > 0) {
                     setPdfImages(images);
                     setDllContent('');
                     setFileName(file.name + " (Processed as Images)");
                 } else {
                     throw new Error("No text or readable images could be extracted from this PDF.");
                 }
            } else {
                setDllContent(text);
                setPdfImages([]);
            }
        } else if (fileExtension === '.docx') {
            try {
                const arrayBuffer = await file.arrayBuffer();
                const result = await mammoth.extractRawText({ arrayBuffer });
                text = result.value;
                if (!text.trim()) {
                     throw new Error("No text found in DOCX file.");
                }
                setDllContent(text);
            } catch (docxErr) {
                 console.error("Mammoth error:", docxErr);
                 throw new Error("Failed to read Word document. Please ensure it is a valid .docx file (not .doc).");
            }
        } else {
            text = await file.text();
            setDllContent(text);
        }
    } catch (err) {
        console.error("Error parsing file:", err);
        const msg = (err as Error).message;
        setError(msg || t.presentation.errorFileRead.replace('{fileName}', file.name));
        setFileName(null);
        setDllContent('');
        setPdfImages([]);
    } finally {
        setIsLoading(false);
        // Reset file input to allow re-uploading the same file if needed (e.g. after error fix)
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      readFile(file);
    }
  };

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const clearFile = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFileName(null);
    setDllContent('');
    setPdfImages([]);
    if (fileInputRef.current) {
        fileInputRef.current.value = '';
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => { e.preventDefault(); e.stopPropagation(); setIsDragging(true); };
  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => { e.preventDefault(); e.stopPropagation(); setIsDragging(false); };
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => { e.preventDefault(); e.stopPropagation(); };
  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      readFile(file);
    }
  };

  const handleExportAsPPTX = useCallback(async () => {
    if (!presentation) return;
    setIsExporting(true);
    setExportMessage(t.presentation.exportingMessage);
    try {
        const PptxGenJS = (await import('pptxgenjs')).default;
        const pptx = new PptxGenJS();
        pptx.layout = 'LAYOUT_16x9';
        pptx.author = 'SAYUNA AI Presentation Maker';
        pptx.title = presentation.title;

        const computedStyle = getComputedStyle(document.body);
        const backgroundColor = computedStyle.getPropertyValue('--bg-surface').trim().replace('#', '');
        const brandColor = computedStyle.getPropertyValue('--brand').trim().replace('#', '');
        const textColor = computedStyle.getPropertyValue('--text-primary').trim().replace('#', '');

        for (let i = 0; i < presentation.slides.length; i++) {
            setExportMessage(t.presentation.exportingSlideMessage.replace('{current}', (i + 1).toString()).replace('{total}', presentation.slides.length.toString()));
            await new Promise(resolve => setTimeout(resolve, 10));
            
            const slideData = presentation.slides[i];
            const slide = pptx.addSlide({ masterName: 'BLANK' });
            slide.background = { color: backgroundColor };
            
            const hasImage = !!slideData.imageUrl && slideData.imageUrl !== 'error' && slideData.imageUrl !== 'loading' && slideData.imageUrl !== 'limit_reached';
            const hasContent = slideData.content && slideData.content.length > 0 && slideData.content.some(c => c.trim() !== '');
            
            let contentForPptx: any[] = [];
            let contentTextLength = 0;
            if (hasContent) {
                contentTextLength = slideData.content.join(' ').length;
                contentForPptx = slideData.content.flatMap(point => {
                    if (!point.trim()) return [];

                    const textObjects = point.split(/(\*\*.*?\*\*)/g).filter(Boolean).flatMap(part => {
                        const isBold = part.startsWith('**') && part.endsWith('**');
                        const content = isBold ? part.slice(2, -2) : part;

                        const processedParts = processTextForPptx(content);

                        return processedParts.map(p => {
                            const baseOptions: any = {
                                fontFace: 'Poppins',
                                bold: isBold,
                                color: isBold ? brandColor : textColor,
                            };
                            if (p.sub) {
                                baseOptions.subscript = true;
                            }
                            return {
                                text: p.text,
                                options: baseOptions
                            };
                        });
                    });

                    if (textObjects.length > 0) {
                        textObjects[0].options = {
                            ...textObjects[0].options,
                            bullet: !/^[A-E0-9]+\./.test(point.trim()),
                        };
                        textObjects[textObjects.length - 1].options = {
                            ...textObjects[textObjects.length - 1].options,
                            breakLine: true,
                        };
                    }
                    return textObjects;
                });

                if (contentForPptx.length > 0 && contentForPptx[contentForPptx.length - 1].options) {
                    delete contentForPptx[contentForPptx.length - 1].options.breakLine;
                }
            }

            const dynamicFontSize = calculateFontSize(contentTextLength);

            if (hasImage) {
                try { 
                    // PPTX Image size: w: 4.3, h: 4.625
                    const imgX = 0.5;
                    const imgY = 0.5;
                    const imgW = 4.3;
                    const imgH = 4.625;

                    slide.addImage({ data: slideData.imageUrl, x: imgX, y: imgY, w: imgW, h: imgH });

                    // Add Text Overlays (Patches)
                    if (slideData.textOverlays && slideData.textOverlays.length > 0) {
                        slideData.textOverlays.forEach(overlay => {
                            // Convert percentage to PPTX coordinates relative to image
                            const centerX = imgX + (overlay.x / 100) * imgW;
                            const centerY = imgY + (overlay.y / 100) * imgH;
                            
                            // Width handling: Use saved width if available (converted from px to inches), else estimate
                            const savedWidthPx = overlay.width || 0;
                            // Approximate conversion assuming image container is about 400-500px on screen
                            // 1 inch = 96px. If width is stored in pixels relative to container..
                            // Let's use a simpler heuristic: If user set a specific width in px, we map it to PPTX inches proportionally to the image width.
                            // Assuming typical onscreen image width of ~500px corresponds to 4.3 inches.
                            const scaleFactor = 4.3 / 500; 
                            
                            // Estimate width based on text length if no specific width set
                            const fontSize = overlay.fontSize || 11;
                            const charW = fontSize * 0.008; // inch per char approx
                            const paddingW = 0.2; 
                            
                            let boxW = 0;
                            if (savedWidthPx > 0) {
                                boxW = savedWidthPx * scaleFactor;
                            } else {
                                boxW = Math.max(0.6, (overlay.text.length * charW) + paddingW);
                            }
                            
                            // Height: Auto or saved? Auto is safer for text.
                            const boxH = Math.max(0.35, overlay.height ? overlay.height * scaleFactor : 0.35); 

                            // Calculate top-left from center
                            const finalX = centerX - (boxW / 2);
                            const finalY = centerY - (boxH / 2);
                            
                            const overlayColor = overlay.color || '000000';
                            const overlayBg = overlay.background === 'white' ? 'FFFFFF' : (overlay.background === 'black' ? '000000' : null);
                            const fillConfig = overlayBg ? { color: overlayBg } : undefined;

                            slide.addText(overlay.text, {
                                x: finalX,
                                y: finalY,
                                w: boxW,
                                h: boxH,
                                fontSize: fontSize,
                                color: overlayColor.replace('#', ''),
                                fill: fillConfig, 
                                align: 'left', // User might resize box, so left align is safer
                                valign: 'top',
                                // line: { color: 'E5E7EB', width: 1 }, // Remove border for cleaner look if custom formatted
                            });
                        });
                    }

                } catch (e) { 
                    console.error("Failed to add image to PPTX slide:", e);
                    slide.addText('Image could not be loaded.', { x: 0.5, y: 0.5, w: 4.3, h: 4.625, color: 'FF0000', align: 'center', valign: 'middle' });
                }
                
                slide.addText(slideData.title, { 
                    x: 5.2, y: 0.5, w: 4.3, h: 1.0, 
                    fontSize: 36, bold: true, color: brandColor, 
                    valign: 'top', fontFace: 'Poppins', fit: 'shrink'
                });

                if(hasContent) {
                    slide.addText(contentForPptx, { 
                        x: 5.2, y: 1.5, w: 4.3, h: 3.7, 
                        color: textColor, valign: 'top', 
                        fontSize: dynamicFontSize, 
                        lineSpacing: dynamicFontSize * 1.5
                    });
                }
            } else {
                slide.addText(slideData.title, { 
                    x: 0.5, y: 0.5, w: 9.0, h: 1.2, 
                    fontSize: 40, bold: true, color: brandColor, 
                    valign: 'top', fontFace: 'Poppins', fit: 'shrink'
                });
                
                if (hasContent) {
                    slide.addText(contentForPptx, { 
                        x: 0.5, y: 1.7, w: 9.0, h: 3.6, 
                        color: textColor, valign: 'top', 
                        fontSize: dynamicFontSize, 
                        lineSpacing: dynamicFontSize * 1.5
                    });
                }
            }

            if (slideData.speakerNotes) {
                slide.addNotes(slideData.speakerNotes);
            }
        }
        const safeTitle = presentation.title.replace(/[^a-z0-9]/gi, '_').toLowerCase();
        await pptx.writeFile({ fileName: `${safeTitle}_presentation.pptx` });
    } catch (error) {
        console.error("Failed to generate PPTX:", error);
        setError(t.presentation.errorPptx);
    } finally {
        setIsExporting(false);
        setExportMessage('');
    }
  }, [presentation, theme, t]);

  const handleRegenerateImage = useCallback(async (slideIndex: number, newPrompt: string) => {
    // ... same logic as before ...
    if (!presentation) return;
    
    // NOTE: We still check limit here because explicit "Regenerate" might imply using AI features in future,
    // but currently our implementation uses Wikimedia. 
    // For consistency with the user's "token saving" goal, we could remove this check too, 
    // but the button says "Generate New Image" which feels like an action.
    // Let's keep the check loose or remove it since it's a search now.
    // Removing the check to align with "Search is free".
    
    const originalSlideStyle = presentation.slides[slideIndex].imageStyle;
    setPresentation(prev => {
        if (!prev) return null;
        const updatedSlides = [...prev.slides];
        updatedSlides[slideIndex] = { ...updatedSlides[slideIndex], imagePrompt: newPrompt, imageUrl: 'loading' };
        return { ...prev, slides: updatedSlides };
    });
    try {
        const imageUrl = await generateImageFromPrompt(newPrompt, originalSlideStyle, language);
        // incrementCount('images'); // Searching doesn't cost tokens/quota
        setPresentation(prev => {
            if (!prev) return null;
            const finalSlides = [...prev.slides];
            finalSlides[slideIndex] = { ...finalSlides[slideIndex], imageUrl: imageUrl, imagePrompt: newPrompt };
            return { ...prev, slides: finalSlides };
        });
    } catch (err) {
        console.error("Image regeneration failed:", err);
        handleApiError(err);
        setPresentation(prev => {
            if (!prev) return null;
            const finalSlides = [...prev.slides];
            finalSlides[slideIndex] = { ...finalSlides[slideIndex], imageUrl: 'error', imagePrompt: newPrompt };
            return { ...prev, slides: finalSlides };
        });
    }
  }, [presentation, canGenerateImage, incrementCount, limits.images, t, language]);

  const handleUploadImage = useCallback((slideIndex: number, file: File) => {
    // ... same logic as before ...
    const reader = new FileReader();
    reader.onload = (event) => {
        const imageUrl = event.target?.result as string;
        setPresentation(prev => {
            if (!prev) return null;
            const updatedSlides = [...prev.slides];
            updatedSlides[slideIndex] = { ...updatedSlides[slideIndex], imageUrl: imageUrl, imagePrompt: "" };
            return { ...prev, slides: updatedSlides };
        });
    };
    reader.readAsDataURL(file);
  }, []);

  const renderWeeklyBlueprintView = () => {
    if (!lessonBlueprint) return null;

    return (
        <div className="w-full max-w-4xl bg-surface p-4 md:p-8 rounded-2xl shadow-neumorphic-outset animate-fade-in">
            <h2 className="text-2xl md:text-3xl font-bold text-primary mb-2">{t.presentation.weeklyBlueprintTitle}</h2>
            <p className="text-secondary mb-6">{lessonBlueprint.mainTitle}</p>

            <div className="space-y-4">
                {lessonBlueprint.days.map((day, index) => (
                    <div key={day.dayNumber} className="flex flex-col sm:flex-row items-start sm:items-center justify-between p-4 rounded-lg bg-surface border border-themed shadow-neumorphic-inset gap-4">
                        <div className="flex items-center gap-4">
                            <div className="flex-shrink-0 w-12 h-12 rounded-lg flex flex-col items-center justify-center" style={{backgroundColor: 'var(--brand-light)'}}>
                                <span className="text-xs font-semibold text-brand">{t.presentation.day}</span>
                                <span className="text-xl font-bold text-brand">{day.dayNumber}</span>
                            </div>
                            <div>
                                <h3 className="text-lg font-semibold text-primary">{day.title}</h3>
                                <p className="text-sm md:text-base text-secondary">{day.focus}</p>
                            </div>
                        </div>
                        
                        <div className="w-full sm:w-auto flex justify-end">
                            {day.generationStatus === 'pending' && (
                                <button 
                                    onClick={() => handleGenerateDailySlides(index)} 
                                    disabled={!canGenerate}
                                    className="px-4 py-2 text-sm font-semibold bg-brand text-brand-contrast rounded-lg shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all disabled:opacity-50 disabled:cursor-not-allowed w-full sm:w-auto"
                                >
                                    {t.presentation.generateSlidesButton}
                                </button>
                            )}
                            {day.generationStatus === 'loading' && (
                                <div className="px-4 py-2 text-sm font-semibold text-secondary flex items-center gap-2">
                                    <div className="w-4 h-4 border-2 border-t-2 border-themed border-t-brand rounded-full animate-spin"></div>
                                    {t.presentation.generatingButton}
                                </div>
                            )}
                            {day.generationStatus === 'done' && (
                                <div className="px-4 py-2 text-sm font-semibold text-emerald-500 flex items-center gap-2">
                                    <CheckCircle2Icon className="w-5 h-5" />
                                    {t.presentation.completeStatus}
                                </div>
                            )}
                        </div>
                    </div>
                ))}
            </div>
             <div className="mt-8 flex flex-col sm:flex-row justify-center items-center gap-4">
                <button onClick={handleReset} className="w-full sm:w-auto px-6 py-3 text-base font-semibold bg-surface text-secondary rounded-lg shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all">
                    <RefreshCwIcon className="w-5 h-5 inline-block mr-2" />
                    {t.presentation.startOverButton}
                </button>
                 <button 
                    onClick={() => { setCurrentSlide(0); setAppStep('presenting'); }} 
                    disabled={!presentation || presentation.slides.length === 0}
                    className="w-full sm:w-auto px-6 py-3 text-base font-semibold bg-brand text-brand-contrast rounded-lg shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                     {t.presentation.viewPresentationButton}
                     <ArrowRightIcon className="w-5 h-5 inline-block ml-2" />
                </button>
            </div>
        </div>
    );
  };

  const renderPresentationView = () => {
    if (!presentation || !presentation.slides || presentation.slides.length === 0) {
      return (
        <div className="w-full max-w-4xl bg-surface p-8 rounded-2xl shadow-neumorphic-outset animate-fade-in text-center">
            <h2 className="text-2xl font-bold text-primary mb-4">Presentation Error</h2>
            <p className="text-secondary mb-6">{t.presentation.errorGeneratePresentation}</p>
            <button onClick={handleReset} className="px-6 py-3 text-base font-semibold bg-surface text-secondary rounded-lg shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all">
                <RefreshCwIcon className="w-5 h-5 inline-block mr-2" />
                {t.presentation.startOverButton}
            </button>
        </div>
      );
    }

    const isPlanViewAvailable = lessonBlueprint !== null;
    const { slides } = presentation;

    if (!slides[currentSlide]) {
        console.error("Error: currentSlide index is out of bounds. Resetting to 0.");
        setCurrentSlide(0);
        return null;
    }

    return (
      <div className={`w-full max-w-7xl mx-auto flex flex-col items-center gap-6 ${isFullScreen ? 'p-0' : 'p-2 md:p-4'}`}>
        <div className={`w-full transition-all duration-300 ${isFullScreen ? 'fixed inset-0 z-[100] bg-surface' : 'relative'}`}>
            <div className={`relative w-full ${isFullScreen ? 'h-full flex items-center justify-center' : ''}`}>
                <div className={`${isFullScreen ? 'w-[95vw] h-auto' : 'w-full'}`}>
                    <SlideComponent 
                        slide={slides[currentSlide]} 
                        slideIndex={currentSlide} 
                        direction={transitionDirection}
                        onRegenerateImage={handleRegenerateImage}
                        onUploadImage={handleUploadImage}
                        onUpdateSlide={handleUpdateSlide}
                    />
                </div>
            </div>
        </div>

        {!isFullScreen && (
            <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="md:col-span-1 bg-surface rounded-2xl shadow-neumorphic-outset p-4 flex flex-col justify-between order-1 md:order-none">
                    <div className="flex justify-between items-center mb-4">
                        <span className="text-sm font-semibold text-secondary">
                            Slide {currentSlide + 1} / {slides.length}
                        </span>
                        <div className="flex gap-2">
                            <button
                                onClick={() => setIsFullScreen(!isFullScreen)}
                                className="p-3 bg-surface text-primary rounded-lg shadow-neumorphic-outset-sm hover:shadow-neumorphic-inset transition-all"
                                title={isFullScreen ? "Exit Full Screen" : "Full Screen"}
                            >
                                {isFullScreen ? <MinimizeIcon className="w-5 h-5" /> : <MaximizeIcon className="w-5 h-5" />}
                            </button>
                             <button 
                                onClick={handleExportAsPPTX} 
                                disabled={isExporting}
                                className="p-3 bg-surface text-primary rounded-lg shadow-neumorphic-outset-sm hover:shadow-neumorphic-inset transition-all" 
                                title={t.presentation.exportButton}
                            >
                                {isExporting ? <div className="w-5 h-5 border-2 border-t-2 border-themed border-t-brand rounded-full animate-spin"></div> : <DownloadIcon className="w-5 h-5" />}
                            </button>
                            <button 
                                onClick={handleSaveToLibrary} 
                                disabled={isSavingToLibrary}
                                className="p-3 bg-surface text-primary rounded-lg shadow-neumorphic-outset-sm hover:shadow-neumorphic-inset transition-all" 
                                title={t.presentation.saveToLibraryButton}
                            >
                                {isSavingToLibrary ? <div className="w-5 h-5 border-2 border-t-2 border-themed border-t-brand rounded-full animate-spin"></div> : <BookOpenIcon className="w-5 h-5" />}
                            </button>
                        </div>
                    </div>

                    <div className="flex justify-center items-center gap-4">
                        <button onClick={handlePrevSlide} disabled={currentSlide === 0} className="p-4 bg-surface text-primary rounded-full shadow-neumorphic-outset-sm hover:shadow-neumorphic-inset transition-all disabled:opacity-50 disabled:cursor-not-allowed">
                            <ArrowLeftIcon className="w-6 h-6" />
                        </button>
                        <button onClick={handleNextSlide} disabled={currentSlide === slides.length - 1} className="p-4 bg-brand text-brand-contrast rounded-full shadow-neumorphic-outset hover:shadow-neumorphic-inset transition-all disabled:opacity-50 disabled:cursor-not-allowed">
                            <ArrowRightIcon className="w-6 h-6" />
                        </button>
                    </div>

                    <div className="flex justify-center items-center gap-2 mt-4 text-xs text-secondary">
                        {isExporting && exportMessage}
                        {saveSuccessMsg && <span className="text-emerald-500 font-semibold">{saveSuccessMsg}</span>}
                    </div>
                    
                    <div className="mt-4 border-t border-themed pt-4 flex gap-2">
                       {isPlanViewAvailable && (
                           <button onClick={() => setAppStep('planning')} className="flex-1 px-4 py-2 text-sm font-semibold bg-surface text-secondary rounded-lg shadow-neumorphic-outset-sm hover:shadow-neumorphic-inset transition-all">
                               <ArrowLeftIcon className="w-4 h-4 inline-block mr-1" />
                               {t.presentation.backToPlanButton}
                           </button>
                       )}
                       <button onClick={handleReset} className="flex-1 px-4 py-2 text-sm font-semibold bg-surface text-secondary rounded-lg shadow-neumorphic-outset-sm hover:shadow-neumorphic-inset transition-all">
                           <RefreshCwIcon className="w-4 h-4 inline-block mr-1" />
                           {t.presentation.startOverButton}
                       </button>
                    </div>
                </div>

                <div className="md:col-span-2 bg-surface rounded-2xl shadow-neumorphic-outset p-6 order-2 md:order-none">
                    <h3 className="text-lg font-bold text-primary mb-3">{t.presentation.speakerNotesTitle}</h3>
                    <textarea
                        value={slides[currentSlide].speakerNotes}
                        onChange={(e) => handleUpdateSpeakerNotes(e.target.value)}
                        placeholder={t.presentation.speakerNotesPlaceholder}
                        className="w-full h-48 p-4 text-base bg-surface rounded-lg shadow-neumorphic-inset outline-none focus:ring-2 focus:ring-brand transition-all custom-scrollbar"
                    />
                </div>
            </div>
        )}
      </div>
    );
  };

  const renderInputView = () => {

    const renderDepEdInputs = () => (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
          {/* SINGLE HIDDEN INPUT FOR BOTH CARDS */}
          <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept=".docx,.pdf,.txt,.md" />

          {/* Left Side: Weekly Plan */}
          <div 
              onClick={() => setDepEdMode('weekly')}
              className={`p-6 rounded-2xl transition-all cursor-pointer ${depEdMode === 'weekly' ? 'shadow-neumorphic-outset bg-brand-light' : 'shadow-neumorphic-inset opacity-70 hover:opacity-100'}`}
          >
              <div className="flex items-center gap-3 mb-4">
                  <CalendarDaysIcon className="w-7 h-7 text-brand" />
                  <h3 className="text-xl font-bold text-primary">{t.main.weeklyPlanButton}</h3>
              </div>
              <p className="text-sm text-secondary mb-4">{t.main.weeklyPlanDescription}</p>
              
              {/* Content input for weekly */}
              <div className="flex flex-col items-center">
                  <div 
                      onDragEnter={handleDragEnter} onDragLeave={handleDragLeave} onDragOver={handleDragOver} onDrop={handleDrop}
                      onClick={handleUploadClick}
                      className="w-full h-28 p-2 border-2 border-dashed border-themed rounded-xl flex flex-col items-center justify-center text-center transition-all bg-surface hover:bg-opacity-80"
                  >
                      {fileName && depEdMode === 'weekly' ? (
                          <>
                              <FileTextIcon className="w-8 h-8 text-brand mb-1"/>
                              <p className="font-semibold text-primary text-sm">{fileName}</p>
                              <button onClick={clearFile} className="mt-1 text-xs text-red-500 hover:underline">{t.main.removeFile}</button>
                          </>
                      ) : (
                          <>
                              <UploadCloudIcon className="w-8 h-8 text-secondary mb-1"/>
                              <p className="font-semibold text-primary text-sm">{t.main.uploadPrompt}</p>
                          </>
                      )}
                  </div>
                  <div className="w-full max-w-sm mx-auto flex items-center my-4">
                      <div className="flex-grow h-px bg-themed"></div>
                      <span className="flex-shrink-0 bg-transparent px-2 text-xs font-semibold text-secondary uppercase">{t.main.or}</span>
                      <div className="flex-grow h-px bg-themed"></div>
                  </div>
                   <textarea value={topicContext} onChange={(e) => setTopicContext(e.target.value)}
                      placeholder={t.main.topicPlaceholderWeekly}
                      rows={3}
                      className="w-full p-3 text-sm bg-surface rounded-lg shadow-neumorphic-inset outline-none focus:ring-2 focus:ring-brand transition-all custom-scrollbar"
                  />
              </div>
          </div>
          
          {/* Right Side: Single Lesson */}
          <div 
              onClick={() => setDepEdMode('single')}
              className={`p-6 rounded-2xl transition-all cursor-pointer ${depEdMode === 'single' ? 'shadow-neumorphic-outset bg-brand-light' : 'shadow-neumorphic-inset opacity-70 hover:opacity-100'}`}
          >
              <div className="flex items-center gap-3 mb-4">
                  <PresentationIcon className="w-7 h-7 text-brand" />
                  <h3 className="text-xl font-bold text-primary">{t.main.singleLessonButton}</h3>
              </div>
              <p className="text-sm text-secondary mb-4">{t.main.singleLessonDescription}</p>
              
              {/* Content input for single */}
               <div className="flex flex-col items-center">
                  <div 
                      onDragEnter={handleDragEnter} onDragLeave={handleDragLeave} onDragOver={handleDragOver} onDrop={handleDrop}
                      onClick={handleUploadClick}
                      className="w-full h-28 p-2 border-2 border-dashed border-themed rounded-xl flex flex-col items-center justify-center text-center transition-all bg-surface hover:bg-opacity-80"
                  >
                      {fileName && depEdMode === 'single' ? (
                          <>
                              <FileTextIcon className="w-8 h-8 text-brand mb-1"/>
                              <p className="font-semibold text-primary text-sm">{fileName}</p>
                              <button onClick={clearFile} className="mt-1 text-xs text-red-500 hover:underline">{t.main.removeFile}</button>
                          </>
                      ) : (
                          <>
                              <UploadCloudIcon className="w-8 h-8 text-secondary mb-1"/>
                              <p className="font-semibold text-primary text-sm">{t.main.uploadPrompt}</p>
                          </>
                      )}
                  </div>
                  <div className="w-full max-w-sm mx-auto flex items-center my-4">
                      <div className="flex-grow h-px bg-themed"></div>
                      <span className="flex-shrink-0 bg-transparent px-2 text-xs font-semibold text-secondary uppercase">{t.main.or}</span>
                      <div className="flex-grow h-px bg-themed"></div>
                  </div>
                   <textarea value={topicContext} onChange={(e) => setTopicContext(e.target.value)}
                      placeholder={t.main.topicPlaceholder}
                      rows={3}
                      className="w-full p-3 text-sm bg-surface rounded-lg shadow-neumorphic-inset outline-none focus:ring-2 focus:ring-brand transition-all custom-scrollbar"
                  />
              </div>
          </div>
      </div>
    );

    const isContentReady = teachingLevel === 'College' 
        ? (topicContext.trim().length > 0 && objectivesContext.trim().length > 0)
        : (dllContent.trim().length > 0 || topicContext.trim().length > 0 || (pdfImages && pdfImages.length > 0));

    return (
    <div className="w-full max-w-5xl mx-auto">
        <div className="text-center mb-10">
            <h1 className="text-3xl md:text-5xl font-extrabold text-primary leading-tight">
                {t.app.mainTitle} <span className="text-brand block sm:inline">{t.app.presentationMaker}</span>
            </h1>
            <p className="text-sm md:text-lg text-secondary mt-4 max-w-2xl mx-auto">{t.app.tagline}</p>
        </div>

        <div className="bg-surface p-4 md:p-8 rounded-2xl shadow-neumorphic-outset space-y-8">
            {/* Step 1: Teaching Level */}
            <div>
                <h3 className="text-xl font-semibold text-primary mb-4 text-center">{t.main.step1Title}</h3>
                <div className="flex flex-col sm:flex-row justify-center gap-4">
                    <button 
                        onClick={() => setTeachingLevel('K-12')} 
                        className={`px-6 py-3 rounded-xl font-semibold transition-all w-full sm:w-60 flex flex-col items-center gap-2 ${teachingLevel === 'K-12' ? 'bg-brand text-brand-contrast shadow-neumorphic-outset' : 'bg-surface text-secondary hover:shadow-neumorphic-outset-sm'}`}
                    >
                        <BookOpenIcon className="w-6 h-6"/>
                        <span>{t.main.k12Button}</span>
                    </button>
                    <button 
                        onClick={() => setTeachingLevel('College')}
                        className={`px-6 py-3 rounded-xl font-semibold transition-all w-full sm:w-60 flex flex-col items-center gap-2 ${teachingLevel === 'College' ? 'bg-brand text-brand-contrast shadow-neumorphic-outset' : 'bg-surface text-secondary hover:shadow-neumorphic-outset-sm'}`}
                    >
                        <GraduationCapIcon className="w-6 h-6"/>
                        <span>{t.main.collegeButton}</span>
                    </button>
                </div>
            </div>
            
            {/* Step 2: Input Content */}
            <div className="pt-8 border-t border-themed">
                {teachingLevel === 'K-12' && (
                  <div className="animate-fade-in">
                      <h3 className="text-xl font-semibold text-primary mb-4 text-center">{t.main.step2TitleDepEd}</h3>
                      {renderDepEdInputs()}
                      <div className="flex flex-wrap justify-center gap-2 my-6 p-1 bg-surface rounded-xl shadow-neumorphic-inset w-full sm:w-max mx-auto">
                          {(['K-12', 'MATATAG', '5Es Model', '4As Model'] as LessonFormat[]).map(format => (
                              <button key={format} onClick={() => setSelectedFormat(format)}
                                  className={`flex-grow sm:flex-grow-0 px-4 py-1.5 text-sm font-semibold rounded-lg sm:rounded-full transition-all ${selectedFormat === format ? 'text-brand shadow-neumorphic-outset-sm' : 'text-secondary'}`}>
                                  {format}
                              </button>
                          ))}
                      </div>
                  </div>
                )}
                
                {teachingLevel === 'College' && (
                  <div className="animate-fade-in">
                      <h3 className="text-xl font-semibold text-primary mb-4 text-center">{t.main.step2TitleCollege}</h3>
                       <div className="max-w-xl mx-auto space-y-4">
                          <div>
                              <label className="block text-base font-medium text-secondary mb-2">{t.main.collegeTopic}</label>
                              <input type="text" value={topicContext} onChange={(e) => setTopicContext(e.target.value)}
                                  placeholder={t.main.collegeTopicPlaceholder}
                                  className="w-full px-4 py-3 text-lg rounded-xl neumorphic-input outline-none focus:ring-2 focus:ring-brand transition"
                              />
                          </div>
                          <div>
                              <label className="block text-base font-medium text-secondary mb-2">{t.main.collegeObjectives}</label>
                              <textarea value={objectivesContext} onChange={(e) => setObjectivesContext(e.target.value)}
                                  placeholder={t.main.collegeObjectivesPlaceholder}
                                  rows={4}
                                  className="w-full px-4 py-3 text-base rounded-xl neumorphic-input outline-none focus:ring-2 focus:ring-brand transition"
                              />
                          </div>
                      </div>
                  </div>
                )}
            </div>

            {/* Step 3: Select Template */}
            <div className="pt-8 border-t border-themed">
                 <h3 className="text-xl font-semibold text-primary mb-4 text-center">{t.main.step3Title}</h3>
                 <TemplateSelector selected={selectedTemplate} onSelect={setSelectedTemplate} />
            </div>
                
            {error && <p className="text-center text-red-500 bg-red-500/10 p-3 rounded-lg mt-6">{error}</p>}

            {/* Generate Button */}
            <div className="mt-8 text-center">
                <button onClick={handleCreatePlan} disabled={isLoading || !isContentReady || !canGenerate}
                    className="w-full sm:w-auto px-8 py-4 text-xl font-semibold rounded-2xl neumorphic-btn-primary"
                >
                    <MagicWandIcon className="w-6 h-6 inline-block mr-3" />
                        {teachingLevel === 'College' ? t.main.generateCollegeButton : (depEdMode === 'weekly' ? t.main.generateK12Button : t.main.generateSingleLessonButton)}
                </button>
                {!canGenerate && <p className="text-center text-yellow-600 dark:text-yellow-400 mt-4">{t.presentation.errorGenerationLimit}</p>}
            </div>
        </div>
    </div>
  );
  }

  const renderContent = () => {
    if (isLoading) return <Loader customMessage={loadingMessage} estimatedDuration={loadingDuration} progress={loadingProgress} />;
    
    switch(appStep) {
        case 'input': return renderInputView();
        case 'planning': return renderWeeklyBlueprintView();
        case 'presenting': return renderPresentationView();
        case 'library': return <LibraryView 
            presentations={savedPresentations} 
            onOpen={handleOpenFromLibrary} 
            onDelete={deletePresentation}
            onGoHome={() => setAppStep('input')}
        />;
        default: return renderInputView();
    }
  }

  return (
    <div className="min-h-screen bg-surface flex flex-col">
        <Header 
            usage={{ generations, images, limits }} 
            onLibraryClick={() => setAppStep('library')}
            onHomeClick={() => setAppStep('input')}
        />
        <main className="w-full mx-auto p-4 flex-grow flex justify-center items-start mt-8">
          {renderContent()}
        </main>
        <Footer />
    </div>
  );
};

export default App;
