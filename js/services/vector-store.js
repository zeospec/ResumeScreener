/* ==========================================================================
   Resume Screener - Vector Storage Service
   Stores embeddings in Firebase RTDB and performs similarity search
   ========================================================================== */

const VectorStore = (function() {
    'use strict';

    const OPENAI_API_URL = 'https://api.openai.com/v1/embeddings';
    const EMBEDDING_MODEL = 'text-embedding-3-small';

    let database = null;
    let userId = null;
    let basePath = 'shared/vectors'; // Shared vector storage across all users
    let openaiApiKey = null;

    // Initialize the service
    async function init() {
        const config = await window.FirebaseConfig.initialize();
        database = config.database;

        if (!database) {
            return false;
        }

        userId = window.FirebaseConfig.getCurrentUserId();

        // Get OpenAI API key (optional, for embeddings)
        openaiApiKey = localStorage.getItem('openai_api_key');

        return true;
    }

    // Generate embedding using OpenAI API
    async function generateEmbedding(text) {
        if (!openaiApiKey) {
            return null;
        }

        try {
            const response = await fetch(OPENAI_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${openaiApiKey}`
                },
                body: JSON.stringify({
                    model: EMBEDDING_MODEL,
                    input: text.substring(0, 8000) // Limit to 8000 chars
                })
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(`OpenAI API error: ${error.error?.message || response.statusText}`);
            }

            const data = await response.json();
            return {
                embedding: data.data[0].embedding,
                tokens: data.usage.total_tokens,
                model: data.model
            };
        } catch (error) {
            return null;
        }
    }

    // Save embedding to Firebase
    async function saveEmbedding(id, embedding, type, metadata) {
        if (!database) {
            return false;
        }

        try {
            await database.ref(`${basePath}/${id}`).set({
                embedding: embedding,
                type: type, // 'resume' | 'role'
                metadata: metadata,
                createdAt: firebase.database.ServerValue.TIMESTAMP
            });

            return true;
        } catch (error) {
            return false;
        }
    }

    // Get embedding from Firebase
    async function getEmbedding(id) {
        if (!database) return null;

        try {
            const snapshot = await database.ref(`${basePath}/${id}`).once('value');
            return snapshot.exists() ? snapshot.val() : null;
        } catch (error) {
            return null;
        }
    }

    // Calculate cosine similarity between two vectors
    function cosineSimilarity(vecA, vecB) {
        if (!vecA || !vecB || vecA.length !== vecB.length) {
            return 0;
        }

        let dotProduct = 0;
        let magA = 0;
        let magB = 0;

        for (let i = 0; i < vecA.length; i++) {
            dotProduct += vecA[i] * vecB[i];
            magA += vecA[i] * vecA[i];
            magB += vecB[i] * vecB[i];
        }

        magA = Math.sqrt(magA);
        magB = Math.sqrt(magB);

        if (magA === 0 || magB === 0) {
            return 0;
        }

        return dotProduct / (magA * magB);
    }

    // Find similar items by vector similarity
    async function findSimilar(targetId, type, limit = 10) {
        if (!database) return [];

        try {
            // Get target embedding
            const targetData = await getEmbedding(targetId);
            if (!targetData || !targetData.embedding) {
                return [];
            }

            // Get all embeddings of the same type
            const snapshot = await database.ref(basePath)
                .orderByChild('type')
                .equalTo(type)
                .once('value');

            if (!snapshot.exists()) {
                return [];
            }

            const similarities = [];

            snapshot.forEach(childSnapshot => {
                const id = childSnapshot.key;
                const data = childSnapshot.val();

                // Skip the target itself
                if (id === targetId) {
                    return;
                }

                const similarity = cosineSimilarity(targetData.embedding, data.embedding);

                similarities.push({
                    id,
                    similarity,
                    metadata: data.metadata
                });
            });

            // Sort by similarity (highest first) and return top N
            similarities.sort((a, b) => b.similarity - a.similarity);
            return similarities.slice(0, limit);
        } catch (error) {
            return [];
        }
    }

    // Generate and save embedding for resume
    async function embedResume(resume) {
        if (!openaiApiKey) {
            return null;
        }

        try {
            // Create text representation of resume
            const resumeText = `
Name: ${resume.candidate?.name || 'Unknown'}
Experience: ${resume.extracted?.yearsExperience || 0} years
Education: ${resume.extracted?.educationLevel || 'none'}
Skills: ${resume.extracted?.skills?.map(s => s.name).join(', ') || 'none'}

Summary: ${resume.sections?.summary || ''}
Experience: ${resume.sections?.experience?.substring(0, 1000) || ''}
            `.trim();

            // Generate embedding
            const result = await generateEmbedding(resumeText);
            if (!result) {
                return null;
            }

            // Save to Firebase
            const embeddingId = `emb_resume_${resume.id}`;
            await saveEmbedding(embeddingId, result.embedding, 'resume', {
                resumeId: resume.id,
                candidateName: resume.candidate?.name,
                skills: resume.extracted?.skills?.map(s => s.name) || [],
                experienceYears: resume.extracted?.yearsExperience || 0
            });

            return {
                id: embeddingId,
                tokens: result.tokens
            };
        } catch (error) {
            return null;
        }
    }

    // Generate and save embedding for role
    async function embedRole(role) {
        if (!openaiApiKey) {
            return null;
        }

        try {
            // Create text representation of role
            const roleText = `
Role: ${role.name}
Description: ${role.description}
Required Skills: ${role.criteria.skills?.filter(s => s.required).map(s => s.name).join(', ') || 'none'}
Optional Skills: ${role.criteria.skills?.filter(s => !s.required).map(s => s.name).join(', ') || 'none'}
Experience: ${role.criteria.experience?.minYears || 0}-${role.criteria.experience?.maxYears || 'any'} years
Education: ${role.criteria.education?.requiredLevel || 'none'}
            `.trim();

            // Generate embedding
            const result = await generateEmbedding(roleText);
            if (!result) {
                return null;
            }

            // Save to Firebase
            const embeddingId = `emb_role_${role.id}`;
            await saveEmbedding(embeddingId, result.embedding, 'role', {
                roleId: role.id,
                roleName: role.name,
                keySkills: role.criteria.skills?.slice(0, 5).map(s => s.name) || []
            });

            return {
                id: embeddingId,
                tokens: result.tokens
            };
        } catch (error) {
            return null;
        }
    }

    // Calculate similarity between resume and role
    async function calculateResumeRoleSimilarity(resumeId, roleId) {
        try {
            const resumeEmbeddingId = `emb_resume_${resumeId}`;
            const roleEmbeddingId = `emb_role_${roleId}`;

            const resumeData = await getEmbedding(resumeEmbeddingId);
            const roleData = await getEmbedding(roleEmbeddingId);

            if (!resumeData || !roleData) {
                return 0;
            }

            return cosineSimilarity(resumeData.embedding, roleData.embedding);
        } catch (error) {
            return 0;
        }
    }

    // Find resumes similar to a given resume
    async function findSimilarResumes(resumeId, limit = 10) {
        const embeddingId = `emb_resume_${resumeId}`;
        return await findSimilar(embeddingId, 'resume', limit);
    }

    // Find roles similar to a given role
    async function findSimilarRoles(roleId, limit = 10) {
        const embeddingId = `emb_role_${roleId}`;
        return await findSimilar(embeddingId, 'role', limit);
    }

    // Validate OpenAI API key
    async function validateOpenAIKey(key) {
        const testKey = key || openaiApiKey;

        try {
            const response = await fetch(OPENAI_API_URL, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${testKey}`
                },
                body: JSON.stringify({
                    model: EMBEDDING_MODEL,
                    input: 'test'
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
        generateEmbedding,
        saveEmbedding,
        getEmbedding,
        cosineSimilarity,
        findSimilar,
        embedResume,
        embedRole,
        calculateResumeRoleSimilarity,
        findSimilarResumes,
        findSimilarRoles,
        validateOpenAIKey,
        isConfigured: () => openaiApiKey !== null
    };
})();

// Make VectorStore available globally
window.VectorStore = VectorStore;
