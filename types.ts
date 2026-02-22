
export type ImageStyle = 'photorealistic' | 'illustration' | 'infographic' | 'diagram' | 'historical photo' | 'none';
export type TeachingLevel = 'K-12' | 'College';
export type TemplateName = 'Professional' | 'Creative' | 'Academic' | 'Minimalist';

export interface TextOverlay {
    id: string;
    text: string;
    x: number; // Percentage (0-100) relative to image width
    y: number; // Percentage (0-100) relative to image height
    width?: number; // Pixels
    height?: number; // Pixels
    fontSize?: number; // Pixels
    color?: string; // Hex code
    background?: 'transparent' | 'white' | 'black';
}

export interface Slide {
  title: string;
  content: string[]; // An array of strings, where each string is a bullet point or paragraph.
  imagePrompt?: string; // A descriptive prompt for generating a relevant image.
  imageStyle?: ImageStyle; // The artistic style for the image
  imageUrl?: string; // The data URL of the generated image.
  speakerNotes: string; // Notes for the teacher presenting the slide.
  textOverlays?: TextOverlay[]; // Patches to fix spelling or add labels
}

export interface Presentation {
  title:string;
  slides: Slide[];
}

// --- New Interfaces for Professional Generation Flow ---

export interface DayPlan {
    dayNumber: number;
    title: string;
    focus: string; // Brief description of what this day covers
    generationStatus: 'pending' | 'loading' | 'done';
}

export interface LessonBlueprint {
    mainTitle: string;
    subject: string;
    gradeLevel: string;
    quarter: string;
    learningCompetency: string; // The core competency from the curriculum
    smartObjectives: string[]; // Detailed SMART objectives for the teacher's plan
    studentFacingObjectives: string[]; // Consolidated objectives for the student presentation
    days: DayPlan[];
}

// --- Library Interface ---
export interface SavedPresentation {
    id: string;
    title: string;
    dateSaved: number; // Timestamp
    data: Presentation;
    slideCount: number;
    template: TemplateName;
}
