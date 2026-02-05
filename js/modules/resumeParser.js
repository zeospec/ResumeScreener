/* ==========================================================================
   Resume Screener - Resume Parser Module
   PDF text extraction and resume parsing
   ========================================================================== */

const ResumeParser = (function() {
    'use strict';

    // PDF worker pool to limit concurrent parsing
    let pdfWorkerPool = null;
    const MAX_PDF_WORKERS = 3;

    // Initialize PDF.js worker
    function initPdfJs() {
        if (typeof pdfjsLib !== 'undefined' && !pdfWorkerPool) {
            pdfjsLib.GlobalWorkerOptions.workerSrc =
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

            // Create worker pool for parallel processing
            pdfWorkerPool = {
                activeCount: 0,
                maxWorkers: MAX_PDF_WORKERS
            };
        }
    }

    // Acquire worker from pool
    async function acquirePdfWorker() {
        while (pdfWorkerPool.activeCount >= pdfWorkerPool.maxWorkers) {
            await new Promise(resolve => setTimeout(resolve, 100));
        }
        pdfWorkerPool.activeCount++;
    }

    // Release worker back to pool
    function releasePdfWorker() {
        pdfWorkerPool.activeCount--;
    }

    // Parse PDF file and extract text
    async function parsePDF(file) {
        initPdfJs();

        if (typeof pdfjsLib === 'undefined') {
            throw new Error('PDF.js library not loaded');
        }

        // Acquire worker slot
        await acquirePdfWorker();

        try {
            const arrayBuffer = await file.arrayBuffer();
            const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
            const pdf = await loadingTask.promise;

            let fullText = '';
            const pageTexts = [];

            for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
                const page = await pdf.getPage(pageNum);
                const textContent = await page.getTextContent();

                // Process text items with proper spacing
                let pageText = '';
                let lastY = null;

                textContent.items.forEach(item => {
                    if (item.str) {
                        // Check if we need a line break (significant Y change)
                        if (lastY !== null && Math.abs(item.transform[5] - lastY) > 5) {
                            pageText += '\n';
                        } else if (pageText && !pageText.endsWith(' ') && !pageText.endsWith('\n')) {
                            pageText += ' ';
                        }
                        pageText += item.str;
                        lastY = item.transform[5];
                    }
                });

                pageTexts.push(pageText);
                fullText += pageText + '\n\n';
            }

            return {
                text: fullText.trim(),
                pageCount: pdf.numPages,
                pageTexts
            };
        } catch (error) {
            throw new Error('Failed to parse PDF: ' + error.message);
        } finally {
            // Release worker slot
            releasePdfWorker();
        }
    }

    // Parse plain text
    function parseText(text) {
        return {
            text: text.trim(),
            pageCount: 1,
            pageTexts: [text.trim()]
        };
    }

    // Extract structured data from resume text
    function extractStructuredData(text) {
        // Detect sections first
        const sections = detectSections(text);

        // NEW: Calculate section ranges (character positions)
        const sectionRanges = {};
        for (const [sectionName, sectionText] of Object.entries(sections)) {
            const sectionIndex = text.toLowerCase().indexOf(sectionText.toLowerCase());
            if (sectionIndex !== -1) {
                sectionRanges[sectionName] = {
                    start: sectionIndex,
                    end: sectionIndex + sectionText.length,
                    text: sectionText
                };
            }
        }

        const data = {
            candidate: extractCandidateInfo(text),
            sections: detectSections(text),
            extracted: {
                skills: extractSkills(text),
                yearsExperience: extractExperience(text),
                educationLevel: extractEducation(text),
                companies: extractCompanies(text),
                sections: sectionRanges  // NEW: Add section ranges for skill matching
            }
        };

        return data;
    }

    // NEW: Enhance resume with AI analysis
    async function enhanceWithAI(resume, roleId = null) {
        // Check if Claude is available
        if (!window.ClaudeService || !window.ClaudeService.isInitialized()) {
            return resume;
        }

        // Check if already analyzed
        if (resume.aiAnalysis) {
            return resume;
        }

        try {
            // Get job description if role provided
            let jobDescription = '';
            if (roleId && window.RoleManager) {
                const role = RoleManager.get(roleId);
                jobDescription = role?.description || '';
            }

            // Call Claude for semantic analysis
            const aiAnalysis = await window.ClaudeService.analyzeResume(
                resume.rawText,
                jobDescription
            );

            // Add AI analysis to resume
            resume.aiAnalysis = aiAnalysis;

            // Save updated resume
            if (window.ResumeManager) {
                ResumeManager.update(resume.id, resume);
            }

            return resume;

        } catch (error) {
            return resume;
        }
    }

    // Extract candidate contact information
    function extractCandidateInfo(text) {
        const info = {
            name: '',
            email: '',
            phone: '',
            linkedin: '',
            github: '',
            location: ''
        };

        // Extract email
        const emailMatch = text.match(Config.CONTACT_PATTERNS.email);
        if (emailMatch) {
            info.email = emailMatch[0];
        }

        // Extract phone
        const phoneMatch = text.match(Config.CONTACT_PATTERNS.phone);
        if (phoneMatch) {
            info.phone = phoneMatch[0];
        }

        // Extract LinkedIn
        const linkedinMatch = text.match(Config.CONTACT_PATTERNS.linkedin);
        if (linkedinMatch) {
            info.linkedin = linkedinMatch[0];
        }

        // Extract GitHub
        const githubMatch = text.match(Config.CONTACT_PATTERNS.github);
        if (githubMatch) {
            info.github = githubMatch[0];
        }

        // Try to extract name using multiple strategies
        const lines = text.split('\n').filter(line => line.trim());

        // Strategy 1: Look for "Name:" label
        const nameLabel = text.match(/(?:Name|Full Name|Candidate):\s*([A-Z][a-zA-Z\s.'-]+(?:\s+[A-Z][a-zA-Z\s.'-]+)*)/i);
        if (nameLabel && nameLabel[1].length < 50) {
            info.name = nameLabel[1].trim();
        }
        // Strategy 2: First line that looks like a name (improved logic)
        else if (lines.length > 0) {
            for (let i = 0; i < Math.min(5, lines.length); i++) {
                const line = lines[i].trim();

                // Skip if contains common non-name indicators
                if (line.includes('@') ||
                    line.match(/\d{3}/) ||
                    line.toLowerCase().includes('resume') ||
                    line.toLowerCase().includes('curriculum') ||
                    line.length > 60 ||
                    line.length < 3) {
                    continue;
                }

                // Check if it looks like a name (2-4 capitalized words)
                const words = line.split(/\s+/);
                const capitalizedWords = words.filter(w => /^[A-Z][a-z]/.test(w));

                if (capitalizedWords.length >= 2 && capitalizedWords.length <= 4) {
                    info.name = line;
                    break;
                }
            }
        }

        return info;
    }

    // Detect and extract sections from resume
    function detectSections(text) {
        const sections = {
            summary: '',
            experience: '',
            education: '',
            skills: '',
            projects: '',
            certifications: ''
        };

        const lowerText = text.toLowerCase();

        // Find section boundaries
        const sectionPositions = [];

        Object.entries(Config.SECTION_KEYWORDS).forEach(([sectionName, keywords]) => {
            keywords.forEach(keyword => {
                // Look for keyword at start of line or after newline
                const pattern = new RegExp(`(?:^|\\n)\\s*${keyword}[:\\s]*(?:\\n|$)`, 'gi');
                const match = pattern.exec(lowerText);
                if (match) {
                    sectionPositions.push({
                        section: sectionName,
                        position: match.index,
                        keyword: keyword
                    });
                }
            });
        });

        // Sort by position
        sectionPositions.sort((a, b) => a.position - b.position);

        // Extract content for each section
        sectionPositions.forEach((section, index) => {
            const start = section.position;
            const end = index < sectionPositions.length - 1
                ? sectionPositions[index + 1].position
                : text.length;

            let content = text.substring(start, end);

            // Remove the section header itself
            content = content.replace(new RegExp(`^\\s*${section.keyword}[:\\s]*`, 'i'), '').trim();

            // Keep the first (and usually most relevant) content for each section type
            if (!sections[section.section]) {
                sections[section.section] = content;
            }
        });

        return sections;
    }

    // Extract skills mentioned in the resume
    function extractSkills(text) {
        const foundSkills = [];
        const lowerText = text.toLowerCase();

        Config.SKILL_LIBRARY.forEach(skill => {
            // Check main skill name
            if (containsSkill(lowerText, skill.name)) {
                foundSkills.push({
                    name: skill.name,
                    category: skill.category,
                    confidence: 1.0
                });
                return;
            }

            // Check aliases
            for (const alias of skill.aliases) {
                if (containsSkill(lowerText, alias)) {
                    foundSkills.push({
                        name: skill.name,
                        category: skill.category,
                        confidence: 0.95,
                        matchedAs: alias
                    });
                    return;
                }
            }
        });

        return foundSkills;
    }

    // Check if text contains a skill (word boundary aware)
    function containsSkill(text, skill) {
        const escapedSkill = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

        // Always apply word boundaries
        let pattern;
        if (skill.includes(' ')) {
            // Multi-word: add boundary to first and last word
            const words = escapedSkill.split(/\s+/);
            const boundedPattern = `\\b${words[0]}[\\s\\S]*?${words[words.length - 1]}\\b`;
            pattern = new RegExp(boundedPattern, 'i');
        } else {
            pattern = new RegExp(`\\b${escapedSkill}\\b`, 'i');
        }

        return pattern.test(text);
    }

    // Extract years of experience
    function extractExperience(text) {
        let maxYears = 0;

        // Method 1: Look for explicit "X years of experience" patterns
        const expPatterns = [
            /(\d+)\+?\s*(?:years?|yrs?)(?:\s+of)?\s+(?:experience|exp\.?)/gi,
            /(?:experience|exp\.?)\s*:?\s*(\d+)\+?\s*(?:years?|yrs?)/gi,
            /(?:over|more than)\s+(\d+)\s+(?:years?|yrs?)/gi
        ];

        expPatterns.forEach(pattern => {
            let match;
            while ((match = pattern.exec(text)) !== null) {
                const years = parseInt(match[1], 10);
                if (years > maxYears && years < 50) { // Sanity check
                    maxYears = years;
                }
            }
        });

        // Method 2: Calculate from date ranges if explicit years not found
        if (maxYears === 0) {
            const dateRanges = extractDateRanges(text);
            if (dateRanges.length > 0) {
                const currentYear = new Date().getFullYear();
                const years = dateRanges.reduce((total, range) => {
                    const endYear = range.end || currentYear;
                    return total + (endYear - range.start);
                }, 0);
                maxYears = Math.min(years, 50); // Cap at 50 years
            }
        }

        return maxYears;
    }

    // Extract date ranges from text
    function extractDateRanges(text) {
        const ranges = [];
        const pattern = /(\d{4})\s*[-–—]\s*(?:(\d{4})|present|current|now)/gi;

        let match;
        while ((match = pattern.exec(text)) !== null) {
            const startYear = parseInt(match[1], 10);
            const endYear = match[2] ? parseInt(match[2], 10) : null;

            if (startYear >= 1970 && startYear <= new Date().getFullYear()) {
                ranges.push({
                    start: startYear,
                    end: endYear
                });
            }
        }

        return ranges;
    }

    // Extract education level
    function extractEducation(text) {
        const lowerText = text.toLowerCase();

        const educationPatterns = {
            phd: ['ph.d', 'phd', 'doctorate', 'doctoral'],
            master: ['master', "master's", 'mba', 'm.s.', 'm.sc', 'mtech', 'm.tech'],
            bachelor: ['bachelor', "bachelor's", 'b.s.', 'b.sc', 'btech', 'b.tech', 'b.e.', 'undergraduate'],
            associate: ['associate', "associate's", 'a.s.', 'a.a.'],
            high_school: ['high school', 'secondary', 'diploma']
        };

        // Check from highest to lowest
        for (const [level, patterns] of Object.entries(educationPatterns)) {
            for (const pattern of patterns) {
                if (lowerText.includes(pattern)) {
                    return level;
                }
            }
        }

        return 'none';
    }

    // Extract company names (basic extraction)
    function extractCompanies(text) {
        const companies = [];
        const commonIndicators = [
            /(?:at|@|with|for)\s+([A-Z][A-Za-z0-9\s&]+(?:Inc\.?|LLC|Ltd\.?|Corp\.?|Company)?)/g,
            /([A-Z][A-Za-z0-9\s&]+(?:Inc\.?|LLC|Ltd\.?|Corp\.?|Company))/g
        ];

        commonIndicators.forEach(pattern => {
            let match;
            while ((match = pattern.exec(text)) !== null) {
                const company = match[1].trim();
                if (company.length > 2 && company.length < 50 && !companies.includes(company)) {
                    companies.push(company);
                }
            }
        });

        return companies.slice(0, 10); // Limit to 10 companies
    }

    // Normalize text for comparison
    function normalizeText(text) {
        return text
            .toLowerCase()
            .replace(/[^\w\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    // Tokenize text into words
    function tokenize(text) {
        const stopwords = new Set([
            'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
            'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been',
            'be', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
            'could', 'should', 'may', 'might', 'must', 'shall', 'can', 'need',
            'this', 'that', 'these', 'those', 'i', 'you', 'he', 'she', 'it',
            'we', 'they', 'what', 'which', 'who', 'when', 'where', 'why', 'how',
            'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other',
            'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so',
            'than', 'too', 'very', 'just', 'also'
        ]);

        return normalizeText(text)
            .split(' ')
            .filter(word => word.length > 1 && !stopwords.has(word));
    }

    // NEW: Tokenize while preserving special character skills
    function tokenizePreservingSpecialChars(text) {
        // Map special skills to placeholders
        const specialSkills = {
            'C#': 'CSHARP_SKILL',
            'C++': 'CPLUSPLUS_SKILL',
            'F#': 'FSHARP_SKILL',
            'ASP.NET': 'ASPNET_SKILL',
            '.NET': 'DOTNET_SKILL'
        };

        let processedText = text;
        const replacements = {};

        // Replace special skills with placeholders
        Object.entries(specialSkills).forEach(([skill, placeholder]) => {
            const regex = new RegExp(skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
            if (regex.test(processedText)) {
                replacements[placeholder] = skill;
                processedText = processedText.replace(regex, placeholder);
            }
        });

        // Preserve dot-notation skills (Node.js, React.js, Vue.js)
        const dotPattern = /\b([A-Z][a-z]+)\.js\b/gi;
        processedText = processedText.replace(dotPattern, (match, name) => {
            const placeholder = `${name.toUpperCase()}DOTJS_SKILL`;
            replacements[placeholder] = match;
            return placeholder;
        });

        // Now tokenize normally
        const stopwords = new Set([
            'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
            'of', 'with', 'by', 'from', 'as', 'is', 'was', 'are', 'were', 'been',
            'be', 'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would',
            'could', 'should', 'may', 'might', 'must', 'shall', 'can', 'need',
            'this', 'that', 'these', 'those', 'i', 'you', 'he', 'she', 'it',
            'we', 'they', 'what', 'which', 'who', 'when', 'where', 'why', 'how',
            'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other',
            'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so',
            'than', 'too', 'very', 'just', 'also'
        ]);

        const tokens = normalizeText(processedText)
            .split(' ')
            .filter(word => word.length > 1 && !stopwords.has(word));

        // Restore special characters in tokens
        return tokens.map(token => {
            return replacements[token.toUpperCase()] || token;
        });
    }

    // NEW: Shared AI enrichment logic - extracts candidate info from AI analysis
    function enrichResumeWithAI(resume, aiAnalysis) {
        if (!aiAnalysis?.candidateInfo) {
            return resume;
        }

        const aiInfo = aiAnalysis.candidateInfo;
        resume.candidate = resume.candidate || {};

        // Override name if AI found better one
        if (aiInfo.name &&
            (!resume.candidate.name || resume.candidate.name === '' || resume.candidate.name.length < 3)) {
            resume.candidate.name = aiInfo.name.trim();
        }

        // Override email if AI found it and regex didn't
        if (aiInfo.email && (!resume.candidate.email || resume.candidate.email === '')) {
            resume.candidate.email = aiInfo.email.trim();
        }

        // Override phone if AI found it and regex didn't
        if (aiInfo.phone && (!resume.candidate.phone || resume.candidate.phone === '')) {
            resume.candidate.phone = aiInfo.phone.trim();
        }

        // Override LinkedIn if AI found it
        if (aiInfo.linkedin && (!resume.candidate.linkedin || resume.candidate.linkedin === '')) {
            resume.candidate.linkedin = aiInfo.linkedin.trim();
        }

        // Add location if AI found it
        if (aiInfo.location && aiInfo.location.trim() !== '') {
            resume.candidate.location = aiInfo.location.trim();
        }

        return resume;
    }

    // Public API
    return {
        parsePDF,
        parseText,
        extractStructuredData,
        extractCandidateInfo,
        detectSections,
        extractSkills,
        extractExperience,
        extractEducation,
        normalizeText,
        tokenize,
        tokenizePreservingSpecialChars,  // NEW: Special char preservation
        enhanceWithAI,  // NEW: AI analysis enhancement
        enrichResumeWithAI  // NEW: Shared AI enrichment from existing analysis
    };
})();

// Make ResumeParser available globally
window.ResumeParser = ResumeParser;
