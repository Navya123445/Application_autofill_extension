// =============================================
// AutoFill Agent — Background Service Worker
// Handles Gemini API calls and orchestration
// =============================================

// Listen for messages from popup
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === 'generateAnswers') {
        handleGenerateAnswers(msg)
            .then(result => sendResponse(result))
            .catch(err => sendResponse({ error: err.message }));
        return true; // keep channel open for async response
    }
});

async function handleGenerateAnswers({ fields, pageContext, resumeText, profileText, apiKey }) {
    if (!apiKey) {
        throw new Error('API key is missing.');
    }

    const prompt = buildPrompt(fields, pageContext, resumeText, profileText);

    const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;

    const requestBody = {
        contents: [
            {
                parts: [
                    { text: prompt }
                ]
            }
        ],
        generationConfig: {
            temperature: 0.3,
            topP: 0.8,
            topK: 40,
            maxOutputTokens: 8192,
            responseMimeType: "application/json"
        }
    };

    const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        const errMsg = errData?.error?.message || `API Error: ${response.status}`;
        throw new Error(errMsg);
    }

    const data = await response.json();

    // Extract text content from Gemini response
    const textContent = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!textContent) {
        throw new Error('Empty response from Gemini API.');
    }

    // Parse the JSON response
    let answers;
    try {
        // The response should be JSON since we set responseMimeType
        answers = JSON.parse(textContent);
    } catch (e) {
        // Try to extract JSON from markdown code block
        const jsonMatch = textContent.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (jsonMatch) {
            answers = JSON.parse(jsonMatch[1].trim());
        } else {
            // Try direct parse of the whole text
            const startIdx = textContent.indexOf('{');
            const endIdx = textContent.lastIndexOf('}');
            if (startIdx !== -1 && endIdx !== -1) {
                answers = JSON.parse(textContent.substring(startIdx, endIdx + 1));
            } else {
                throw new Error('Could not parse AI response as JSON. Raw: ' + textContent.substring(0, 200));
            }
        }
    }

    return { answers };
}

function buildPrompt(fields, pageContext, resumeText, profileText) {
    // Build field descriptions
    const fieldDescriptions = fields.map(f => {
        let desc = `${f.id}: `;
        const labelInfo = f.label || f.placeholder || f.ariaLabel || f.name || '(unlabeled)';
        desc += `[${f.tag}${f.type ? '/' + f.type : ''}] "${labelInfo}"`;

        if (f.options && f.options.length > 0) {
            if (f.tag === 'select') {
                desc += ` | Options: ${f.options.map(o => `"${o.text}" (value: ${o.value})`).join(', ')}`;
            } else if (f.type === 'radio') {
                desc += ` | Radio options: ${f.options.map(o => `"${o.label || o.value}" (value: ${o.value})`).join(', ')}`;
            }
        }

        if (f.required) desc += ' [REQUIRED]';

        return desc;
    }).join('\n');

    return `You are an expert AI assistant that helps a job applicant fill out application forms.
Your task is to generate the best possible answers for each form field based on the applicant's resume, profile, and the context of the job/page.

=== COMPANY / ROLE CONTEXT ===
Page Title: ${pageContext.title}
URL: ${pageContext.url}
Company: ${pageContext.company}
Page Content (excerpt):
${pageContext.bodyText}

=== APPLICANT RESUME ===
${resumeText}

=== APPLICANT PROFILE ===
${profileText}

=== FORM FIELDS TO FILL ===
${fieldDescriptions}

=== INSTRUCTIONS ===
1. For each field ID above, generate the most appropriate answer based ONLY on the applicant's resume and profile.
2. For text/textarea fields: provide natural, professional text. For qualitative questions (e.g. "Why do you want to work here?", "Describe a project..."), write compelling answers that align the applicant's skills and experiences with the company/role context.
3. For select fields: choose the best matching option VALUE from the provided options list.
4. For radio fields: choose the best matching option VALUE from the provided radio options.
5. For checkbox fields: return true or false.
6. For email/phone/url type fields: use the exact values from the profile.
7. For number fields: provide a numeric value.
8. If a field genuinely cannot be answered from the available information, use a sensible default or leave as empty string "".
9. Keep answers professional, concise, and truthful — do not fabricate experiences or skills not present in the resume.

=== OUTPUT FORMAT ===
Return a JSON object mapping each field ID to its answer. Example:
{
  "af_0": "Alex Doe",
  "af_1": "alex.doe@example.com",
  "af_2": "In my recent internship I built..."
}

Return ONLY the JSON object. No explanations, no markdown.`;
}
