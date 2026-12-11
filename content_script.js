// =============================================
// AutoFill Agent — Content Script
// Runs inside the target web page.
// Extracts form fields & page context, and fills
// fields with AI-generated answers.
// =============================================

(() => {
    // Prevent double-injection
    if (window.__autofillAgentLoaded) return;
    window.__autofillAgentLoaded = true;

    // Listen for messages from popup/background
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (msg.action === 'extract') {
            const result = extractPage();
            sendResponse(result);
        } else if (msg.action === 'fill') {
            const result = fillFields(msg.answers);
            sendResponse(result);
        }
        return true; // keep channel open for async
    });

    // ── EXTRACTION ──────────────────────────────

    function extractPage() {
        const fields = [];
        const pageContext = extractPageContext();

        // Process all input elements
        const inputs = document.querySelectorAll('input, textarea, select');
        let idCounter = 0;

        inputs.forEach(el => {
            // Skip hidden, submit, button, file, image inputs
            const skipTypes = ['hidden', 'submit', 'button', 'reset', 'image', 'file'];
            if (el.tagName === 'INPUT' && skipTypes.includes(el.type)) return;

            // Skip invisible elements
            if (!isVisible(el)) return;

            const fieldId = `af_${idCounter++}`;
            el.dataset.autofillId = fieldId;

            const fieldInfo = {
                id: fieldId,
                tag: el.tagName.toLowerCase(),
                type: el.type || '',
                name: el.name || '',
                placeholder: el.placeholder || '',
                label: findLabel(el),
                ariaLabel: el.getAttribute('aria-label') || '',
                currentValue: el.value || '',
                required: el.required || false,
            };

            // For select elements, capture options
            if (el.tagName === 'SELECT') {
                fieldInfo.options = Array.from(el.options)
                    .filter(o => o.value)
                    .map(o => ({ value: o.value, text: o.textContent.trim() }));
            }

            // For radio/checkbox, capture group info
            if (el.type === 'radio' || el.type === 'checkbox') {
                fieldInfo.groupName = el.name;
                if (el.type === 'radio') {
                    // Gather all options in the radio group
                    const group = document.querySelectorAll(`input[name="${el.name}"]`);
                    fieldInfo.options = Array.from(group).map(r => ({
                        value: r.value,
                        label: findLabel(r),
                        id: r.dataset.autofillId || `af_${idCounter++}`
                    }));
                    // Tag each radio in the group with autofill id
                    group.forEach((r, i) => {
                        if (!r.dataset.autofillId) r.dataset.autofillId = fieldInfo.options[i]?.id;
                    });
                }
            }

            // For contenteditable divs (some rich text editors)
            // We'll handle those separately below

            fields.push(fieldInfo);
        });

        // Also find contenteditable elements (used by some modern form builders)
        document.querySelectorAll('[contenteditable="true"]').forEach(el => {
            if (!isVisible(el)) return;
            const fieldId = `af_${idCounter++}`;
            el.dataset.autofillId = fieldId;
            fields.push({
                id: fieldId,
                tag: 'contenteditable',
                type: 'contenteditable',
                name: '',
                placeholder: el.getAttribute('data-placeholder') || el.getAttribute('placeholder') || '',
                label: findLabel(el),
                ariaLabel: el.getAttribute('aria-label') || '',
                currentValue: el.textContent.trim(),
                required: false,
            });
        });

        // Deduplicate radio groups — keep only one entry per name
        const seenRadioGroups = new Set();
        const dedupedFields = fields.filter(f => {
            if (f.type === 'radio') {
                if (seenRadioGroups.has(f.groupName)) return false;
                seenRadioGroups.add(f.groupName);
            }
            return true;
        });

        return {
            fields: dedupedFields,
            pageContext
        };
    }

    function extractPageContext() {
        const title = document.title || '';

        // Try to get the job description / main content
        // Look for common selectors used by job portals
        const selectors = [
            '.job-description', '.jd', '#job-description',
            '.job-details', '.posting-description',
            'article', 'main', '[role="main"]',
            '.content', '#content'
        ];

        let bodyText = '';
        for (const sel of selectors) {
            const el = document.querySelector(sel);
            if (el) {
                bodyText = el.innerText.substring(0, 4000);
                break;
            }
        }

        if (!bodyText) {
            // Fallback: grab visible body text (first 4000 chars)
            bodyText = document.body.innerText.substring(0, 4000);
        }

        // Try to extract company name from meta tags or structured data
        let company = '';
        const ogSite = document.querySelector('meta[property="og:site_name"]');
        if (ogSite) company = ogSite.content;

        // Try URL for company hints
        const hostname = window.location.hostname.replace('www.', '').split('.')[0];

        return {
            title,
            url: window.location.href,
            hostname,
            company: company || hostname,
            bodyText
        };
    }

    function findLabel(el) {
        // Method 1: Explicit <label for="id">
        if (el.id) {
            const label = document.querySelector(`label[for="${el.id}"]`);
            if (label) return label.textContent.trim();
        }

        // Method 2: Wrapping <label>
        const parentLabel = el.closest('label');
        if (parentLabel) {
            // Get text excluding the input itself
            const clone = parentLabel.cloneNode(true);
            const inputs = clone.querySelectorAll('input, textarea, select');
            inputs.forEach(i => i.remove());
            const text = clone.textContent.trim();
            if (text) return text;
        }

        // Method 3: aria-labelledby
        const labelledBy = el.getAttribute('aria-labelledby');
        if (labelledBy) {
            const labelEl = document.getElementById(labelledBy);
            if (labelEl) return labelEl.textContent.trim();
        }

        // Method 4: Previous sibling or nearby text
        let prev = el.previousElementSibling;
        while (prev) {
            if (prev.tagName === 'LABEL' || prev.tagName === 'SPAN' || prev.tagName === 'P' || prev.tagName === 'DIV') {
                const text = prev.textContent.trim();
                if (text && text.length < 200) return text;
            }
            prev = prev.previousElementSibling;
        }

        // Method 5: Parent's text
        const parent = el.parentElement;
        if (parent) {
            const clone = parent.cloneNode(true);
            const inputs = clone.querySelectorAll('input, textarea, select, button');
            inputs.forEach(i => i.remove());
            const text = clone.textContent.trim();
            if (text && text.length < 200) return text;
        }

        return '';
    }

    function isVisible(el) {
        const style = window.getComputedStyle(el);
        return style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            style.opacity !== '0' &&
            el.offsetParent !== null;
    }

    // ── FILLING ─────────────────────────────────

    function fillFields(answers) {
        if (!answers || typeof answers !== 'object') {
            return { filledCount: 0, totalFields: 0, error: 'Invalid answers object' };
        }

        let filledCount = 0;
        const totalFields = Object.keys(answers).length;

        for (const [fieldId, value] of Object.entries(answers)) {
            const el = document.querySelector(`[data-autofill-id="${fieldId}"]`);
            if (!el) continue;

            try {
                if (el.tagName === 'SELECT') {
                    fillSelect(el, value);
                    filledCount++;
                } else if (el.tagName === 'INPUT' && el.type === 'radio') {
                    fillRadio(el, value);
                    filledCount++;
                } else if (el.tagName === 'INPUT' && el.type === 'checkbox') {
                    fillCheckbox(el, value);
                    filledCount++;
                } else if (el.getAttribute('contenteditable') === 'true') {
                    fillContentEditable(el, value);
                    filledCount++;
                } else {
                    // Standard input / textarea
                    fillInput(el, value);
                    filledCount++;
                }
            } catch (e) {
                console.warn(`[AutoFill] Error filling ${fieldId}:`, e);
            }
        }

        return { filledCount, totalFields };
    }

    function fillInput(el, value) {
        // React & modern frameworks use a synthetic event system.
        // We need to override the native value setter to trigger their state update.
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
            window.HTMLInputElement.prototype, 'value'
        )?.set;
        const nativeTextareaValueSetter = Object.getOwnPropertyDescriptor(
            window.HTMLTextAreaElement.prototype, 'value'
        )?.set;

        const setter = el.tagName === 'TEXTAREA' ? nativeTextareaValueSetter : nativeInputValueSetter;

        if (setter) {
            setter.call(el, value);
        } else {
            el.value = value;
        }

        // Dispatch events to ensure frameworks detect the change
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));

        // Also dispatch keyboard events for extra compatibility
        el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    }

    function fillSelect(el, value) {
        // Try to match by value first, then by text
        let matched = false;
        const normalizedValue = value.toString().toLowerCase().trim();

        for (const option of el.options) {
            if (option.value.toLowerCase().trim() === normalizedValue ||
                option.textContent.toLowerCase().trim() === normalizedValue) {
                el.value = option.value;
                matched = true;
                break;
            }
        }

        // Fuzzy match — find the option that best contains the value
        if (!matched) {
            for (const option of el.options) {
                if (option.textContent.toLowerCase().includes(normalizedValue) ||
                    normalizedValue.includes(option.textContent.toLowerCase().trim())) {
                    el.value = option.value;
                    matched = true;
                    break;
                }
            }
        }

        if (matched) {
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('input', { bubbles: true }));
        }
    }

    function fillRadio(el, value) {
        // Find the radio with matching value in the group
        const groupName = el.name;
        const radios = document.querySelectorAll(`input[name="${groupName}"]`);
        const normalizedValue = value.toString().toLowerCase().trim();

        radios.forEach(radio => {
            const radioLabel = findLabel(radio).toLowerCase().trim();
            if (radio.value.toLowerCase().trim() === normalizedValue ||
                radioLabel.includes(normalizedValue) ||
                normalizedValue.includes(radioLabel)) {
                radio.checked = true;
                radio.dispatchEvent(new Event('change', { bubbles: true }));
                radio.dispatchEvent(new Event('input', { bubbles: true }));
                radio.dispatchEvent(new Event('click', { bubbles: true }));
            }
        });
    }

    function fillCheckbox(el, value) {
        const shouldCheck = value === true ||
            value === 'true' ||
            value === 'yes' ||
            value === 'Yes' ||
            value === 1 ||
            value === '1';
        if (el.checked !== shouldCheck) {
            el.checked = shouldCheck;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('click', { bubbles: true }));
        }
    }

    function fillContentEditable(el, value) {
        el.textContent = value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.dispatchEvent(new Event('blur', { bubbles: true }));
    }
})();
