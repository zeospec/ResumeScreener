/* ==========================================================================
   Resume Screener - Skill Matcher Module
   Skill detection and matching algorithms
   ========================================================================== */

const SkillMatcher = (function() {
    'use strict';

    // Module-level caches for performance
    const normalizedTextCache = new WeakMap();

    // Generate fresh regex pattern (no caching to avoid state pollution)
    function getRegexPattern(skill, patternType) {
        const escapedSkill = skill.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        let pattern;

        if (patternType === 'special' && /^[A-Z][#\+]+$/i.test(skill)) {
            // For C#, C++, F# - use lookahead/lookbehind for boundaries
            pattern = new RegExp(`(?<=^|\\s)${escapedSkill}(?=\\s|$|[,;.])`, 'gi');
        } else if (patternType === 'dot' && skill.includes('.')) {
            // Match with or without dot (React.js OR reactjs)
            const withDot = escapedSkill;
            const withoutDot = escapedSkill.replace(/\\\./g, '');
            pattern = new RegExp(`\\b(${withDot}|${withoutDot})\\b`, 'gi');
        } else {
            // FIXED: Use stricter word boundaries to avoid partial matches
            // Match only complete words, not parts of words
            // For example: "React" should NOT match "Reacted" or "Reactive"
            pattern = new RegExp(`(?<![a-z])${escapedSkill}(?![a-z])`, 'gi');
        }

        return pattern;  // Return fresh pattern every time
    }

    // Find skills in resume text (ENHANCED with stricter matching)
    // Changes made to reduce false positives:
    // 1. Stricter word boundaries to prevent matching partial words (e.g., "React" won't match "Reacted")
    // 2. Fuzzy matching disabled for short skills and threshold increased to 98%
    // 3. Expanded context validation for 30+ ambiguous skills
    // 4. Minimum confidence threshold of 60% to reject weak matches
    // 5. More conservative proficiency detection (no auto-upgrades)
    function findSkills(resumeText, skillRequirements, resumeSections = null) {
        const normalizedText = ResumeParser.normalizeText(resumeText);
        const tokens = ResumeParser.tokenize(resumeText);
        const tokenSet = new Set(tokens);
        // Also create special-char preserving tokens for fuzzy matching
        const specialTokens = ResumeParser.tokenizePreservingSpecialChars(resumeText);
        const specialTokenSet = new Set(specialTokens);

        const results = [];
        const debugMode = localStorage.getItem('skillMatchDebug') === 'true';

        for (const requirement of skillRequirements) {
            const matchResult = {
                skill: requirement,
                found: false,
                confidence: 0,
                locations: [],
                proficiencyLevel: 'intermediate',
                matchedAs: null,
                section: null,  // NEW: Track which section the match was found in
                sectionConfidence: 1.0  // NEW: Confidence based on section
            };

            // Strategy 1: Exact match on skill name
            const exactMatch = checkExactMatch(normalizedText, requirement.name);
            if (exactMatch.found) {
                matchResult.found = true;
                matchResult.confidence = 1.0;
                matchResult.locations = exactMatch.locations;
                matchResult.matchedAs = requirement.name;
            }

            // Strategy 2: Alias match (aliases must be arrays)
            if (!matchResult.found && requirement.aliases && requirement.aliases.length > 0) {
                for (const alias of requirement.aliases) {
                    const aliasMatch = checkExactMatch(normalizedText, alias);
                    if (aliasMatch.found) {
                        matchResult.found = true;
                        matchResult.confidence = 0.95;
                        matchResult.locations = aliasMatch.locations;
                        matchResult.matchedAs = alias;
                        break;
                    }
                }
            }

            // Strategy 3: Check skill library aliases (library aliases must be arrays)
            if (!matchResult.found) {
                const librarySkill = Config.getSkillByName(requirement.name);
                if (librarySkill && librarySkill.aliases && librarySkill.aliases.length > 0) {
                    for (const alias of librarySkill.aliases) {
                        const aliasMatch = checkExactMatch(normalizedText, alias);
                        if (aliasMatch.found) {
                            matchResult.found = true;
                            matchResult.confidence = 0.93;
                            matchResult.locations = aliasMatch.locations;
                            matchResult.matchedAs = alias;
                            break;
                        }
                    }
                }
            }

            // Strategy 4: Fuzzy match for typos (DISABLED BY DEFAULT - too many false positives)
            // Only enable for skills longer than 8 characters to avoid matching short similar words
            if (!matchResult.found && requirement.name.length > 8) {
                // Use special tokens for fuzzy matching to preserve C#, C++, Node.js etc
                const fuzzyMatch = checkFuzzyMatch(specialTokenSet, requirement.name);
                // FIXED: Increased threshold from 0.95 to 0.98 (98% similarity required)
                if (fuzzyMatch.score > 0.98) {  // Very strict - only typos like "Javascrpt" → "JavaScript"
                    matchResult.found = true;
                    matchResult.confidence = fuzzyMatch.score * 0.85;  // Reduced confidence
                    matchResult.matchedAs = fuzzyMatch.matchedToken;
                }
            }

            // Detect proficiency level if skill was found
            if (matchResult.found) {
                // NEW: Determine which section this match is in
                if (resumeSections && matchResult.locations.length > 0) {
                    matchResult.section = findMatchSection(matchResult.locations[0], resumeSections);
                    matchResult.sectionConfidence = getSectionConfidence(matchResult.section);
                }

                // Pass section info to proficiency detection
                const sectionInfo = matchResult.section ? { section: matchResult.section } : null;
                matchResult.proficiencyLevel = detectProficiency(
                    resumeText,
                    matchResult.matchedAs || requirement.name,
                    sectionInfo
                );

                // FIXED: Apply minimum confidence threshold to filter weak matches
                // Adjust confidence based on section
                const originalConfidence = matchResult.confidence;
                matchResult.confidence *= matchResult.sectionConfidence;

                // Reject matches with confidence below 60%
                if (matchResult.confidence < 0.6) {
                    matchResult.found = false;
                    matchResult.confidence = 0;
                    matchResult.locations = [];
                    matchResult.matchedAs = null;
                }
            }

            results.push(matchResult);
        }

        return results;
    }

    // Check for exact match (word boundary aware)
    function checkExactMatch(text, skill) {
        const result = { found: false, locations: [] };

        // Determine pattern type and use fresh regex (no caching)
        let pattern;
        if (/^[A-Z][#\+]+$/i.test(skill)) {
            pattern = getRegexPattern(skill, 'special');
        } else if (skill.includes('.')) {
            pattern = getRegexPattern(skill, 'dot');
        } else {
            pattern = getRegexPattern(skill, 'standard');
        }
        // No need to reset lastIndex - pattern is fresh

        let match;
        while ((match = pattern.exec(text)) !== null) {
            const location = {
                start: match.index,
                end: match.index + match[0].length
            };

            // Validate context for ambiguous skills
            const isValid = validateSkillContext(text, skill, location);
            if (isValid) {
                result.found = true;
                result.locations.push(location);
            }
        }

        return result;
    }

    // Check for fuzzy match using Levenshtein distance
    function checkFuzzyMatch(tokens, skillName) {
        const normalizedSkill = skillName.toLowerCase();
        let bestScore = 0;
        let matchedToken = null;

        for (const token of tokens) {
            // Skip very short tokens
            if (token.length < 3) continue;

            const distance = levenshteinDistance(token, normalizedSkill);
            const maxLen = Math.max(token.length, normalizedSkill.length);
            const similarity = 1 - (distance / maxLen);

            if (similarity > bestScore) {
                bestScore = similarity;
                matchedToken = token;
            }
        }

        return { score: bestScore, matchedToken };
    }

    // Levenshtein distance calculation
    function levenshteinDistance(str1, str2) {
        const m = str1.length;
        const n = str2.length;

        if (m === 0) return n;
        if (n === 0) return m;

        const dp = Array(m + 1).fill(null).map(() => Array(n + 1).fill(0));

        for (let i = 0; i <= m; i++) dp[i][0] = i;
        for (let j = 0; j <= n; j++) dp[0][j] = j;

        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                if (str1[i - 1] === str2[j - 1]) {
                    dp[i][j] = dp[i - 1][j - 1];
                } else {
                    dp[i][j] = 1 + Math.min(
                        dp[i - 1][j],     // deletion
                        dp[i][j - 1],     // insertion
                        dp[i - 1][j - 1]  // substitution
                    );
                }
            }
        }

        return dp[m][n];
    }

    // Detect proficiency level from context (enhanced with section awareness)
    function detectProficiency(text, skill, sectionInfo = null) {
        const lowerText = text.toLowerCase();
        const lowerSkill = skill.toLowerCase();

        // INCREASED search radius from 100 to 250 characters
        const searchRadius = 250;

        // Find skill position
        const skillPattern = new RegExp(lowerSkill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        const skillMatch = skillPattern.exec(lowerText);

        if (!skillMatch) {
            return 'intermediate';
        }

        // Extract context around the skill
        const start = Math.max(0, skillMatch.index - searchRadius);
        const end = Math.min(lowerText.length, skillMatch.index + skill.length + searchRadius);
        const context = lowerText.substring(start, end);

        // Check proficiency indicators in order of priority (highest first)
        let foundLevel = null;
        for (const [level, indicators] of Object.entries(Config.PROFICIENCY_INDICATORS)) {
            for (const indicator of indicators) {
                if (context.includes(indicator)) {
                    foundLevel = level;
                    break;
                }
            }
            if (foundLevel) break;
        }

        // FIXED: More conservative proficiency detection
        if (foundLevel) {
            // Only apply section boost/penalty if there's explicit evidence
            if (sectionInfo?.section === 'experience' && foundLevel === 'beginner') {
                return 'intermediate'; // Slight boost for experience section
            } else if (sectionInfo?.section === 'education' && foundLevel === 'expert') {
                return 'advanced'; // Reduce education mentions slightly
            }
            return foundLevel;
        }

        // FIXED: More conservative defaults - don't auto-upgrade
        // Default based on section (but more conservative than before)
        if (sectionInfo?.section === 'experience') {
            return 'intermediate'; // CHANGED: No auto-upgrade to 'advanced'
        } else if (sectionInfo?.section === 'skills') {
            return 'intermediate'; // Skills section is neutral
        } else if (sectionInfo?.section === 'education') {
            return 'beginner'; // CHANGED: Education defaults to beginner
        }

        // Default to beginner if no indicators found (more conservative)
        return 'beginner';
    }

    // ENHANCED: Validate skill match using context to avoid false positives
    function validateSkillContext(text, skill, matchLocation) {
        const ambiguousSkills = {
            // Programming languages that are common words
            'go': ['golang', 'go programming', 'go language', 'go developer', 'go engineer', 'go lang'],
            'r': ['r language', 'r programming', 'r statistical', 'r studio', 'r script', 'r developer', 'rstudio'],
            'java': ['java programming', 'java developer', 'java ee', 'jdk', 'jvm', 'java 8', 'java 11', 'java 17'],
            'c': ['c programming', 'c language', 'c developer', 'ansi c', 'iso c', 'c standard library'],

            // Skills that can be confused with common words
            'react': ['react js', 'reactjs', 'react.js', 'react native', 'react component', 'react hook', 'react developer'],
            'vue': ['vue js', 'vuejs', 'vue.js', 'vue component', 'vue developer', 'vue framework'],
            'node': ['node js', 'nodejs', 'node.js', 'node developer', 'node runtime', 'node package'],
            'express': ['express js', 'expressjs', 'express.js', 'express framework', 'express middleware', 'express router'],
            'angular': ['angular js', 'angularjs', 'angular.js', 'angular framework', 'angular component', 'angular developer'],

            // Testing frameworks
            'test': ['unit test', 'integration test', 'testing framework', 'test driven', 'tdd', 'test suite', 'test case', 'jest', 'mocha', 'pytest', 'junit'],
            'mock': ['mock data', 'mocking', 'mock framework', 'mock object', 'jest mock', 'sinon'],

            // DevOps/Tools that are common words
            'docker': ['docker container', 'docker compose', 'dockerfile', 'docker hub', 'docker image', 'containerization'],
            'git': ['git hub', 'github', 'git lab', 'gitlab', 'git commit', 'git repository', 'version control', 'git branch'],
            'bash': ['bash script', 'bash shell', 'bash command', 'shell script', 'bash programming'],

            // Data/ML terms
            'spark': ['apache spark', 'spark sql', 'pyspark', 'spark streaming', 'spark dataframe', 'spark developer'],
            'rust': ['rust language', 'rust programming', 'rust developer', 'cargo', 'rustc'],

            // Short abbreviations
            'sql': ['sql database', 'sql query', 'sql server', 'mysql', 'postgresql', 'plsql', 't-sql', 'nosql'],
            'api': ['rest api', 'api endpoint', 'api integration', 'api gateway', 'api development', 'restful', 'graphql'],
            'aws': ['amazon web services', 'aws cloud', 'aws lambda', 'aws ec2', 's3', 'aws certified'],
            'gcp': ['google cloud', 'gcp platform', 'google cloud platform', 'compute engine', 'cloud storage'],
            'ci': ['continuous integration', 'ci/cd', 'ci pipeline', 'jenkins', 'github actions', 'gitlab ci'],
            'cd': ['continuous deployment', 'ci/cd', 'cd pipeline', 'deployment automation'],
            'ml': ['machine learning', 'ml model', 'ml algorithm', 'tensorflow', 'scikit-learn', 'deep learning'],
            'ai': ['artificial intelligence', 'ai model', 'ai development', 'machine learning', 'deep learning', 'neural network']
        };

        const skillLower = skill.toLowerCase();

        // Not ambiguous, valid match
        if (!ambiguousSkills[skillLower]) {
            return true;
        }

        // Extract context around match (±200 chars for better accuracy)
        const start = Math.max(0, matchLocation.start - 200);
        const end = Math.min(text.length, matchLocation.end + 200);
        const context = text.substring(start, end).toLowerCase();

        // Check for disambiguating keywords
        const disambiguators = ambiguousSkills[skillLower];
        const hasContext = disambiguators.some(keyword => context.includes(keyword));

        // Additional negative checks - reject if found in these contexts
        const negativeIndicators = [
            'react to', 'reacted to', 'reactive to', 'in reaction to',  // For React
            'test data', 'testimonial', 'testify', 'testing my',  // For Test (when not about testing code)
            'express my', 'expressed', 'expression of', 'facial expression',  // For Express
            'go to', 'going to', 'go ahead', 'go back', 'let\'s go', 'will go',  // For Go lang
            'mock up', 'mock-up', 'mockup design', 'wireframe',  // For Mock (when about design)
            'spark interest', 'spark creativity', 'sparked by',  // For Spark
            'rust prevention', 'rust removal', 'rusty',  // For Rust lang
        ];

        const hasNegative = negativeIndicators.some(negative => context.includes(negative));

        // Valid only if has positive context AND no negative context
        return hasContext && !hasNegative;
    }

    // NEW: Find which section a match is in
    function findMatchSection(location, sections) {
        for (const [sectionName, sectionData] of Object.entries(sections)) {
            if (location.start >= sectionData.start && location.start <= sectionData.end) {
                return sectionName;
            }
        }
        return 'unknown';
    }

    // FIXED: Get confidence multiplier based on section (more conservative)
    function getSectionConfidence(section) {
        const confidenceMap = {
            'experience': 1.0,   // High confidence - actual work experience
            'skills': 0.95,      // High confidence - explicitly listed skills
            'projects': 0.9,     // High confidence - hands-on project work
            'summary': 0.75,     // Moderate confidence - might be aspirational
            'education': 0.65,   // Lower confidence - might be coursework only
            'certifications': 0.85,  // Good confidence - formal certification
            'unknown': 0.5       // CHANGED: Low confidence - unclear context
        };
        return confidenceMap[section] || 0.5;
    }

    // Calculate match score between found skills and required skills
    function calculateMatchScore(matchResults) {
        if (matchResults.length === 0) return 0;

        let totalWeight = 0;
        let earnedWeight = 0;

        matchResults.forEach(result => {
            const weight = result.skill.weight || 50;
            totalWeight += weight;

            if (result.found) {
                // Apply confidence and proficiency multipliers
                const proficiencyMultiplier = Config.getProficiencyMultiplier(result.proficiencyLevel);
                earnedWeight += weight * result.confidence * proficiencyMultiplier;
            }
        });

        return totalWeight > 0 ? (earnedWeight / totalWeight) * 100 : 0;
    }

    // Get matched and missing skills from results
    function getMatchSummary(matchResults) {
        const matched = [];
        const missing = [];

        matchResults.forEach(result => {
            const skillInfo = {
                name: result.skill.name,
                weight: result.skill.weight,
                required: result.skill.required,
                confidence: result.confidence,
                proficiency: result.proficiencyLevel,
                matchedAs: result.matchedAs
            };

            if (result.found) {
                matched.push(skillInfo);
            } else {
                missing.push(skillInfo);
            }
        });

        return { matched, missing };
    }

    // Find related skills that might be relevant
    function findRelatedSkills(skillName) {
        const related = [];
        const skill = Config.getSkillByName(skillName);

        if (!skill) return related;

        // Find skills in the same category
        const categorySkills = Config.getSkillsByCategory(skill.category);
        categorySkills.forEach(s => {
            if (s.name !== skill.name) {
                related.push(s.name);
            }
        });

        return related.slice(0, 5);
    }

    // Extract all skills from text (not just required ones)
    function extractAllSkills(text) {
        const normalizedText = ResumeParser.normalizeText(text);
        const foundSkills = [];

        Config.SKILL_LIBRARY.forEach(skill => {
            const exactMatch = checkExactMatch(normalizedText, skill.name);
            if (exactMatch.found) {
                foundSkills.push({
                    name: skill.name,
                    category: skill.category,
                    proficiency: detectProficiency(text, skill.name)
                });
                return;
            }

            // Check aliases (must be arrays)
            if (skill.aliases && skill.aliases.length > 0) {
                for (const alias of skill.aliases) {
                    const aliasMatch = checkExactMatch(normalizedText, alias);
                    if (aliasMatch.found) {
                        foundSkills.push({
                            name: skill.name,
                            category: skill.category,
                            proficiency: detectProficiency(text, alias),
                            matchedAs: alias
                        });
                        break;
                    }
                }
            }
        });

        return foundSkills;
    }

    // Match keywords in text
    function matchKeywords(text, keywords) {
        const lowerText = text.toLowerCase();
        const results = [];

        keywords.forEach(keyword => {
            // Skip invalid keywords
            if (!keyword || !keyword.term) {
                return;
            }

            const found = lowerText.includes(keyword.term.toLowerCase());
            results.push({
                term: keyword.term,
                weight: keyword.weight || 1,
                found
            });
        });

        return results;
    }

    // Calculate keyword score
    function calculateKeywordScore(keywordResults, boosts = {}) {
        if (keywordResults.length === 0) return 0;

        let totalWeight = 0;
        let earnedWeight = 0;

        keywordResults.forEach(result => {
            const weight = result.weight || 10;
            const boost = boosts[result.term] || 0;

            totalWeight += weight;

            if (result.found) {
                earnedWeight += weight + boost;
            }
        });

        // Normalize to 0-100 scale
        const score = totalWeight > 0 ? (earnedWeight / totalWeight) * 100 : 0;
        return Math.min(100, Math.max(0, score));
    }

    // Public API
    return {
        findSkills,
        checkExactMatch,
        checkFuzzyMatch,
        detectProficiency,
        calculateMatchScore,
        getMatchSummary,
        findRelatedSkills,
        extractAllSkills,
        matchKeywords,
        calculateKeywordScore,
        levenshteinDistance
    };
})();

// Make SkillMatcher available globally
window.SkillMatcher = SkillMatcher;
