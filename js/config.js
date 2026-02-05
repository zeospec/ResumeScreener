/* ==========================================================================
   Resume Screener - Configuration & Constants
   ========================================================================== */

const Config = (function() {
    'use strict';

    // Application settings
    const APP_NAME = 'Resume Screener';
    const APP_VERSION = '1.0.0';
    const STORAGE_PREFIX = 'resumeScreener_';

    // Scoring weights (default)
    const DEFAULT_WEIGHTS = {
        skills: 0.50,
        experience: 0.20,
        education: 0.15,
        keywords: 0.15
    };

    // Default thresholds
    const DEFAULT_THRESHOLDS = {
        shortlist: 70,
        autoReject: 30,
        requiredSkillsMin: 50 // Minimum % of required skills to pass
    };

    // Proficiency levels
    const PROFICIENCY_LEVELS = {
        beginner: { value: 1, label: 'Beginner', multiplier: 0.6 },
        intermediate: { value: 2, label: 'Intermediate', multiplier: 0.8 },
        advanced: { value: 3, label: 'Advanced', multiplier: 1.0 },
        expert: { value: 4, label: 'Expert', multiplier: 1.1 }
    };

    // Education levels
    const EDUCATION_LEVELS = {
        none: { value: 0, label: 'No Requirement' },
        high_school: { value: 1, label: 'High School' },
        associate: { value: 2, label: "Associate's Degree" },
        bachelor: { value: 3, label: "Bachelor's Degree" },
        master: { value: 4, label: "Master's Degree" },
        phd: { value: 5, label: 'PhD / Doctorate' }
    };

    // Skill categories
    const SKILL_CATEGORIES = {
        technical: 'Technical',
        programming: 'Programming Language',
        framework: 'Framework/Library',
        database: 'Database',
        cloud: 'Cloud/DevOps',
        soft: 'Soft Skill',
        domain: 'Domain Knowledge',
        tool: 'Tool/Software',
        other: 'Other'
    };

    // Predefined skills library
    const SKILL_LIBRARY = [
        // Programming Languages
        { name: 'JavaScript', category: 'programming', aliases: ['JS', 'ECMAScript', 'ES6', 'ES2015', 'Node', 'Vanilla JS'] },
        { name: 'TypeScript', category: 'programming', aliases: ['TS'] },
        { name: 'Python', category: 'programming', aliases: ['Py', 'Python3', 'Python 3', 'Py3'] },
        { name: 'Java', category: 'programming', aliases: [] },
        { name: 'C#', category: 'programming', aliases: ['CSharp', 'C Sharp', '.NET'] },
        { name: 'C++', category: 'programming', aliases: ['CPP', 'C Plus Plus'] },
        { name: 'Go', category: 'programming', aliases: ['Golang'] },
        { name: 'Rust', category: 'programming', aliases: [] },
        { name: 'Ruby', category: 'programming', aliases: [] },
        { name: 'PHP', category: 'programming', aliases: [] },
        { name: 'Swift', category: 'programming', aliases: [] },
        { name: 'Kotlin', category: 'programming', aliases: [] },
        { name: 'Scala', category: 'programming', aliases: [] },
        { name: 'R', category: 'programming', aliases: ['R Language', 'R Studio', 'RStudio'] },

        // Frontend Frameworks
        { name: 'React', category: 'framework', aliases: ['ReactJS', 'React.js'] },
        { name: 'Angular', category: 'framework', aliases: ['AngularJS', 'Angular.js'] },
        { name: 'Vue.js', category: 'framework', aliases: ['Vue', 'VueJS'] },
        { name: 'Next.js', category: 'framework', aliases: ['NextJS', 'Next'] },
        { name: 'Svelte', category: 'framework', aliases: ['SvelteJS'] },
        { name: 'jQuery', category: 'framework', aliases: [] },

        // Backend Frameworks
        { name: 'Node.js', category: 'framework', aliases: ['NodeJS', 'Node'] },
        { name: 'Express.js', category: 'framework', aliases: ['Express', 'ExpressJS'] },
        { name: 'Django', category: 'framework', aliases: [] },
        { name: 'Flask', category: 'framework', aliases: [] },
        { name: 'FastAPI', category: 'framework', aliases: ['Fast API'] },
        { name: 'Spring Boot', category: 'framework', aliases: ['Spring', 'SpringBoot'] },
        { name: 'Ruby on Rails', category: 'framework', aliases: ['Rails', 'RoR'] },
        { name: 'Laravel', category: 'framework', aliases: [] },
        { name: 'ASP.NET', category: 'framework', aliases: ['ASP.NET Core', 'ASPNET'] },

        // Mobile Development
        { name: 'React Native', category: 'framework', aliases: ['ReactNative', 'RN'] },
        { name: 'Flutter', category: 'framework', aliases: ['Dart Flutter'] },
        { name: 'SwiftUI', category: 'framework', aliases: ['Swift UI'] },
        { name: 'Xamarin', category: 'framework', aliases: ['Xamarin.Forms'] },

        // Modern Frontend Frameworks
        { name: 'Remix', category: 'framework', aliases: ['Remix.run'] },
        { name: 'Astro', category: 'framework', aliases: [] },
        { name: 'SolidJS', category: 'framework', aliases: ['Solid', 'Solid.js'] },
        { name: 'Qwik', category: 'framework', aliases: [] },

        // Modern Backend Frameworks
        { name: 'NestJS', category: 'framework', aliases: ['Nest', 'Nest.js'] },
        { name: 'Fastify', category: 'framework', aliases: [] },
        { name: 'Hono', category: 'framework', aliases: [] },
        { name: 'Koa', category: 'framework', aliases: ['Koa.js'] },

        // State Management
        { name: 'Redux', category: 'framework', aliases: ['Redux Toolkit', 'RTK'] },
        { name: 'MobX', category: 'framework', aliases: [] },
        { name: 'Zustand', category: 'framework', aliases: [] },
        { name: 'Recoil', category: 'framework', aliases: [] },

        // CSS Frameworks
        { name: 'Tailwind CSS', category: 'framework', aliases: ['Tailwind', 'TailwindCSS'] },
        { name: 'Bootstrap', category: 'framework', aliases: [] },
        { name: 'Material-UI', category: 'framework', aliases: ['MUI', 'Material UI'] },
        { name: 'Chakra UI', category: 'framework', aliases: ['ChakraUI'] },

        // Databases
        { name: 'MySQL', category: 'database', aliases: [] },
        { name: 'PostgreSQL', category: 'database', aliases: ['Postgres', 'PSQL', 'PostgresSQL'] },
        { name: 'MongoDB', category: 'database', aliases: ['Mongo'] },
        { name: 'Redis', category: 'database', aliases: [] },
        { name: 'SQLite', category: 'database', aliases: [] },
        { name: 'Oracle', category: 'database', aliases: ['Oracle DB', 'OracleDB'] },
        { name: 'SQL Server', category: 'database', aliases: ['MSSQL', 'Microsoft SQL Server'] },
        { name: 'Cassandra', category: 'database', aliases: [] },
        { name: 'DynamoDB', category: 'database', aliases: [] },
        { name: 'Elasticsearch', category: 'database', aliases: ['Elastic'] },
        { name: 'Supabase', category: 'database', aliases: [] },
        { name: 'PlanetScale', category: 'database', aliases: [] },
        { name: 'CockroachDB', category: 'database', aliases: [] },
        { name: 'Neo4j', category: 'database', aliases: [] },

        // Cloud & DevOps
        { name: 'AWS', category: 'cloud', aliases: ['Amazon Web Services'] },
        { name: 'Azure', category: 'cloud', aliases: ['Microsoft Azure', 'Azure Cloud', 'MS Azure'] },
        { name: 'Google Cloud', category: 'cloud', aliases: ['GCP', 'Google Cloud Platform'] },
        { name: 'Docker', category: 'cloud', aliases: [] },
        { name: 'Kubernetes', category: 'cloud', aliases: ['K8s'] },
        { name: 'Jenkins', category: 'cloud', aliases: [] },
        { name: 'Terraform', category: 'cloud', aliases: [] },
        { name: 'Ansible', category: 'cloud', aliases: [] },
        { name: 'CI/CD', category: 'cloud', aliases: ['Continuous Integration', 'Continuous Deployment'] },
        { name: 'Linux', category: 'cloud', aliases: ['Unix'] },
        { name: 'GitHub Actions', category: 'cloud', aliases: ['GH Actions'] },
        { name: 'GitLab CI', category: 'cloud', aliases: ['GitLab CI/CD'] },
        { name: 'CircleCI', category: 'cloud', aliases: [] },
        { name: 'ArgoCD', category: 'cloud', aliases: ['Argo CD'] },
        { name: 'Helm', category: 'cloud', aliases: [] },

        // Technical Skills
        { name: 'HTML', category: 'technical', aliases: ['HTML5'] },
        { name: 'CSS', category: 'technical', aliases: ['CSS3', 'Cascading Style Sheets'] },
        { name: 'REST API', category: 'technical', aliases: ['RESTful', 'REST', 'RESTful API'] },
        { name: 'GraphQL', category: 'technical', aliases: [] },
        { name: 'Git', category: 'technical', aliases: ['GitHub', 'GitLab', 'Version Control', 'Git Bash', 'Bitbucket', 'Git CLI'] },
        { name: 'Agile', category: 'technical', aliases: ['Scrum', 'Kanban'] },
        { name: 'Machine Learning', category: 'technical', aliases: ['ML'] },
        { name: 'Deep Learning', category: 'technical', aliases: ['DL', 'Neural Networks'] },
        { name: 'Data Science', category: 'technical', aliases: ['Data Analysis'] },
        { name: 'TensorFlow', category: 'technical', aliases: ['TF'] },
        { name: 'PyTorch', category: 'technical', aliases: [] },
        { name: 'LangChain', category: 'technical', aliases: [] },
        { name: 'Hugging Face', category: 'technical', aliases: ['HuggingFace', 'Transformers'] },
        { name: 'OpenAI API', category: 'technical', aliases: ['OpenAI', 'GPT API'] },
        { name: 'Anthropic Claude', category: 'technical', aliases: ['Claude API'] },

        // Build Tools
        { name: 'Vite', category: 'tool', aliases: [] },
        { name: 'Webpack', category: 'tool', aliases: [] },
        { name: 'Rollup', category: 'tool', aliases: [] },
        { name: 'Turbopack', category: 'tool', aliases: [] },
        { name: 'ESBuild', category: 'tool', aliases: [] },

        // Testing Frameworks
        { name: 'Jest', category: 'tool', aliases: [] },
        { name: 'Cypress', category: 'tool', aliases: [] },
        { name: 'Playwright', category: 'tool', aliases: [] },
        { name: 'Vitest', category: 'tool', aliases: [] },
        { name: 'Testing Library', category: 'tool', aliases: ['React Testing Library', 'RTL'] },

        // Tools
        { name: 'Jira', category: 'tool', aliases: [] },
        { name: 'Confluence', category: 'tool', aliases: [] },
        { name: 'Figma', category: 'tool', aliases: [] },
        { name: 'Sketch', category: 'tool', aliases: [] },
        { name: 'VS Code', category: 'tool', aliases: ['Visual Studio Code', 'VSCode'] },
        { name: 'IntelliJ', category: 'tool', aliases: ['IntelliJ IDEA'] },
        { name: 'Postman', category: 'tool', aliases: [] },

        // Soft Skills
        { name: 'Leadership', category: 'soft', aliases: ['Team Lead', 'Team Leadership'] },
        { name: 'Communication', category: 'soft', aliases: ['Written Communication', 'Verbal Communication'] },
        { name: 'Problem Solving', category: 'soft', aliases: ['Analytical', 'Critical Thinking'] },
        { name: 'Team Collaboration', category: 'soft', aliases: ['Teamwork', 'Team Player'] },
        { name: 'Project Management', category: 'soft', aliases: ['PM'] },
        { name: 'Time Management', category: 'soft', aliases: [] },

        // Domain Knowledge
        { name: 'E-commerce', category: 'domain', aliases: ['eCommerce', 'Online Retail'] },
        { name: 'FinTech', category: 'domain', aliases: ['Financial Technology', 'Banking'] },
        { name: 'Healthcare', category: 'domain', aliases: ['Health Tech', 'Medical'] },
        { name: 'EdTech', category: 'domain', aliases: ['Education Technology'] },
        { name: 'SaaS', category: 'domain', aliases: ['Software as a Service'] }
    ];

    // Proficiency indicators (words that indicate skill level)
    const PROFICIENCY_INDICATORS = {
        expert: [
            // Existing
            'expert', 'advanced', 'senior', 'lead', 'principal', 'architect',
            'extensive', 'deep expertise', '5+ years', '7+ years', '10+ years', 'mastery',
            // NEW: Leadership & experience
            'led development', 'architected', 'designed and implemented',
            'technical lead', 'subject matter expert', 'deep knowledge',
            'mentor', 'mentored others', 'training others', 'taught',
            // NEW: Time variations
            '8+ years', '9+ years', 'over 10 years', 'more than 5 years',
            '6+ years', 'decade of',
            // NEW: Production & enterprise
            'production experience', 'enterprise-level', 'hands-on experience',
            'core competency', 'primary expertise', 'specialized in'
        ],
        advanced: [
            // Existing
            'proficient', 'strong', 'experienced', 'skilled', '3+ years', '4+ years',
            'solid', 'comprehensive',
            // NEW: Proven experience
            'proven experience', 'demonstrated ability', 'significant experience',
            'built and maintained', 'developed solutions', 'implemented systems',
            // NEW: Hands-on
            'hands-on', 'working experience', 'practical experience',
            '5 years', '6 years', 'several years', 'multiple years'
        ],
        intermediate: [
            // Existing
            'intermediate', 'working knowledge', 'familiar', 'competent',
            '1-2 years', '2+ years', 'good understanding',
            // NEW: Usage patterns
            'comfortable with', 'experience with', 'used in projects',
            'developed using', 'work with', 'utilized', 'applied',
            '1 year', '2 years', '3 years', 'some experience',
            'day-to-day', 'regular use'
        ],
        beginner: [
            // Existing
            'beginner', 'basic', 'learning', 'exposure', 'coursework',
            'foundational', 'introductory', 'entry-level',
            // NEW: Learning phase
            'currently learning', 'gaining experience', 'training in',
            'academic projects', 'personal projects', 'hobby projects',
            'recently started', 'new to', 'exploring', 'familiar with basics'
        ]
    };

    // Section keywords for resume parsing
    const SECTION_KEYWORDS = {
        summary: ['summary', 'objective', 'profile', 'about', 'introduction', 'professional summary', 'career objective'],
        experience: ['experience', 'work history', 'employment', 'professional experience', 'work experience', 'career history'],
        education: ['education', 'academic', 'qualifications', 'degree', 'university', 'college', 'school', 'certification'],
        skills: ['skills', 'technical skills', 'competencies', 'expertise', 'proficiencies', 'technologies', 'tools'],
        projects: ['projects', 'portfolio', 'personal projects', 'side projects', 'key projects'],
        certifications: ['certifications', 'certificates', 'licenses', 'credentials', 'accreditations']
    };

    // Contact patterns
    const CONTACT_PATTERNS = {
        // Support plus addressing and special characters
        email: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi,
        // Support international phone formats
        phone: /(?:\+?\d{1,4}[\s.-]?)?(?:\(?\d{1,4}\)?[\s.-]?)?[\d\s.-]{7,15}/g,
        linkedin: /linkedin\.com\/in\/[\w-]+/gi,
        github: /github\.com\/[\w-]+/gi
    };

    // Experience patterns
    const EXPERIENCE_PATTERNS = {
        years: /(\d+)\+?\s*(?:years?|yrs?)(?:\s+of)?\s+(?:experience|exp\.?)/gi,
        range: /(\d{4})\s*[-–]\s*(?:(\d{4})|present|current)/gi
    };

    // Toast notification settings
    const TOAST_DURATION = 4000; // milliseconds

    // Maximum values
    const MAX_RESUME_SIZE = 10 * 1024 * 1024; // 10MB
    const MAX_RESUMES_PER_ROLE = 1000;

    // Learning settings
    const LEARNING_CONFIG = {
        minDecisionsForModel: 3,
        recalculateEvery: 5,
        maxWeightAdjustment: 0.3, // ±30%
        maxKeywordBoost: 10 // ±10 points
    };

    // AI Processing settings
    const AI_PROCESSING_CONFIG = {
        concurrency: 10, // Process 10 resumes in parallel (increased for speed)
        batchDelay: 500, // 0.5 second delay between batches (reduced for speed)
        maxTextStorage: 50000, // Max characters to store in localStorage per resume
        firebaseMaxConcurrent: 3, // Max concurrent Firebase writes
        pdfWorkerPoolSize: 3 // Max concurrent PDF parsing operations
    };

    // Backend API URLs
    // Use the Express backend instead of Firebase Functions
    const CLOUD_FUNCTION_URL = 'http://localhost:3001/api/claude'; // Change to your deployed URL after deployment
    const CLOUD_FUNCTION_URL_LOCAL = 'http://localhost:3001/api/claude';

    // Public API
    return {
        APP_NAME,
        APP_VERSION,
        STORAGE_PREFIX,
        DEFAULT_WEIGHTS,
        DEFAULT_THRESHOLDS,
        PROFICIENCY_LEVELS,
        EDUCATION_LEVELS,
        SKILL_CATEGORIES,
        SKILL_LIBRARY,
        PROFICIENCY_INDICATORS,
        SECTION_KEYWORDS,
        CONTACT_PATTERNS,
        EXPERIENCE_PATTERNS,
        TOAST_DURATION,
        MAX_RESUME_SIZE,
        MAX_RESUMES_PER_ROLE,
        LEARNING_CONFIG,
        AI_PROCESSING_CONFIG,
        CLOUD_FUNCTION_URL,
        CLOUD_FUNCTION_URL_LOCAL,

        // Helper methods
        getSkillByName(name) {
            const lowerName = name.toLowerCase();
            return SKILL_LIBRARY.find(s =>
                s.name.toLowerCase() === lowerName ||
                s.aliases.some(a => a.toLowerCase() === lowerName)
            );
        },

        getSkillsByCategory(category) {
            return SKILL_LIBRARY.filter(s => s.category === category);
        },

        getAllSkillNames() {
            const names = new Set();
            SKILL_LIBRARY.forEach(skill => {
                names.add(skill.name);
                skill.aliases.forEach(alias => names.add(alias));
            });
            return Array.from(names);
        },

        getProficiencyMultiplier(level) {
            return PROFICIENCY_LEVELS[level]?.multiplier || 1.0;
        },

        getEducationValue(level) {
            return EDUCATION_LEVELS[level]?.value || 0;
        }
    };
})();

// Make Config available globally
window.Config = Config;
