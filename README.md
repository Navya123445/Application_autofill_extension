# Application Auto-Fill Extension

An AI-powered Chrome Browser Extension that leverages Google's Gemini 2.5 Flash API to automatically fill out job application forms based on your resume and profile context.

## 🚀 Features

*   **Intelligent Auto-Filling**: Effortlessly populates form fields using your professional context.
*   **Context-Aware Answers**: Generates tailored responses for open-ended, qualitative questions (e.g., "Why do you want to work here?", "Describe a past project").
*   **Comprehensive Supported Fields**: Handles varied input types including text fields, text-areas, dropdowns, radio buttons, and checkboxes.
*   **Secure & Private**: Your context resides locally, interacting solely with the Gemini API to orchestrate answers.

## 🛠 Installation

1. Clone or download this repository.
2. Open Google Chrome and navigate to `chrome://extensions/`.
3. Toggle on **Developer mode** in the top right corner.
4. Click **Load unpacked** and select this extension's directory.

## 💻 Usage

1. **Configure Your Profile**: 
   * Copy `resume.example.md` to `resume.md` and `profile.example.json` to `profile.json`, then fill in your own details.
   * `resume.md` and `profile.json` are git-ignored, so your personal data never gets committed. You can also paste them into the extension's Settings tab instead.
2. **Set API Key**: 
   * Click on the extension icon in your Chrome toolbar.
   * Enter your [Gemini API Key](https://aistudio.google.com/app/apikey) and click **Save**.
3. **Auto-Fill**:
   * Open any job application form on the web.
   * Click the extension icon and select **Auto-Fill Form**. The AI will generate and inject the best possible answers into the form fields.

## 📂 Project Structure

*   `manifest.json`: Extension configuration and permissions.
*   `background.js`: Service worker orchestrating the Gemini API calls.
*   `content_script.js`: Script for extracting page context and injecting answers.
*   `popup.html` / `popup.js` / `popup.css`: The extension interface for configuration and triggering actions.
*   `resume.example.md` / `profile.example.json`: Templates for your personal context (copy to `resume.md` / `profile.json`, which are git-ignored).

---
*Built with Gemini API & Chrome Extensions API.*
