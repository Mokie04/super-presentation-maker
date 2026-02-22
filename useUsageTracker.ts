
import { useState, useCallback, useEffect } from 'react';

// --- CONFIGURABLE LIMITS ---
// Cost Optimization: Reduced limits to meet a stricter budget goal.
// 5 major text generations and 30 image generations per day.
export const MAX_DAILY_GENERATIONS = 5;
export const MAX_DAILY_IMAGES = 30;

const getTodaysDateString = () => new Date().toDateString();

// Helper to manage cookie backup
const setCookie = (name: string, value: string, days: number) => {
    if (typeof document === 'undefined') return;
    const expires = new Date(Date.now() + days * 864e5).toUTCString();
    document.cookie = name + '=' + encodeURIComponent(value) + '; expires=' + expires + '; path=/';
};

const getCookie = (name: string) => {
    if (typeof document === 'undefined') return null;
    return document.cookie.split('; ').reduce((r, v) => {
        const parts = v.split('=');
        return parts[0] === name ? decodeURIComponent(parts[1]) : r;
    }, '');
};

/**
 * A hook to manage and track daily API usage limits.
 * Uses synchronous initialization to prevent "refresh exploits".
 */
export const useUsageTracker = () => {
    // Lazy initialization: Read from storage BEFORE the first render.
    // This prevents the state from momentarily being 0 (allowed) after a refresh.
    const [counts, setCounts] = useState(() => {
        if (typeof localStorage === 'undefined') return { generations: 0, images: 0 };

        const today = getTodaysDateString();
        const storedDate = localStorage.getItem('sayuna_usage_date');

        if (storedDate === today) {
            // Priority: LocalStorage -> Cookie -> 0
            const localGen = parseInt(localStorage.getItem('sayuna_generation_count') || '-1', 10);
            const cookieGen = parseInt(getCookie('sayuna_generation_count') || '-1', 10);
            
            const localImg = parseInt(localStorage.getItem('sayuna_image_count') || '-1', 10);
            const cookieImg = parseInt(getCookie('sayuna_image_count') || '-1', 10);

            // Use the higher value to prevent clearing cache exploits (to some degree)
            return {
                generations: Math.max(0, localGen, cookieGen),
                images: Math.max(0, localImg, cookieImg)
            };
        } else {
            // Reset for new day
            return { generations: 0, images: 0 };
        }
    });

    /**
     * Persists the current counts to both LocalStorage and Cookies.
     */
    const persistCounts = useCallback((newCounts: { generations: number, images: number }) => {
        const today = getTodaysDateString();
        
        localStorage.setItem('sayuna_usage_date', today);
        localStorage.setItem('sayuna_generation_count', String(newCounts.generations));
        localStorage.setItem('sayuna_image_count', String(newCounts.images));

        // Sync to cookies as backup (lasts 1 day)
        setCookie('sayuna_generation_count', String(newCounts.generations), 1);
        setCookie('sayuna_image_count', String(newCounts.images), 1);
    }, []);

    /**
     * Increments a specific usage type ('generations' or 'images').
     */
    const incrementCount = useCallback((type: 'generations' | 'images') => {
        setCounts(prevCounts => {
            const today = getTodaysDateString();
            const storedDate = localStorage.getItem('sayuna_usage_date');

            let newCounts;

            if (storedDate !== today) {
                // New day detected during action: reset and increment
                newCounts = { generations: 0, images: 0 };
                newCounts[type] = 1;
            } else {
                // Normal increment
                newCounts = {
                    ...prevCounts,
                    [type]: (prevCounts[type] || 0) + 1,
                };
            }
            
            persistCounts(newCounts);
            return newCounts;
        });
    }, [persistCounts]);

    // Ensure we sync on mount just in case (e.g. storage cleared manually but in-memory state is old)
    useEffect(() => {
        const today = getTodaysDateString();
        const storedDate = localStorage.getItem('sayuna_usage_date');
        if (storedDate !== today) {
             // If date mismatch in storage, we might need to reset, 
             // but our initial state logic handled the primary load. 
             // This is just a sanity check.
             persistCounts(counts); 
        }
    }, [counts, persistCounts]);

    return {
        ...counts,
        limits: {
            generations: MAX_DAILY_GENERATIONS,
            images: MAX_DAILY_IMAGES,
        },
        incrementCount,
        canGenerate: counts.generations < MAX_DAILY_GENERATIONS,
        canGenerateImage: counts.images < MAX_DAILY_IMAGES,
    };
};
