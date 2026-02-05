# Resume Screener Backend

Simple Express.js backend to securely proxy Claude API calls.

## 🚀 Quick Start (Local Development)

### 1. Install Dependencies

```bash
cd backend
npm install
```

### 2. Start the Server

```bash
npm start
```

The server will run on `http://localhost:3001`

### 3. Test the Backend

Open a new terminal and test:

```bash
curl http://localhost:3001/health
```

You should see: `{"status":"ok","timestamp":"..."}`

### 4. Use in Your App

Your frontend is already configured to use `http://localhost:3001/api/claude`

Just open `index.html` in your browser and the Claude AI features will work!

---

## 📦 Deployment Options

### Option 1: Vercel (Easiest - Free)

1. Install Vercel CLI:
```bash
npm install -g vercel
```

2. Deploy:
```bash
cd backend
vercel
```

3. Set environment variable:
```bash
vercel env add ANTHROPIC_API_KEY
# Paste your API key when prompted
```

4. Deploy again to use the env var:
```bash
vercel --prod
```

5. Update frontend URL in `js/config.js`:
```javascript
const CLOUD_FUNCTION_URL = 'https://your-app.vercel.app/api/claude';
```

---

### Option 2: Railway (Very Easy - Free tier)

1. Go to [railway.app](https://railway.app)
2. Click "New Project" → "Deploy from GitHub repo"
3. Select your repository
4. Add environment variable:
   - Key: `ANTHROPIC_API_KEY`
   - Value: Your API key
5. Railway will auto-detect Node.js and deploy
6. Copy the deployed URL and update frontend config

---

### Option 3: Render (Easy - Free tier)

1. Go to [render.com](https://render.com)
2. Click "New +" → "Web Service"
3. Connect your GitHub repo
4. Settings:
   - **Name**: resume-screener-backend
   - **Environment**: Node
   - **Build Command**: `cd backend && npm install`
   - **Start Command**: `cd backend && npm start`
   - **Environment Variables**:
     - `ANTHROPIC_API_KEY`: your_key_here
5. Click "Create Web Service"
6. Copy the URL and update frontend config

---

### Option 4: Heroku

1. Install Heroku CLI:
```bash
npm install -g heroku
```

2. Login and create app:
```bash
heroku login
cd backend
heroku create resume-screener-backend
```

3. Set environment variable:
```bash
heroku config:set ANTHROPIC_API_KEY=your_key_here
```

4. Deploy:
```bash
git init
git add .
git commit -m "Initial commit"
git push heroku main
```

5. Update frontend URL

---

### Option 5: Run on Your Own Server

If you have a VPS or server:

1. Copy the `backend` folder to your server
2. Install Node.js 18+
3. Install dependencies: `npm install`
4. Create systemd service or use PM2:

```bash
npm install -g pm2
pm2 start server.js --name resume-screener
pm2 save
pm2 startup
```

5. Set up Nginx reverse proxy (optional):

```nginx
server {
    listen 80;
    server_name your-domain.com;

    location / {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

---

## 🔒 Security Notes

- ✅ API key stored server-side only
- ✅ CORS enabled for frontend access
- ✅ Request validation
- ✅ Error handling
- ⚠️ For production, add rate limiting
- ⚠️ For production, add authentication (JWT, API keys, etc.)

---

## 🧪 Testing

Test the API manually:

```bash
curl -X POST http://localhost:3001/api/claude \
  -H "Content-Type: application/json" \
  -d '{
    "systemPrompt": "You are a helpful assistant.",
    "userPrompt": "Say hello!",
    "maxTokens": 100
  }'
```

---

## 📊 Monitoring

For production, consider adding:
- Logging (Winston, Pino)
- Error tracking (Sentry)
- Analytics (Plausible, Google Analytics)
- Rate limiting (express-rate-limit)

---

## 💰 Cost Estimate

- **Hosting**: Free on Vercel/Railway/Render (with limits)
- **Claude API**: ~$0.002-0.005 per resume analyzed
- **Monthly** (for 1000 resumes): ~$2-5

---

## 🐛 Troubleshooting

### "ANTHROPIC_API_KEY not set"
- Make sure `.env` file exists with your API key
- For deployed apps, set environment variable in platform settings

### "CORS error"
- The backend has CORS enabled by default
- If issues persist, check your hosting platform's network settings

### "Port already in use"
- Change port in `.env`: `PORT=3002`
- Or kill the process: `lsof -ti:3001 | xargs kill`

---

## 📝 Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `ANTHROPIC_API_KEY` | ✅ Yes | Your Claude API key |
| `PORT` | ❌ No | Server port (default: 3001) |

---

## 🎯 Next Steps

1. ✅ Start backend locally: `npm start`
2. ✅ Test in browser
3. ✅ Deploy to Vercel/Railway/Render
4. ✅ Update frontend URL in `js/config.js`
5. ✅ Test deployed version

That's it! Your app is now securely calling the Claude API through your backend.
