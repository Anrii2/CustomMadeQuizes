const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;

['questions', 'history', path.join('public', 'images')].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

app.get('/api/question-files', (req, res) => {
  try {
    const files = fs.readdirSync('questions')
      .filter(f => f.endsWith('.json'))
      .map(f => ({ filename: f, name: f.replace('.json', '') }));
    res.json(files);
  } catch (e) {
    res.json([]);
  }
});

app.get('/api/questions/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const filePath = path.join('questions', filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Fajl nije pronađen' });
  }
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: 'Greška pri čitanju fajla' });
  }
});

app.post('/api/history', (req, res) => {
  const historyPath = path.join('history', 'sessions.json');
  let sessions = [];
  if (fs.existsSync(historyPath)) {
    try { sessions = JSON.parse(fs.readFileSync(historyPath, 'utf8')); } catch (e) { sessions = []; }
  }
  const session = { id: Date.now(), timestamp: new Date().toISOString(), ...req.body };
  sessions.unshift(session);
  if (sessions.length > 500) sessions = sessions.slice(0, 500);
  fs.writeFileSync(historyPath, JSON.stringify(sessions, null, 2), 'utf8');
  res.json({ ok: true, session });
});

app.get('/api/history', (req, res) => {
  const historyPath = path.join('history', 'sessions.json');
  if (!fs.existsSync(historyPath)) return res.json([]);
  try { res.json(JSON.parse(fs.readFileSync(historyPath, 'utf8'))); } catch (e) { res.json([]); }
});

app.delete('/api/history/:id', (req, res) => {
  const historyPath = path.join('history', 'sessions.json');
  if (!fs.existsSync(historyPath)) return res.json({ ok: true });
  try {
    let sessions = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
    sessions = sessions.filter(s => s.id !== Number(req.params.id));
    fs.writeFileSync(historyPath, JSON.stringify(sessions, null, 2), 'utf8');
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Greška' });
  }
});

app.listen(PORT, () => {
  console.log('');
  console.log('  ✅  QuizMaster je pokrenut!');
  console.log(`  🌐  Otvori: http://localhost:${PORT}`);
  console.log('');
  console.log('  📁  Dodaj pitanja u folder: questions/');
  console.log('  🖼️   Dodaj slike u folder:    public/images/');
  console.log('');
});
