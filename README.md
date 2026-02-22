<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/b91be9ec-99d6-4119-b418-f609824c709b

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key.
   To keep image editing free-only, set `VITE_ENABLE_PAID_AI_EDITING=false` (recommended).
   Enable paid generative image editing only when needed with `VITE_ENABLE_PAID_AI_EDITING=true`.
3. Run the app:
   `npm run dev`
