/* ==========================================================================
   Resume Screener - Firebase Learning Service
   Stores learning data, patterns, and AI insights in Firebase RTDB
   ========================================================================== */

const FirebaseLearning = (function() {
    'use strict';

    let database = null;
    let userId = null;
    let basePath = 'shared/learning'; // Shared learning data across all users

    // Check if service is initialized
    function isInitialized() {
        return database !== null;
    }

    // Initialize the service
    async function init() {
        const config = await window.FirebaseConfig.initialize();
        database = config.database;

        if (!database) {
            return false;
        }

        userId = window.FirebaseConfig.getCurrentUserId();

        return true;
    }

    // Record a decision with AI context
    async function recordDecision(roleId, decisionData) {
        if (!database) {
            return null;
        }

        try {
            const decisionsRef = database.ref(`${basePath}/roles/${roleId}/decisions`);
            const newDecisionRef = decisionsRef.push();

            await newDecisionRef.set({
                resumeId: decisionData.resumeId,
                decision: decisionData.decision, // 'shortlisted' | 'rejected'
                score: decisionData.score,
                aiScore: decisionData.aiScore || null,
                features: decisionData.features,
                aiRationale: decisionData.aiRationale || null,
                timestamp: firebase.database.ServerValue.TIMESTAMP
            });

            return newDecisionRef.key;
        } catch (error) {
            return null;
        }
    }

    // Get all decisions for a role
    async function getDecisions(roleId) {
        if (!database) return [];

        try {
            const snapshot = await database.ref(`${basePath}/roles/${roleId}/decisions`).once('value');

            if (!snapshot.exists()) {
                return [];
            }

            const decisions = [];
            snapshot.forEach(childSnapshot => {
                decisions.push({
                    id: childSnapshot.key,
                    ...childSnapshot.val()
                });
            });

            return decisions;
        } catch (error) {
            return [];
        }
    }

    // Save learned patterns
    async function savePatterns(roleId, patterns) {
        if (!database) return false;

        try {
            const currentPatterns = await getPatterns(roleId);
            const modelVersion = (currentPatterns?.modelVersion || 0) + 1;

            await database.ref(`${basePath}/roles/${roleId}/patterns`).set({
                statistical: patterns.statistical || {},
                aiInsights: patterns.aiInsights || {},
                semanticClusters: patterns.semanticClusters || {},
                modelVersion,
                lastTrainedAt: firebase.database.ServerValue.TIMESTAMP
            });

            // Also update training count
            await database.ref(`${basePath}/roles/${roleId}/trainingCount`).set(patterns.trainingCount || 0);

            return true;
        } catch (error) {
            return false;
        }
    }

    // Get patterns for a role
    async function getPatterns(roleId) {
        if (!database) return null;

        try {
            const snapshot = await database.ref(`${basePath}/roles/${roleId}/patterns`).once('value');
            return snapshot.exists() ? snapshot.val() : null;
        } catch (error) {
            return null;
        }
    }

    // Get training count for a role
    async function getTrainingCount(roleId) {
        if (!database) return 0;

        try {
            const snapshot = await database.ref(`${basePath}/roles/${roleId}/trainingCount`).once('value');
            return snapshot.exists() ? snapshot.val() : 0;
        } catch (error) {
            return 0;
        }
    }

    // Save global learning patterns
    async function saveGlobalLearning(globalPatterns) {
        if (!database) return false;

        try {
            await database.ref(`${basePath}/global`).set({
                skillEffectiveness: globalPatterns.skillEffectiveness || {},
                experienceTrends: globalPatterns.experienceTrends || {},
                educationROI: globalPatterns.educationROI || {},
                lastUpdated: firebase.database.ServerValue.TIMESTAMP
            });

            return true;
        } catch (error) {
            return false;
        }
    }

    // Get global learning patterns
    async function getGlobalLearning() {
        if (!database) return null;

        try {
            const snapshot = await database.ref(`${basePath}/global`).once('value');
            return snapshot.exists() ? snapshot.val() : null;
        } catch (error) {
            return null;
        }
    }

    // Track AI API usage (DISABLED - not required)
    async function trackUsage(type, tokensUsed, cost) {
        // Usage tracking disabled to avoid permission errors
        return true;

        /* DISABLED CODE
        if (!database) return false;

        try {
            const now = new Date();
            const month = now.toISOString().slice(0, 7); // "2025-02"
            const usageRef = database.ref(`shared/usage/monthly/${month}`);

            // Get current usage
            const snapshot = await usageRef.once('value');
            const current = snapshot.exists() ? snapshot.val() : {
                claudeApiCalls: 0,
                tokensUsed: 0,
                estimatedCost: 0,
                resumesAnalyzed: 0,
                insightsGenerated: 0,
                interviewQuestionsGenerated: 0
            };

            // Update usage
            const updated = {
                claudeApiCalls: current.claudeApiCalls + 1,
                tokensUsed: current.tokensUsed + tokensUsed,
                estimatedCost: Math.round((current.estimatedCost + cost) * 100) / 100,
                resumesAnalyzed: type === 'resume_analysis'
                    ? current.resumesAnalyzed + 1
                    : current.resumesAnalyzed,
                insightsGenerated: type === 'insights_generation'
                    ? current.insightsGenerated + 1
                    : current.insightsGenerated,
                interviewQuestionsGenerated: type === 'interview_questions'
                    ? current.interviewQuestionsGenerated + 1
                    : current.interviewQuestionsGenerated,
                lastUpdated: firebase.database.ServerValue.TIMESTAMP
            };

            await usageRef.set(updated);
            return true;
        } catch (error) {
            return false;
        }
        */
    }

    // Get usage statistics (shared across all users)
    async function getUsageStats(month = null) {
        if (!database) return null;

        try {
            const targetMonth = month || new Date().toISOString().slice(0, 7);
            const snapshot = await database.ref(`shared/usage/monthly/${targetMonth}`).once('value');
            return snapshot.exists() ? snapshot.val() : null;
        } catch (error) {
            return null;
        }
    }

    // Save AI interaction history (shared across all users)
    async function saveAIInteraction(interactionData) {
        if (!database) return null;

        try {
            const historyRef = database.ref('shared/aiHistory');
            const newInteractionRef = historyRef.push();

            await newInteractionRef.set({
                type: interactionData.type,
                resumeId: interactionData.resumeId || null,
                roleId: interactionData.roleId || null,
                prompt: interactionData.prompt ? interactionData.prompt.substring(0, 500) : null, // Store preview
                response: interactionData.response,
                tokensUsed: interactionData.tokensUsed,
                cost: interactionData.cost,
                timestamp: firebase.database.ServerValue.TIMESTAMP
            });

            return newInteractionRef.key;
        } catch (error) {
            return null;
        }
    }

    // Get AI interaction history (shared across all users)
    async function getAIHistory(limit = 20) {
        if (!database) return [];

        try {
            const snapshot = await database.ref('shared/aiHistory')
                .orderByChild('timestamp')
                .limitToLast(limit)
                .once('value');

            if (!snapshot.exists()) return [];

            const history = [];
            snapshot.forEach(childSnapshot => {
                history.push({
                    id: childSnapshot.key,
                    ...childSnapshot.val()
                });
            });

            return history.reverse(); // Most recent first
        } catch (error) {
            return [];
        }
    }

    // Export all shared data (for backup)
    async function exportAllData() {
        if (!database) return null;

        try {
            const snapshot = await database.ref('shared').once('value');
            return snapshot.exists() ? snapshot.val() : null;
        } catch (error) {
            return null;
        }
    }

    // Public API
    return {
        init,
        isInitialized,
        recordDecision,
        getDecisions,
        savePatterns,
        getPatterns,
        getTrainingCount,
        saveGlobalLearning,
        getGlobalLearning,
        trackUsage,
        getUsageStats,
        saveAIInteraction,
        getAIHistory,
        exportAllData
    };
})();

// Make FirebaseLearning available globally
window.FirebaseLearning = FirebaseLearning;
