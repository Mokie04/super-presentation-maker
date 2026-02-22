
import { GoogleGenAI, Type } from "@google/genai";
import { Presentation, Slide, LessonBlueprint, DayPlan, ImageStyle, TemplateName } from '../types';

// Centralize model names.
const TEXT_MODEL = "gemini-3-flash-preview";
// Using gemini-2.5-flash-image for EDITING only.
const IMAGE_MODEL = "gemini-2.5-flash-image";
const ENABLE_PAID_AI_EDITING = process.env.ENABLE_PAID_AI_EDITING === 'true';

// Per instructions, assume process.env.API_KEY is available in the execution environment.
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

// --- CACHING UTILITIES ---
// Updated cache keys to v2 to invalidate previous non-image-optimized generations
const CACHE_KEYS = {
    BLUEPRINT: 'sayuna_cache_blueprint_v2',
    SINGLE_LESSON: 'sayuna_cache_single_v2',
    COLLEGE: 'sayuna_cache_college_v2'
};

interface CacheEntry<T> {
    key: string; // Hash of the input content
    data: T;
    timestamp: number;
}

const generateHash = (str: string): string => {
    let hash = 0;
    if (str.length === 0) return hash.toString();
    for (let i = 0; i < str.length; i++) {
        const chr = str.charCodeAt(i);
        hash = ((hash << 5) - hash) + chr;
        hash |= 0; // Convert to 32bit integer
    }
    return hash.toString();
};

const getFromCache = <T>(storeKey: string, contentHash: string): T | null => {
    try {
        const raw = localStorage.getItem(storeKey);
        if (!raw) return null;
        const entry: CacheEntry<T> = JSON.parse(raw);
        // Valid if hash matches and less than 24 hours old
        if (entry.key === contentHash && (Date.now() - entry.timestamp) < 86400000) {
            console.log(`[Cache Hit] Serving ${storeKey} from cache.`);
            return entry.data;
        }
    } catch (e) {
        console.warn('Cache read error', e);
    }
    return null;
};

const saveToCache = <T>(storeKey: string, contentHash: string, data: T) => {
    try {
        const entry: CacheEntry<T> = {
            key: contentHash,
            data,
            timestamp: Date.now()
        };
        localStorage.setItem(storeKey, JSON.stringify(entry));
    } catch (e) {
        console.warn('Cache write error (likely quota)', e);
    }
};


// Helper to clean and split content
function cleanSlideContent(content: string[]): string[] {
    const cleaned: string[] = [];
    const splitMarker = "|||SPLIT|||";

    for (const item of content) {
        let formatted = item;

        // 0. Normalize newlines to splits first
        formatted = formatted.replace(/\n/g, splitMarker);

        // 1. Handle Numbered Lists (e.g. "1. Question", "2. Answer")
        formatted = formatted.replace(/([.?!])\s*(\d+\.)/g, `$1${splitMarker}$2`);
        formatted = formatted.replace(/([a-z])(\d+\.)/g, `$1${splitMarker}$2`);
        formatted = formatted.replace(/(\s)(\d+\.\s+[A-Z])/g, `${splitMarker}$2`);

        // 2. Handle Options (A., B., etc.)
        formatted = formatted.replace(/([.?!])\s*([A-E]\.)/g, `$1${splitMarker}$2`);
        formatted = formatted.replace(/([a-z])([A-E]\.)/g, `$1${splitMarker}$2`);
        formatted = formatted.replace(/(\s)([A-E]\.)/g, `${splitMarker}$2`);

        // 3. Handle Definition Clumping
        formatted = formatted.replace(/([.?!])\s*([A-Z][a-zA-Z\s-]{1,30}:)/g, `$1${splitMarker}$2`);
        
        // 4. Handle Bullets
        formatted = formatted.replace(/(\s|^|[:.;])([-•*]\s)/g, (match, p1, p2) => {
             return `${p1}${splitMarker}${p2}`;
        });

        const parts = formatted.split(splitMarker);
        
        parts.forEach(p => {
            let trimmed = p.trim();
            if (trimmed) {
                trimmed = trimmed.replace(/^[-•*]\s+/, '');
                if (trimmed.length > 0) {
                     cleaned.push(trimmed);
                }
            }
        });
    }
    return cleaned;
}

// --- K-12 GENERATION LOGIC ---

// PHASE 1: DEEP ANALYSIS & BLUEPRINT CREATION
export async function createK12LessonBlueprint(content: string, images: string[] | null, format: string, language: 'EN' | 'FIL'): Promise<LessonBlueprint> {
    // 1. Check Cache
    const contentHash = generateHash(content + (images?.length || 0) + format + language);
    const cached = getFromCache<LessonBlueprint>(CACHE_KEYS.BLUEPRINT, contentHash);
    if (cached) return cached;

    const prompt = `
        You are a Master K-12 Teacher and Instructional Designer. Your task is to EXTRACT and STRUCTURE the provided Daily Lesson Log (DLL) or Lesson Plan content into a blueprint.

        **CRITICAL INSTRUCTION:** 
        STRICTLY ADHERE to the provided content. Do not invent new topics or deviate from the source material unless the content is clearly insufficient (e.g., only 1 day provided for a 5-day plan), in which case you may logically extrapolate based *only* on the provided Learning Competency.

        **LANGUAGE OF OUTPUT:** You MUST generate all content in ${language === 'FIL' ? 'Filipino' : 'English'}.
        **PEDAGOGICAL FORMAT TO FOLLOW:** ${format}

        **INPUT CONTENT:**
        ${images && images.length > 0 ? "(REFER TO THE ATTACHED IMAGES FOR THE CONTENT OF THE LESSON LOG)" : `\`\`\`${content}\`\`\``}

        **YOUR THREE-STEP PROCESS:**

        **STEP 1: Core Component Identification**
        - **Subject, Grade, Quarter, Title:** Extract the Subject, Grade Level, Quarter, and Title from the text.
        - **Learning Competency:** Find the primary Learning Competency code and description.

        **STEP 2: SMART Objective Formulation**
        - **Extract Existing Objectives:** Prioritize using the objectives explicitly listed in the content.
        - **Refine if needed:** Ensure they are SMART, but keep them aligned with the author's intent.
        - **Consolidate for Students:** Create a separate, consolidated list of 2-3 **student-facing objectives**.

        **STEP 3: Daily Plan Structuring**
        - **Breakdown:** Structure the lesson into a logical 5-day plan based on the log.
        - **Daily Focus:** For each day, provide a concise 'focus' summary based on the text.

        **FINAL OUTPUT (JSON FORMAT ONLY):**
        Return a single JSON object matching this schema. Do not add any extra text or explanations.
    `;

    const responseSchema = {
        type: Type.OBJECT,
        properties: {
            mainTitle: { type: Type.STRING },
            subject: { type: Type.STRING },
            gradeLevel: { type: Type.STRING },
            quarter: { type: Type.STRING },
            learningCompetency: { type: Type.STRING },
            smartObjectives: { type: Type.ARRAY, items: { type: Type.STRING } },
            studentFacingObjectives: { type: Type.ARRAY, items: { type: Type.STRING } },
            days: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        dayNumber: { type: Type.INTEGER },
                        title: { type: Type.STRING },
                        focus: { type: Type.STRING }
                    },
                    required: ["dayNumber", "title", "focus"]
                }
            }
        },
        required: ["mainTitle", "subject", "learningCompetency", "smartObjectives", "studentFacingObjectives", "days"]
    };
    
    const parts: any[] = [{ text: prompt }];

    if (images && images.length > 0) {
        images.forEach(img => {
            const base64 = img.includes('base64,') ? img.split('base64,')[1] : img;
            parts.push({
                inlineData: {
                    mimeType: 'image/jpeg',
                    data: base64,
                },
            });
        });
    }

    const response = await ai.models.generateContent({
        model: TEXT_MODEL,
        contents: { parts },
        config: {
            responseMimeType: "application/json",
            responseSchema: responseSchema,
            temperature: 0.2, // Lowered for strict adherence
            thinkingConfig: { thinkingBudget: 2048 },
        },
    });

    const result = JSON.parse((response.text ?? '').trim()) as LessonBlueprint;
    
    // Save to Cache
    saveToCache(CACHE_KEYS.BLUEPRINT, contentHash, result);
    
    return result;
}


// PHASE 2: SLIDE GENERATION (PER DAY)
export async function generateK12SlidesForDay(day: DayPlan, blueprint: LessonBlueprint, originalContent: string, images: string[] | null, format: string, language: 'EN' | 'FIL', templateName: TemplateName): Promise<Slide[]> {
    let prompt = "";
    const commonRules = `
    **CRITICAL DIRECTIVES:**
    1.  **SOURCE OF TRUTH:** Base the slide content STRICTLY on the provided REFERENCE CONTENT. Do not use external knowledge unless the provided text is unintelligible.
    2.  **THE 6x6 RULE (STRICT):** Adhere to the 6x6 rule for slide content. Aim for a maximum of 6 bullet points (lines) per slide, and a maximum of 6-8 words per bullet point.
    3.  **IMAGE SEARCH KEYWORDS (CRITICAL):** 
        - For \`imagePrompt\`, you MUST provide **2-4 specific keywords** to search for an image.
        - **DO NOT** write a full sentence. **DO NOT** write "An image of...".
        - **CORRECT EXAMPLE:** "Photosynthesis Diagram", "Jose Rizal Portrait", "Plant Cell Structure".
        - **INCORRECT EXAMPLE:** "A detailed illustration showing the process of photosynthesis."
    4.  **SPEAKER NOTES:** Provide actionable speaker notes for EACH slide based on the text.
    5.  **PEDAGOGICAL ALIGNMENT:** Follow the **${format}** model sections.
    `;
    
    let sections = "";
    if (format === 'K-12') sections = `A. Review (IV-A), B. Motivation (IV-B), C. Content (IV-C), D. Discussion (IV-D), E. Concept Development (IV-E), F. Practice (IV-F), G. Application (IV-G), H. Generalization (IV-H), I. Evaluation (IV-I), J. Assignment (IV-J)`;
    else if (format === 'MATATAG') sections = `A. Activating Prior Knowledge, B. Establishing Purpose, C. Unlocking Vocabulary, D. Developing Understanding, E. Application, F. Generalization, G. Evaluating Learning, H. Homework`;
    else if (format === '5Es Model') sections = `1. ENGAGE, 2. EXPLORE, 3. EXPLAIN, 4. ELABORATE, 5. EVALUATE`;
    else if (format === '4As Model') sections = `1. MOTIVATION, 2. ACTIVITY, 3. ANALYSIS, 4. ABSTRACTION, 5. APPLICATION, 6. EVALUATE`;
    else sections = `1. Title, 2. Introduction/Review, 3. Core Concepts, 4. Practice/Activity, 5. Assessment`;

    prompt = `
        You are a professional K-12 Instructional Designer creating a slide deck for a teacher.
        
        **LANGUAGE OF OUTPUT:** You MUST generate all content in ${language === 'FIL' ? 'Filipino' : 'English'}.
        **PRESENTATION STYLE:** ${templateName}.

        **LESSON CONTEXT:**
        - Title: ${blueprint.mainTitle}
        - Subject: ${blueprint.subject}
        - Competency: ${blueprint.learningCompetency}
        
        **TODAY'S TARGET (DAY ${day.dayNumber}):**
        - Title: ${day.title}
        - Focus: ${day.focus}

        **REFERENCE CONTENT (SOURCE OF TRUTH):**
        ${images && images.length > 0 ? "(REFER TO THE ATTACHED IMAGES)" : `\`\`\`${originalContent}\`\`\``}

        **TASK:**
        Generate 7-10 slides for DAY ${day.dayNumber} ONLY. Extract the specific activities, discussions, and evaluations from the Reference Content that correspond to Day ${day.dayNumber}.

        **REQUIRED SECTIONS:**
        ${sections}

        ${commonRules}

        **OUTPUT (JSON FORMAT ONLY):**
        Return a single JSON object.
    `;

    const responseSchema = {
        type: Type.OBJECT,
        properties: {
            slides: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        title: { type: Type.STRING },
                        content: { type: Type.ARRAY, items: { type: Type.STRING } },
                        imagePrompt: { type: Type.STRING },
                        imageStyle: { type: Type.STRING, enum: ['photorealistic', 'illustration', 'infographic', 'diagram', 'historical photo', 'none'] },
                        speakerNotes: { type: Type.STRING }
                    },
                    required: ["title", "content", "imagePrompt", "imageStyle", "speakerNotes"]
                }
            }
        },
        required: ["slides"]
    };

    const parts: any[] = [{ text: prompt }];

    if (images && images.length > 0) {
        images.forEach(img => {
            const base64 = img.includes('base64,') ? img.split('base64,')[1] : img;
            parts.push({
                inlineData: {
                    mimeType: 'image/jpeg',
                    data: base64,
                },
            });
        });
    }

    const response = await ai.models.generateContent({
        model: TEXT_MODEL,
        contents: { parts },
        config: {
            responseMimeType: "application/json",
            responseSchema: responseSchema,
            temperature: 0.2, // Lowered for strict adherence
            thinkingConfig: { thinkingBudget: 2048 },
        },
    });

    const parsed = JSON.parse((response.text ?? '').trim()) as Presentation;
    parsed.slides.forEach(slide => {
        slide.content = cleanSlideContent(slide.content);
    });
    return parsed.slides;
}

// SINGLE LESSON FLOW (DEPED)
export async function generateK12SingleLessonSlides(content: string, images: string[] | null, format: string, language: 'EN' | 'FIL', templateName: TemplateName, onProgress?: (msg: string) => void): Promise<Presentation> {
    // 1. Check Cache
    const contentHash = generateHash(content + (images?.length || 0) + format + language + templateName);
    const cached = getFromCache<Presentation>(CACHE_KEYS.SINGLE_LESSON, contentHash);
    if (cached) {
        if (onProgress) onProgress("Retrieving from cache...");
        return cached;
    }

    const prompt = `
        You are a Master K-12 Teacher. Create a single, comprehensive slide presentation based EXCLUSIVELY on the provided lesson content.

        **LANGUAGE:** ${language === 'FIL' ? 'Filipino' : 'English'}.
        **FORMAT:** ${format}
        **STYLE:** ${templateName}

        **REFERENCE CONTENT (SOURCE OF TRUTH):**
        ${images && images.length > 0 ? "(REFER TO THE ATTACHED IMAGES)" : `\`\`\`${content}\`\`\``}

        **DIRECTIVES:**
        1. **STRICT ADHERENCE:** Use the provided text as the sole source of information. Do not add external facts unless necessary for clarity.
        2. Identify the Subject, Topic, and Objectives from the text.
        3. Create 10-12 slides covering the entire lesson flow (Introduction to Assessment).
        4. Follow the 6x6 rule for content.
        5. **IMAGE SEARCH KEYWORDS (CRITICAL):** 
           - For \`imagePrompt\`, you MUST provide **2-4 specific keywords** to search for an image.
           - **DO NOT** write a full sentence. **DO NOT** write "An image of...".
           - **CORRECT EXAMPLE:** "Photosynthesis Diagram", "Jose Rizal Portrait", "Plant Cell Structure".
        6. Include 'speakerNotes'.

        **OUTPUT (JSON ONLY):**
        Return a single JSON object with 'title' and 'slides'.
    `;

    const responseSchema = {
        type: Type.OBJECT,
        properties: {
            title: { type: Type.STRING },
            slides: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        title: { type: Type.STRING },
                        content: { type: Type.ARRAY, items: { type: Type.STRING } },
                        imagePrompt: { type: Type.STRING },
                        imageStyle: { type: Type.STRING, enum: ['photorealistic', 'illustration', 'infographic', 'diagram', 'historical photo', 'none'] },
                        speakerNotes: { type: Type.STRING }
                    },
                    required: ["title", "content", "imagePrompt", "imageStyle", "speakerNotes"]
                }
            }
        },
        required: ["title", "slides"]
    };

    const parts: any[] = [{ text: prompt }];

    if (images && images.length > 0) {
        images.forEach(img => {
            const base64 = img.includes('base64,') ? img.split('base64,')[1] : img;
            parts.push({
                inlineData: {
                    mimeType: 'image/jpeg',
                    data: base64,
                },
            });
        });
    }

    if (onProgress) onProgress("Analyzing content and generating slides...");

    const response = await ai.models.generateContent({
        model: TEXT_MODEL,
        contents: { parts },
        config: {
            responseMimeType: "application/json",
            responseSchema: responseSchema,
            temperature: 0.2, // Lowered for strict adherence
            thinkingConfig: { thinkingBudget: 2048 },
        },
    });

    const parsed = JSON.parse((response.text ?? '').trim()) as Presentation;
    parsed.slides.forEach(slide => {
        slide.content = cleanSlideContent(slide.content);
    });
    
    // Save to Cache
    saveToCache(CACHE_KEYS.SINGLE_LESSON, contentHash, parsed);

    return parsed;
}

// COLLEGE GENERATION LOGIC (TEXT ONLY, NO IMAGES REQUIRED FOR THIS FLOW YET)
export async function generateCollegeLectureSlides(topic: string, objectives: string, language: 'EN' | 'FIL', templateName: TemplateName, onProgress?: (msg: string) => void): Promise<Presentation> {
    // 1. Check Cache
    const contentHash = generateHash(topic + objectives + language + templateName);
    const cached = getFromCache<Presentation>(CACHE_KEYS.COLLEGE, contentHash);
    if (cached) {
        if (onProgress) onProgress("Retrieving from cache...");
        return cached;
    }

    const prompt = `
        You are a Professor creating a lecture presentation.
        **TOPIC:** ${topic}
        **OBJECTIVES:** ${objectives}
        **LANGUAGE:** ${language === 'FIL' ? 'Filipino' : 'English'}.
        **STYLE:** ${templateName}.

        **TASK:** Create a 12-15 slide lecture.
        - Deep dive into the topic.
        - Include "Discussion Points" or "Critical Thinking Questions" slides.
        - Strictly follow the 6x6 rule (max 6 lines, 6 words per line) for readability.
        - **IMAGES:** 
           - Generate a descriptive \`imagePrompt\` for visuals.
           - Ensure the prompt is detailed and relevant to the slide content.
           - **DO NOT** use placeholders.

        **OUTPUT (JSON ONLY):**
        Return a single JSON object.
    `;

    const responseSchema = {
        type: Type.OBJECT,
        properties: {
            title: { type: Type.STRING },
            slides: {
                type: Type.ARRAY,
                items: {
                    type: Type.OBJECT,
                    properties: {
                        title: { type: Type.STRING },
                        content: { type: Type.ARRAY, items: { type: Type.STRING } },
                        imagePrompt: { type: Type.STRING },
                        imageStyle: { type: Type.STRING, enum: ['photorealistic', 'illustration', 'infographic', 'diagram', 'historical photo', 'none'] },
                        speakerNotes: { type: Type.STRING }
                    },
                    required: ["title", "content", "imagePrompt", "imageStyle", "speakerNotes"]
                }
            }
        },
        required: ["title", "slides"]
    };

    if (onProgress) onProgress("Structuring lecture...");

    const response = await ai.models.generateContent({
        model: TEXT_MODEL,
        contents: { parts: [{ text: prompt }] },
        config: {
            responseMimeType: "application/json",
            responseSchema: responseSchema,
            temperature: 0.3,
            thinkingConfig: { thinkingBudget: 2048 },
        },
    });

    const parsed = JSON.parse((response.text ?? '').trim()) as Presentation;
    parsed.slides.forEach(slide => {
        slide.content = cleanSlideContent(slide.content);
    });

    // Save to Cache
    saveToCache(CACHE_KEYS.COLLEGE, contentHash, parsed);

    return parsed;
}


// --- WIKIMEDIA SEARCH HELPER ---
async function fetchImageForQuery(query: string): Promise<string> {
    const fetchWithKeywords = async (searchTerms: string) => {
        const params = new URLSearchParams({
            action: 'query',
            format: 'json',
            generator: 'search',
            gsrsearch: `File:${searchTerms} filetype:bitmap`, // Force bitmaps (jpg, png) to avoid pdfs/audio
            gsrnamespace: '6', // File namespace
            gsrlimit: '5', // Get top 5 to filter
            prop: 'imageinfo',
            iiprop: 'url|mime',
            origin: '*' // Handle CORS
        });

        const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params.toString()}`);
        const data = await response.json();
        
        if (!data.query || !data.query.pages) return null;

        const pages = data.query.pages;
        // Iterate to find a valid image (not PDF, not TIFF if possible, though browser handles most)
        for (const pageId in pages) {
            const page = pages[pageId];
            if (page.imageinfo && page.imageinfo.length > 0) {
                const info = page.imageinfo[0];
                const mime = info.mime.toLowerCase();
                // Filter for safe web images
                if (mime.includes('jpeg') || mime.includes('png') || mime.includes('webp')) {
                    return info.url;
                }
            }
        }
        return null;
    };

    try {
        // Cleanup the query
        let cleanedQuery = query.replace(/^(image of|photo of|picture of|illustration of|diagram of)\s+/i, "").trim();
        
        // 1. Try exact query
        let imageUrl = await fetchWithKeywords(cleanedQuery);
        if (imageUrl) return imageUrl;

        // 2. Try simplified query (first 2 words) if the query is long
        const words = cleanedQuery.split(' ');
        if (words.length > 2) {
            const simpleQuery = words.slice(0, 2).join(' ');
            console.log(`Retrying search with simplified query: ${simpleQuery}`);
            imageUrl = await fetchWithKeywords(simpleQuery);
            if (imageUrl) return imageUrl;
        }

        // Fallback
        console.warn(`No Wikimedia image found for: ${cleanedQuery}`);
        return `https://placehold.co/800x600/e2e8f0/475569.png?text=${encodeURIComponent(cleanedQuery.substring(0, 25))}`;

    } catch (e) {
        console.error("Wikimedia fetch failed:", e);
        return `https://placehold.co/800x600/e2e8f0/475569.png?text=Image+Error`;
    }
}

// --- SEARCH-BASED IMAGE "GENERATION" (FETCHING) ---
export async function generateImageFromPrompt(prompt: string, style: ImageStyle = 'illustration', language: 'EN' | 'FIL'): Promise<string> {
    if (style === 'none' || !prompt.trim()) return '';

    // Direct fetch from Wikimedia Commons
    return await fetchImageForQuery(prompt);
}

// --- IMAGE EDITING (GENERATIVE) ---
export async function editImageWithAI(imageBase64: string, prompt: string): Promise<string> {
    if (!ENABLE_PAID_AI_EDITING) {
        throw new Error("Paid AI image editing is disabled.");
    }

    // Strip header if present
    const cleanBase64 = imageBase64.replace(/^data:image\/(png|jpeg|webp);base64,/, "");
    
    try {
        const response = await ai.models.generateContent({
            model: IMAGE_MODEL, // We still use the Image model for EDITING as it requires pixel manipulation
            contents: {
                parts: [
                    { 
                        inlineData: { 
                            data: cleanBase64, 
                            mimeType: 'image/png' // Assuming png for canvas exports
                        } 
                    },
                    { text: prompt },
                ],
            },
            config: {
                 imageConfig: {
                    aspectRatio: "1:1",
                },
            }
        });

        const candidate = response.candidates?.[0];
        if (!candidate) throw new Error("No candidates returned from edit request.");

        for (const part of candidate.content.parts) {
            if (part.inlineData) {
                return `data:image/png;base64,${part.inlineData.data}`;
            }
        }
        
        throw new Error("No image returned in editing response.");

    } catch (e) {
        console.error("AI Editing failed:", e);
        throw e;
    }
}
