/* ==========================================================================
   Resume Screener - Claude AI Service
   Secure Claude API integration via Firebase Cloud Functions
   ========================================================================== */

const ClaudeService = (function() {
    'use strict';

    // Cloud Function URL
    let CLOUD_FUNCTION_URL = null;
    let isInitialized = false;

    // Auto-initialize with Config URL
    function autoInit() {
        if (isInitialized) return true;

        // Try to get URL from Config
        if (typeof Config !== 'undefined' && Config.CLOUD_FUNCTION_URL) {
            CLOUD_FUNCTION_URL = Config.CLOUD_FUNCTION_URL;
            isInitialized = true;
            return true;
        }

        // Fallback to localStorage
        CLOUD_FUNCTION_URL = localStorage.getItem('cloud_function_url');
        if (CLOUD_FUNCTION_URL) {
            isInitialized = true;
            return true;
        }

        return false;
    }

    // Initialize service with Cloud Function URL (for manual override)
    function init(functionUrl) {
        if (functionUrl) {
            CLOUD_FUNCTION_URL = functionUrl;
            localStorage.setItem('cloud_function_url', functionUrl);
            isInitialized = true;
            return true;
        }

        return autoInit();
    }

    // Auto-initialize on load
    autoInit();

    // LRU Cache for AI responses
    const aiResponseCache = new Map();
    const MAX_CACHE_SIZE = 100;

    // Generate cache key using Web Crypto API for better collision resistance
    async function getCacheKey(resumeText, roleId) {
        // Use more text for uniqueness (5000 chars instead of 1000)
        const text = resumeText.substring(0, 5000);
        const encoder = new TextEncoder();
        const data = encoder.encode(text + roleId);
        const hashBuffer = await crypto.subtle.digest('SHA-256', data);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
        return hashHex.substring(0, 32);  // Use first 32 chars of hash
    }

    async function getCachedAnalysis(resumeText, roleId) {
        const key = await getCacheKey(resumeText, roleId);
        const cached = aiResponseCache.get(key);
        return cached?.analysis || null;
    }

    async function cacheAnalysis(resumeText, roleId, analysis) {
        const key = await getCacheKey(resumeText, roleId);

        // LRU: Remove oldest if cache full
        if (aiResponseCache.size >= MAX_CACHE_SIZE) {
            const firstKey = aiResponseCache.keys().next().value;
            aiResponseCache.delete(firstKey);
        }

        aiResponseCache.set(key, {
            analysis,
            timestamp: Date.now(),
            resumePreview: resumeText.substring(0, 100)  // For debugging
        });
    }

    // Helper function to clean JSON from markdown and extract valid JSON
    function cleanJsonResponse(text) {
        let cleaned = text.trim();

        // Remove markdown code blocks (```json ... ``` or ``` ... ```)
        cleaned = cleaned.replace(/^```(?:json)?\s*/i, '');
        cleaned = cleaned.replace(/\s*```\s*$/, '');

        // Try to extract JSON from text that might have markdown before it
        // Look for the first { and take everything from there
        const jsonStartIndex = cleaned.indexOf('{');
        if (jsonStartIndex > 0) {
            cleaned = cleaned.substring(jsonStartIndex);
        }

        // Try to find the last } and trim everything after
        const jsonEndIndex = cleaned.lastIndexOf('}');
        if (jsonEndIndex > 0 && jsonEndIndex < cleaned.length - 1) {
            cleaned = cleaned.substring(0, jsonEndIndex + 1);
        }

        return cleaned.trim();
    }

    // Attempt to repair incomplete/malformed JSON
    function repairJson(text) {
        let repaired = text.trim();

        // Remove markdown code blocks if present
        if (repaired.includes('```json')) {
            repaired = repaired.replace(/```json\n?/g, '').replace(/```\n?/g, '');
        } else if (repaired.includes('```')) {
            repaired = repaired.replace(/```\n?/g, '');
        }

        // If JSON is incomplete (doesn't end with }), try to close it
        if (repaired.startsWith('{') && !repaired.endsWith('}')) {
            // Count unclosed braces and brackets
            const openBraces = (repaired.match(/{/g) || []).length;
            const closeBraces = (repaired.match(/}/g) || []).length;
            const openBrackets = (repaired.match(/\[/g) || []).length;
            const closeBrackets = (repaired.match(/]/g) || []).length;

            // Check if we're inside a string by looking for unclosed quotes
            const quotes = (repaired.match(/"/g) || []).length;
            const isInString = quotes % 2 !== 0;

            // If in string, close the string first
            if (isInString) {
                repaired += '"';
            }

            // Close any open arrays
            for (let i = 0; i < (openBrackets - closeBrackets); i++) {
                repaired += ']';
            }

            // Close any open objects
            for (let i = 0; i < (openBraces - closeBraces); i++) {
                repaired += '}';
            }
        }

        // Remove trailing commas before closing braces/brackets
        repaired = repaired.replace(/,(\s*[}\]])/g, '$1');

        return repaired;
    }

    // Helper function to safely parse JSON with detailed error reporting and auto-repair
    function safeJsonParse(text, context = 'Unknown') {
        try {
            return JSON.parse(text);
        } catch (error) {
            // Attempt to repair the JSON
            try {
                const repaired = repairJson(text);
                const parsed = JSON.parse(repaired);
                return parsed;
            } catch (repairError) {
                // Provide helpful error context
                if (text.includes('```')) {
                    throw new Error('JSON contains markdown code blocks. AI response formatting issue.');
                } else if (!text.startsWith('{')) {
                    throw new Error(`JSON doesn't start with '{'. Got: ${text.substring(0, 50)}...`);
                } else if (!text.endsWith('}')) {
                    throw new Error('JSON appears incomplete or truncated. Repair attempted but failed.');
                } else {
                    throw new Error(`Invalid JSON syntax: ${error.message}`);
                }
            }
        }
    }

    // Intelligently truncate very long resume text to prevent timeouts and excessive costs
    function truncateResumeText(text, maxChars = 15000) {
        if (!text || text.length <= maxChars) {
            return text;
        }

        // Try to find a good breaking point (end of sentence or paragraph)
        const truncated = text.substring(0, maxChars);
        const lastPeriod = truncated.lastIndexOf('.');
        const lastNewline = truncated.lastIndexOf('\n');

        // Use the last sentence/paragraph break if within last 500 chars
        const breakPoint = Math.max(lastPeriod, lastNewline);
        if (breakPoint > maxChars - 500) {
            return truncated.substring(0, breakPoint + 1);
        }

        return truncated + '...';
    }

    // Timeout wrapper for fetch calls
    async function fetchWithTimeout(url, options, timeoutMs = 60000) {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

        try {
            const response = await fetch(url, {
                ...options,
                signal: controller.signal
            });
            clearTimeout(timeoutId);
            return response;
        } catch (error) {
            clearTimeout(timeoutId);
            if (error.name === 'AbortError') {
                throw new Error(`Request timeout after ${timeoutMs}ms`);
            }
            throw error;
        }
    }

    // Make API call to Claude via Express backend
    async function callClaude(systemPrompt, userPrompt, maxTokens = 4096) {
        if (!isInitialized || !CLOUD_FUNCTION_URL) {
            throw new Error('Claude service not initialized. Please configure backend URL.');
        }

        try {
            // Call Express backend with timeout (90 seconds for complex analysis)
            // Increased from 60s to handle longer resumes and prevent timeouts
            const response = await fetchWithTimeout(CLOUD_FUNCTION_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    systemPrompt,
                    userPrompt,
                    maxTokens
                })
            }, 90000);

            if (!response.ok) {
                const error = await response.json().catch(() => ({ error: response.statusText }));
                throw new Error(`Backend error: ${error.error || response.statusText}`);
            }

            const data = await response.json();
            return {
                content: data.content,
                usage: data.usage,
                model: data.model
            };
        } catch (error) {
            throw error;
        }
    }

    // Analyze resume semantically
    async function analyzeResume(resumeText, jobDescription = '') {
        const systemPrompt = `You are an expert resume analyzer with deep expertise in technical recruitment.

Analyze the provided resume and extract key information. Focus on semantic understanding, not just keyword matching.

Return your analysis as a JSON object with this exact structure:
{
  "summary": "2-3 sentence overall assessment",
  "strengths": ["strength 1", "strength 2", "strength 3"],
  "weaknesses": ["weakness 1", "weakness 2"],
  "semanticSkills": [
    {
      "name": "skill name",
      "proficiency": "beginner|intermediate|advanced|expert",
      "context": "how and where they used it",
      "evidence": ["quote from resume showing this skill"]
    }
  ],
  "experienceQuality": {
    "score": 85,
    "reasoning": "explanation of score",
    "highlights": ["notable achievement 1", "notable achievement 2"]
  },
  "culturalFit": {
    "score": 75,
    "indicators": ["teamwork evidence", "leadership example"]
  }
}

IMPORTANT: Return ONLY the valid JSON object. No markdown, no explanations, no code blocks. Just the raw JSON starting with { and ending with }.`;

        // Truncate very long resumes to prevent timeouts
        const truncatedText = truncateResumeText(resumeText, 15000);

        const userPrompt = `Resume:
${truncatedText}

${jobDescription ? `Job Description:\n${jobDescription}\n` : ''}

Return ONLY valid JSON, nothing else.`;

        try {
            const response = await callClaude(systemPrompt, userPrompt, 4096);

            // Clean and parse JSON response (removes markdown code blocks)
            const cleanedContent = cleanJsonResponse(response.content);
            const analysis = safeJsonParse(cleanedContent, 'analyzeResume');

            // Track usage
            await trackUsage('resume_analysis', response.usage, analysis);

            return analysis;
        } catch (error) {
            throw error;
        }
    }

    // Analyze resume with role context (NEW: Role-focused workflow)
    async function analyzeResumeForRole(resumeText, role) {
        // Check cache first
        const cached = await getCachedAnalysis(resumeText, role.id);
        if (cached) {
            return cached;
        }

        const systemPrompt = `You are an expert resume analyzer with deep expertise in technical recruitment.

You are analyzing a resume specifically for the following role:

**Role:** ${role.name}
**Description:** ${role.description || 'No description provided'}
**Required Skills:** ${role.skills ? role.skills.map(s => s.name || s).join(', ') : 'None specified'}
**Experience Required:** ${role.criteria?.experience?.minYears || 0} - ${role.criteria?.experience?.maxYears || 10} years
**Education Required:** ${role.criteria?.education || 'Not specified'}

Analyze the provided resume and extract key information WITH SPECIFIC FOCUS ON THIS ROLE.

Return your analysis as a JSON object with this exact structure:
{
  "candidateInfo": {
    "name": "Full Name",
    "email": "email@example.com or null if not found",
    "phone": "phone number or null if not found",
    "linkedin": "LinkedIn URL or null if not found",
    "location": "City, State or null if not found"
  },
  "summary": "2-3 sentence assessment focused on fit for THIS SPECIFIC ROLE",
  "roleFit": {
    "score": 85,
    "level": "strong_fit|good_fit|potential_fit|weak_fit|no_fit",
    "reasoning": "detailed explanation of how candidate fits THIS ROLE"
  },
  "strengths": ["strength 1 (relevant to this role)", "strength 2", "strength 3"],
  "weaknesses": ["weakness 1 (gaps compared to this role)", "weakness 2"],
  "roleSpecificInsights": {
    "matchedRequirements": ["requirement 1 they meet", "requirement 2"],
    "missingRequirements": ["requirement 1 they lack", "requirement 2"],
    "standoutQualities": ["quality 1 that makes them great for this role", "quality 2"]
  },
  "semanticSkills": [
    {
      "name": "skill name",
      "proficiency": "beginner|intermediate|advanced|expert",
      "context": "how and where they used it",
      "evidence": ["quote from resume showing this skill"],
      "relevanceToRole": "high|medium|low"
    }
  ],
  "experienceQuality": {
    "score": 85,
    "reasoning": "explanation of score in context of THIS ROLE",
    "highlights": ["notable achievement 1", "notable achievement 2"],
    "relevantYears": 5
  },
  "recommendation": {
    "action": "strong_recommend|recommend|consider|screen_call|reject",
    "reasoning": "why this action for THIS ROLE",
    "interviewFocus": ["topic 1 to explore", "topic 2 to explore"]
  }
}

IMPORTANT: Return ONLY the valid JSON object. No markdown, no explanations, no code blocks. Just the raw JSON starting with { and ending with }.`;

        // Truncate very long resumes to prevent timeouts
        const truncatedText = truncateResumeText(resumeText, 15000);

        const userPrompt = `Resume:
${truncatedText}

Analyze this resume specifically for the role: ${role.name}
Focus on how well this candidate matches the requirements and would perform in THIS SPECIFIC ROLE.

Return ONLY valid JSON, nothing else.`;

        try {
            // Role-specific analysis requires more tokens due to complex schema
            // (candidateInfo, summary, roleSpecificInsights, semanticSkills, experienceQuality, recommendation)
            // 3500 was insufficient and caused truncated JSON, increased to 4500
            const response = await callClaude(systemPrompt, userPrompt, 4500);

            // Clean and parse JSON response (removes markdown code blocks)
            const cleanedContent = cleanJsonResponse(response.content);
            const analysis = safeJsonParse(cleanedContent, 'analyzeResumeForRole');

            // Track usage
            await trackUsage('resume_analysis_with_role', response.usage, analysis);

            // Cache the result before returning
            await cacheAnalysis(resumeText, role.id, analysis);

            return analysis;
        } catch (error) {
            throw error;
        }
    }

    // Calculate AI-driven score
    async function calculateScore(resumeAnalysis, roleRequirements) {
        const systemPrompt = `You are an expert resume scorer. Provide a holistic assessment score (0-100) based on the analysis and requirements.

Return JSON with this structure:
{
  "score": 85,
  "confidence": 0.9,
  "recommendation": "strong_match|potential_match|weak_match|no_match",
  "reasoning": "detailed explanation",
  "comparisonToRole": "how candidate compares to requirements",
  "keyFactors": {
    "positive": ["factor 1", "factor 2"],
    "negative": ["concern 1", "concern 2"]
  }
}`;

        const userPrompt = `Resume Analysis:
${JSON.stringify(resumeAnalysis, null, 2)}

Role Requirements:
${JSON.stringify(roleRequirements, null, 2)}

Provide scoring in JSON format.`;

        try {
            const response = await callClaude(systemPrompt, userPrompt, 2048);
            const cleanedContent = cleanJsonResponse(response.content);
            const scoring = safeJsonParse(cleanedContent, 'calculateScore');

            // Track usage
            await trackUsage('scoring', response.usage, scoring);

            return scoring;
        } catch (error) {
            throw error;
        }
    }

    // Generate insights from training data
    async function generateInsights(trainingData, roleData) {
        const systemPrompt = `You are a recruitment analytics expert. Analyze hiring decisions and provide actionable insights.

Return JSON with this structure:
{
  "topSuccessFactors": ["factor 1", "factor 2", "factor 3"],
  "commonRejectionReasons": ["reason 1", "reason 2"],
  "suggestedSkillAdjustments": [
    {
      "skill": "skill name",
      "currentWeight": 50,
      "suggestedWeight": 70,
      "reasoning": "why to increase weight"
    }
  ],
  "experienceTrends": "analysis of experience patterns",
  "unexpectedPatterns": ["pattern 1", "pattern 2"],
  "recommendations": ["recommendation 1", "recommendation 2"]
}`;

        const decisions = trainingData.decisions || [];
        const accepted = decisions.filter(d => d.decision === 'shortlisted');
        const rejected = decisions.filter(d => d.decision === 'rejected');

        const userPrompt = `Training Data Summary:
- Total decisions: ${decisions.length}
- Accepted: ${accepted.length}
- Rejected: ${rejected.length}

Accepted Candidates (sample features):
${JSON.stringify(accepted.slice(0, 5).map(d => d.features), null, 2)}

Rejected Candidates (sample features):
${JSON.stringify(rejected.slice(0, 5).map(d => d.features), null, 2)}

Current Role Configuration:
${JSON.stringify(roleData, null, 2)}

Provide insights in JSON format.`;

        try {
            const response = await callClaude(systemPrompt, userPrompt, 2048);
            const cleanedContent = cleanJsonResponse(response.content);
            const insights = safeJsonParse(cleanedContent, 'generateInsights');

            // Track usage
            await trackUsage('insights_generation', response.usage, insights);

            return insights;
        } catch (error) {
            throw error;
        }
    }

    // Generate interview questions
    async function generateInterviewQuestions(resume, role, skillGaps) {
        const systemPrompt = `You are an expert technical interviewer. Generate targeted interview questions.

Return JSON with this structure:
{
  "questions": [
    {
      "question": "the interview question",
      "category": "technical|behavioral|situational",
      "purpose": "why ask this question",
      "followUps": ["follow-up 1", "follow-up 2"]
    }
  ]
}`;

        const userPrompt = `Candidate: ${resume.candidate?.name || 'Unknown'}
Role: ${role.name}

Matched Skills: ${resume.evaluations?.[role.id]?.matchedSkills?.map(s => s.name).join(', ') || 'None'}
Missing Skills: ${skillGaps.join(', ')}

Experience: ${resume.extracted?.yearsExperience || 0} years
Education: ${resume.extracted?.educationLevel || 'none'}

Generate 5 targeted interview questions that:
1. Probe skill gaps or uncertainties
2. Assess depth of claimed skills
3. Evaluate problem-solving ability
4. Test cultural fit

Provide questions in JSON format.`;

        try {
            const response = await callClaude(systemPrompt, userPrompt, 2048);
            const cleanedContent = cleanJsonResponse(response.content);
            const questions = safeJsonParse(cleanedContent, 'generateInterviewQuestions');

            // Track usage
            await trackUsage('interview_questions', response.usage, questions);

            return questions;
        } catch (error) {
            throw error;
        }
    }

    // Track API usage
    async function trackUsage(type, usage, result) {
        const inputTokens = usage.input_tokens || 0;
        const outputTokens = usage.output_tokens || 0;
        const totalTokens = inputTokens + outputTokens;

        // Calculate cost (Claude 3.5 Sonnet pricing)
        const inputCost = (inputTokens / 1000000) * 3;  // $3 per 1M input tokens
        const outputCost = (outputTokens / 1000000) * 15; // $15 per 1M output tokens
        const totalCost = inputCost + outputCost;

        // Track in Firebase
        if (window.FirebaseLearning) {
            await window.FirebaseLearning.trackUsage(type, totalTokens, totalCost);
        }

        return {
            type,
            tokens: totalTokens,
            cost: totalCost
        };
    }

    // Batch analyze multiple resumes (for efficiency)
    async function batchAnalyzeResumes(resumes, jobDescription) {
        const results = [];

        for (const resume of resumes) {
            try {
                const analysis = await analyzeResume(resume.rawText, jobDescription);
                results.push({
                    resumeId: resume.id,
                    analysis,
                    success: true
                });

                // Small delay to avoid rate limiting
                await new Promise(resolve => setTimeout(resolve, 500));
            } catch (error) {
                results.push({
                    resumeId: resume.id,
                    error: error.message,
                    success: false
                });
            }
        }

        return results;
    }

    // Suggest skills and weightages for a role based on title and description
    async function suggestRoleSkills(roleTitle, roleDescription, department = '') {
        const systemPrompt = `You are an expert recruiter and job analyst. Based on a job role title and description, suggest relevant skills with their common aliases, relevant keywords, and appropriate weightage percentages for resume screening.

Return JSON with this structure:
{
  "skills": [
    {
      "name": "JavaScript",
      "aliases": ["JS", "ECMAScript", "ES6"]
    },
    {
      "name": "React",
      "aliases": ["ReactJS", "React.js"]
    },
    {
      "name": "TypeScript",
      "aliases": ["TS"]
    }
  ],
  "keywords": [
    "frontend development",
    "responsive design",
    "REST API",
    "microservices",
    "agile methodology"
  ],
  "weightages": {
    "skills": 40,
    "experience": 30,
    "education": 20,
    "keywords": 10
  },
  "reasoning": "brief explanation of why these skills, keywords, and weightages are suggested"
}

IMPORTANT:
- Include common aliases, abbreviations, and alternate names for each skill
- Aliases should help match variations candidates might use (e.g., "JS" for "JavaScript", "ML" for "Machine Learning")
- Keywords should be terms/phrases commonly found in good resumes for this role (methodologies, technologies, practices, certifications)
- Keywords are different from skills - they're broader concepts, methodologies, or complementary terms
- Return ONLY the valid JSON object. No markdown, no explanations, no code blocks.`;

        const userPrompt = `Role Title: ${roleTitle}
${department ? `Department: ${department}` : ''}

Role Description:
${roleDescription || 'No description provided'}

Suggest:
1. 5-10 most relevant technical and soft skills for this role
2. For each skill, provide common aliases/abbreviations that candidates might use
3. 5-10 relevant keywords (methodologies, practices, technologies, certifications) that should appear in strong resumes
4. Appropriate weightages (must sum to 100):
   - skills: weight for matching required skills (typically 30-50%)
   - experience: weight for years of experience (typically 20-40%)
   - education: weight for educational qualifications (typically 10-30%)
   - keywords: weight for keyword matching (typically 10-20%)

Provide suggestions in JSON format with skills (including aliases) and keywords.`;

        try {
            const response = await callClaude(systemPrompt, userPrompt, 1024);
            const cleanedContent = cleanJsonResponse(response.content);
            const suggestions = safeJsonParse(cleanedContent, 'suggestRoleSkills');

            // Track usage
            await trackUsage('role_skill_suggestions', response.usage, suggestions);

            return suggestions;
        } catch (error) {
            throw error;
        }
    }

    // Check if API key is valid
    async function validateApiKey(key) {
        const testKey = key || apiKey;

        try {
            const response = await fetch(CLAUDE_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': testKey,
                    'anthropic-version': '2023-06-01'
                },
                body: JSON.stringify({
                    model: MODEL,
                    max_tokens: 10,
                    messages: [{
                        role: 'user',
                        content: 'test'
                    }]
                })
            });

            return response.ok;
        } catch (error) {
            return false;
        }
    }

    // Public API
    return {
        init,
        analyzeResume,
        analyzeResumeForRole,
        calculateScore,
        generateInsights,
        generateInterviewQuestions,
        suggestRoleSkills,
        batchAnalyzeResumes,
        validateApiKey,
        isInitialized: () => isInitialized,
        getApiKey: () => apiKey ? '***' + apiKey.slice(-4) : null
    };
})();

// Make ClaudeService available globally
window.ClaudeService = ClaudeService;
