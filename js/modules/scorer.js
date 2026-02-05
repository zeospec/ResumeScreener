/* ==========================================================================
   Resume Screener - Scorer Module
   Weighted scoring algorithm for resume evaluation
   ========================================================================== */

const Scorer = (function() {
    'use strict';

    // Calculate overall score for a resume against a role
    async function calculateScore(resume, role, learningAdjustments = {}) {
        const breakdown = {
            skillsScore: 0,
            experienceScore: 0,
            educationScore: 0,
            keywordsScore: 0,
            learnedBoost: 0,
            penalties: 0,
            aiScore: null,          // NEW: AI-generated score
            blendWeight: 0,         // NEW: Weight given to AI vs statistical
            semanticSimilarity: 0,  // NEW: Embedding similarity
            details: {}
        };

        // Default weights
        const weights = {
            skills: Config.DEFAULT_WEIGHTS.skills,
            experience: Config.DEFAULT_WEIGHTS.experience,
            education: Config.DEFAULT_WEIGHTS.education,
            keywords: Config.DEFAULT_WEIGHTS.keywords
        };

        // 1. Calculate Skills Score (most important)
        const skillsResult = calculateSkillsScore(
            resume,
            role.criteria.skills,
            learningAdjustments.skillWeightModifiers || {}
        );
        breakdown.skillsScore = skillsResult.score;
        breakdown.details.skills = skillsResult.details;

        // 2. Calculate Experience Score
        const experienceResult = calculateExperienceScore(
            resume.extracted?.yearsExperience || 0,
            role.criteria.experience
        );
        breakdown.experienceScore = experienceResult.score;
        breakdown.details.experience = experienceResult.details;

        // 3. Calculate Education Score
        const educationResult = calculateEducationScore(
            resume.extracted?.educationLevel || 'none',
            role.criteria.education
        );
        breakdown.educationScore = educationResult.score;
        breakdown.details.education = educationResult.details;

        // 4. Calculate Keywords Score
        const keywordsResult = calculateKeywordsScore(
            resume.rawText || '',
            role.criteria.keywords || [],
            learningAdjustments.keywordBoosts || {}
        );
        breakdown.keywordsScore = keywordsResult.score;
        breakdown.details.keywords = keywordsResult.details;

        // 5. Calculate learned boost from patterns
        breakdown.learnedBoost = calculateLearnedBoost(
            resume,
            role,
            learningAdjustments
        );

        // 6. Calculate penalties for missing required skills
        const penaltyResult = calculateRequiredSkillsPenalty(
            skillsResult.details.matched,
            skillsResult.details.missing,
            role.scoring.passingRequiredSkills || Config.DEFAULT_THRESHOLDS.requiredSkillsMin
        );
        breakdown.penalties = penaltyResult.penalty;
        breakdown.details.requiredSkills = penaltyResult.details;

        // 7. Calculate statistical weighted total
        let statisticalScore = (
            breakdown.skillsScore * weights.skills +
            breakdown.experienceScore * weights.experience +
            breakdown.educationScore * weights.education +
            breakdown.keywordsScore * weights.keywords
        );

        // Apply learned boost (capped at ±15 points)
        statisticalScore += Math.max(-15, Math.min(15, breakdown.learnedBoost));

        // Apply penalties
        statisticalScore -= breakdown.penalties;

        // Normalize to 0-100 range
        statisticalScore = Math.max(0, Math.min(100, statisticalScore));

        // NEW: 8. Calculate AI score and blend (if available)
        let finalScore = statisticalScore;
        breakdown.statisticalScore = Math.round(statisticalScore * 100) / 100;

        if (window.ClaudeService && window.ClaudeService.isInitialized() && resume.aiAnalysis) {
            try {
                // Use AI score directly from analysis (no second API call needed)
                // The analyzeResumeForRole already includes roleFit.score and recommendation
                const aiScore = resume.aiAnalysis.roleFit?.score ||
                               resume.aiAnalysis.experienceQuality?.score ||
                               null;

                if (aiScore !== null) {
                    breakdown.aiScore = aiScore;

                    // Build recommendation object from analysis
                    breakdown.details.aiRecommendation = {
                        score: aiScore,
                        confidence: 0.9,
                        recommendation: resume.aiAnalysis.roleFit?.level ||
                                      resume.aiAnalysis.recommendation?.action ||
                                      'unknown',
                        reasoning: resume.aiAnalysis.roleFit?.reasoning ||
                                  resume.aiAnalysis.recommendation?.reasoning ||
                                  resume.aiAnalysis.summary ||
                                  'Analysis available',
                        comparisonToRole: resume.aiAnalysis.roleSpecificInsights || {},
                        keyFactors: {
                            positive: resume.aiAnalysis.strengths || [],
                            negative: resume.aiAnalysis.weaknesses || []
                        }
                    };

                    // Use configured blend weights from role settings
                    const statisticalWeight = (role.scoring?.statisticalWeight ?? 50) / 100;
                    const aiWeight = (role.scoring?.aiWeight ?? 50) / 100;

                    // Normalize weights to ensure they sum to 1
                    const totalWeight = statisticalWeight + aiWeight;
                    const normalizedStatWeight = statisticalWeight / totalWeight;
                    const normalizedAiWeight = aiWeight / totalWeight;

                    breakdown.blendWeight = normalizedAiWeight;

                    // Blend scores using configured weights
                    finalScore = (statisticalScore * normalizedStatWeight) +
                                (aiScore * normalizedAiWeight);
                } else {
                    breakdown.aiScore = null;
                    breakdown.blendWeight = 0;
                }
            } catch (error) {
                breakdown.aiScore = null;
                breakdown.blendWeight = 0;
            }
        }

        // NEW: 9. Add semantic similarity if embeddings available
        if (window.VectorStore && window.VectorStore.isConfigured()) {
            try {
                const similarity = await window.VectorStore.calculateResumeRoleSimilarity(
                    resume.id,
                    role.id
                );
                breakdown.semanticSimilarity = Math.round(similarity * 100) / 100;
            } catch (error) {
                // Semantic similarity calculation failed
            }
        }

        return {
            score: Math.round(finalScore * 100) / 100,
            breakdown
        };
    }

    // NEW: Calculate blend weight based on training data count
    function calculateBlendWeight(trainingCount) {
        // Start with 50/50 blend, gradually increase AI weight with more data
        if (trainingCount < 5) return 0.5;    // 50% AI
        if (trainingCount < 20) return 0.6;   // 60% AI
        if (trainingCount < 50) return 0.7;   // 70% AI
        return 0.8;                            // 80% AI (cap)
    }

    // NEW: Get training count for a role
    async function getTrainingCount(roleId) {
        if (window.FirebaseLearning) {
            return await window.FirebaseLearning.getTrainingCount(roleId);
        }
        // Fallback to localStorage
        const trainingData = Storage.get('training_' + roleId, { trainingCount: 0 });
        return trainingData.trainingCount || 0;
    }

    // Calculate skills score
    function calculateSkillsScore(resume, skillCriteria, weightModifiers = {}) {
        if (!skillCriteria || skillCriteria.length === 0) {
            return { score: 50, details: { matched: [], missing: [], totalWeight: 0, earnedWeight: 0 } };
        }

        // NEW: Pass sections to findSkills for context-aware matching
        const sections = resume.extracted?.sections || null;
        const matchResults = SkillMatcher.findSkills(resume.rawText || '', skillCriteria, sections);
        const { matched, missing } = SkillMatcher.getMatchSummary(matchResults);

        let totalWeight = 0;
        let earnedWeight = 0;

        matchResults.forEach(result => {
            let effectiveWeight = result.skill.weight || 50;

            // Apply learned weight modifier
            const modifier = weightModifiers[result.skill.name] || 0;
            effectiveWeight *= (1 + modifier);

            totalWeight += effectiveWeight;

            if (result.found) {
                const proficiencyMultiplier = Config.getProficiencyMultiplier(result.proficiencyLevel);
                const minimumRequired = Config.getProficiencyMultiplier(result.skill.minimumProficiency || 'intermediate');
                const sectionConfidence = result.sectionConfidence || 1.0;  // NEW: Apply section confidence

                // Score based on whether proficiency meets requirement
                if (proficiencyMultiplier >= minimumRequired) {
                    earnedWeight += effectiveWeight * result.confidence * sectionConfidence;  // NEW: Include section confidence
                } else {
                    // Partial credit if below required proficiency
                    const partialCredit = (proficiencyMultiplier / minimumRequired) * 0.7;
                    earnedWeight += effectiveWeight * result.confidence * partialCredit * sectionConfidence;  // NEW: Include section confidence
                }
            }
        });

        const score = totalWeight > 0 ? (earnedWeight / totalWeight) * 100 : 0;

        return {
            score: Math.round(score * 100) / 100,
            details: {
                matched,
                missing,
                totalWeight: Math.round(totalWeight),
                earnedWeight: Math.round(earnedWeight * 100) / 100,
                matchResults
            }
        };
    }

    // Calculate experience score
    function calculateExperienceScore(candidateYears, experienceCriteria) {
        if (!experienceCriteria || !experienceCriteria.minYears) {
            return { score: 50, details: { candidateYears, status: 'no_requirement' } };
        }

        const { minYears, maxYears } = experienceCriteria;
        let score = 0;
        let status = '';

        if (candidateYears < minYears) {
            // Under-qualified: scale linearly from 0 to 70
            score = Math.max(0, (candidateYears / minYears) * 70);
            status = 'under_qualified';
        } else if (maxYears && candidateYears > maxYears) {
            // Over-qualified: slight penalty (start at 100, decrease by 5 per year over)
            const overYears = candidateYears - maxYears;
            score = Math.max(60, 100 - (overYears * 5));
            status = 'over_qualified';
        } else {
            // In range: calculate where in range (closer to max is better)
            const range = (maxYears || minYears + 10) - minYears;
            const position = (candidateYears - minYears) / range;
            score = 80 + (position * 20); // 80-100 range
            status = 'in_range';
        }

        return {
            score: Math.round(score * 100) / 100,
            details: {
                candidateYears,
                minYears,
                maxYears: maxYears || 'no limit',
                status
            }
        };
    }

    // Calculate education score
    function calculateEducationScore(candidateLevel, educationCriteria) {
        if (!educationCriteria || educationCriteria.requiredLevel === 'none') {
            return { score: 50, details: { candidateLevel, status: 'no_requirement' } };
        }

        const candidateValue = Config.getEducationValue(candidateLevel);
        const requiredValue = Config.getEducationValue(educationCriteria.requiredLevel);

        let score = 0;
        let status = '';

        if (candidateValue >= requiredValue) {
            // Meets or exceeds requirement
            const bonus = Math.min(10, (candidateValue - requiredValue) * 5);
            score = 100 + bonus;
            status = candidateValue > requiredValue ? 'exceeds' : 'meets';
        } else {
            // Below requirement
            score = (candidateValue / requiredValue) * 70;
            status = 'below';
        }

        // Cap at 100
        score = Math.min(100, score);

        return {
            score: Math.round(score * 100) / 100,
            details: {
                candidateLevel,
                requiredLevel: educationCriteria.requiredLevel,
                candidateValue,
                requiredValue,
                status
            }
        };
    }

    // Calculate keywords score
    function calculateKeywordsScore(text, keywords, boosts = {}) {
        if (!keywords || keywords.length === 0) {
            return { score: 50, details: { matched: [], missing: [], totalKeywords: 0 } };
        }

        // Normalize keywords - convert strings to objects if needed
        const normalizedKeywords = keywords.map(kw => {
            if (typeof kw === 'string') {
                return { term: kw, weight: 1 };
            }
            if (kw && typeof kw === 'object' && kw.term) {
                return { term: kw.term, weight: kw.weight || 1 };
            }
            // Invalid keyword, skip it
            return null;
        }).filter(kw => kw !== null);

        if (normalizedKeywords.length === 0) {
            return { score: 50, details: { matched: [], missing: [], totalKeywords: 0 } };
        }

        const keywordResults = SkillMatcher.matchKeywords(text, normalizedKeywords);
        const matched = keywordResults.filter(r => r.found);
        const missing = keywordResults.filter(r => !r.found);

        const score = SkillMatcher.calculateKeywordScore(keywordResults, boosts);

        return {
            score: Math.round(score * 100) / 100,
            details: {
                matched: matched.map(r => r.term),
                missing: missing.map(r => r.term),
                totalKeywords: keywords.length,
                matchedCount: matched.length
            }
        };
    }

    // Calculate learned boost based on patterns
    function calculateLearnedBoost(resume, role, adjustments) {
        let boost = 0;

        // Check if there are learned patterns
        if (!adjustments || Object.keys(adjustments).length === 0) {
            return 0;
        }

        // Apply keyword boosts for found keywords
        const keywords = role.criteria.keywords || [];
        const keywordResults = SkillMatcher.matchKeywords(resume.rawText || '', keywords);

        keywordResults.forEach(result => {
            if (result.found && adjustments.keywordBoosts?.[result.term]) {
                boost += adjustments.keywordBoosts[result.term];
            }
        });

        // NEW: Apply feature interaction boosts
        if (adjustments.interactionBoosts && adjustments.interactionBoosts.length > 0) {
            const matchResults = SkillMatcher.findSkills(resume.rawText || '', role.criteria.skills);
            const { matched } = SkillMatcher.getMatchSummary(matchResults);
            const matchedSkillNames = matched.map(s => s.name);

            // Get experience category
            const yearsExp = resume.yearsExperience || 0;
            const getExpCategory = (years) => {
                if (years < 2) return 'junior';
                if (years < 5) return 'mid-level';
                if (years < 8) return 'senior';
                return 'expert';
            };
            const expCategory = getExpCategory(yearsExp);

            adjustments.interactionBoosts.forEach(interaction => {
                if (interaction.type === 'skill_pair' || interaction.type === 'skill_pair_negative') {
                    // Check if both skills are present
                    const hasAllSkills = interaction.features.every(skill =>
                        matchedSkillNames.includes(skill)
                    );
                    if (hasAllSkills) {
                        boost += interaction.boost;
                    }
                } else if (interaction.type === 'skill_experience' || interaction.type === 'skill_experience_negative') {
                    // Check if skill and experience category match
                    const hasSkill = matchedSkillNames.includes(interaction.skill);
                    const hasExpCategory = expCategory === interaction.experienceCategory;
                    if (hasSkill && hasExpCategory) {
                        boost += interaction.boost;
                    }
                }
            });
        }

        // Cap the total boost (including interactions) to ±15 points
        return Math.max(-15, Math.min(15, boost));
    }

    // Calculate penalty for missing required skills
    function calculateRequiredSkillsPenalty(matched, missing, minPercent) {
        const requiredMatched = matched.filter(s => s.required);
        const requiredMissing = missing.filter(s => s.required);
        const totalRequired = requiredMatched.length + requiredMissing.length;

        if (totalRequired === 0) {
            return { penalty: 0, details: { totalRequired: 0, matchedRequired: 0, percentage: 100 } };
        }

        const percentage = (requiredMatched.length / totalRequired) * 100;
        let penalty = 0;

        if (percentage < minPercent) {
            // Apply penalty based on how far below threshold
            const deficit = minPercent - percentage;
            penalty = deficit * 0.5; // 0.5 points per percentage point below threshold
        }

        return {
            penalty: Math.round(penalty * 100) / 100,
            details: {
                totalRequired,
                matchedRequired: requiredMatched.length,
                percentage: Math.round(percentage),
                threshold: minPercent,
                missingRequired: requiredMissing.map(s => s.name)
            }
        };
    }

    // Determine recommendation based on score and thresholds
    function getRecommendation(score, thresholds) {
        const { shortlistThreshold, autoRejectThreshold } = thresholds;

        if (score >= shortlistThreshold) {
            return {
                status: 'shortlist',
                label: 'Shortlist',
                color: 'success',
                message: 'Strong candidate - meets or exceeds requirements'
            };
        } else if (score < autoRejectThreshold) {
            return {
                status: 'reject',
                label: 'Auto-Reject',
                color: 'danger',
                message: 'Below minimum threshold - does not meet basic requirements'
            };
        } else {
            return {
                status: 'review',
                label: 'Review',
                color: 'warning',
                message: 'Manual review recommended - some gaps in qualifications'
            };
        }
    }

    // Get score category (high, medium, low)
    function getScoreCategory(score) {
        if (score >= 70) return 'high';
        if (score >= 40) return 'medium';
        return 'low';
    }

    // Generate detailed score report
    function generateReport(resume, role, scoreResult) {
        const recommendation = getRecommendation(scoreResult.score, role.scoring);

        return {
            candidateName: resume.candidate?.name || 'Unknown',
            roleName: role.name,
            overallScore: scoreResult.score,
            category: getScoreCategory(scoreResult.score),
            recommendation,
            breakdown: {
                skills: {
                    score: scoreResult.breakdown.skillsScore,
                    weight: Config.DEFAULT_WEIGHTS.skills * 100 + '%',
                    matched: scoreResult.breakdown.details.skills?.matched?.length || 0,
                    total: (scoreResult.breakdown.details.skills?.matched?.length || 0) +
                        (scoreResult.breakdown.details.skills?.missing?.length || 0)
                },
                experience: {
                    score: scoreResult.breakdown.experienceScore,
                    weight: Config.DEFAULT_WEIGHTS.experience * 100 + '%',
                    years: resume.extracted?.yearsExperience || 0,
                    status: scoreResult.breakdown.details.experience?.status
                },
                education: {
                    score: scoreResult.breakdown.educationScore,
                    weight: Config.DEFAULT_WEIGHTS.education * 100 + '%',
                    level: resume.extracted?.educationLevel || 'none',
                    status: scoreResult.breakdown.details.education?.status
                },
                keywords: {
                    score: scoreResult.breakdown.keywordsScore,
                    weight: Config.DEFAULT_WEIGHTS.keywords * 100 + '%',
                    matched: scoreResult.breakdown.details.keywords?.matchedCount || 0,
                    total: scoreResult.breakdown.details.keywords?.totalKeywords || 0
                }
            },
            adjustments: {
                learnedBoost: scoreResult.breakdown.learnedBoost,
                penalties: scoreResult.breakdown.penalties
            },
            matchedSkills: scoreResult.breakdown.details.skills?.matched || [],
            missingSkills: scoreResult.breakdown.details.skills?.missing || [],
            missingRequired: scoreResult.breakdown.details.requiredSkills?.missingRequired || []
        };
    }

    // Batch score multiple resumes
    function batchScore(resumes, role, learningAdjustments = {}) {
        return resumes.map(resume => {
            const result = calculateScore(resume, role, learningAdjustments);
            return {
                resumeId: resume.id,
                resume,
                ...result,
                recommendation: getRecommendation(result.score, role.scoring)
            };
        }).sort((a, b) => b.score - a.score);
    }

    // Public API
    return {
        calculateScore,
        calculateSkillsScore,
        calculateExperienceScore,
        calculateEducationScore,
        calculateKeywordsScore,
        calculateLearnedBoost,
        calculateRequiredSkillsPenalty,
        getRecommendation,
        getScoreCategory,
        generateReport,
        batchScore
    };
})();

// Make Scorer available globally
window.Scorer = Scorer;
