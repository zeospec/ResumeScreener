/* ==========================================================================
   Resume Screener - Learner Module
   ML-like learning from user feedback
   ========================================================================== */

const Learner = (function() {
    'use strict';

    const STORAGE_PREFIX = 'training_';

    // Get training data for a role
    function getTrainingData(roleId) {
        return Storage.get(STORAGE_PREFIX + roleId, {
            roleId,
            decisions: [],
            patterns: {
                skillImportance: {},
                keywordCorrelations: {},
                optimalThresholds: {}
            },
            modelVersion: 0,
            trainingCount: 0,
            lastTrainedAt: null
        });
    }

    // Save training data
    function saveTrainingData(roleId, data) {
        Storage.set(STORAGE_PREFIX + roleId, data);
    }

    // Record a decision (shortlist or reject)
    async function recordDecision(resumeId, roleId, decision, scoreAtDecision) {
        const resume = ResumeManager.get(resumeId);
        const role = RoleManager.get(roleId);

        if (!resume || !role) {
            return null;
        }

        // Extract features snapshot
        const features = extractFeatures(resume, role);

        // Get AI score and rationale if available
        const evaluation = resume.evaluations?.[roleId];
        const aiScore = evaluation?.aiScore || null;
        const aiRationale = evaluation?.aiRecommendation?.reasoning || null;

        // Save to Firebase (NEW)
        if (window.FirebaseLearning) {
            await window.FirebaseLearning.recordDecision(roleId, {
                resumeId,
                decision,
                score: scoreAtDecision,
                aiScore,
                features,
                aiRationale
            });
        }

        // Also save to localStorage (for backward compatibility)
        const trainingData = getTrainingData(roleId);

        // Add decision record
        trainingData.decisions.push({
            resumeId,
            decision, // 'shortlisted' or 'rejected'
            score: scoreAtDecision,
            aiScore,
            timestamp: Date.now(),
            features
        });

        trainingData.trainingCount++;

        saveTrainingData(roleId, trainingData);

        // Trigger model recalculation if enough new data
        if (trainingData.trainingCount >= Config.LEARNING_CONFIG.minDecisionsForModel &&
            trainingData.trainingCount % Config.LEARNING_CONFIG.recalculateEvery === 0) {
            await recalculateModel(roleId);
        }

        EventBus.emit('learner:decision-recorded', {
            roleId,
            decision,
            trainingCount: trainingData.trainingCount
        });

        return trainingData;
    }

    // Extract features from resume for learning
    function extractFeatures(resume, role) {
        const matchResults = SkillMatcher.findSkills(resume.rawText || '', role.criteria.skills);
        const { matched, missing } = SkillMatcher.getMatchSummary(matchResults);
        const keywordResults = SkillMatcher.matchKeywords(resume.rawText || '', role.criteria.keywords || []);

        return {
            // Skill features
            matchedSkills: matched.map(s => s.name),
            missingSkills: missing.map(s => s.name),
            totalSkillMatches: matched.length,
            requiredSkillMatches: matched.filter(s => s.required).length,
            optionalSkillMatches: matched.filter(s => !s.required).length,
            skillMatchPercent: role.criteria.skills.length > 0
                ? (matched.length / role.criteria.skills.length) * 100
                : 0,

            // Experience features
            experienceYears: resume.extracted?.yearsExperience || 0,

            // Education features
            educationLevel: resume.extracted?.educationLevel || 'none',
            educationMatch: checkEducationMatch(resume, role),

            // Keyword features
            matchedKeywords: keywordResults.filter(r => r.found).map(r => r.term),
            keywordMatchPercent: role.criteria.keywords?.length > 0
                ? (keywordResults.filter(r => r.found).length / role.criteria.keywords.length) * 100
                : 0,

            // Text features
            resumeLength: (resume.rawText || '').length,
            sectionCount: Object.values(resume.sections || {}).filter(s => s).length
        };
    }

    // Check if education matches requirement
    function checkEducationMatch(resume, role) {
        const candidateLevel = Config.getEducationValue(resume.extracted?.educationLevel || 'none');
        const requiredLevel = Config.getEducationValue(role.criteria.education?.requiredLevel || 'none');
        return candidateLevel >= requiredLevel;
    }

    // Calculate confidence level based on sample size
    function calculateConfidence(sampleSize) {
        if (sampleSize < 5) {
            return { level: 'low', color: '#dc2626', label: 'Low Confidence' };
        }
        if (sampleSize < 15) {
            return { level: 'medium', color: '#ea580c', label: 'Medium Confidence' };
        }
        return { level: 'high', color: '#16a34a', label: 'High Confidence' };
    }

    // Calculate temporal trends (how patterns evolve over time)
    function calculateTemporalTrends(decisions, currentSkillImportance) {
        if (decisions.length < 10) {
            return {
                hasEnoughData: false,
                message: 'Need at least 10 decisions to calculate trends'
            };
        }

        // Define time windows
        const now = Date.now();
        const day = 24 * 60 * 60 * 1000;
        const windows = {
            recent: now - 30 * day, // Last 30 days
            older: now - 90 * day // 31-90 days ago
        };

        // Split decisions into time windows
        const recentDecisions = decisions.filter(d => d.timestamp >= windows.recent);
        const olderDecisions = decisions.filter(d =>
            d.timestamp >= windows.older && d.timestamp < windows.recent
        );

        // Need at least 3 decisions in each window
        if (recentDecisions.length < 3 || olderDecisions.length < 3) {
            return {
                hasEnoughData: false,
                message: 'Need at least 3 decisions in both recent and older time windows',
                recentCount: recentDecisions.length,
                olderCount: olderDecisions.length
            };
        }

        // Calculate skill importance for each time window
        const recentImportance = calculateSkillImportanceForWindow(recentDecisions);
        const olderImportance = calculateSkillImportanceForWindow(olderDecisions);

        const trends = [];

        // Compare importance across time windows
        const allSkills = new Set([
            ...Object.keys(recentImportance),
            ...Object.keys(olderImportance)
        ]);

        for (const skill of allSkills) {
            const recent = recentImportance[skill] || { importance: 0, sampleSize: 0 };
            const older = olderImportance[skill] || { importance: 0, sampleSize: 0 };

            // Skip if not enough data
            if (recent.sampleSize < 2 && older.sampleSize < 2) continue;

            const importanceChange = recent.importance - older.importance;
            const percentChange = older.importance !== 0
                ? (importanceChange / Math.abs(older.importance)) * 100
                : (recent.importance > 0 ? 100 : -100);

            // Determine trend direction
            let direction = 'stable';
            if (Math.abs(percentChange) >= 20) {
                direction = importanceChange > 0 ? 'increasing' : 'decreasing';
            }

            // Calculate velocity (rate of change per day)
            const daysSinceOlder = (now - windows.older) / day;
            const velocity = importanceChange / daysSinceOlder;

            trends.push({
                skill,
                currentImportance: Math.round(recent.importance * 100),
                recentImportance: Math.round(recent.importance * 100),
                olderImportance: Math.round(older.importance * 100),
                change: Math.round(importanceChange * 100),
                percentChange: Math.round(percentChange),
                direction,
                velocity: Math.round(velocity * 1000) / 1000, // Round to 3 decimals
                recentSampleSize: recent.sampleSize,
                olderSampleSize: older.sampleSize,
                confidence: calculateConfidence(Math.min(recent.sampleSize, older.sampleSize))
            });
        }

        // Sort by absolute percent change (most dramatic changes first)
        trends.sort((a, b) => Math.abs(b.percentChange) - Math.abs(a.percentChange));

        return {
            hasEnoughData: true,
            recentWindow: { start: windows.recent, count: recentDecisions.length },
            olderWindow: { start: windows.older, end: windows.recent, count: olderDecisions.length },
            trends: trends.slice(0, 15), // Top 15 trending skills
            timestamp: now
        };
    }

    // Calculate skill importance for a specific time window
    function calculateSkillImportanceForWindow(decisions) {
        const accepted = decisions.filter(d => d.decision === 'shortlisted');
        const rejected = decisions.filter(d => d.decision === 'rejected');

        const skillImportance = {};
        const allSkills = new Set();

        decisions.forEach(d => {
            (d.features.matchedSkills || []).forEach(s => allSkills.add(s));
            (d.features.missingSkills || []).forEach(s => allSkills.add(s));
        });

        for (const skill of allSkills) {
            const acceptedWithSkill = accepted.filter(d =>
                (d.features.matchedSkills || []).includes(skill)
            ).length;
            const rejectedWithSkill = rejected.filter(d =>
                (d.features.matchedSkills || []).includes(skill)
            ).length;

            const acceptRate = accepted.length > 0 ? acceptedWithSkill / accepted.length : 0;
            const rejectRate = rejected.length > 0 ? rejectedWithSkill / rejected.length : 0;
            const importance = acceptRate - rejectRate;

            skillImportance[skill] = {
                importance,
                acceptRate,
                rejectRate,
                sampleSize: acceptedWithSkill + rejectedWithSkill
            };
        }

        return skillImportance;
    }

    // Detect skill synonyms from co-occurrence patterns
    function detectSkillSynonyms(decisions) {
        if (decisions.length < 5) {
            return [];
        }

        // Build co-occurrence matrix
        const skillOccurrence = new Map(); // How many times each skill appears
        const skillCoOccurrence = new Map(); // How many times skill pairs appear together

        decisions.forEach(d => {
            const skills = d.features.matchedSkills || [];
            const uniqueSkills = [...new Set(skills)]; // Remove duplicates within same resume

            // Count individual occurrences
            uniqueSkills.forEach(skill => {
                skillOccurrence.set(skill, (skillOccurrence.get(skill) || 0) + 1);
            });

            // Count co-occurrences
            for (let i = 0; i < uniqueSkills.length; i++) {
                for (let j = i + 1; j < uniqueSkills.length; j++) {
                    const pair = [uniqueSkills[i], uniqueSkills[j]].sort().join('|||');
                    skillCoOccurrence.set(pair, (skillCoOccurrence.get(pair) || 0) + 1);
                }
            }
        });

        const synonymSuggestions = [];

        // Analyze co-occurrence patterns to detect synonyms
        for (const [pairKey, coCount] of skillCoOccurrence.entries()) {
            const [skill1, skill2] = pairKey.split('|||');
            const skill1Count = skillOccurrence.get(skill1) || 0;
            const skill2Count = skillOccurrence.get(skill2) || 0;

            // Skip if not enough data
            if (skill1Count < 3 || skill2Count < 3) continue;

            // Calculate co-occurrence rates
            const coOccurrenceRate1 = coCount / skill1Count; // How often skill2 appears when skill1 does
            const coOccurrenceRate2 = coCount / skill2Count; // How often skill1 appears when skill2 does

            // Synonym indicators:
            // 1. High co-occurrence (>80%) - they almost always appear together
            // 2. Similar occurrence counts - they appear in similar number of resumes
            // 3. String similarity (optional - check if one is substring/abbreviation of other)

            const avgCoOccurrence = (coOccurrenceRate1 + coOccurrenceRate2) / 2;
            const countRatio = Math.min(skill1Count, skill2Count) / Math.max(skill1Count, skill2Count);

            // Check if they might be synonyms
            if (avgCoOccurrence >= 0.8 && countRatio >= 0.7) {
                // Check string similarity
                const isSubstring = skill1.toLowerCase().includes(skill2.toLowerCase()) ||
                                  skill2.toLowerCase().includes(skill1.toLowerCase());
                const isAbbreviation = checkAbbreviation(skill1, skill2);

                const confidence = calculateConfidence(Math.min(skill1Count, skill2Count));

                synonymSuggestions.push({
                    skill1,
                    skill2,
                    coOccurrenceRate: Math.round(avgCoOccurrence * 100),
                    skill1Count,
                    skill2Count,
                    coCount,
                    isSubstring,
                    isAbbreviation,
                    confidence,
                    reason: isAbbreviation
                        ? 'Likely abbreviation - always appear together'
                        : isSubstring
                        ? 'One is substring of other - always appear together'
                        : 'Always appear together in resumes'
                });
            }
        }

        // Sort by co-occurrence rate and confidence
        synonymSuggestions.sort((a, b) => {
            if (b.coOccurrenceRate !== a.coOccurrenceRate) {
                return b.coOccurrenceRate - a.coOccurrenceRate;
            }
            return b.confidence.level === 'high' ? 1 : -1;
        });

        return synonymSuggestions.slice(0, 10); // Return top 10 suggestions
    }

    // Check if one string might be an abbreviation of another
    function checkAbbreviation(str1, str2) {
        const longer = str1.length > str2.length ? str1 : str2;
        const shorter = str1.length > str2.length ? str2 : str1;

        // Check if shorter is all caps and could be acronym
        if (shorter === shorter.toUpperCase() && shorter.length >= 2) {
            const words = longer.split(/[\s\-\_\.]+/);
            const initials = words.map(w => w[0]).join('').toUpperCase();
            return initials === shorter.toUpperCase();
        }

        // Check common abbreviations
        const commonAbbreviations = {
            'js': 'javascript',
            'ts': 'typescript',
            'py': 'python',
            'db': 'database',
            'api': 'application programming interface',
            'ml': 'machine learning',
            'ai': 'artificial intelligence',
            'ci': 'continuous integration',
            'cd': 'continuous deployment',
            'aws': 'amazon web services',
            'gcp': 'google cloud platform'
        };

        const s1 = str1.toLowerCase();
        const s2 = str2.toLowerCase();

        return (commonAbbreviations[s1] === s2) || (commonAbbreviations[s2] === s1);
    }

    // Calculate multi-feature interactions (e.g., "React + 5 years" combinations)
    function calculateFeatureInteractions(decisions, accepted, rejected) {
        if (decisions.length < 10) {
            return {
                hasEnoughData: false,
                message: 'Need at least 10 decisions to detect feature interactions'
            };
        }

        const interactions = {
            skillPairs: [],
            skillExperience: [],
            antiPatterns: []
        };

        // 1. Find skill pair interactions
        // Look for pairs of skills that appear together and have strong acceptance
        const skillPairCounts = new Map();
        const skillCounts = new Map();

        decisions.forEach(d => {
            const skills = d.features.matchedSkills || [];

            // Count individual skills
            skills.forEach(skill => {
                skillCounts.set(skill, (skillCounts.get(skill) || 0) + 1);
            });

            // Count skill pairs
            for (let i = 0; i < skills.length; i++) {
                for (let j = i + 1; j < skills.length; j++) {
                    const pair = [skills[i], skills[j]].sort().join(' + ');
                    if (!skillPairCounts.has(pair)) {
                        skillPairCounts.set(pair, { accepted: 0, rejected: 0, total: 0 });
                    }
                    const counts = skillPairCounts.get(pair);
                    counts.total++;
                    if (d.decision === 'shortlisted') {
                        counts.accepted++;
                    } else {
                        counts.rejected++;
                    }
                }
            }
        });

        // Find significant skill pairs (appear at least 3 times)
        for (const [pair, counts] of skillPairCounts.entries()) {
            if (counts.total >= 3) {
                const acceptanceRate = counts.accepted / counts.total;
                const [skill1, skill2] = pair.split(' + ');

                // Calculate expected acceptance rate (if skills were independent)
                const skill1Count = skillCounts.get(skill1) || 0;
                const skill2Count = skillCounts.get(skill2) || 0;
                const skill1Accepted = accepted.filter(d =>
                    (d.features.matchedSkills || []).includes(skill1)
                ).length;
                const skill2Accepted = accepted.filter(d =>
                    (d.features.matchedSkills || []).includes(skill2)
                ).length;

                const skill1Rate = skill1Count > 0 ? skill1Accepted / skill1Count : 0;
                const skill2Rate = skill2Count > 0 ? skill2Accepted / skill2Count : 0;
                const expectedRate = (skill1Rate + skill2Rate) / 2;

                // Lift: how much better/worse the combination performs vs expected
                const lift = expectedRate > 0 ? acceptanceRate / expectedRate : 1;

                // Only report significant interactions (lift > 1.3 or < 0.7)
                if (lift > 1.3 || lift < 0.7) {
                    const interaction = {
                        feature: pair,
                        type: 'skill_pair',
                        acceptanceRate: Math.round(acceptanceRate * 100),
                        expectedRate: Math.round(expectedRate * 100),
                        lift: Math.round(lift * 100) / 100,
                        sampleSize: counts.total,
                        strength: lift > 1.3 ? 'positive' : 'negative'
                    };

                    if (lift > 1.3) {
                        interactions.skillPairs.push(interaction);
                    } else {
                        interactions.antiPatterns.push(interaction);
                    }
                }
            }
        }

        // 2. Find skill + experience interactions
        // Categorize experience into ranges
        const getExperienceCategory = (years) => {
            if (years < 2) return 'junior';
            if (years < 5) return 'mid-level';
            if (years < 8) return 'senior';
            return 'expert';
        };

        const skillExpCounts = new Map();

        decisions.forEach(d => {
            const skills = d.features.matchedSkills || [];
            const experience = d.features.yearsExperience || 0;
            const expCategory = getExperienceCategory(experience);

            skills.forEach(skill => {
                const key = `${skill} [${expCategory}]`;
                if (!skillExpCounts.has(key)) {
                    skillExpCounts.set(key, { accepted: 0, rejected: 0, total: 0 });
                }
                const counts = skillExpCounts.get(key);
                counts.total++;
                if (d.decision === 'shortlisted') {
                    counts.accepted++;
                } else {
                    counts.rejected++;
                }
            });
        });

        // Find significant skill+experience combinations
        for (const [combo, counts] of skillExpCounts.entries()) {
            if (counts.total >= 3) {
                const acceptanceRate = counts.accepted / counts.total;
                const [skill, expCategory] = combo.split(' [');
                const expCat = expCategory.replace(']', '');

                // Calculate expected rate for this skill alone
                const skillAloneAccepted = accepted.filter(d =>
                    (d.features.matchedSkills || []).includes(skill)
                ).length;
                const skillAloneTotal = decisions.filter(d =>
                    (d.features.matchedSkills || []).includes(skill)
                ).length;
                const expectedRate = skillAloneTotal > 0 ? skillAloneAccepted / skillAloneTotal : 0;

                const lift = expectedRate > 0 ? acceptanceRate / expectedRate : 1;

                // Only report significant interactions
                if (lift > 1.3 || lift < 0.7) {
                    const interaction = {
                        feature: combo,
                        type: 'skill_experience',
                        acceptanceRate: Math.round(acceptanceRate * 100),
                        expectedRate: Math.round(expectedRate * 100),
                        lift: Math.round(lift * 100) / 100,
                        sampleSize: counts.total,
                        strength: lift > 1.3 ? 'positive' : 'negative'
                    };

                    if (lift > 1.3) {
                        interactions.skillExperience.push(interaction);
                    } else if (lift < 0.7) {
                        interactions.antiPatterns.push(interaction);
                    }
                }
            }
        }

        // Sort by lift (highest first for positive, lowest first for negative)
        interactions.skillPairs.sort((a, b) => b.lift - a.lift);
        interactions.skillExperience.sort((a, b) => b.lift - a.lift);
        interactions.antiPatterns.sort((a, b) => a.lift - b.lift);

        // Limit to top interactions
        interactions.skillPairs = interactions.skillPairs.slice(0, 10);
        interactions.skillExperience = interactions.skillExperience.slice(0, 10);
        interactions.antiPatterns = interactions.antiPatterns.slice(0, 5);

        return {
            hasEnoughData: true,
            sampleSize: decisions.length,
            ...interactions,
            timestamp: Date.now()
        };
    }

    // Calculate AI scoring accuracy and recommend optimal blend weights
    function calculateAIAccuracy(decisions, accepted, rejected) {
        if (decisions.length < 5) {
            return {
                hasEnoughData: false,
                message: 'Need at least 5 decisions to calculate AI accuracy'
            };
        }

        // Filter decisions that have AI scores
        const decisionsWithAI = decisions.filter(d => d.aiScore !== undefined && d.aiScore !== null);

        if (decisionsWithAI.length < 5) {
            return {
                hasEnoughData: false,
                message: 'Need at least 5 decisions with AI scores'
            };
        }

        const acceptedWithAI = decisionsWithAI.filter(d => d.decision === 'shortlisted');
        const rejectedWithAI = decisionsWithAI.filter(d => d.decision === 'rejected');

        // 1. Calculate correlation between AI scores and decisions
        // Higher AI scores should correlate with acceptance
        const avgAIAccepted = acceptedWithAI.length > 0
            ? acceptedWithAI.reduce((sum, d) => sum + (d.aiScore || 0), 0) / acceptedWithAI.length
            : 0;
        const avgAIRejected = rejectedWithAI.length > 0
            ? rejectedWithAI.reduce((sum, d) => sum + (d.aiScore || 0), 0) / rejectedWithAI.length
            : 0;

        // Separation: How well AI distinguishes accepted vs rejected
        const separation = avgAIAccepted - avgAIRejected;
        const separationPercent = Math.max(0, Math.min(100, separation));

        // 2. Calculate precision at different thresholds
        // Test different AI score thresholds to find optimal
        const thresholds = [50, 60, 70, 80];
        let bestThreshold = 70;
        let bestAccuracy = 0;

        const thresholdMetrics = thresholds.map(threshold => {
            const truePositives = acceptedWithAI.filter(d => (d.aiScore || 0) >= threshold).length;
            const falsePositives = rejectedWithAI.filter(d => (d.aiScore || 0) >= threshold).length;
            const trueNegatives = rejectedWithAI.filter(d => (d.aiScore || 0) < threshold).length;
            const falseNegatives = acceptedWithAI.filter(d => (d.aiScore || 0) < threshold).length;

            const accuracy = (truePositives + trueNegatives) / decisionsWithAI.length;
            const precision = truePositives + falsePositives > 0
                ? truePositives / (truePositives + falsePositives)
                : 0;
            const recall = truePositives + falseNegatives > 0
                ? truePositives / (truePositives + falseNegatives)
                : 0;
            const f1Score = precision + recall > 0
                ? 2 * (precision * recall) / (precision + recall)
                : 0;

            if (accuracy > bestAccuracy) {
                bestAccuracy = accuracy;
                bestThreshold = threshold;
            }

            return {
                threshold,
                accuracy: Math.round(accuracy * 100),
                precision: Math.round(precision * 100),
                recall: Math.round(recall * 100),
                f1Score: Math.round(f1Score * 100)
            };
        });

        // 3. Calculate optimal blend weights
        // If AI is highly accurate (>75%), recommend higher AI weight
        // If AI is weak (<60%), recommend lower AI weight
        const overallAccuracy = bestAccuracy * 100;
        let recommendedAIWeight, recommendedStatWeight;

        if (overallAccuracy >= 80) {
            // AI is very accurate - recommend 70% AI / 30% Statistical
            recommendedAIWeight = 70;
            recommendedStatWeight = 30;
        } else if (overallAccuracy >= 70) {
            // AI is good - recommend 60% AI / 40% Statistical
            recommendedAIWeight = 60;
            recommendedStatWeight = 40;
        } else if (overallAccuracy >= 60) {
            // AI is decent - keep balanced 50/50
            recommendedAIWeight = 50;
            recommendedStatWeight = 50;
        } else {
            // AI is weak - rely more on statistical (30% AI / 70% Statistical)
            recommendedAIWeight = 30;
            recommendedStatWeight = 70;
        }

        // 4. Calculate confidence in recommendation
        const confidence = decisionsWithAI.length >= 20
            ? 'high'
            : decisionsWithAI.length >= 10
            ? 'medium'
            : 'low';

        // 5. Generate recommendation message
        let recommendation = '';
        if (overallAccuracy >= 75) {
            recommendation = `AI scoring is highly accurate (${Math.round(overallAccuracy)}%). Consider increasing AI weight to ${recommendedAIWeight}% for better results.`;
        } else if (overallAccuracy >= 60) {
            recommendation = `AI scoring shows good performance (${Math.round(overallAccuracy)}%). Current blend is reasonable, or try ${recommendedAIWeight}% AI weight.`;
        } else {
            recommendation = `AI scoring accuracy is moderate (${Math.round(overallAccuracy)}%). Consider relying more on statistical scoring (${recommendedStatWeight}% statistical).`;
        }

        return {
            hasEnoughData: true,
            sampleSize: decisionsWithAI.length,
            avgAIAccepted: Math.round(avgAIAccepted),
            avgAIRejected: Math.round(avgAIRejected),
            separation: Math.round(separationPercent),
            overallAccuracy: Math.round(overallAccuracy),
            bestThreshold,
            thresholdMetrics,
            recommendedBlend: {
                aiWeight: recommendedAIWeight,
                statisticalWeight: recommendedStatWeight
            },
            confidence,
            recommendation,
            timestamp: Date.now()
        };
    }

    // Recalculate learning model
    async function recalculateModel(roleId) {
        const trainingData = getTrainingData(roleId);

        if (trainingData.decisions.length < Config.LEARNING_CONFIG.minDecisionsForModel) {
            return trainingData.patterns;
        }

        const patterns = {
            skillImportance: {},
            keywordCorrelations: {},
            optimalThresholds: {},
            aiInsights: {}, // NEW: AI-generated insights
            semanticClusters: [], // NEW: Embedding-based clusters
            featureInteractions: {}, // NEW: Multi-feature interaction patterns
            skillSynonyms: [], // NEW: Detected skill synonyms
            temporalTrends: {} // NEW: Temporal trend analysis
        };

        const accepted = trainingData.decisions.filter(d => d.decision === 'shortlisted');
        const rejected = trainingData.decisions.filter(d => d.decision === 'rejected');

        // 1. Calculate skill importance
        const allSkills = new Set();
        trainingData.decisions.forEach(d => {
            d.features.matchedSkills.forEach(s => allSkills.add(s));
            d.features.missingSkills.forEach(s => allSkills.add(s));
        });

        for (const skill of allSkills) {
            const acceptedWithSkill = accepted.filter(
                d => d.features.matchedSkills.includes(skill)
            ).length;
            const rejectedWithSkill = rejected.filter(
                d => d.features.matchedSkills.includes(skill)
            ).length;

            const acceptRate = accepted.length > 0
                ? acceptedWithSkill / accepted.length
                : 0;
            const rejectRate = rejected.length > 0
                ? rejectedWithSkill / rejected.length
                : 0;

            // Importance = how much more likely to appear in accepted vs rejected
            // Range: -1 (negative indicator) to +1 (strong positive indicator)
            const importance = acceptRate - rejectRate;

            // Calculate confidence based on sample size
            const sampleSize = acceptedWithSkill + rejectedWithSkill;
            const confidence = calculateConfidence(sampleSize);

            patterns.skillImportance[skill] = {
                acceptRate: Math.round(acceptRate * 100) / 100,
                rejectRate: Math.round(rejectRate * 100) / 100,
                importance: Math.round(importance * 100) / 100,
                sampleSize,
                confidence
            };
        }

        // 2. Calculate keyword correlations
        const allKeywords = new Set();
        trainingData.decisions.forEach(d => {
            d.features.matchedKeywords.forEach(k => allKeywords.add(k));
        });

        for (const keyword of allKeywords) {
            const correlation = calculateCorrelation(
                trainingData.decisions,
                d => d.features.matchedKeywords.includes(keyword),
                d => d.decision === 'shortlisted'
            );

            const frequency = trainingData.decisions.filter(
                d => d.features.matchedKeywords.includes(keyword)
            ).length / trainingData.decisions.length;

            patterns.keywordCorrelations[keyword] = {
                frequency: Math.round(frequency * 100) / 100,
                correlation: Math.round(correlation * 100) / 100
            };
        }

        // 3. Learn optimal thresholds
        if (accepted.length > 0 && rejected.length > 0) {
            // Experience thresholds
            const acceptedExp = accepted
                .map(d => d.features.experienceYears)
                .filter(e => e > 0);
            const rejectedExp = rejected
                .map(d => d.features.experienceYears)
                .filter(e => e > 0);

            if (acceptedExp.length > 0) {
                patterns.optimalThresholds.experience = {
                    min: percentile(acceptedExp, 0.25),
                    max: percentile(acceptedExp, 0.75),
                    avgAccepted: Math.round(average(acceptedExp) * 10) / 10,
                    avgRejected: rejectedExp.length > 0
                        ? Math.round(average(rejectedExp) * 10) / 10
                        : null
                };
            }

            // Skill match percentage threshold
            const acceptedSkillPercent = accepted.map(d => d.features.skillMatchPercent);
            patterns.optimalThresholds.skillMatchPercent = Math.round(
                average(acceptedSkillPercent) * 0.9 // 90% of accepted average
            );

            // Score threshold
            const acceptedScores = accepted.map(d => d.score);
            const rejectedScores = rejected.map(d => d.score);
            patterns.optimalThresholds.score = {
                avgAccepted: Math.round(average(acceptedScores)),
                avgRejected: Math.round(average(rejectedScores)),
                suggestedThreshold: Math.round((average(acceptedScores) + average(rejectedScores)) / 2)
            };
        }

        // NEW: Generate AI insights every 10 decisions
        if (window.ClaudeService && window.ClaudeService.isInitialized() &&
            trainingData.decisions.length % 10 === 0) {
            try {
                const role = RoleManager.get(roleId);
                const aiInsights = await window.ClaudeService.generateInsights(
                    trainingData,
                    role
                );
                patterns.aiInsights = aiInsights;
            } catch (error) {
                patterns.aiInsights = {};
            }
        }

        // NEW: Calculate AI scoring accuracy and optimal blend weights
        patterns.aiAccuracy = calculateAIAccuracy(trainingData.decisions, accepted, rejected);

        // NEW: Calculate multi-feature interactions
        patterns.featureInteractions = calculateFeatureInteractions(trainingData.decisions, accepted, rejected);

        // NEW: Detect skill synonyms from co-occurrence patterns
        patterns.skillSynonyms = detectSkillSynonyms(trainingData.decisions);

        // NEW: Calculate temporal trends (pattern evolution over time)
        patterns.temporalTrends = calculateTemporalTrends(trainingData.decisions, patterns.skillImportance);

        // NEW: Calculate semantic clusters using embeddings
        if (window.VectorStore && window.VectorStore.isConfigured()) {
            try {
                patterns.semanticClusters = await calculateSemanticClusters(trainingData.decisions);
            } catch (error) {
                patterns.semanticClusters = [];
            }
        }

        // Update training data with new patterns
        trainingData.patterns = patterns;
        trainingData.modelVersion++;
        trainingData.lastTrainedAt = Date.now();

        saveTrainingData(roleId, trainingData);

        // NEW: Save patterns to Firebase
        if (window.FirebaseLearning) {
            await window.FirebaseLearning.savePatterns(roleId, {
                statistical: {
                    skillImportance: patterns.skillImportance,
                    keywordCorrelations: patterns.keywordCorrelations,
                    optimalThresholds: patterns.optimalThresholds
                },
                aiInsights: patterns.aiInsights,
                semanticClusters: patterns.semanticClusters,
                trainingCount: trainingData.trainingCount
            });
        }

        // Update role with learned adjustments
        await updateRoleWithLearning(roleId, patterns);

        EventBus.emit('learner:model-updated', {
            roleId,
            modelVersion: trainingData.modelVersion,
            patterns
        });

        return patterns;
    }

    // NEW: Calculate semantic clusters using embeddings
    async function calculateSemanticClusters(decisions) {
        const clusters = [];

        // For each shortlisted or rejected resume, find similar ones
        for (const decision of decisions) {
            try {
                const similarResumes = await window.VectorStore.findSimilarResumes(
                    decision.resumeId,
                    5 // Find top 5 similar
                );

                if (similarResumes.length === 0) continue;

                // Check if similar resumes have same decision
                const sameDecision = similarResumes.filter(similar => {
                    const sDecision = decisions.find(d => d.resumeId === similar.metadata?.resumeId);
                    return sDecision?.decision === decision.decision;
                });

                const consistency = sameDecision.length / similarResumes.length;

                // If >80% consistency, this is a strong cluster
                if (consistency > 0.8) {
                    clusters.push({
                        anchorResumeId: decision.resumeId,
                        decision: decision.decision,
                        similarResumes: similarResumes.map(s => ({
                            id: s.metadata?.resumeId,
                            similarity: s.similarity
                        })),
                        consistency: Math.round(consistency * 100) / 100
                    });
                }
            } catch (error) {
                // Failed to process resume for clustering
            }
        }

        return clusters;
    }

    // Update role with learned weight adjustments
    async function updateRoleWithLearning(roleId, patterns) {
        const adjustments = {
            skillWeightModifiers: {},
            keywordBoosts: {},
            interactionBoosts: [] // NEW: Multi-feature interaction boosts
        };

        // Convert skill importance to weight modifiers
        for (const [skill, data] of Object.entries(patterns.skillImportance || {})) {
            if (data.sampleSize >= 3) { // Minimum sample size
                // Importance ranges from -1 to 1
                // Convert to weight modifier (±30% max)
                adjustments.skillWeightModifiers[skill] =
                    data.importance * Config.LEARNING_CONFIG.maxWeightAdjustment;
            }
        }

        // Convert keyword correlations to boosts
        for (const [keyword, data] of Object.entries(patterns.keywordCorrelations || {})) {
            if (data.frequency >= 0.1) { // At least 10% occurrence
                // Correlation ranges from -1 to 1
                // Convert to boost (±10 points max)
                adjustments.keywordBoosts[keyword] =
                    data.correlation * Config.LEARNING_CONFIG.maxKeywordBoost;
            }
        }

        // NEW: Add interaction boosts
        if (patterns.featureInteractions && patterns.featureInteractions.hasEnoughData) {
            const interactions = patterns.featureInteractions;

            // Add positive skill pair interactions
            interactions.skillPairs?.forEach(interaction => {
                if (interaction.strength === 'positive' && interaction.sampleSize >= 3) {
                    adjustments.interactionBoosts.push({
                        type: 'skill_pair',
                        features: interaction.feature.split(' + '),
                        boost: Math.min(15, (interaction.lift - 1) * 20), // Up to +15 points
                        lift: interaction.lift
                    });
                }
            });

            // Add positive skill+experience interactions
            interactions.skillExperience?.forEach(interaction => {
                if (interaction.strength === 'positive' && interaction.sampleSize >= 3) {
                    const [skill, expCategory] = interaction.feature.split(' [');
                    adjustments.interactionBoosts.push({
                        type: 'skill_experience',
                        skill,
                        experienceCategory: expCategory.replace(']', ''),
                        boost: Math.min(10, (interaction.lift - 1) * 15), // Up to +10 points
                        lift: interaction.lift
                    });
                }
            });

            // Add anti-pattern penalties
            interactions.antiPatterns?.forEach(interaction => {
                if (interaction.sampleSize >= 3) {
                    const penalty = Math.min(-10, (interaction.lift - 1) * 15); // Up to -10 points
                    if (interaction.type === 'skill_pair') {
                        adjustments.interactionBoosts.push({
                            type: 'skill_pair_negative',
                            features: interaction.feature.split(' + '),
                            boost: penalty,
                            lift: interaction.lift
                        });
                    } else if (interaction.type === 'skill_experience') {
                        const [skill, expCategory] = interaction.feature.split(' [');
                        adjustments.interactionBoosts.push({
                            type: 'skill_experience_negative',
                            skill,
                            experienceCategory: expCategory.replace(']', ''),
                            boost: penalty,
                            lift: interaction.lift
                        });
                    }
                }
            });
        }

        await RoleManager.updateLearnedAdjustments(roleId, adjustments);
    }

    // Calculate point-biserial correlation
    function calculateCorrelation(data, featureFn, outcomeFn) {
        const n = data.length;
        if (n < 3) return 0;

        let sumXY = 0, sumX = 0, sumY = 0, sumX2 = 0, sumY2 = 0;

        for (const item of data) {
            const x = featureFn(item) ? 1 : 0;
            const y = outcomeFn(item) ? 1 : 0;

            sumXY += x * y;
            sumX += x;
            sumY += y;
            sumX2 += x * x;
            sumY2 += y * y;
        }

        const numerator = n * sumXY - sumX * sumY;
        const denominator = Math.sqrt(
            (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY)
        );

        return denominator === 0 ? 0 : numerator / denominator;
    }

    // Calculate percentile
    function percentile(arr, p) {
        if (arr.length === 0) return 0;
        const sorted = [...arr].sort((a, b) => a - b);
        const idx = Math.ceil(p * sorted.length) - 1;
        return sorted[Math.max(0, idx)];
    }

    // Calculate average
    function average(arr) {
        if (arr.length === 0) return 0;
        return arr.reduce((a, b) => a + b, 0) / arr.length;
    }

    // Get weight adjustments for scoring
    function getWeightAdjustments(roleId) {
        const role = RoleManager.get(roleId);
        return role?.learnedAdjustments?.skillWeightModifiers || {};
    }

    // Get keyword boosts for scoring
    function getKeywordBoosts(roleId) {
        const role = RoleManager.get(roleId);
        return role?.learnedAdjustments?.keywordBoosts || {};
    }

    // Get all learned adjustments
    function getLearningAdjustments(roleId) {
        const role = RoleManager.get(roleId);
        return role?.learnedAdjustments || {
            skillWeightModifiers: {},
            keywordBoosts: {},
            interactionBoosts: [],
            lastUpdated: null
        };
    }

    // Get learned patterns
    function getPatterns(roleId) {
        const trainingData = getTrainingData(roleId);
        return trainingData.patterns;
    }

    // Get training statistics
    function getTrainingStats(roleId) {
        const trainingData = getTrainingData(roleId);
        const accepted = trainingData.decisions.filter(d => d.decision === 'shortlisted');
        const rejected = trainingData.decisions.filter(d => d.decision === 'rejected');

        return {
            totalDecisions: trainingData.trainingCount,
            shortlisted: accepted.length,
            rejected: rejected.length,
            modelVersion: trainingData.modelVersion,
            lastTrained: trainingData.lastTrainedAt,
            patternsLearned: {
                skills: Object.keys(trainingData.patterns.skillImportance || {}).length,
                keywords: Object.keys(trainingData.patterns.keywordCorrelations || {}).length
            }
        };
    }

    // Reset learning data for a role
    function resetLearning(roleId) {
        Storage.remove(STORAGE_PREFIX + roleId);
        RoleManager.resetLearning(roleId);

        EventBus.emit('learner:reset', { roleId });
    }

    // Export model data
    function exportModel(roleId) {
        const trainingData = getTrainingData(roleId);
        return JSON.stringify({
            ...trainingData,
            exportedAt: new Date().toISOString(),
            version: Config.APP_VERSION
        }, null, 2);
    }

    // Import model data
    async function importModel(roleId, jsonString) {
        try {
            const imported = JSON.parse(jsonString);
            delete imported.exportedAt;
            delete imported.version;

            imported.roleId = roleId;
            saveTrainingData(roleId, imported);

            if (imported.patterns) {
                await updateRoleWithLearning(roleId, imported.patterns);
            }

            EventBus.emit('learner:model-imported', { roleId });
            return true;
        } catch (error) {
            return false;
        }
    }

    // Get insights and recommendations
    function getInsights(roleId) {
        const patterns = getPatterns(roleId);
        const stats = getTrainingStats(roleId);
        const insights = [];

        if (stats.totalDecisions < Config.LEARNING_CONFIG.minDecisionsForModel) {
            insights.push({
                type: 'info',
                message: `Need ${Config.LEARNING_CONFIG.minDecisionsForModel - stats.totalDecisions} more decisions to start learning patterns.`
            });
            return insights;
        }

        // Skill insights
        const importantSkills = Object.entries(patterns.skillImportance || {})
            .filter(([_, data]) => data.importance > 0.3 && data.sampleSize >= 3)
            .sort((a, b) => b[1].importance - a[1].importance)
            .slice(0, 5);

        if (importantSkills.length > 0) {
            insights.push({
                type: 'success',
                message: `Top skills correlated with shortlisting: ${importantSkills.map(([s]) => s).join(', ')}`
            });
        }

        const negativeSkills = Object.entries(patterns.skillImportance || {})
            .filter(([_, data]) => data.importance < -0.2 && data.sampleSize >= 3)
            .sort((a, b) => a[1].importance - b[1].importance)
            .slice(0, 3);

        if (negativeSkills.length > 0) {
            insights.push({
                type: 'warning',
                message: `Skills less common in shortlisted candidates: ${negativeSkills.map(([s]) => s).join(', ')}`
            });
        }

        // Threshold insights
        if (patterns.optimalThresholds?.score) {
            const { avgAccepted, avgRejected, suggestedThreshold } = patterns.optimalThresholds.score;
            insights.push({
                type: 'info',
                message: `Average score - Shortlisted: ${avgAccepted}, Rejected: ${avgRejected}. Suggested threshold: ${suggestedThreshold}`
            });
        }

        // Experience insights
        if (patterns.optimalThresholds?.experience) {
            const { avgAccepted, avgRejected } = patterns.optimalThresholds.experience;
            insights.push({
                type: 'info',
                message: `Average experience - Shortlisted: ${avgAccepted} years, Rejected: ${avgRejected || 'N/A'} years`
            });
        }

        return insights;
    }

    // Get feature interaction patterns
    function getFeatureInteractions(roleId) {
        const patterns = getPatterns(roleId);

        if (!patterns.featureInteractions || !patterns.featureInteractions.hasEnoughData) {
            return null;
        }

        return patterns.featureInteractions;
    }

    // Get skill synonym suggestions
    function getSkillSynonyms(roleId) {
        const patterns = getPatterns(roleId);
        return patterns.skillSynonyms || [];
    }

    // Get temporal trends (pattern evolution over time)
    function getTemporalTrends(roleId) {
        const patterns = getPatterns(roleId);
        return patterns.temporalTrends || { hasEnoughData: false };
    }

    // Get AI accuracy metrics and blend weight recommendations
    function getAIAccuracyMetrics(roleId) {
        const patterns = getPatterns(roleId);
        const role = RoleManager.get(roleId);

        if (!patterns.aiAccuracy || !patterns.aiAccuracy.hasEnoughData) {
            return null;
        }

        const current = role?.scoring || {};
        const currentAIWeight = current.aiWeight ?? 50;
        const currentStatWeight = current.statisticalWeight ?? 50;

        return {
            ...patterns.aiAccuracy,
            current: {
                aiWeight: currentAIWeight,
                statisticalWeight: currentStatWeight
            },
            isDifferent: currentAIWeight !== patterns.aiAccuracy.recommendedBlend.aiWeight ||
                        currentStatWeight !== patterns.aiAccuracy.recommendedBlend.statisticalWeight
        };
    }

    // Get recommended thresholds based on learned patterns
    function getRecommendedThresholds(roleId) {
        const patterns = getPatterns(roleId);
        const stats = getTrainingStats(roleId);
        const role = RoleManager.get(roleId);

        if (!role || !patterns.optimalThresholds?.score || stats.totalDecisions < Config.LEARNING_CONFIG.minDecisionsForModel) {
            return null;
        }

        const current = role.scoring || {};
        const currentShortlist = current.shortlistThreshold || 70;
        const currentReject = current.autoRejectThreshold || 30;

        // Get suggested thresholds from patterns
        const suggestedShortlist = patterns.optimalThresholds.score.suggestedThreshold;
        const suggestedReject = Math.max(20, suggestedShortlist - 20); // At least 20, and 20 points below shortlist

        // Calculate impact - estimate how many resumes would change status
        const resumes = ResumeManager.getByRole(roleId);
        let wouldShortlist = 0;
        let wouldUnshortlist = 0;
        let wouldReject = 0;
        let wouldUnreject = 0;

        resumes.forEach(resume => {
            const evaluation = resume.evaluations?.[roleId];
            if (!evaluation || !evaluation.finalScore) return;

            const score = evaluation.finalScore;
            const currentlyShortlisted = score >= currentShortlist;
            const currentlyRejected = score <= currentReject;
            const wouldBeShortlisted = score >= suggestedShortlist;
            const wouldBeRejected = score <= suggestedReject;

            if (!currentlyShortlisted && wouldBeShortlisted) wouldShortlist++;
            if (currentlyShortlisted && !wouldBeShortlisted) wouldUnshortlist++;
            if (!currentlyRejected && wouldBeRejected) wouldReject++;
            if (currentlyRejected && !wouldBeRejected) wouldUnreject++;
        });

        return {
            current: {
                shortlist: currentShortlist,
                reject: currentReject
            },
            suggested: {
                shortlist: suggestedShortlist,
                reject: suggestedReject
            },
            impact: {
                wouldShortlist,
                wouldUnshortlist,
                wouldReject,
                wouldUnreject,
                totalAffected: wouldShortlist + wouldUnshortlist + wouldReject + wouldUnreject
            },
            confidence: stats.totalDecisions >= 15 ? 'high' : stats.totalDecisions >= 8 ? 'medium' : 'low',
            basedOnDecisions: stats.totalDecisions
        };
    }

    // Public API
    return {
        recordDecision,
        recalculateModel,
        getWeightAdjustments,
        getKeywordBoosts,
        getLearningAdjustments,
        getPatterns,
        getTrainingStats,
        getRecommendedThresholds,
        getAIAccuracyMetrics,
        getFeatureInteractions,
        getSkillSynonyms,
        getTemporalTrends,
        resetLearning,
        exportModel,
        importModel,
        getInsights,
        extractFeatures
    };
})();

// Make Learner available globally
window.Learner = Learner;
