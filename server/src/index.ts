import express from 'express';
import cors from 'cors';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { db } from './db/index.js';

const app = express();
const PORT = 3001;
const JWT_SECRET = 'blackjack-roguelike-secret-key-2026';

app.use(cors());
app.use(express.json());

// АУТЕНТИФИКАЦИЯ
// Регистрация
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: 'Username и password обязательны' });
    }
    const existing = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (existing) {
      return res.status(409).json({ error: 'Пользователь уже существует' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const result = db.prepare(
      'INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)'
    ).run(username, passwordHash, new Date().toISOString());
    const token = jwt.sign(
      { userId: result.lastInsertRowid, username },
      JWT_SECRET,
      { expiresIn: '7d' }
    );
    res.json({ token, userId: result.lastInsertRowid, username });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Логин
app.post('/api/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user: any = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user) {
      return res.status(401).json({ error: 'Неверный username или password' });
    }
    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Неверный username или password' });
    }
    const token = jwt.sign(
      { userId: user.id, username: user.username },
      JWT_SECRET,
      { expiresIn: '7d' }
    );
    res.json({ token, userId: user.id, username: user.username });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

const authMiddleware = (req: any, res: any, next: any) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) {
    return res.status(401).json({ error: 'Не авторизован' });
  }
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: number; username: string };
    req.user = decoded;
    next();
  } catch {
    res.status(401).json({ error: 'Неверный токен' });
  }
};

// Получение текущего пользователя
app.get('/api/auth/me', authMiddleware, (req: any, res) => {
  const user: any = db.prepare(
    'SELECT id, username, created_at FROM users WHERE id = ?'
  ).get(req.user.userId);
  if (!user) {
    return res.status(404).json({ error: 'Пользователь не найден' });
  }
  res.json({ id: user.id, username: user.username, createdAt: user.created_at });
});

// Сессия

app.post('/api/sessions', authMiddleware, (req: any, res) => {
  try {
    const { bet, hpBefore, hpAfter, result, floor, runId } = req.body;
    const stmt = db.prepare(
      `INSERT INTO game_sessions (user_id, played_at, bet, hp_before, hp_after, result, floor, run_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const r = stmt.run(
      req.user.userId,
      new Date().toISOString(),
      bet, hpBefore, hpAfter, result, floor || 1, runId || null
    );

    // Начисление 1 монеты за победу
    if (result === 'playerWin' || result === 'blackjack') {
      db.prepare('UPDATE users SET coins = coins + 1 WHERE id = ?').run(req.user.userId);
    }

    const u: any = db.prepare('SELECT coins FROM users WHERE id = ?').get(req.user.userId);
    res.json({ id: r.lastInsertRowid, coins: u.coins });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

app.get('/api/sessions', authMiddleware, (req: any, res) => {
  const sessions = db.prepare(
    `SELECT * FROM game_sessions WHERE user_id = ? ORDER BY played_at DESC LIMIT 50`
  ).all(req.user.userId);
  res.json(sessions);
});

// Статистика

app.get('/api/stats', authMiddleware, (req: any, res) => {
  const sessions: any[] = db.prepare(
    'SELECT * FROM game_sessions WHERE user_id = ?'
  ).all(req.user.userId);
  const totalGames = sessions.length;
  const wins = sessions.filter(s => s.result === 'playerWin' || s.result === 'blackjack').length;
  const losses = sessions.filter(s => s.result === 'dealerWin').length;
  const pushes = sessions.filter(s => s.result === 'push').length;
  const blackjacks = sessions.filter(s => s.result === 'blackjack').length;
  res.json({
    totalGames, wins, losses, pushes, blackjacks,
    winRate: totalGames > 0 ? wins / totalGames : 0
  });
});

// Подробная статистика
app.get('/api/stats/detailed', authMiddleware, (req: any, res) => {
  try {
    const uid = req.user.userId;
    const sessions: any[] = db.prepare(
      'SELECT * FROM game_sessions WHERE user_id = ?'
    ).all(uid);
    const runs: any[] = db.prepare(
      'SELECT * FROM runs WHERE user_id = ?'
    ).all(uid);

    const wins = sessions.filter(s => s.result === 'playerWin' || s.result === 'blackjack').length;
    const losses = sessions.filter(s => s.result === 'dealerWin').length;
    const pushes = sessions.filter(s => s.result === 'push').length;
    const blackjacks = sessions.filter(s => s.result === 'blackjack').length;

    const perkUsage: Record<string, number> = {};
    runs.forEach(run => {
      try {
        const perks = JSON.parse(run.perks || '[]');
        perks.forEach((p: string) => { perkUsage[p] = (perkUsage[p] || 0) + 1; });
      } catch {}
    });

    res.json({
      games: {
        total: sessions.length,
        wins, losses, pushes, blackjacks,
        winRate: sessions.length > 0 ? (wins / sessions.length * 100).toFixed(1) : '0'
      },
      runs: {
        total: runs.length,
        completed: runs.filter(r => r.status === 'completed').length,
        failed: runs.filter(r => r.status === 'failed').length,
        completionRate: runs.length > 0
          ? (runs.filter(r => r.status === 'completed').length / runs.length * 100).toFixed(1)
          : '0'
      },
      perks: {
        totalUsed: Object.values(perkUsage).reduce((a: number, b: number) => a + b, 0),
        usage: perkUsage
      },
      cards: { estimatedDrawn: sessions.length * 6 }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Забеги

app.post('/api/runs', authMiddleware, (req: any, res) => {
  try {
    const { currentFloor, maxFloors, hp, maxHp, perks, usedPerks, status, gamesPlayed, gamesWon } = req.body;
    const stmt = db.prepare(
      `INSERT INTO runs (user_id, started_at, current_floor, max_floors, hp, max_hp, perks, used_perks, status, games_played, games_won)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const r = stmt.run(
      req.user.userId,
      new Date().toISOString(),
      currentFloor || 1, maxFloors || 999, hp || 50, maxHp || 50,
      JSON.stringify(perks || []), JSON.stringify(usedPerks || []),
      status || 'active', gamesPlayed || 0, gamesWon || 0
    );
    res.json({ id: r.lastInsertRowid });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

app.get('/api/runs/active', authMiddleware, (req: any, res) => {
  const run: any = db.prepare(
    `SELECT * FROM runs WHERE user_id = ? AND status = 'active' ORDER BY started_at DESC LIMIT 1`
  ).get(req.user.userId);
  if (!run) {
    return res.json(null);
  }
  res.json({ ...run, perks: JSON.parse(run.perks) });
});

app.put('/api/runs/:id', authMiddleware, (req: any, res) => {
  try {
    const { currentFloor, maxFloors, hp, maxHp, perks, usedPerks, foolEffectId, moonActive, status, gamesPlayed, gamesWon } = req.body;
    db.prepare(
      `UPDATE runs SET current_floor=?, max_floors=?, hp=?, max_hp=?, perks=?, used_perks=?, fool_effect_id=?, moon_active=?, status=?, games_played=?, games_won=?
       WHERE id=? AND user_id=?`
    ).run(
      currentFloor || 1, maxFloors || 999, hp || 50, maxHp || 50,
      JSON.stringify(perks || []), JSON.stringify(usedPerks || []),
      foolEffectId || null, moonActive ? 1 : 0,
      status || 'active', gamesPlayed || 0, gamesWon || 0,
      req.params.id, req.user.userId
    );
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Настройки

app.get('/api/settings', authMiddleware, (req: any, res) => {
  try {
    const user: any = db.prepare(
      'SELECT show_logout_warning FROM users WHERE id = ?'
    ).get(req.user.userId);
    if (!user) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }
    res.json({ showLogoutWarning: user.show_logout_warning === 1 });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

app.put('/api/settings', authMiddleware, (req: any, res) => {
  try {
    const { showLogoutWarning } = req.body;
    if (typeof showLogoutWarning !== 'boolean') {
      return res.status(400).json({ error: 'showLogoutWarning должен быть boolean' });
    }
    db.prepare(
      'UPDATE users SET show_logout_warning = ? WHERE id = ?'
    ).run(showLogoutWarning ? 1 : 0, req.user.userId);
    res.json({ success: true, showLogoutWarning });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Монеты и скины

app.get('/api/user', authMiddleware, (req: any, res) => {
  try {
    const user: any = db.prepare(
      'SELECT id, username, coins, owned_skins, active_skin FROM users WHERE id = ?'
    ).get(req.user.userId);
    if (!user) {
      return res.status(404).json({ error: 'Пользователь не найден' });
    }
    res.json({
      ...user,
      ownedSkins: JSON.parse(user.owned_skins),
      activeSkin: user.active_skin
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Магазин

app.post('/api/shop/buy', authMiddleware, (req: any, res) => {
  try {
    const { skinId } = req.body;
    const validSkins = ['default', 'red', 'gold'];
    const skinPrices: Record<string, number> = {
      'default': 0,
      'red': 20,
      'gold': 20
    };

    if (!validSkins.includes(skinId)) {
      return res.status(400).json({ error: 'Неверный скин' });
    }

    const user: any = db.prepare(
      'SELECT coins, owned_skins FROM users WHERE id = ?'
    ).get(req.user.userId);
    const ownedSkins: string[] = JSON.parse(user.owned_skins);

    if (ownedSkins.includes(skinId)) {
      return res.status(400).json({ error: 'Скин уже куплен' });
    }

    const price = skinPrices[skinId];
    if (user.coins < price) {
      return res.status(400).json({ error: 'Недостаточно монет' });
    }

    ownedSkins.push(skinId);
    db.prepare(
      'UPDATE users SET coins = ?, owned_skins = ? WHERE id = ?'
    ).run(user.coins - price, JSON.stringify(ownedSkins), req.user.userId);

    res.json({ success: true, coins: user.coins - price, ownedSkins });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

app.post('/api/shop/apply', authMiddleware, (req: any, res) => {
  try {
    const { skinId } = req.body;
    const user: any = db.prepare(
      'SELECT owned_skins FROM users WHERE id = ?'
    ).get(req.user.userId);
    const ownedSkins: string[] = JSON.parse(user.owned_skins);

    if (!ownedSkins.includes(skinId)) {
      return res.status(400).json({ error: 'Скин не куплен' });
    }

    db.prepare(
      'UPDATE users SET active_skin = ? WHERE id = ?'
    ).run(skinId, req.user.userId);

    res.json({ success: true, activeSkin: skinId });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Начало работы

app.listen(PORT, () => {
  console.log(`Сервер запущен на http://localhost:${PORT}`);
});