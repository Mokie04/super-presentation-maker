
import { useState, useEffect, useCallback } from 'react';
import { SavedPresentation, Presentation, TemplateName } from './types';

const LIBRARY_STORAGE_KEY = 'sayuna_presentation_library';

export const usePresentationLibrary = () => {
    const [savedPresentations, setSavedPresentations] = useState<SavedPresentation[]>([]);
    const [storageError, setStorageError] = useState<string | null>(null);

    // Load from local storage on mount
    useEffect(() => {
        try {
            const raw = localStorage.getItem(LIBRARY_STORAGE_KEY);
            if (raw) {
                setSavedPresentations(JSON.parse(raw));
            }
        } catch (e) {
            console.error("Failed to load library:", e);
        }
    }, []);

    const savePresentation = useCallback((presentation: Presentation, template: TemplateName) => {
        setStorageError(null);
        try {
            const newEntry: SavedPresentation = {
                id: Date.now().toString(),
                title: presentation.title || 'Untitled Presentation',
                dateSaved: Date.now(),
                data: presentation,
                slideCount: presentation.slides.length,
                template: template
            };

            const updatedList = [newEntry, ...savedPresentations];
            
            // Attempt to save
            try {
                localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(updatedList));
                setSavedPresentations(updatedList);
                return true;
            } catch (e: any) {
                if (e.name === 'QuotaExceededError' || e.code === 22) {
                    setStorageError('storageFull');
                    return false;
                }
                throw e;
            }
        } catch (e) {
            console.error("Failed to save presentation:", e);
            return false;
        }
    }, [savedPresentations]);

    const deletePresentation = useCallback((id: string) => {
        const updatedList = savedPresentations.filter(p => p.id !== id);
        setSavedPresentations(updatedList);
        localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(updatedList));
    }, [savedPresentations]);

    return {
        savedPresentations,
        savePresentation,
        deletePresentation,
        storageError
    };
};
