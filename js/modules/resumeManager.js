/* ==========================================================================
   Resume Screener - Resume Manager Module
   CRUD operations for resume records
   ========================================================================== */

const ResumeManager = (function() {
    'use strict';

    const STORAGE_KEY = 'resumes';

    // Generate unique ID
    function generateId() {
        return 'resume_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
    }

    // Compress large text fields to reduce storage usage
    function compressTextForStorage(text, maxLength = 50000) {
        if (!text || text.length <= maxLength) {
            return text;
        }
        // Keep first 30KB and last 20KB (usually has contact info and recent experience)
        const firstPart = text.substring(0, 30000);
        const lastPart = text.substring(text.length - 20000);
        return firstPart + '\n\n... [compressed for storage] ...\n\n' + lastPart;
    }

    // Get all resumes
    function getAll() {
        const resumes = Storage.get(STORAGE_KEY, []);
        // Ensure we always return an array
        return Array.isArray(resumes) ? resumes : [];
    }

    // Save all resumes - now async to support write locks
    async function saveAll(resumes, options = {}) {
        return await Storage.set(STORAGE_KEY, resumes, options);
    }

    // Get resume by ID
    function get(id) {
        const resumes = getAll();
        return resumes.find(r => r.id === id) || null;
    }

    // Add new resume
    async function add(resumeData) {
        const resumes = getAll();

        // VALIDATION: Warn if roleId is missing (resumes should always be uploaded for a specific role)
        if (!resumeData.roleId) {
            // Resume added without roleId
        }

        const newResume = {
            id: generateId(),
            fileName: resumeData.fileName || 'Unknown',
            uploadedAt: Date.now(),
            rawText: compressTextForStorage(resumeData.rawText || ''),
            normalizedText: '', // Don't store normalizedText (can be computed on demand)
            candidate: resumeData.candidate || {},
            sections: resumeData.sections || {},
            extracted: resumeData.extracted || {
                skills: [],
                yearsExperience: 0,
                educationLevel: 'none',
                companies: []
            },
            evaluations: {},
            aiAnalysis: resumeData.aiAnalysis || null,
            roleId: resumeData.roleId || null  // Preserve roleId if provided
        };

        resumes.push(newResume);
        await saveAll(resumes, { forceSync: true }); // Force immediate write to avoid race conditions

        // Invalidate cache to ensure fresh reads
        Storage.invalidateCache(STORAGE_KEY);

        // Sync to Firebase
        if (window.DataSync && window.DataSync.isEnabled()) {
            await window.DataSync.saveResume(newResume);
        }

        EventBus.emit('resume:added', newResume);
        return newResume;
    }

    // Update resume
    async function update(id, updates) {
        const resumes = getAll();
        const index = resumes.findIndex(r => r.id === id);

        if (index === -1) {
            return null;
        }

        resumes[index] = {
            ...resumes[index],
            ...updates,
            updatedAt: Date.now()
        };

        await saveAll(resumes, { forceSync: true }); // Force immediate write to avoid race conditions

        // Invalidate cache to ensure fresh reads
        Storage.invalidateCache(STORAGE_KEY);

        // Sync to Firebase
        if (window.DataSync && window.DataSync.isEnabled()) {
            await window.DataSync.saveResume(resumes[index]);
        }

        EventBus.emit('resume:updated', resumes[index]);
        return resumes[index];
    }

    // Atomic update - replace entire resume object to prevent mutation races
    async function updateAtomic(resumeId, updatedResume) {
        const resumes = getAll();
        const index = resumes.findIndex(r => r.id === resumeId);

        if (index === -1) {
            return null;
        }

        // Replace entire object (not merge)
        resumes[index] = {
            ...updatedResume,
            updatedAt: Date.now()
        };

        await saveAll(resumes, { forceSync: true }); // Force immediate write to avoid race conditions

        // Invalidate cache to ensure fresh reads
        Storage.invalidateCache(STORAGE_KEY);

        // Sync to Firebase
        if (window.DataSync && window.DataSync.isEnabled()) {
            await window.DataSync.saveResume(resumes[index]);
        }

        EventBus.emit('resume:updated', resumes[index]);
        return resumes[index];
    }

    // Delete resume
    async function remove(id) {
        const resumes = getAll();
        const index = resumes.findIndex(r => r.id === id);

        if (index === -1) {
            return false;
        }

        const removed = resumes.splice(index, 1)[0];
        saveAll(resumes); // Update cache

        // Sync deletion to Firebase
        if (window.DataSync && window.DataSync.isEnabled()) {
            await window.DataSync.deleteResume(id);
        }

        EventBus.emit('resume:deleted', removed);
        return true;
    }

    // Delete all resumes associated with a role (cascading delete)
    async function removeByRole(roleId) {
        const resumes = getAll();
        const resumesToDelete = resumes.filter(r => r.evaluations && r.evaluations[roleId]);

        if (resumesToDelete.length === 0) {
            return { count: 0, ids: [] };
        }

        // Filter out the resumes that match this role
        const remainingResumes = resumes.filter(r => !r.evaluations || !r.evaluations[roleId]);
        saveAll(remainingResumes);

        // Sync deletions to Firebase
        if (window.DataSync && window.DataSync.isEnabled()) {
            for (const resume of resumesToDelete) {
                try {
                    await window.DataSync.deleteResume(resume.id);
                } catch (error) {
                    // Failed to delete resume from Firebase
                }
            }
        }

        // Emit events for each deleted resume
        resumesToDelete.forEach(resume => {
            EventBus.emit('resume:deleted', resume);
        });

        return {
            count: resumesToDelete.length,
            ids: resumesToDelete.map(r => r.id)
        };
    }

    // Get resumes by role
    function getByRole(roleId) {
        const resumes = getAll();
        return resumes.filter(r => r.evaluations && r.evaluations[roleId]);
    }

    // Get resumes by status for a specific role
    function getByStatus(roleId, status) {
        const resumes = getByRole(roleId);
        return resumes.filter(r => r.evaluations[roleId]?.status === status);
    }

    // Get pending resumes (not yet evaluated for any role)
    function getPending() {
        const resumes = getAll();
        return resumes.filter(r => {
            return !r.evaluations || Object.keys(r.evaluations).length === 0;
        });
    }

    // Get all pending resumes for a specific role
    function getPendingForRole(roleId) {
        const resumes = getAll();
        return resumes.filter(r => {
            return !r.evaluations || !r.evaluations[roleId] ||
                r.evaluations[roleId].status === 'pending';
        });
    }

    // Validate evaluation data - must have at least one meaningful field
    function isValidEvaluation(evaluation) {
        if (!evaluation) return false;

        // Must have at least one of these
        const hasDecision = evaluation.decision && ['accept', 'reject', 'maybe'].includes(evaluation.decision);
        const hasStatus = evaluation.status && ['pending', 'shortlisted', 'rejected'].includes(evaluation.status);
        const hasScore = typeof evaluation.score === 'number' && evaluation.score >= 0;
        const hasNotes = evaluation.notes && evaluation.notes.trim().length > 0;
        const hasBreakdown = evaluation.scoreBreakdown && Object.keys(evaluation.scoreBreakdown).length > 0;

        return hasDecision || hasStatus || hasScore || hasNotes || hasBreakdown;
    }

    // Add evaluation for a role
    async function addEvaluation(resumeId, roleId, evaluation) {
        // Validate evaluation data
        if (!isValidEvaluation(evaluation)) {
            return null;
        }

        const resume = get(resumeId);
        if (!resume) return null;

        const evaluations = resume.evaluations || {};
        evaluations[roleId] = {
            score: evaluation.score || 0,
            scoreBreakdown: evaluation.scoreBreakdown || {},
            matchedSkills: evaluation.matchedSkills || [],
            missingSkills: evaluation.missingSkills || [],
            status: evaluation.status || 'pending',
            decidedAt: evaluation.decidedAt || null,
            decidedBy: evaluation.decidedBy || null,
            notes: evaluation.notes || '',
            updatedAt: Date.now()
        };

        return await update(resumeId, { evaluations });
    }

    // Update evaluation status (shortlist or reject)
    async function updateStatus(resumeId, roleId, status, notes = '') {
        const resume = get(resumeId);
        if (!resume || !resume.evaluations || !resume.evaluations[roleId]) {
            return null;
        }

        resume.evaluations[roleId].status = status;
        resume.evaluations[roleId].decidedAt = Date.now();
        resume.evaluations[roleId].decidedBy = 'user';
        if (notes) {
            resume.evaluations[roleId].notes = notes;
        }

        const updated = await update(resumeId, { evaluations: resume.evaluations });

        // Also update just the evaluation in Firebase for efficiency
        if (window.DataSync && window.DataSync.isEnabled()) {
            await window.DataSync.updateResumeEvaluation(resumeId, roleId, resume.evaluations[roleId]);
        }

        EventBus.emit('resume:status-changed', {
            resume: updated,
            roleId,
            status
        });

        return updated;
    }

    // Search resumes by text
    function search(query) {
        if (!query) return getAll();

        const lowerQuery = query.toLowerCase();
        const resumes = getAll();

        return resumes.filter(resume => {
            // Search in candidate name
            if (resume.candidate?.name?.toLowerCase().includes(lowerQuery)) {
                return true;
            }
            // Search in email
            if (resume.candidate?.email?.toLowerCase().includes(lowerQuery)) {
                return true;
            }
            // Search in raw text
            if (resume.rawText?.toLowerCase().includes(lowerQuery)) {
                return true;
            }
            // Search in skills
            if (resume.extracted?.skills?.some(s =>
                s.name.toLowerCase().includes(lowerQuery))) {
                return true;
            }
            return false;
        });
    }

    // Get statistics
    function getStats() {
        const resumes = getAll();
        const stats = {
            total: resumes.length,
            pending: 0,
            shortlisted: 0,
            rejected: 0,
            byRole: {}
        };

        resumes.forEach(resume => {
            if (!resume.evaluations || Object.keys(resume.evaluations).length === 0) {
                stats.pending++;
                return;
            }

            Object.entries(resume.evaluations).forEach(([roleId, evaluation]) => {
                if (!stats.byRole[roleId]) {
                    stats.byRole[roleId] = { total: 0, pending: 0, shortlisted: 0, rejected: 0 };
                }

                stats.byRole[roleId].total++;

                switch (evaluation.status) {
                    case 'shortlisted':
                        stats.byRole[roleId].shortlisted++;
                        stats.shortlisted++;
                        break;
                    case 'rejected':
                        stats.byRole[roleId].rejected++;
                        stats.rejected++;
                        break;
                    default:
                        stats.byRole[roleId].pending++;
                        stats.pending++;
                }
            });
        });

        return stats;
    }

    // Clear all resumes
    function clear() {
        Storage.remove(STORAGE_KEY);
        EventBus.emit('resumes:cleared');
    }

    // Export resumes as CSV
    function exportCSV(roleId = null) {
        const resumes = roleId ? getByRole(roleId) : getAll();

        const headers = [
            'Name', 'Email', 'Phone', 'Score', 'Status',
            'Years Experience', 'Education', 'Matched Skills', 'Missing Skills',
            'Uploaded At', 'Decided At', 'Notes'
        ];

        const rows = resumes.map(resume => {
            const evaluation = roleId && resume.evaluations
                ? resume.evaluations[roleId]
                : Object.values(resume.evaluations || {})[0] || {};

            return [
                resume.candidate?.name || '',
                resume.candidate?.email || '',
                resume.candidate?.phone || '',
                evaluation.score || '',
                evaluation.status || 'pending',
                resume.extracted?.yearsExperience || '',
                resume.extracted?.educationLevel || '',
                (evaluation.matchedSkills || []).join('; '),
                (evaluation.missingSkills || []).join('; '),
                resume.uploadedAt ? new Date(resume.uploadedAt).toISOString() : '',
                evaluation.decidedAt ? new Date(evaluation.decidedAt).toISOString() : '',
                evaluation.notes || ''
            ];
        });

        const csvContent = [
            headers.join(','),
            ...rows.map(row => row.map(cell =>
                `"${String(cell).replace(/"/g, '""')}"`
            ).join(','))
        ].join('\n');

        return csvContent;
    }

    // Re-analyze single resume with AI
    async function reanalyzeWithAI(resumeId) {
        const resume = get(resumeId);
        if (!resume || !resume.rawText) {
            throw new Error('Resume not found or has no text');
        }

        if (!window.ClaudeService || !window.ClaudeService.isInitialized()) {
            throw new Error('Claude AI service not available');
        }

        // Set processing status
        resume.processingStatus = 'processing';
        resume.processingStartTime = Date.now();
        await update(resumeId, resume);

        // Emit processing start event
        EventBus.emit('resume:processing', { resumeId });

        try {
            // Get primary role for role-specific analysis
            const primaryRoleId = resume.roleId || (resume.evaluations ? Object.keys(resume.evaluations)[0] : null);
            const primaryRole = primaryRoleId ? window.RoleManager.get(primaryRoleId) : null;

            if (!primaryRole) {
                throw new Error('No role found for re-analysis');
            }

            // Use CORE AI ANALYSIS function
            const enrichedResume = await runCoreAIAnalysis(resume, primaryRole, primaryRoleId);

            await update(resumeId, enrichedResume);

            EventBus.emit('resume:ai-completed', { resumeId, roleId: primaryRoleId });

            return enrichedResume;
        } catch (error) {
            // User-friendly error messages (consistent with processAIInBackground)
            let userMessage = error.message;
            if (error.message.includes('not initialized')) {
                userMessage = 'AI service not configured. Please add backend URL in settings.';
            } else if (error.message.includes('not available')) {
                userMessage = 'AI service not available';
            } else if (error.message.includes('timeout')) {
                userMessage = 'Request timed out. Will retry automatically.';
            } else if (error.message.includes('network') || error.message.includes('Failed to fetch')) {
                userMessage = 'Network error. Check your connection.';
            } else if (error.message.includes('rate limit')) {
                userMessage = 'API rate limit reached. Please wait a few minutes.';
            }

            // Update status to failed
            resume.processingStatus = 'failed';
            resume.processingError = userMessage;
            resume.errorTimestamp = Date.now();
            await update(resumeId, resume);

            // Emit failure event for the role this resume belongs to
            const failedRoleId = resume.roleId || (resume.evaluations ? Object.keys(resume.evaluations)[0] : null);
            EventBus.emit('resume:ai-failed', {
                resumeId,
                roleId: failedRoleId,
                error: userMessage
            });

            throw error;
        }
    }

    // Re-analyze multiple resumes with AI (with progress callback)
    async function reanalyzeMultiple(resumeIds, onProgress) {
        const results = {
            success: [],
            failed: [],
            total: resumeIds.length
        };

        for (let i = 0; i < resumeIds.length; i++) {
            const resumeId = resumeIds[i];
            const resume = get(resumeId);

            if (onProgress) {
                onProgress({
                    current: i + 1,
                    total: resumeIds.length,
                    resume: resume?.filename || 'Unknown'
                });
            }

            try {
                await reanalyzeWithAI(resumeId);
                results.success.push(resumeId);

                // Wait between requests to avoid rate limiting
                if (i < resumeIds.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 2000));
                }
            } catch (error) {
                results.failed.push({ resumeId, error: error.message });
            }
        }

        return results;
    }

    // Add resume with role context (NEW: Role-focused workflow)
    async function addWithRoleContext(file, roleId) {
        if (!file) {
            throw new Error('File is required');
        }

        if (!roleId) {
            throw new Error('Role ID is required for upload');
        }

        const role = window.RoleManager.get(roleId);
        if (!role) {
            throw new Error('Role not found');
        }

        // 1. Parse file to extract text (supports PDF, TXT, DOC, DOCX)
        let rawText = '';
        const fileExt = file.name.toLowerCase();

        if (fileExt.endsWith('.txt')) {
            // Handle TXT files
            rawText = await file.text();
        } else if (fileExt.endsWith('.doc') || fileExt.endsWith('.docx')) {
            // Handle Word documents
            if (fileExt.endsWith('.docx') && window.mammoth) {
                // Use mammoth.js for DOCX files
                const arrayBuffer = await file.arrayBuffer();
                const result = await mammoth.extractRawText({ arrayBuffer });
                rawText = result.value;
            } else {
                // Fallback for .doc files or if mammoth not available
                const arrayBuffer = await file.arrayBuffer();
                const uint8Array = new Uint8Array(arrayBuffer);

                // Basic text extraction
                rawText = new TextDecoder('utf-8', { fatal: false }).decode(uint8Array);

                // Clean up binary junk
                rawText = rawText.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F-\x9F]/g, ' ')
                                 .replace(/\s+/g, ' ')
                                 .trim();

                if (rawText.length < 100) {
                    throw new Error('Could not extract sufficient text from DOC file. Please save as DOCX or PDF.');
                }
            }
        } else {
            // Handle PDF files
            const parsed = await window.ResumeParser.parsePDF(file);
            rawText = parsed.text;
        }

        if (!rawText || rawText.length < 50) {
            throw new Error('Resume contains insufficient text. Please ensure the file contains readable text.');
        }

        // 2. Extract structured data
        const structured = window.ResumeParser.extractStructuredData(rawText);

        // 3. AI analysis WITH ROLE CONTEXT
        let aiAnalysis = null;
        if (window.ClaudeService && window.ClaudeService.isInitialized()) {
            try {
                aiAnalysis = await window.ClaudeService.analyzeResumeForRole(rawText, role);
            } catch (error) {
                // AI analysis failed, continuing without it
            }
        }

        // 4. Create resume object with roleId property
        const resumeData = {
            fileName: file.name,
            rawText: rawText,
            normalizedText: window.ResumeParser.normalizeText(rawText),
            candidate: structured.candidate,
            sections: structured.sections,
            extracted: structured.extracted,
            aiAnalysis: aiAnalysis,
            roleId: roleId,  // NEW: Role this resume was uploaded for
            uploadedAt: Date.now()
        };

        // 5. Save resume (this calls the add function)
        const resume = await add(resumeData);

        // 6. Auto-score against the role
        try {
            const score = await window.Scorer.calculateScore(resume, role);
            resume.evaluations = {
                [roleId]: {
                    ...score,
                    status: 'pending',
                    scoredAt: Date.now()
                }
            };

            // Update with evaluation
            await update(resume.id, resume);
        } catch (error) {
            // Continue anyway - user can re-analyze later
        }

        return resume;
    }

    // Quick add resume - Parse and save WITHOUT AI analysis (for bulk uploads)
    async function addQuick(file, roleId) {
        if (!file) {
            throw new Error('File is required');
        }

        if (!roleId) {
            throw new Error('Role ID is required for upload');
        }

        const role = window.RoleManager.get(roleId);
        if (!role) {
            throw new Error('Role not found');
        }

        // 1. Parse file to extract text (supports PDF, TXT, DOC, DOCX)
        let rawText = '';
        const fileExt = file.name.toLowerCase();

        if (fileExt.endsWith('.txt')) {
            rawText = await file.text();
        } else if (fileExt.endsWith('.doc') || fileExt.endsWith('.docx')) {
            if (fileExt.endsWith('.docx') && window.mammoth) {
                const arrayBuffer = await file.arrayBuffer();
                const result = await mammoth.extractRawText({ arrayBuffer });
                rawText = result.value;
            } else {
                const arrayBuffer = await file.arrayBuffer();
                const uint8Array = new Uint8Array(arrayBuffer);
                rawText = new TextDecoder('utf-8', { fatal: false }).decode(uint8Array);
                rawText = rawText.replace(/[\x00-\x08\x0B-\x0C\x0E-\x1F\x7F-\x9F]/g, ' ')
                                 .replace(/\s+/g, ' ')
                                 .trim();
                if (rawText.length < 100) {
                    throw new Error('Could not extract sufficient text from DOC file. Please save as DOCX or PDF.');
                }
            }
        } else {
            const parsed = await window.ResumeParser.parsePDF(file);
            rawText = parsed.text;
        }

        if (!rawText || rawText.length < 50) {
            throw new Error('Resume contains insufficient text. Please ensure the file contains readable text.');
        }

        // 2. Extract structured data
        const structured = window.ResumeParser.extractStructuredData(rawText);

        // 3. Create resume object WITHOUT AI analysis (processing status)
        const resumeData = {
            fileName: file.name,
            rawText: rawText,
            normalizedText: window.ResumeParser.normalizeText(rawText),
            candidate: structured.candidate,
            sections: structured.sections,
            extracted: structured.extracted,
            aiAnalysis: null,  // Will be added by background processing
            roleId: roleId,
            uploadedAt: Date.now(),
            processingStatus: 'pending'  // NEW: Track AI processing status
        };

        // 4. Save resume (quick save)
        const resume = await add(resumeData);

        // 5. Quick score WITHOUT AI (statistical only)
        try {
            const score = await window.Scorer.calculateScore(resume, role);
            resume.evaluations = {
                [roleId]: {
                    ...score,
                    status: 'pending',
                    scoredAt: Date.now(),
                    processingStatus: 'pending'
                }
            };
            await update(resume.id, resume);
        } catch (error) {
            // Quick scoring failed
        }

        return resume;
    }

    // CORE AI ANALYSIS FUNCTION - Used by all AI operations
    async function runCoreAIAnalysis(resume, role, roleId) {
        // Run AI analysis with retry logic
        let aiAnalysis = null;
        if (!window.ClaudeService) {
            throw new Error('ClaudeService not available');
        } else if (!window.ClaudeService.isInitialized()) {
            throw new Error('ClaudeService not initialized. Please configure backend URL in settings.');
        } else {
            // Use retry logic for transient failures
            aiAnalysis = await retryWithBackoff(async () => {
                return await window.ClaudeService.analyzeResumeForRole(resume.rawText, role);
            }, 3, 2000); // 3 retries with 2s initial delay
        }

        // Update resume with AI analysis
        resume.aiAnalysis = aiAnalysis;
        resume.processingStatus = 'completed';
        resume.lastAnalyzedAt = Date.now();
        delete resume.processingError;

        // Enrich candidate info with AI-extracted data
        const enrichedResume = window.ResumeParser.enrichResumeWithAI(resume, aiAnalysis);

        // Ensure evaluations object exists
        enrichedResume.evaluations = enrichedResume.evaluations || {};

        // Recalculate score with AI
        const score = await window.Scorer.calculateScore(enrichedResume, role);
        enrichedResume.evaluations[roleId] = {
            ...enrichedResume.evaluations[roleId],
            ...score,
            status: enrichedResume.evaluations[roleId]?.status || 'pending',
            scoredAt: Date.now(),
            processingStatus: 'completed'
        };

        return enrichedResume;
    }

    // Retry helper with exponential backoff
    async function retryWithBackoff(fn, maxRetries = 3, initialDelay = 1000) {
        let lastError;

        for (let attempt = 1; attempt <= maxRetries; attempt++) {
            try {
                return await fn();
            } catch (error) {
                lastError = error;

                // Don't retry configuration errors
                if (error.message.includes('not initialized') ||
                    error.message.includes('not available')) {
                    throw error;
                }

                if (attempt < maxRetries) {
                    const delay = initialDelay * Math.pow(2, attempt - 1); // Exponential backoff
                    await new Promise(resolve => setTimeout(resolve, delay));
                }
            }
        }

        throw lastError;
    }

    // Process AI analysis in background for a resume
    async function processAIInBackground(resumeId, roleId) {
        let resume = get(resumeId);

        // If not in localStorage, try fetching from Firebase
        if (!resume && window.DataSync && window.DataSync.isEnabled()) {
            try {
                const database = firebase.database();
                const snapshot = await database.ref(`shared/resumes/${resumeId}`).once('value');
                resume = snapshot.val();

                if (resume) {
                    // Save to localStorage for future use (with race condition protection)
                    // Invalidate cache first to ensure fresh read
                    Storage.invalidateCache('resumes');
                    const allResumes = getAll();

                    // Check if resume already exists (another worker might have added it)
                    const existingIndex = allResumes.findIndex(r => r.id === resumeId);
                    if (existingIndex === -1) {
                        allResumes.push(resume);
                        await Storage.set('resumes', allResumes, { forceSync: true });
                    }
                }
            } catch (error) {
                // Failed to fetch resume from Firebase
            }
        }

        if (!resume) {
            return;
        }

        // CLONE resume to avoid mutation issues during async processing
        const resumeCopy = JSON.parse(JSON.stringify(resume));

        const role = window.RoleManager.get(roleId);
        if (!role) {
            return;
        }

        // Update status to processing with timestamp (on copy)
        resumeCopy.processingStatus = 'processing';
        resumeCopy.processingStartTime = Date.now();
        await update(resumeId, resumeCopy);
        EventBus.emit('resume:processing', { resumeId, status: 'processing' });

        try {
            // Use CORE AI ANALYSIS function
            const enrichedResume = await runCoreAIAnalysis(resumeCopy, role, roleId);

            // Atomically update storage (prevents race conditions)
            await updateAtomic(resumeId, enrichedResume);

            EventBus.emit('resume:ai-completed', { resumeId, roleId });

        } catch (error) {
            // User-friendly error messages
            let userMessage = error.message;
            if (error.message.includes('not initialized')) {
                userMessage = 'AI service not configured. Please add backend URL in settings.';
            } else if (error.message.includes('not available')) {
                userMessage = 'AI service not available';
            } else if (error.message.includes('timeout')) {
                userMessage = 'Request timed out. Will retry automatically.';
            } else if (error.message.includes('network') || error.message.includes('Failed to fetch')) {
                userMessage = 'Network error. Check your connection.';
            } else if (error.message.includes('rate limit')) {
                userMessage = 'API rate limit reached. Please wait a few minutes.';
            }

            resumeCopy.processingStatus = 'failed';
            resumeCopy.processingError = userMessage;
            resumeCopy.errorTimestamp = Date.now();
            await updateAtomic(resumeId, resumeCopy);

            EventBus.emit('resume:ai-failed', {
                resumeId,
                roleId,
                error: userMessage
            });
        }
    }

    // Process multiple resumes in background queue with TRUE BATCHING (no race conditions)
    async function processQueueInBackground(resumeIds, roleId, batchSize = null) {
        // Use config value if not specified
        if (batchSize === null) {
            batchSize = window.Config?.AI_PROCESSING_CONFIG?.concurrency || 5;
        }

        let completed = 0;
        let failed = 0;

        // Process in TRUE batches - wait for each batch to complete before starting next
        for (let i = 0; i < resumeIds.length; i += batchSize) {
            const batch = resumeIds.slice(i, i + batchSize);
            const batchNum = Math.floor(i / batchSize) + 1;
            const totalBatches = Math.ceil(resumeIds.length / batchSize);

            // Process all resumes in this batch in parallel
            const batchPromises = batch.map(async (resumeId) => {
                try {
                    await processAIInBackground(resumeId, roleId);
                    completed++;
                    return { success: true, resumeId };
                } catch (error) {
                    failed++;
                    return { success: false, resumeId, error };
                }
            });

            // Wait for entire batch to complete before moving to next batch
            await Promise.all(batchPromises);

            // Optional delay between batches for rate limiting
            const batchDelay = window.Config?.AI_PROCESSING_CONFIG?.batchDelay || 1000;
            if (i + batchSize < resumeIds.length && batchDelay > 0) {
                await new Promise(resolve => setTimeout(resolve, batchDelay));
            }
        }

        EventBus.emit('resume:queue-completed', { roleId, count: resumeIds.length, completed, failed });
    }

    // Re-analyze multiple resumes in background with TRUE BATCHING (for bulk re-analyze)
    async function reanalyzeMultipleInBackground(resumeIds, roleId, batchSize = null) {
        // Use config value if not specified
        if (batchSize === null) {
            batchSize = window.Config?.AI_PROCESSING_CONFIG?.concurrency || 5;
        }

        let completed = 0;
        let failed = 0;

        // Set all resumes to processing status
        for (const resumeId of resumeIds) {
            const resume = get(resumeId);
            if (resume) {
                resume.processingStatus = 'processing';
                resume.processingStartTime = Date.now();
                await update(resumeId, resume);
            }
        }

        // Emit initial event for UI update
        EventBus.emit('resume:reanalyze-started', { roleId, count: resumeIds.length });

        // Process in TRUE batches - wait for each batch to complete before starting next
        for (let i = 0; i < resumeIds.length; i += batchSize) {
            const batch = resumeIds.slice(i, i + batchSize);
            const batchNum = Math.floor(i / batchSize) + 1;
            const totalBatches = Math.ceil(resumeIds.length / batchSize);

            // Process all resumes in this batch in parallel
            const batchPromises = batch.map(async (resumeId) => {
                try {
                    await reanalyzeWithAI(resumeId);
                    completed++;

                    // Emit progress event for UI update
                    EventBus.emit('resume:ai-progress', {
                        resumeId,
                        completed,
                        total: resumeIds.length,
                        failed
                    });

                    return { success: true, resumeId };
                } catch (error) {
                    failed++;

                    // Emit failure event with details
                    EventBus.emit('resume:ai-failed', {
                        resumeId,
                        error: error.message,
                        completed,
                        total: resumeIds.length,
                        failed
                    });

                    // Show user-facing error for first few failures
                    if (failed <= 3 && window.App && window.App.showToast) {
                        window.App.showToast(
                            `AI analysis failed for resume ${resumeId.substring(0, 8)}... (${error.message})`,
                            'error'
                        );
                    }

                    return { success: false, resumeId, error };
                }
            });

            // Wait for entire batch to complete before moving to next batch
            await Promise.all(batchPromises);

            // Optional delay between batches for rate limiting
            const batchDelay = window.Config?.AI_PROCESSING_CONFIG?.batchDelay || 1000;
            if (i + batchSize < resumeIds.length && batchDelay > 0) {
                await new Promise(resolve => setTimeout(resolve, batchDelay));
            }
        }

        // Show summary to user
        if (window.App && window.App.showToast) {
            if (failed === 0) {
                window.App.showToast(`✓ Successfully processed ${completed} resumes`, 'success');
            } else {
                window.App.showToast(`Processed ${completed} resumes (${failed} failed)`, 'warning');
            }
        }

        EventBus.emit('resume:reanalyze-completed', { roleId, count: resumeIds.length, completed, failed });
        return { completed, failed };
    }

    // Recover stuck resumes (processing for >3 minutes)
    async function recoverStuckResumes(roleId) {
        const resumes = roleId ? getByRole(roleId) : getAll();
        const STUCK_THRESHOLD = 3 * 60 * 1000; // 3 minutes
        let recovered = 0;

        for (const resume of resumes) {
            if (resume.processingStatus === 'processing' && resume.processingStartTime) {
                const processingTime = Date.now() - resume.processingStartTime;

                if (processingTime > STUCK_THRESHOLD) {
                    // Mark as failed
                    resume.processingStatus = 'failed';
                    resume.processingError = 'Processing timed out. Click retry to try again.';
                    resume.errorTimestamp = Date.now();
                    await update(resume.id, resume);

                    EventBus.emit('resume:ai-failed', {
                        resumeId: resume.id,
                        roleId: resume.roleId,
                        error: resume.processingError
                    });

                    recovered++;
                }
            }
        }

        return recovered;
    }

    // Export detailed Excel report for a role with score breakdowns
    function exportDetailedReport(roleId, roleName) {
        const resumes = getByRole(roleId);

        const headers = [
            'Candidate Name',
            'Email',
            'Phone',
            'LinkedIn',
            'Years Experience',
            'Education Level',
            'Total Score',
            'Skills Score (50%)',
            'Experience Score (20%)',
            'Education Score (15%)',
            'Keywords Score (15%)',
            'Status',
            'Matched Skills',
            'Missing Skills',
            'AI-Detected Skills',
            'AI Summary',
            'AI Strengths',
            'AI Concerns',
            'Experience Quality Score',
            'Experience Quality Note',
            'Cultural Fit Score',
            'Cultural Fit Note',
            'AI Recommendation',
            'AI Reasoning',
            'Uploaded Date',
            'Decision Date',
            'Notes'
        ];

        const rows = resumes.map(resume => {
            const evaluation = resume.evaluations?.[roleId] || {};
            const breakdown = evaluation.breakdown || evaluation.scoreBreakdown || {};
            const aiAnalysis = resume.aiAnalysis || {};

            // Get matched/missing skills from breakdown details
            const matchedSkills = breakdown.details?.skills?.matched || evaluation.matchedSkills || [];
            const missingSkills = breakdown.details?.skills?.missing || evaluation.missingSkills || [];

            // Extract matched/missing skill names
            const matchedSkillNames = matchedSkills.map(s => s.name || s).join('; ');
            const missingSkillNames = missingSkills.map(s => s.name || s).join('; ');

            // Extract AI-detected skills from resume parsing
            const aiDetectedSkills = (resume.extracted?.skills || []).map(s => s.name || s).join('; ');

            return [
                resume.candidate?.name || 'N/A',
                resume.candidate?.email || '',
                resume.candidate?.phone || '',
                resume.candidate?.linkedin || '',
                resume.extracted?.yearsExperience || '0',
                resume.extracted?.educationLevel || 'N/A',
                Math.round(evaluation.score || 0),
                Math.round(breakdown.skillsScore || 0),
                Math.round(breakdown.experienceScore || 0),
                Math.round(breakdown.educationScore || 0),
                Math.round(breakdown.keywordsScore || 0),
                evaluation.status || 'pending',
                matchedSkillNames,
                missingSkillNames,
                aiDetectedSkills,
                aiAnalysis.summary || '',
                (aiAnalysis.strengths || []).join('; '),
                (aiAnalysis.weaknesses || []).join('; '),
                aiAnalysis.experienceQuality?.score ? Math.round(aiAnalysis.experienceQuality.score) : '',
                aiAnalysis.experienceQuality?.reasoning || '',
                aiAnalysis.culturalFit?.score ? Math.round(aiAnalysis.culturalFit.score) : '',
                aiAnalysis.culturalFit?.reasoning || '',
                aiAnalysis.recommendation?.action || '',
                aiAnalysis.recommendation?.reasoning || '',
                resume.uploadedAt ? new Date(resume.uploadedAt).toLocaleDateString() : '',
                evaluation.decidedAt ? new Date(evaluation.decidedAt).toLocaleDateString() : '',
                evaluation.notes || ''
            ];
        });

        // Create CSV content
        const csvContent = [
            headers.join(','),
            ...rows.map(row => row.map(cell =>
                `"${String(cell).replace(/"/g, '""')}"`
            ).join(','))
        ].join('\n');

        // Create and download file
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const fileName = `${roleName.replace(/[^a-z0-9]/gi, '_')}_Report_${new Date().toISOString().split('T')[0]}.csv`;

        link.href = url;
        link.download = fileName;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        return fileName;
    }

    // Handle unhandled promise rejections in AI processing
    window.addEventListener('unhandledrejection', event => {
        if (event.reason && event.reason.message && event.reason.message.toLowerCase().includes('ai')) {
            event.preventDefault();  // Prevent default browser error

            // Show toast if available
            if (window.App && window.App.showToast) {
                window.App.showToast(
                    `Background AI processing error: ${event.reason.message}`,
                    'error'
                );
            }
        }
    });

    // Public API
    return {
        getAll,
        get,
        add,
        addWithRoleContext,
        addQuick,
        processAIInBackground,
        processQueueInBackground,
        reanalyzeMultipleInBackground,
        recoverStuckResumes,
        update,
        remove,
        removeByRole,
        getByRole,
        getByStatus,
        getPending,
        getPendingForRole,
        addEvaluation,
        updateStatus,
        search,
        getStats,
        clear,
        exportCSV,
        exportDetailedReport,
        reanalyzeWithAI,
        reanalyzeMultiple
    };
})();

// Make ResumeManager available globally
window.ResumeManager = ResumeManager;
