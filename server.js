

// Team Pulse: who is available, busy or away right now.

const path = require('node:path');
const express = require('express');
const { createStore } = require('./store');

const app = express();
const PORT = process.env.PORT || 3000;

const STATUSES = ['available', 'busy', 'away'];

const SEED = require('./data/members.seed.json').map(({ minutesAgo, ...m }) => ({
  ...m,
  updatedAt: new Date(Date.now() - minutesAgo * 60000).toISOString()
}));

const TEAMS = [...new Set(SEED.map((m) => m.team))];
const members = createStore(path.join(__dirname, 'data', 'members.json'), SEED);

app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

const byName = (a, b) => a.name.localeCompare(b.name);

// Live updates (Server-Sent Events)
const clients = new Set();

function broadcast(event, data) {
  const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) res.write(message);
}

setInterval(() => {
  for (const res of clients) res.write(': still here\n\n');
}, 25000);

// TODO 4: Open live stream
app.get('/api/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'X-Accel-Buffering': 'no'
  });

  res.flushHeaders();
  res.write('retry: 3000\n\n');

  clients.add(res);

  req.on('close', () => {
    clients.delete(res);
  });
});

// TODO 1: Get members with filters
app.get('/api/members', (req, res) => {
  const { status, team } = req.query;

  if (status && !STATUSES.includes(status)) {
    return res.status(400).json({
      error: `Invalid status. Allowed values: ${STATUSES.join(', ')}`
    });
  }

  if (team && !TEAMS.includes(team)) {
    return res.status(400).json({
      error: `Invalid team. Allowed values: ${TEAMS.join(', ')}`
    });
  }

  let list = members.all();

  if (status) {
    list = list.filter((m) => m.status === status);
  }

  if (team) {
    list = list.filter((m) => m.team === team);
  }

  res.json(list.sort(byName));
});

// TODO 2: Update member status
app.patch('/api/members/:id/status', (req, res) => {
  const { status } = req.body;
  const note = cleanText(req.body.note);

  if (!STATUSES.includes(status)) {
    return res.status(400).json({
      error: `Invalid status. Allowed values: ${STATUSES.join(', ')}`
    });
  }

  if (note.length > 80) {
    return res.status(400).json({
      error: 'Note must be 80 characters or less.'
    });
  }

  const list = members.all();
  const member = list.find((m) => String(m.id) === req.params.id);

  if (!member) {
    return res.status(404).json({
      error: 'Member not found.'
    });
  }

  member.status = status;
  member.note = note;
  member.updatedAt = new Date().toISOString();

  members.save(list);

  broadcast('status', member);

  res.json(member);
});

// TODO 3: Summary counts
app.get('/api/summary', (req, res) => {
  const list = members.all();

  const summary = {
    total: list.length,
    available: list.filter((m) => m.status === 'available').length,
    busy: list.filter((m) => m.status === 'busy').length,
    away: list.filter((m) => m.status === 'away').length,

    teams: TEAMS.map((team) => {
      const teamMembers = list.filter((m) => m.team === team);

      return {
        team,
        available: teamMembers.filter(
          (m) => m.status === 'available'
        ).length,
        total: teamMembers.length
      };
    })
  };

  res.json(summary);
});

app.use('/api', (req, res) => {
  res.status(404).json({
    error: 'There is no API route at this address.'
  });
});

app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;

  if (status >= 500) console.error(err);

  res.status(status).json({
    error: status >= 500
      ? 'Something went wrong on the server.'
      : err.message
  });
});

app.listen(PORT, () => {
  console.log(`Team Pulse is running at http://localhost:${PORT}`);
});
