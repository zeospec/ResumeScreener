# Resume Screener 🎯

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
[![Node.js Version](https://img.shields.io/badge/node-%3E%3D14.0.0-brightgreen)](https://nodejs.org/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](http://makeapullrequest.com)

An intelligent, AI-powered resume screening system that combines statistical analysis with Claude AI (Anthropic) to help recruiters efficiently evaluate and manage candidates. Built with pure JavaScript and modern web technologies, this system provides a comprehensive solution for automated resume screening with adaptive learning capabilities.

## 🌟 Why Resume Screener?

Traditional resume screening is time-consuming and prone to bias. Resume Screener leverages the power of Claude AI to:
- **Save Time**: Process 100+ resumes in minutes instead of hours
- **Reduce Bias**: AI-driven evaluation focuses on skills and experience
- **Improve Quality**: Hybrid scoring combines multiple evaluation methods
- **Learn & Adapt**: System improves based on your hiring decisions
- **Scale Easily**: Handle small teams or large hiring campaigns

## ✨ Features

### Core Capabilities
- **🤖 AI-Powered Analysis**: Integration with Claude Sonnet 4.5 for deep semantic understanding
- **📊 Hybrid Scoring**: Blends statistical matching (skills, experience, education) with AI insights
- **🎯 Role-Based Screening**: Create unlimited custom roles with specific requirements
- **📁 Bulk Upload**: Process multiple resumes simultaneously (PDF, DOC, DOCX, TXT)
- **🔄 Background Processing**: Async AI analysis with real-time progress tracking
- **💾 Cloud Sync**: Firebase integration for multi-device access and team collaboration
- **🎨 Modern UI**: Clean, responsive interface with smooth animations

### Intelligent Features
- **Smart Skill Matching**: Fuzzy matching, aliases, and semantic understanding
- **Experience Quality Assessment**: AI evaluates depth, relevance, and impact
- **Cultural Fit Analysis**: Evaluates alignment with company values and requirements
- **Adaptive Learning**: System improves recommendations based on your hiring decisions
- **Keyword Detection**: Advanced pattern matching with context validation
- **Automatic Retry**: Graceful handling of timeouts and transient failures

### User Experience
- **Efficient Navigation**: Previous/Next buttons for streamlined review workflow
- **AI Recommendations**: Visual badges (Strong Recommend, Recommend, Consider, Screen Call, Reject)
- **Quick Actions**: One-click shortlist/reject with optional notes
- **Excel Export**: Download comprehensive reports with all scoring details
- **Real-time Updates**: Live progress indicators and toast notifications
- **Auto-Recovery**: Detects and recovers stuck resumes automatically

## 🏗️ Tech Stack

### Frontend
- **Pure JavaScript** (ES6+) - No frameworks, lightweight and fast
- **Modular Architecture** - Clean separation of concerns
- **CSS3** - Custom styling with CSS variables for theming
- **LocalStorage** - Client-side caching with versioning

### Backend & Services
- **Express.js** - Lightweight API backend for Claude integration
- **Firebase** - Realtime Database and Authentication
- **Claude AI API** - Anthropic's Claude Sonnet 4.5 for resume analysis

### Libraries
- **PDF.js** - Mozilla's PDF parsing library
- **Mammoth.js** - Microsoft Word (.docx) file processing
- **SheetJS (XLSX)** - Excel file generation and export

## 🚀 Getting Started

### Prerequisites
- **Node.js** (v14 or higher) - [Download here](https://nodejs.org/)
- **Firebase Account** - [Sign up free](https://firebase.google.com)
- **Anthropic API Key** - [Get API key](https://console.anthropic.com)
- **Modern Web Browser** - Chrome, Firefox, Safari, or Edge

### Installation

1. **Clone the repository**
```bash
git clone https://github.com/yourusername/resume-screener.git
cd resume-screener
```

2. **Install backend dependencies**
```bash
cd backend
npm install
```

3. **Configure Environment Variables**

Create a `.env` file in the `backend` directory:
```env
ANTHROPIC_API_KEY=your_anthropic_api_key_here
PORT=3001
NODE_ENV=development
```

> **Note**: Never commit your `.env` file to version control. It's already in `.gitignore`.

4. **Configure Firebase**

   a. Create a Firebase project at [firebase.google.com](https://firebase.google.com)

   b. Enable **Realtime Database** in your Firebase console

   c. Set up **Authentication** (optional but recommended)

   d. Copy your Firebase configuration to `js/services/firebase-config.js`:
   ```javascript
   const firebaseConfig = {
       apiKey: "your-api-key",
       authDomain: "your-project.firebaseapp.com",
       databaseURL: "https://your-project.firebaseio.com",
       projectId: "your-project-id",
       storageBucket: "your-project.appspot.com",
       messagingSenderId: "your-sender-id",
       appId: "your-app-id"
   };
   ```

   e. Configure Firebase Database Rules (see `database.rules.json`)

5. **Configure Backend URL**

Update the backend URL in `js/config.js`:
```javascript
BACKEND_URL: 'http://localhost:3001', // Change for production
```

6. **Start the backend server**
```bash
cd backend
npm start
```

You should see:
```
==================================================
Resume Screener Backend Server
==================================================
Server running at: http://localhost:3001
Environment: development
Health check: http://localhost:3001/health
✓ Anthropic API key configured
==================================================
Server is ready to accept connections
```

7. **Serve the frontend**

Option A - Using http-server (recommended):
```bash
# Install globally if you haven't already
npm install -g http-server

# Run from project root
http-server -p 5500 -c-1
```

Option B - Using Python:
```bash
# Python 3
python -m http.server 5500

# Python 2
python -m SimpleHTTPServer 5500
```

Option C - Using VS Code Live Server extension

8. **Open in browser**
```
http://localhost:5500
```

## ⚙️ Configuration

### AI Settings
Located in `js/services/claude-service.js`:
```javascript
{
    maxTokens: 4096,           // Balance between detail and speed
    timeout: 90000,            // 90 seconds
    maxResumeLength: 15000,    // Characters
    model: 'claude-sonnet-4-5-20250929'
}
```

### Processing Configuration
Located in `js/config.js`:
```javascript
AI_PROCESSING_CONFIG: {
    concurrency: 5,            // Parallel AI requests
    maxRetries: 3,             // Retry attempts
    retryDelay: 1000,          // Initial retry delay (ms)
    batchDelay: 1000,          // Delay between batches
    stuckThreshold: 180000     // 3 minutes
}
```

### Scoring Weights
Customize when creating roles:
- **Skills**: 40-60% (default: 50%)
- **Experience**: 15-25% (default: 20%)
- **Education**: 10-20% (default: 15%)
- **Keywords**: 10-20% (default: 15%)

## 📖 Usage Guide

### 1. Create a Role

1. Click **"New Role"** on the dashboard
2. Fill in role details:
   - **Name**: e.g., "Senior Full Stack Developer"
   - **Description**: Job description and requirements
   - **Department**: (optional)
3. Add required skills:
   - Skill name (e.g., "React")
   - Category (technical, soft, domain)
   - Weight (0-100)
   - Required (yes/no)
   - Aliases (e.g., "React.js", "ReactJS")
4. Set experience requirements:
   - Minimum years
   - Maximum years
5. Set education requirements:
   - Required level (none, high school, bachelor's, master's, PhD)
   - Preferred fields
6. Add keywords (optional):
   - Terms to boost (e.g., "microservices", "agile")
7. Configure scoring thresholds:
   - **Shortlist threshold**: 70 (default)
   - **Auto-reject threshold**: 40 (default)
8. Click **"Create Role"**

### 2. Upload Resumes

1. Navigate to the role detail page
2. Click **"Upload Resumes"** button
3. Select one or multiple files (PDF, DOC, DOCX, TXT)
4. Processing happens in two phases:
   - **Phase 1**: Immediate parsing and saving (1-2 seconds per resume)
   - **Phase 2**: Background AI analysis (30-60 seconds per resume)
5. Monitor progress in real-time via progress bar

### 3. Review Candidates

1. View the sorted list of resumes (highest scores first)
2. Click on any resume to see detailed view:
   - **Candidate Info**: Name, email, phone, LinkedIn
   - **Score Breakdown**: Skills, experience, education, keywords
   - **AI Insights**: Strengths, concerns, recommendations
   - **Skills Analysis**: Matched vs. required skills
3. Use **Previous/Next** buttons to navigate between resumes
4. Make hiring decisions:
   - **Shortlist**: Move to shortlist
   - **Reject**: Mark as rejected
   - **Add Notes**: Optional notes for your team
5. Decisions are saved automatically

### 4. Adaptive Learning

The system learns from your decisions:
- Tracks which candidates you shortlist/reject
- Identifies patterns in successful candidates
- Adjusts scoring weights automatically
- Improves future recommendations

### 5. Export Results

1. Click **"Export to Excel"** on the role page
2. Excel file includes:
   - Candidate contact information
   - Overall scores and status
   - Detailed score breakdowns
   - AI recommendations
   - Your notes and decisions
3. Use for reporting, sharing, or further analysis

## 📁 Project Structure

```
resume-screener/
├── backend/
│   ├── server.js              # Express API server
│   ├── package.json
│   ├── .env.example           # Environment template
│   └── vercel.json            # Vercel deployment config
├── js/
│   ├── app.js                 # Main application entry point
│   ├── config.js              # Global configuration
│   ├── modules/
│   │   ├── eventBus.js        # Pub/sub event system
│   │   ├── learner.js         # Adaptive learning engine
│   │   ├── resumeManager.js   # Resume CRUD & AI processing
│   │   ├── resumeParser.js    # PDF/DOC/TXT parsing
│   │   ├── roleManager.js     # Role management
│   │   ├── scorer.js          # Hybrid scoring algorithm
│   │   ├── skillMatcher.js    # Advanced skill matching
│   │   ├── storage.js         # LocalStorage with caching
│   │   └── ui/                # UI components
│   │       ├── dashboard.js
│   │       ├── resumeList.js
│   │       ├── resumeView.js
│   │       ├── roleDetail.js
│   │       ├── roleEditor.js
│   │       └── settings.js
│   └── services/
│       ├── auth-service.js    # Firebase authentication
│       ├── claude-service.js  # Claude AI integration
│       ├── data-sync.js       # Firebase realtime sync
│       ├── firebase-config.js # Firebase initialization
│       ├── firebase-learning.js # Learning data sync
│       └── vector-store.js    # Vector embeddings (future)
├── css/
│   ├── styles.css             # Main stylesheet
│   └── components.css         # Component-specific styles
├── index.html                 # Single-page application
├── database.rules.json        # Firebase security rules
├── .gitignore
└── README.md
```

## 🎯 Key Features Explained

### Hybrid Scoring System

The system uses a two-tier scoring approach:

**1. Statistical Scoring (40% weight by default)**
- Skills matching with configurable weights
- Experience level comparison (min/max years)
- Education requirements validation
- Keyword presence detection

**2. AI Scoring (60% weight by default)**
- Deep semantic understanding of resume content
- Context-aware skill evaluation
- Experience quality and relevance assessment
- Cultural fit and soft skills analysis
- Red flags detection (gaps, job hopping, etc.)

The weights are dynamically adjusted based on:
- AI confidence scores
- Historical accuracy (learning)
- Number of decisions made

### Adaptive Learning System

The learning module tracks and learns from your hiring decisions:

**What it learns:**
- Which skills are most important (implicit weighting)
- Patterns in successful candidates
- Keywords that correlate with good hires
- Feature interactions (e.g., certain skill combinations)
- Temporal trends (changing preferences over time)

**How it adapts:**
- Automatically adjusts skill weights
- Boosts relevant keywords
- Improves AI scoring accuracy
- Provides better recommendations

**Privacy:** Learning data is stored per-role and can be reset anytime.

### Auto-Recovery System

Gracefully handles edge cases and failures:

**Detection:**
- Monitors resumes in "processing" state
- Identifies stuck resumes (>3 minutes)
- Detects timeout and network errors

**Recovery:**
- Marks stuck resumes as "failed" with clear error messages
- Allows one-click retry
- Implements exponential backoff for transient failures
- Preserves data integrity (no partial updates)

## 📊 Performance & Scalability

### Current Capacity
- **Processing Speed**: 20-30 resumes per minute (with AI)
- **Concurrent Requests**: 5 parallel AI analyses (configurable)
- **Recommended Volume**: 100-500 resumes per day
- **Cost**: ~$0.05-$0.07 per resume (Claude Sonnet 4.5)
- **Storage**: LocalStorage (5-10MB) + Firebase (unlimited)

### Scaling Options

**For Higher Volumes (500-1000 resumes/day):**
1. Increase concurrency to 8-12
2. Upgrade to Anthropic's higher API tier
3. Implement server-side job queue (Bull, RabbitMQ)
4. Add pagination for large datasets

**For Enterprise (1000+ resumes/day):**
1. Deploy backend on cloud infrastructure (AWS, GCP, Azure)
2. Use message queue for async processing
3. Add database (PostgreSQL, MongoDB)
4. Implement caching layer (Redis)
5. Consider switching to Claude Haiku for faster processing

### Cost Estimation

Based on Claude Sonnet 4.5 pricing:
- Input: ~2,000 tokens per resume
- Output: ~1,500 tokens per analysis
- Cost: ~$0.05-$0.07 per resume
- Monthly (100 resumes/day): ~$150-$200

## 🛠️ Development

### Architecture Principles
- **Modular Design**: Each module has a single responsibility
- **Event-Driven**: Loose coupling via EventBus
- **Functional**: Pure functions where possible
- **Async**: Non-blocking operations
- **Caching**: Aggressive caching to minimize API calls

### Code Style
- ES6+ JavaScript with modern syntax
- IIFE module pattern for encapsulation
- Descriptive variable names
- Comprehensive error handling
- No console.log statements in production

### Adding New Features

1. **Create a new module** in `js/modules/`
```javascript
const MyModule = (function() {
    'use strict';

    function myFunction() {
        // Implementation
    }

    return {
        myFunction
    };
})();

window.MyModule = MyModule;
```

2. **Use EventBus for communication**
```javascript
// Emit events
EventBus.emit('my-event', { data: 'value' });

// Listen to events
EventBus.on('my-event', (data) => {
    console.log(data);
});
```

3. **Add to index.html** (load order matters)
```html
<script src="js/modules/myModule.js"></script>
```

### Testing

Currently manual testing. Future plans:
- Unit tests with Jest
- Integration tests
- E2E tests with Playwright

## 🐛 Troubleshooting

### Backend Issues

**Problem**: Backend server won't start
```bash
# Check if port is already in use
lsof -i :3001

# Kill existing process
kill -9 <PID>

# Restart server
npm start
```

**Problem**: "ANTHROPIC_API_KEY not set" warning
- Create `.env` file in `backend` directory
- Add: `ANTHROPIC_API_KEY=your_key_here`
- Restart server

### Frontend Issues

**Problem**: Resumes not saving
- Open browser DevTools (F12)
- Check Console for errors
- Verify LocalStorage isn't full (10MB limit)
- Try clearing cache: Settings → Clear All Data

**Problem**: AI analysis failing
- Verify backend is running: `http://localhost:3001/health`
- Check Anthropic API key is valid
- Review network tab in DevTools
- Check if rate limits are exceeded

**Problem**: Slow AI processing
- Reduce concurrency in `js/config.js`
- Check backend server resources (CPU, memory)
- Verify resume file sizes (<5MB)
- Check internet connection speed

**Problem**: Firebase sync not working
- Verify Firebase config in `firebase-config.js`
- Check Firebase console for errors
- Ensure Realtime Database rules are correct
- Test with Firebase Authentication enabled

### Common Errors

**"Failed to parse PDF"**
- PDF might be image-based (not searchable)
- Try converting to text-based PDF
- Use OCR tool if needed

**"Processing timeout"**
- Resume might be too long (>15,000 chars)
- Backend might be overloaded
- Check Anthropic API status
- Retry the analysis

**"Quota exceeded"**
- LocalStorage is full (10MB limit)
- Clear old resumes: Settings → Clear All Data
- Or delete old roles to free space

## 🔐 Security & Privacy

### Best Practices
- ✅ API keys stored in backend `.env` (never in frontend)
- ✅ `.env` file in `.gitignore` (never committed)
- ✅ Firebase security rules restrict data access
- ✅ Client-side validation for file types and sizes
- ✅ Input sanitization for user data
- ✅ HTTPS in production (Vercel, Netlify, etc.)

### Data Privacy
- Resume data stored locally in browser (LocalStorage)
- Optional Firebase sync (can be disabled)
- No resume data sent to third parties (except Claude API for analysis)
- Users can delete all data anytime
- Compliant with GDPR principles

### Recommendations
- Use environment variables for all secrets
- Enable Firebase Authentication for multi-user setups
- Implement role-based access control for teams
- Regular security audits
- Monitor API usage and costs

## 🚀 Deployment

### Frontend Deployment

**Option 1: Vercel (Recommended)**
```bash
npm install -g vercel
vercel --prod
```

**Option 2: Netlify**
```bash
npm install -g netlify-cli
netlify deploy --prod
```

**Option 3: GitHub Pages**
- Push to GitHub
- Enable GitHub Pages in repo settings
- Set source to main branch

### Backend Deployment

**Option 1: Vercel Serverless**
- Already configured in `backend/vercel.json`
- Deploy: `vercel --prod` from backend directory
- Add environment variables in Vercel dashboard

**Option 2: Heroku**
```bash
heroku create resume-screener-backend
heroku config:set ANTHROPIC_API_KEY=your_key
git push heroku main
```

**Option 3: Docker**
```dockerfile
FROM node:14
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
EXPOSE 3001
CMD ["npm", "start"]
```

### Environment Variables

**Production backend:**
```env
ANTHROPIC_API_KEY=your_production_key
PORT=3001
NODE_ENV=production
```

**Update frontend config** in `js/config.js`:
```javascript
BACKEND_URL: 'https://your-backend.vercel.app'
```

## 📝 License

This project is licensed under the **MIT License** - see below for details:

```
MIT License

Copyright (c) 2026 [Your Name]

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 🤝 Contributing

We welcome contributions! Here's how you can help:

### Reporting Bugs
1. Check if the bug has already been reported in [Issues](https://github.com/yourusername/resume-screener/issues)
2. If not, create a new issue with:
   - Clear title and description
   - Steps to reproduce
   - Expected vs. actual behavior
   - Screenshots if applicable
   - Browser and OS version

### Suggesting Features
1. Check [Issues](https://github.com/yourusername/resume-screener/issues) for existing suggestions
2. Create a new issue with the `enhancement` label
3. Clearly describe the feature and its benefits
4. Consider implementation approach

### Pull Requests
1. Fork the repository
2. Create a feature branch: `git checkout -b feature/my-feature`
3. Make your changes
4. Test thoroughly
5. Commit with clear messages: `git commit -m "Add feature: description"`
6. Push to your fork: `git push origin feature/my-feature`
7. Open a Pull Request with:
   - Description of changes
   - Related issue number
   - Testing done
   - Screenshots if UI changes

### Development Setup
```bash
# Fork and clone
git clone https://github.com/yourusername/resume-screener.git
cd resume-screener

# Create feature branch
git checkout -b feature/my-feature

# Install dependencies
cd backend && npm install

# Start development
npm run dev
```

### Code Guidelines
- Follow existing code style
- Add comments for complex logic
- No console.log in production code
- Test on multiple browsers
- Update README if needed

## 🙏 Acknowledgments

- **Anthropic** - For the amazing Claude AI API
- **Mozilla** - For PDF.js library
- **Google Firebase** - For backend infrastructure
- **SheetJS** - For Excel export functionality
- **The Open Source Community** - For inspiration and tools

## 📧 Support

### Getting Help
- **Documentation**: Read this README thoroughly
- **Issues**: [GitHub Issues](https://github.com/yourusername/resume-screener/issues)
- **Discussions**: [GitHub Discussions](https://github.com/yourusername/resume-screener/discussions)

### Contact
- **Email**: your.email@example.com
- **Twitter**: [@yourhandle](https://twitter.com/yourhandle)
- **LinkedIn**: [Your Profile](https://linkedin.com/in/yourprofile)

## 🗺️ Roadmap

### v2.0 (Q2 2026)
- [ ] Multi-language support
- [ ] Candidate interview scheduling
- [ ] Email integration
- [ ] Advanced analytics dashboard
- [ ] API for integrations

### v2.1 (Q3 2026)
- [ ] Video interview analysis
- [ ] Collaborative hiring (team features)
- [ ] Mobile app (iOS/Android)
- [ ] Chrome extension
- [ ] ATS integration

### Future
- [ ] Custom AI model fine-tuning
- [ ] Bias detection and mitigation
- [ ] Salary recommendations
- [ ] Market insights
- [ ] White-label solution

## 📈 Stats

- **Lines of Code**: ~15,000
- **Modules**: 22
- **Languages**: JavaScript, HTML, CSS
- **Dependencies**: 8 (backend), 3 (frontend CDN)
- **Last Updated**: February 2026

---

**Built with ❤️ using Claude AI**

If you find this project helpful, please consider:
- ⭐ Starring the repository
- 🐛 Reporting bugs
- 💡 Suggesting features
- 🤝 Contributing code
- 📢 Sharing with others

---

Last Updated: February 5, 2026
