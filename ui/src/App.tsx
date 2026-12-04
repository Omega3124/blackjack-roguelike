import { useState, useEffect } from 'react';
import { BlackjackGame } from '../../src/core/game';
import { createRunManager } from '../../src/roguelike/run';
import { getRandomPerks, getRandomFoolEffect, getPerkById, type Perk } from '../../src/roguelike/perks';
import { calculateHandScore, isBlackjack } from '../../src/core/hand';
import { GameTable } from './components/GameTable';
import { Deck } from '../../src/core/deck';
import { TarotCard } from './components/TarotCard';
import { Login } from './components/Login';


type Screen = 'main' | 'playing' | 'results';
type Modal = 'none' | 'stats' | 'rules';

interface GameResult {
  result: string;
  payout: number;
  totalStake: number;
  playerScore: number;
  dealerScore: number;
  playerBust?: boolean;
  dealerBust?: boolean;
  hands?: {score: number,outcome: string }[];
  hpChange: number;
}

interface Stats {
  games: any;
  runs: any;
  perks: any;
  cards: any;
}

// ============================================================
// AUTH GATE
// ============================================================
function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('token'));

  const handleLogin = (t: string, u: number, n: string) => {
    localStorage.setItem('token', t);
    localStorage.setItem('userId', String(u));
    localStorage.setItem('username', n);
    setToken(t);
  };

  const handleLogout = () => {
    localStorage.clear();
    setToken(null);
  };

  if (!token) return <Login onLogin={handleLogin} />;
  return <Game key={token} token={token} onLogout={handleLogout} />;
}

// ============================================================
// GAME
// ============================================================
function Game({ token, onLogout }: { token: string; onLogout: () => void }) {
  const [screen, setScreen] = useState<Screen>('main');
  const [modal, setModal] = useState<Modal>('none');
  const [lastResult, setLastResult] = useState<GameResult | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);

  const [game, setGame] = useState<BlackjackGame | null>(null);
  const [runManager] = useState(() => createRunManager());
  const [message, setMessage] = useState('Начните новый забег!');
  const [, forceUpdate] = useState(0);

  const [showPerkSelection, setShowPerkSelection] = useState(false);
  const [availablePerks, setAvailablePerks] = useState<Perk[]>([]);
  const [currentBet, setCurrentBet] = useState(10);
  const [isDealerPlaying, setIsDealerPlaying] = useState(false);

  const [showFoolModal, setShowFoolModal] = useState(false);
  const [foolEffect, setFoolEffect] = useState<any>(null);
  const [showPerkModal, setShowPerkModal] = useState(false);
  const [pendingPerk, setPendingPerk] = useState<Perk | null>(null);

  const [runId, setRunId] = useState<number | null>(null);
  const [username] = useState<string | null>(() => localStorage.getItem('username'));

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [logoutChoice, setLogoutChoice] = useState(true);
  const [showLogoutWarning, setShowLogoutWarning] = useState(true);

  const [deck, setDeck] = useState<Deck>(() => new Deck(`run-${Date.now()}`));
  const [smallBetStreak, setSmallBetStreak] = useState(0);

  // Загрузка настроек из БД
  useEffect(() => {
    if (!token) return;
    fetch('http://localhost:3001/api/settings', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => d && setShowLogoutWarning(d.showLogoutWarning))
      .catch(() => {});
  }, [token]);

  const saveLogoutSetting = async (v: boolean) => {
    setShowLogoutWarning(v);
    try {
      await fetch('http://localhost:3001/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ showLogoutWarning: v })
      });
    } catch {}
  };

  const handleLogoutClick = () => {
    if (runManager.getCurrentFloor() <= 1 || !showLogoutWarning) return onLogout();
    setShowLogoutConfirm(true);
    setLogoutChoice(true);
  };

  const confirmLogout = () => {
    if (!logoutChoice) saveLogoutSetting(false);
    setShowLogoutConfirm(false);
    onLogout();
  };

  // ========== СОХРАНЕНИЕ В БД ==========
  const saveRunToDb = async () => {
    const rs = runManager.getState();
    const body = JSON.stringify({
      currentFloor: rs.currentFloor,
      maxFloors: 999,
      hp: rs.hp,
      maxHp: rs.maxHp,
      perks: rs.perks,
      usedPerks: rs.usedPerks,
      status: rs.status,
      gamesPlayed: rs.gamesPlayed,
      gamesWon: rs.gamesWon,
    });
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    try {
      if (runId) {
        await fetch(`http://localhost:3001/api/runs/${runId}`, { method: 'PUT', headers, body });
      } else {
        const r = await fetch('http://localhost:3001/api/runs', { method: 'POST', headers, body });
        if (r.ok) { const d = await r.json(); setRunId(d.id); }
      }
    } catch (e) { console.error(e); }
  };

  const saveGameSession = async (result: string, hpB: number, hpA: number, bet: number, floor: number) => {
    try {
      await fetch('http://localhost:3001/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ bet, hpBefore: hpB, hpAfter: hpA, result, floor, runId })
      });
    } catch (e) { console.error(e); }
  };

  const loadStats = async () => {
    try {
      const r = await fetch('http://localhost:3001/api/stats/detailed', { headers: { Authorization: `Bearer ${token}` } });
      if (r.ok) { setStats(await r.json()); setModal('stats'); }
    } catch (e) { console.error(e); }
  };

  // ========== ЗАБЕГ ==========
  const startNewRun = () => {
    runManager.startNewRun();
    setDeck(new Deck(`run-${Date.now()}`));
    setRunId(null);
    setCurrentBet(10);
    setSmallBetStreak(0);
    setMessage('Забег начат! Выберите ставку HP.');
    saveRunToDb();
    forceUpdate(n => n + 1);
  };

  const startGame = (bet: number) => {
    const hp = runManager.getHp();
    const actualBet = Math.min(bet, hp);
    if (bet <= 0 || bet > hp) return setMessage('Некорректная ставка');
    setCurrentBet(bet);
    const ng = new BlackjackGame(`game-${Date.now()}`, deck);

    ng.setDealerDifficulty(runManager.getCurrentFloor());

    if (runManager.isMoonActive()) { ng.activateMoon(); runManager.setMoonActive(false); }
    if (runManager.getPerks().includes('the_magician') && !runManager.isPerkUsed('the_magician')) { ng.activateMagician(); }
    
    ng.startGame(bet, hp, runManager.getPerks());

    const fid = runManager.getFoolEffect();
    if (fid) { ng.applyFoolEffect(fid); runManager.setFoolEffect(null); }

    ng.deal();
    const st = ng.getState();
    if (st.state === 'gameOver') {
      setGame(ng);
      setScreen('playing');
      setMessage(st.result === 'blackjack' ? 'BLACKJACK!' : 
                st.result === 'playerWin' ? 'Удача Шута!' :
                st.result === 'push' ? 'Ничья!' : 'Дилер с блэкджеком!');
      forceUpdate(n => n + 1);
      setTimeout(() => showGameResults(ng, st), 2000);
      return;
    }
    ng.playerTurn();
    setGame(ng);
    setScreen('playing');
    setMessage('Ваш ход!');
    forceUpdate(n => n + 1);
  };

<<<<<<< HEAD
  // ----------- ДЕЙСТВИЯ ----------
=======
  // ========== ДЕЙСТВИЯ ==========
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
  const handleAction = (action: 'hit' | 'stand' | 'double' | 'split' | 'insurance' | 'reroll' | 'wheel') => {
    if (!game) return;
    try {
      if (action === 'reroll') {
        if (game.reroll()) {
          runManager.usePerk('death');
          setMessage('Карты пересданы!');
          saveRunToDb();
          forceUpdate(n => n + 1);
        } else setMessage('Ошибка: пересдача недоступна');
        return;
      }
      if (action === 'wheel') {
        if (game.wheel()) {
          runManager.usePerk('the_wheel');
          setMessage('Карты заменены!');
          saveRunToDb();
          forceUpdate(n => n + 1);
        } else setMessage('Ошибка: Колесо недоступно');
        return;
      }
      if (action === 'double') {
        const sc = getPlayerScore();
        if (sc >= 17 && !window.confirm(`Double на ${sc}? Рискованно!`)) return;
      }
      switch (action) {
        case 'hit': game.hit(); break;
        case 'stand': game.stand(); break;
        case 'double': game.double(); break;
        case 'split': game.split(); break;
        case 'insurance': game.insurance(); break;
      }
      const st = game.getState();
      if (st.state === 'gameOver') {
        showGameResults(game, st);
      } else if (st.state === 'dealerTurn') {
        setIsDealerPlaying(true);
        setMessage('Ход дилера...');
        forceUpdate(n => n + 1);
        setTimeout(() => dealerPlayStep(game), 800);
      } else {
        setMessage('Ваш ход!');
        forceUpdate(n => n + 1);
      }
    } catch (e) {
      setMessage(`Ошибка: ${(e as Error).message}`);
    }
  };

  const dealerPlayStep = (g: BlackjackGame) => {
    const st = g.getState();
    if (st.state === 'gameOver') {
      forceUpdate(n => n + 1);
      setTimeout(() => showGameResults(g, st), 700);
      return;
    }
    if (st.state === 'dealerTurn') {
      g.dealerDrawOne();

      forceUpdate(n => n + 1);
      const n = g.getState();
      if (n.state === 'gameOver') {
        setTimeout(() => showGameResults(g, n), 700);
      } else {
        setTimeout(() => dealerPlayStep(g), 500);
      }
    }
  };

  const showGameResults = (g: BlackjackGame, st: any) => {
    const payout = g.getPayout();
    const totalStake = g.getTotalStake();
    let hpChange = payout - totalStake;
    const pScores = st.playerHands.map((h: any[]) => calculateHandScore(h).total);
    const dScore = calculateHandScore(st.dealerHand).total;
    const allBust = pScores.every((s: number) => s > 21);
    const dealerBust = dScore > 21;

    if (g.isTowerApplied() && !runManager.isPerkUsed('the_tower')) {
      runManager.usePerk('the_tower');
    }
    if (dealerBust && g.hasPerk('the_sun') && !runManager.isPerkUsed('the_sun')) {
      runManager.usePerk('the_sun');
      runManager.increaseMaxHp(5);
    }
    if (st.result === 'dealerWin' && g.hasPerk('justice') && hpChange < 0) {
      hpChange = Math.min(hpChange + 5, 0);
    }
    if (g.isHangedManUsed() && !runManager.isPerkUsed('the_hanged_man')) {
      runManager.usePerk('the_hanged_man');
    }
    const foolEffect = g.getFoolEffectId();
    if (foolEffect === 'fool_heal') {
      runManager.heal(10);
      setMessage('Исцеление: +10 HP.');
    } else if (foolEffect === 'fool_curse') {
      hpChange -= 10;
      setMessage('Проклятие: -10 HP.');
    } else if (foolEffect === 'fool_max_hp') {
      runManager.heal(10);
      setMessage('Стойкость: +10 HP.');
    } else if (foolEffect === 'fool_free_bet' && hpChange < 0) {
      hpChange = 0;
      setMessage('Бесплатная игра: HP не потеряно.');
    }
    if (g.getFoolEffectId()) {
      runManager.removePerk('the_fool');
      runManager.setFoolEffect(null);
    }
    if (g.isMagicianActive() && !runManager.isPerkUsed('the_magician')) {
      runManager.usePerk('the_magician');
      runManager.removePerk('the_magician');
    }

    const handsInfo = st.playerHands.map((h: any[], i: number) => {
      const score = pScores[i];
      const bj = h.length === 2 && score === 21;
      let outcome: string;
      if (score > 21) outcome = 'bust';
      else if (bj && st.result === 'blackjack') outcome = 'blackjack';
      else if (score > dScore || dealerBust) outcome = 'win';
      else if (score < dScore) outcome = 'lose';
      else outcome = 'push';
      return { score, outcome };
    });

<<<<<<< HEAD
    // ириски, получаешь хп процентарно зависящее от славки
    const hp = runManager.getHp();
    const riskRatio = hp > 0 ? totalStake / hp : 0;
    const isWin = st.result === 'playerWin' || st.result === 'blackjack';

    if (isWin) {
      let bonus = 0;
      if (riskRatio >= 0.8) bonus = 20;
      else if (riskRatio >= 0.5) bonus = 10;
      else if (riskRatio >= 0.3) bonus = 5;
      bonus = Math.min(bonus, 20);
  
      const maxHpBefore = runManager.getMaxHp();
      runManager.increaseMaxHp(bonus);
      const actualGain = runManager.getMaxHp() - maxHpBefore;
  
      if (actualGain > 0) {
        setMessage(prev => `${prev} |  Риск вознаграждён! +${actualGain} макс. HP`);
      }
      setSmallBetStreak(0);
=======
    // Риски
    const maxHp = runManager.getMaxHp();
    const hp = runManager.getHp();
    const riskRatio = maxHp > 0 ? totalStake / maxHp : 0;
    const isWin = st.result === 'playerWin' || st.result === 'blackjack';
    const isRich = hp > maxHp * 0.5;

    if (isWin) {
      if (riskRatio >= 0.5) {
        runManager.increaseMaxHp(5);
        setMessage(prev => `${prev} | Риск вознаграждён. +5 макс. HP`);
      }
      setSmallBetStreak(0);
    } else {
      if (riskRatio <= 0.2 && isRich) {
        const newStreak = smallBetStreak + 1;
        setSmallBetStreak(newStreak);
        if (newStreak >= 2) {
          runManager.decreaseMaxHp(5);
          setSmallBetStreak(0);
          setMessage(prev => `${prev} | 2 осторожные игры. -5 макс. HP`);
        } else {
          setMessage(prev => `${prev} | Осторожная игра ${newStreak}/2`);
        }
      } else {
        setSmallBetStreak(0);
      }
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
    }

    const hpBefore = runManager.getHp();
    runManager.updateHp(hpChange);
    saveGameSession(st.result, hpBefore, runManager.getHp(), currentBet, runManager.getCurrentFloor());
    saveRunToDb();
    if (currentBet > runManager.getHp()) {
      setCurrentBet(runManager.getHp());
    }
    setLastResult({
      result: st.result, payout, totalStake,
      playerScore: pScores[0], dealerScore: dScore,
      playerBust: allBust, dealerBust,
      hands: handsInfo,
      hpChange: hpChange
    });
    setIsDealerPlaying(false);
    setGame(null);
    setScreen('results');
    forceUpdate(n => n + 1);
  };

  const continueAfterGame = () => {
    if (!runManager.isRunActive() || runManager.getHp() <= 0) {
      runManager.getState().status = 'failed';
      saveRunToDb();
      setScreen('main');
      return;
    }
    runManager.advanceFloor();

    if (currentBet > runManager.getHp()) {
      setCurrentBet(runManager.getHp());
    }

    if (runManager.isNewLocation()) {
      runManager.onNewLocation();
      setSmallBetStreak(0);
      setMessage(`Локация ${runManager.getCurrentLocation()}! +10 HP, перки сброшены. Выберите карту таро.`);
      setAvailablePerks(getRandomPerks(3));
      setShowPerkSelection(true);
    } else {
      setMessage(`Этаж ${runManager.getCurrentFloor()}! Начинайте игру.`);
    }
    saveRunToDb();
    setScreen('main');
  };

  const selectPerk = (perk: Perk) => {
<<<<<<< HEAD

=======
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
    if (perk.id === 'the_fool') {
      const e = getRandomFoolEffect();
      setFoolEffect(e);
      setShowFoolModal(true);
      runManager.setFoolEffect(e.id);
      runManager.addPerk(perk.id);
      setShowPerkSelection(false);
<<<<<<< HEAD
      setMessage(`Шут: ${e.name} (${e.description})`);
      saveRunToDb();
      return forceUpdate(n => n + 1);
    }
=======

  
      if (e.id === 'fool_heal') {
        runManager.heal(10);
        setMessage(`Шут: ${e.name}! +10 HP`);
      } else if (e.id === 'fool_max_hp') {
        runManager.increaseMaxHp(10);
        setMessage(`Шут: ${e.name}! +10 к макс. HP`);
      } else if (e.id === 'fool_curse') {
        runManager.heal(-10)
        setMessage(`Шут: ${e.name}! -10 HP после следующей игры`);
      } else {
        setMessage(`Шут: ${e.name} (${e.description})`);
      }

      saveRunToDb();
      return forceUpdate(n => n + 1);
    } 
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1


    if (perk.id === 'the_magician') {
      runManager.addPerk(perk.id);
      setShowPerkSelection(false);
      setMessage('Маг: скрытая карта дилера будет показана!');
      saveRunToDb();
      return forceUpdate(n => n + 1);
    }

    if (perk.id === 'the_moon') {
      runManager.setMoonActive(true);
      runManager.addPerk(perk.id);
      setShowPerkSelection(false);
      setMessage('Луна: следующая ставка ×2!');
      saveRunToDb();
      return forceUpdate(n => n + 1);
    }

    runManager.addPerk(perk.id);
    setShowPerkSelection(false);
    setMessage(`Перк "${perk.name}" добавлен!`);
    saveRunToDb();
    forceUpdate(n => n + 1);
  };

const choosePerk = (perk: Perk) => {
  setPendingPerk(perk);
  setShowPerkModal(true);
};

const confirmPerk = () => {
  if (!pendingPerk) return;
  selectPerk(pendingPerk);
  setShowPerkModal(false);
  setPendingPerk(null);
};

const cancelPerk = () => {
  setShowPerkModal(false);
  setPendingPerk(null);
};

<<<<<<< HEAD
  // ---------- РЕНДЕР -----------
=======
  // ========== РЕНДЕР ==========
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
  const st = game?.getState();
  const rs = runManager.getState();

  const getPlayerScore = () => {
    if (!st) return 0;
    if (st.state === 'playerTurn') {
      return calculateHandScore(st.playerHands[st.currentHandIndex]).total;
    }
    if (st.state === 'dealerTurn' || st.state === 'gameOver') {
      return calculateHandScore(st.playerHands[0]).total;
    }
    return 0;
  };

  const getDealerVisibleScore = () => {
    if (!st) return 0;
    if (st.state === 'playerTurn') {
      const c = st.dealerVisibleCard;
      return c.rank === 'A' ? 11 : ['K', 'Q', 'J'].includes(c.rank) ? 10 : parseInt(c.rank);
    }
    if (st.state === 'dealerTurn' || st.state === 'gameOver') {
      return calculateHandScore(st.dealerHand).total;
    }
    return 0;
  };

  const getPerkName = (id: string) => {
    const perk = getPerkById(id);
    return perk ? perk.name : id;
  };

  const formatCard = (card: { rank: string; suit: string }): string => {
    const rankMap: Record<string, string> = {
      'A': 'Туз',
      'J': 'J', 'Q': 'Q', 'K': 'K'
    };
    const suitMap: Record<string, string> = {
      'hearts': 'черви',
      'diamonds': 'бубны',
      'clubs': 'трефы',
      'spades': 'пики'
    };
    const rank = rankMap[card.rank] ?? card.rank;
    const suit = suitMap[card.suit] ?? card.suit;
    return `${rank} ${suit}`;
  };

<<<<<<< HEAD
  // ------------ ЭКРАН РЕЗУЛЬТАТОВ -------------
=======
  // ========== ЭКРАН РЕЗУЛЬТАТОВ ==========
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
  if (screen === 'results' && lastResult) {
    const isBust = lastResult.playerBust;
    const title = isBust ? 'BUST!' :
                  lastResult.result === 'blackjack' ? 'BLACKJACK!' :
                  lastResult.result === 'playerWin' ? 'Победа' :
                  lastResult.result === 'push' ? 'Ничья' : 'Проигрыш';

    return (
      <div style={{ width: '800px', height: '100vh', margin: '0 auto', background: '#1a1a2e', color: 'white',
        fontFamily: 'Arial',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        justifyContent: 'center',
        alignItems: 'center',
        position: 'relative'
      }}>
        <div style={{ background: '#16213e', padding: '40px', borderRadius: '20px', textAlign: 'center', maxWidth: '500px', width: '100%' }}>
          <h1 style={{ fontSize: '48px', marginBottom: '20px' }}>{title}</h1>
          <div style={{ marginBottom: '30px', fontSize: '20px' }}>
            {lastResult.hands && lastResult.hands.length > 1 ? (
              <div style={{ display: 'flex', gap: '20px', justifyContent: 'center', marginBottom: '15px' }}>
                {lastResult.hands.map((h, i) => (
                  <div key={i} style={{
                    background: '#0f3460', padding: '12px 16px', borderRadius: '10px', minWidth: '110px'
                  }}>
                    <div style={{ color: '#a0a0a0', fontSize: '13px' }}>Рука {i + 1}</div>
                    <div style={{ fontSize: '26px', fontWeight: 'bold', color: '#4CAF50' }}>{h.score}</div>
                    <div style={{
                      fontSize: '13px', fontWeight: 'bold',
                      color: h.outcome === 'win' || h.outcome === 'blackjack' ? '#4CAF50'
                          : h.outcome === 'push' ? '#f39c12' : '#e74c3c'
                    }}>
                      {h.outcome === 'win' ? 'Победа'
                      : h.outcome === 'blackjack' ? 'Blackjack!'
                      : h.outcome === 'push' ? 'Ничья'
                      : h.outcome === 'bust' ? 'Bust' : 'Проигрыш'}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ marginBottom: '15px' }}>
                <div style={{ color: '#a0a0a0' }}>Ваш счёт:</div>
                <div style={{ fontSize: '32px', fontWeight: 'bold', color: isBust ? '#e74c3c' : '#4CAF50' }}>
                  {lastResult.playerScore}{isBust && ' (перебор)'}
                </div>
              </div>
            )}
            <div>
              <div style={{ color: '#a0a0a0' }}>Счёт дилера:</div>
              <div style={{ fontSize: '32px', fontWeight: 'bold', color: isBust ? '#555' : '#e74c3c' }}>
                {lastResult.dealerScore}
              </div>
            </div>
          </div>
          <div style={{ background: '#0f3460', padding: '20px', borderRadius: '10px', marginBottom: '30px' }}>
            <div style={{ fontSize: '18px', marginBottom: '10px' }}>Ставка: {lastResult.totalStake} HP</div>
            <div style={{ fontSize: '18px', marginBottom: '10px' }}>Выплата: {lastResult.payout} HP</div>
            <div style={{ fontSize: '24px', fontWeight: 'bold', color: lastResult.hpChange >= 0 ? '#4CAF50' : '#e74c3c' }}>
              Изменение HP: {lastResult.hpChange >= 0 ? '+' : ''}{lastResult.hpChange}
            </div>
          </div>
          <div style={{ fontSize: '20px', marginBottom: '30px' }}>HP: {rs.hp}/{rs.maxHp}</div>
          <button onClick={continueAfterGame} style={{ padding: '15px 40px', fontSize: '20px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: '10px', cursor: 'pointer', fontWeight: 'bold' }}>Продолжить</button>
        </div>
      </div>
    );
  }

<<<<<<< HEAD
  // ----------- ГЛАВНЫЙ / ИГРА -----------
=======
  // ========== ГЛАВНЫЙ / ИГРА ==========
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
  return (
    <div style={{ width: '800px', height: '100vh', margin: '0 auto', background: '#1a1a2e', color: 'white', fontFamily: 'Arial', display: 'flex', flexDirection: 'column', overflow: 'hidden', position: 'relative' }}>
      <div style={{ flex: 1, padding: '20px', overflow: 'hidden' }}>
        <h1 style={{ textAlign: 'center', fontSize: '28px', margin: '5px 0' }}>Blackjack Roguelike</h1>

        {/* Кнопки навигации */}
        <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', marginBottom: '15px' }}>
          <button onClick={loadStats} style={navBtn('#3498db')}>Статистика</button>
          <button onClick={() => setModal('rules')} style={navBtn('#9b59b6')}>Правила</button>
        </div>

        {/* Статус */}
        <div style={{ marginBottom: '10px', padding: '8px 12px', background: '#16213e', borderRadius: '10px', textAlign: 'center' }}>
          <div style={{ fontSize: '20px', marginBottom: '4px' }}>❤️ HP: <strong>{rs.hp}/{rs.maxHp}</strong></div>
          <div style={{ fontSize: '13px', color: '#a0a0a0', lineHeight: '1.3' }}>
            Локация {runManager.getCurrentLocation()} · Этаж {rs.currentFloor} | Сложность: {rs.currentFloor <= 5 ? '🟢' : rs.currentFloor <= 10 ? '🟡' : rs.currentFloor <= 15 ? '🟠' : '🔴'}
          </div>
          {rs.perks.length > 0 && (
            <div style={{ fontSize: '12px', marginTop: '4px', color: '#f39c12', wordWrap: 'break-word', overflowWrap: 'break-word' }}>
              Перки: {rs.perks.map(getPerkName).join(', ')}
            </div>
          )}
          {rs.foolEffectId && <div style={{ fontSize: '11px', marginTop: '2px', color: '#e91e63' }}>Эффект Шута активен</div>}
          {rs.moonActive && <div style={{ fontSize: '11px', marginTop: '2px', color: '#9b59b6' }}>Следующая ставка ×2</div>}
        </div>
        {smallBetStreak > 0 && (
          <div style={{ fontSize: '11px', marginTop: '2px', color: '#e67e22' }}>
            ⚠️ Серия малых ставок: {smallBetStreak}/2
          </div>
        )}
        {screen === 'main' && !runManager.isRunActive() && (
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '28px', marginBottom: '20px' }}>Забег провален</div>
            <div style={{ fontSize: '16px', color: '#a0a0a0', marginBottom: '20px' }}>
              Вы достигли этажа {rs.currentFloor} и выиграли {rs.gamesWon} игр!
            </div>
            <button onClick={startNewRun} style={{ padding: '15px 30px', fontSize: '20px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: '5px', cursor: 'pointer' }}>Новый забег</button>
          </div>
        )}

        {screen === 'main' && runManager.isRunActive() && !game && (
          <div style={{ textAlign: 'center', padding: '20px' }}>
            <div style={{ fontSize: '20px', marginBottom: '15px' }}>Ставка: <strong style={{ color: '#f39c12' }}>{currentBet} HP</strong></div>
            
<<<<<<< HEAD
            {/* при 5 хп нет софтлока */}
=======
            {/* ✅ Ползунок или квадрат */}
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
            {runManager.getHp() > 5 ? (
              <>
                <input 
                  type="range" 
                  min={5} 
                  max={runManager.getHp()} 
                  step={5} 
                  value={currentBet} 
                  onChange={e => setCurrentBet(Math.min(Number(e.target.value), runManager.getHp()))} 
                  style={{ width: '80%', maxWidth: '400px', cursor: 'pointer' }} 
                />
                <div style={{ display: 'flex', justifyContent: 'space-between', maxWidth: '420px', margin: '10px auto 0', fontSize: '12px', color: '#a0a0a0' }}>
                  <span>5 HP</span>
                  <span>{runManager.getHp()} HP</span>
                </div>
              </>
            ) : (
              <div style={{ 
                width: '20px', 
                height: '20px', 
                background: '#f39c12', 
                borderRadius: '4px', 
                margin: '10px auto',
                border: '2px solid #e67e22'
              }} />
            )}
            
            <button onClick={() => startGame(currentBet)} style={{ marginTop: '20px', padding: '15px 40px', fontSize: '20px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: '10px', cursor: 'pointer', fontWeight: 'bold' }}>
              Начать игру ({currentBet} HP)
            </button>
            
            {runManager.isMoonActive() && <div style={{ marginTop: '15px', padding: '10px', background: '#9b59b6', borderRadius: '8px' }}>Реальная ставка: {currentBet * 2} HP</div>}
<<<<<<< HEAD
              {currentBet / runManager.getHp() >= 0.8 && (
                <div style={{ marginTop: '10px', padding: '10px', background: '#e74c3c', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold' }}>ALL-IN! При победе +20 к макс. HP</div>
              )}
              {currentBet / runManager.getHp() >= 0.5 && currentBet / runManager.getHp() < 0.8 && (
                <div style={{ marginTop: '10px', padding: '10px', background: '#e67e22', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold' }}>Большой риск - большой куш! При победе +10 к макс. HP</div>
              )}
              {currentBet / runManager.getHp() >= 0.3 && currentBet / runManager.getHp() < 0.5 && (
                <div style={{ marginTop: '10px', padding: '10px', background: '#f39c12', borderRadius: '8px', fontSize: '14px' }}>Хорошая ставка! При победе +5 к макс. HP</div>
              )}
              {currentBet / runManager.getHp() <= 0.2 && runManager.getHp() > runManager.getMaxHp() * 0.5 && (
                <div style={{ marginTop: '10px', padding: '10px', background: '#95a5a6', borderRadius: '8px', fontSize: '14px' }}>Осторожная ставка. 2 проигрыша подряд = -10 макс. HP</div>
              )}
              </div>
            )}
=======
            {currentBet / runManager.getHp() >= 0.5 && (
              <div style={{ marginTop: '10px', padding: '10px', background: '#e74c3c', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold' }}>
                Ва-банк! При победе +5 к макс. HP
              </div>
            )}
            {currentBet / runManager.getHp() <= 0.2 && runManager.getHp() > runManager.getMaxHp() * 0.5 && (
              <div style={{ marginTop: '10px', padding: '10px', background: '#95a5a6', borderRadius: '8px', fontSize: '14px' }}>
                Осторожная ставка. 2 проигрыша подряд = -5 макс. HP
              </div>
            )}
          </div>
        )}
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1

        {screen === 'playing' && game && st && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-around', marginBottom: '15px', padding: '10px', background: '#16213e', borderRadius: '10px' }}>
              <div style={{ textAlign: 'center' }}>
                <div style={{ color: '#a0a0a0', fontSize: '14px' }}>Дилер:</div>
                <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#e74c3c' }}>
                  {st.state === 'playerTurn' ? `${getDealerVisibleScore()} + ?` : getDealerVisibleScore()}
                </div>
                {game.isMagicianActive() && st.state === 'playerTurn' && game.getDealerHiddenCard() && (
                  <div style={{ fontSize: '12px', color: '#3498db', marginTop: '4px' }}>
                    Скрытая: {formatCard(game.getDealerHiddenCard()!)}
                  </div>
                )}

                {game.isTowerApplied() && <div style={{ fontSize: '12px', color: '#f39c12' }}>Башня сработала</div>}
                {game.isHangedManUsed() && <div style={{ fontSize: '12px', color: '#9b59b6' }}>Повешенный использован</div>}
              </div>
              <div style={{ textAlign: 'center' }}>
                <div style={{ color: '#a0a0a0', fontSize: '14px' }}>Игрок:</div>
                <div style={{ fontSize: '24px', fontWeight: 'bold', color: '#4CAF50' }}>{getPlayerScore()}</div>
              </div>
            </div>
            <GameTable state={st} deckRemaining={game.getDeckRemaining()} />
            <div style={{ marginBottom: '15px', padding: '10px', background: '#fff3cd', borderRadius: '10px', textAlign: 'center', color: '#856404', fontSize: '18px', fontWeight: 'bold' }}>{message}</div>
            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
              {st.state === 'playerTurn' && !isDealerPlaying && (<>
                <button onClick={() => handleAction('hit')} style={buttonStyle}>Hit</button>
                <button onClick={() => handleAction('stand')} style={buttonStyle}>Stand</button>
                {st.playerHands[st.currentHandIndex].length === 2 && (<>
                  <button onClick={() => handleAction('double')} style={buttonStyle}>Double</button>
                  {st.playerHands[st.currentHandIndex][0].rank === st.playerHands[st.currentHandIndex][1].rank && <button onClick={() => handleAction('split')} style={buttonStyle}>Split</button>}
                </>)}
                {st.insuranceAvailable && st.insuranceBet === 0 && <button onClick={() => handleAction('insurance')} style={buttonStyle}>Insurance</button>}
<<<<<<< HEAD
                {game.hasPerk('death') && !runManager.isPerkUsed('death') && <button onClick={() => handleAction('reroll')} style={{ ...buttonStyle, background: '#9b59b6' }}>Пересдать</button>}
                {game.hasPerk('the_wheel') && !runManager.isPerkUsed('the_wheel') && <button onClick={() => handleAction('wheel')} style={{ ...buttonStyle, background: '#f39c12' }}>Колесо</button>}
=======
                {game.hasPerk('death') && !runManager.isPerkUsed('death') && <button onClick={() => handleAction('reroll')} style={{ ...buttonStyle, background: '#9b59b6' }}>💀 Пересдать</button>}
                {game.hasPerk('the_wheel') && !runManager.isPerkUsed('the_wheel') && <button onClick={() => handleAction('wheel')} style={{ ...buttonStyle, background: '#f39c12' }}>🎡 Колесо</button>}
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
              </>)}
            </div>
          </div>
        )}

        {/* Модалки */}
        {showPerkSelection && (
          <div style={overlay}>
            <div style={{ background: '#16213e', padding: '40px', borderRadius: '20px', textAlign: 'center' }}>
              <h2 style={{ marginBottom: '20px' }}>Выберите карту таро:</h2>
              <div style={{ display: 'flex', gap: '20px', justifyContent: 'center' }}>
                {availablePerks.map(perk => (
                  <TarotCard key={perk.id} perk={perk} onClick={() => choosePerk(perk)} />
                ))}
              </div>
            </div>
          </div>
        )}

        {showFoolModal && foolEffect && (
          <div style={overlay}>
            <div style={{ background: '#16213e', padding: '40px', borderRadius: '20px', textAlign: 'center', maxWidth: '400px', border: '3px solid #e91e63' }}>
              <img
                src={`/tarot/${foolEffect.id}.png`}
                alt={foolEffect.name}
                style={{ width: '120px', height: '180px', objectFit: 'cover', marginBottom: '20px', borderRadius: '8px' }}
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
              />
              <h2 style={{ color: '#e91e63', marginBottom: '15px' }}>🃏 Шут</h2>
              <div style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '10px' }}>{foolEffect.name}</div>
              <div style={{ fontSize: '18px', color: '#a0a0a0', marginBottom: '30px' }}>{foolEffect.description}</div>
              <button onClick={() => setShowFoolModal(false)} style={{ padding: '12px 30px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer' }}>Понятно!</button>
            </div>
          </div>
        )}

        {showPerkModal && pendingPerk && (
          <div style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200
          }}>
            <div style={{
              background: '#16213e', padding: '36px', borderRadius: '18px',
              textAlign: 'center', maxWidth: '460px', width: '90%',
              border: '3px solid #f39c12'
            }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '18px' }}>
                <TarotCard perk={pendingPerk} width={130} />
              </div>

              <h2 style={{ color: '#f39c12', marginBottom: '8px' }}>{pendingPerk.name}</h2>
              <div style={{ fontSize: '16px', color: '#d0d0d0', marginBottom: '24px', fontStyle: 'italic' }}>
                {pendingPerk.description}
              </div>

              <div style={{ display: 'flex', gap: '16px', justifyContent: 'center' }}>
                <button
                  onClick={cancelPerk}
                  style={{ padding: '12px 28px', background: '#95a5a6', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '16px' }}
                >
                  Отмена
                </button>
                <button
                  onClick={confirmPerk}
                  style={{ padding: '12px 28px', background: '#4CAF50', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '16px', fontWeight: 'bold' }}
                >
                  Выбрать
                </button>
              </div>
            </div>
          </div>
        )}

        {modal === 'stats' && stats && (
          <div style={overlay}>
            <div style={{ background: '#16213e', padding: '40px', borderRadius: '15px', maxWidth: '600px', width: '90%', maxHeight: '80vh', overflowY: 'auto' }}>
              <h2 style={{ marginBottom: '20px', textAlign: 'center' }}>Статистика</h2>
              <h3 style={{ color: '#3498db', marginBottom: '10px' }}>Игры</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '20px' }}>
                <StatCell label="Всего" value={stats.games.total} />
                <StatCell label="Побед" value={stats.games.wins} color="#4CAF50" />
                <StatCell label="Проигрышей" value={stats.games.losses} color="#e74c3c" />
                <StatCell label="Ничьих" value={stats.games.pushes} color="#f39c12" />
                <StatCell label="Blackjack" value={stats.games.blackjacks} color="#9b59b6" />
                <StatCell label="Win Rate" value={`${stats.games.winRate}%`} />
              </div>
              <h3 style={{ color: '#3498db', marginBottom: '10px' }}>Перки (всего: {stats.perks.totalUsed})</h3>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '20px' }}>
                {Object.entries(stats.perks.usage).length ? Object.entries(stats.perks.usage).map(([k, v]) => (
                  <div key={k} style={{ background: '#0f3460', padding: '8px', borderRadius: '6px', fontSize: '13px' }}>{getPerkName(k)}: <strong>{String(v)}</strong></div>
                )) : <div style={{ color: '#a0a0a0', fontSize: '13px' }}>Перки не использовались</div>}
              </div>
              <h3 style={{ color: '#3498db', marginBottom: '10px' }}>Карт взято (≈)</h3>
              <div style={{ background: '#0f3460', padding: '10px', borderRadius: '8px', textAlign: 'center', marginBottom: '20px', fontSize: '24px', fontWeight: 'bold' }}>{stats.cards.estimatedDrawn}</div>
              <button onClick={() => setModal('none')} style={{ width: '100%', padding: '12px', background: '#e74c3c', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>Закрыть</button>
            </div>
          </div>
        )}

        {modal === 'rules' && (
          <div style={overlay}>
            <div style={{ background: '#16213e', padding: '40px', borderRadius: '15px', maxWidth: '700px', width: '90%', maxHeight: '80vh', overflowY: 'auto' }}>
              <h2 style={{ marginBottom: '20px', textAlign: 'center' }}>Правила</h2>
              
              <Section
                title="Цель"
                lines={['Набрать очков больше, чем у дилера, но не более 21.']}
              />
              
              <Section
                title="Карты"
                lines={[
                  '2–10 = номинал карты; J, Q, K = 10 очков; A (Туз) = 1 или 11 (выбирается автоматически)'
                ]}
              />
              
              <Section
                title="Действия"
                lines={[
                  'Hit — взять ещё одну карту',
                  'Stand — закончить ход',
                  'Double — удвоить ставку и взять одну карту (только на первых 2 картах)',
                  'Split — разделить пару одинаковых карт на 2 руки.',
                  'Insurance — страховка, когда у дилера туз (ставка/2, выплата 2:1)',
                ]}
              />
              
              <Section
                title="Выплаты"
                lines={[
                  'Blackjack (21 с 2 карт): ставка × 2.5',
                  'Обычная победа: ставка × 2',
                  'Ничья: возврат ставки',
                  'Проигрыш: ставка теряется',
                ]}
              />
              
              <Section
                title="Забег"
                lines={[
                  'Старт: 50 HP, Ставка = часть HP (5, 10, 20...). При смене локации (каждые 5 этажей): +10 HP и сброс одноразовых перков. HP = 0 → забег провален'
                ]}
              />
              
              <Section
                title="Карты Таро"
                lines={[
                  'Башня: дилер берёт 1 карту при 17 очках (один раз за локацию)',
                  'Солнце: +5 max HP при переборе дилера (один раз за локацию)',
<<<<<<< HEAD
                  'Смерть: пересдать свои карты (один раз за локацию)',
                  'Маг: подсмотреть скрытую карту дилера (один раз за локацию)',
                  'Справедливость: при проигрыше теряешь на 5 HP меньше (мин. -5)',
                  'Колесо: заменить все карты (один раз за локацию)',
                  'Шут: случайный эффект из 7 вариантов',
                  'Повешенный: поражение в ничью (один раз за локацию)',
=======
                  'Смерть: пересдать карты (одноразовое)',
                  'Маг: подсмотреть скрытую карту дилера (одноразовое)',
                  'Справедливость: при проигрыше теряешь на 5 HP меньше (мин. -5)',
                  'Колесо: заменить карты (одноразовое)',
                  'Шут: случайный эффект из 7 вариантов',
                  'Повешенный: поражение → ничья (одноразовое)',
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
                  'Луна: следующая ставка ×2',
                ]}
              />

              <Section
                title="Риск и награда"
                lines={[
<<<<<<< HEAD
                'Ставка 80% и больше HP (ALL-IN): при победе +20 к макс. HP',
                'Ставка 50-80% HP: при победе +10 к макс. HP',
                'Ставка 30-50% HP: при победе +5 к макс. HP',
                'Ставка 20% HP и меньше (если HP больше 50%): 2 проигрыша подряд = -10 макс. HP (-15 если maxHp > 100)',
=======
                'Ставка ≥50% HP: при победе +5 к макс. HP',
                'Ставка ≤20% HP (если HP >50%): 2 проигрыша подряд = -5 к макс. HP',
                'Средние ставки: без штрафов и бонусов',
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
                ]}
              />
              
              <button onClick={() => setModal('none')} style={{ width: '100%', padding: '12px', background: '#e74c3c', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold', marginTop: '10px' }}>Закрыть</button>
            </div>
          </div>
        )}
      </div>

      <button
      onClick={handleLogoutClick}
      style={{
        position: 'absolute',
        bottom: '20px',
        right: '20px',
        padding: '10px 20px',
        background: '#e74c3c',
        color: 'white',
        border: 'none',
        borderRadius: '8px',
        cursor: 'pointer',
        fontSize: '14px',
        fontWeight: 'bold',
        zIndex: 500,
        boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
      }}
    >
      Выйти ({username})
    </button>

      {/* Подтверждение выхода */}
      {showLogoutConfirm && (
        <div style={overlay}>
          <div style={{ background: '#16213e', padding: '40px', borderRadius: '15px', textAlign: 'center', maxWidth: '500px', width: '90%' }}>
            <h2 style={{ marginBottom: '20px', color: '#e74c3c' }}>Подтверждение выхода</h2>
            <p style={{ fontSize: '18px', marginBottom: '25px', lineHeight: '1.6' }}>
              Вы на этаже <strong>{runManager.getCurrentFloor()}</strong>.<br/>
              <strong>Прогресс забега не будет сохранён!</strong><br/>Выйти?
            </p>
            <div style={{ background: '#0f3460', padding: '15px 20px', borderRadius: '10px', marginBottom: '25px', textAlign: 'left' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }}>
                <input type="checkbox" checked={logoutChoice} onChange={e => setLogoutChoice(e.target.checked)} style={{ width: '20px', height: '20px' }} />
                <span>Показывать это предупреждение в будущем</span>
              </label>
            </div>
            <div style={{ display: 'flex', gap: '20px', justifyContent: 'center' }}>
              <button onClick={() => setShowLogoutConfirm(false)} style={{ padding: '12px 30px', background: '#95a5a6', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer' }}>Отмена</button>
              <button onClick={confirmLogout} style={{ padding: '12px 30px', background: '#e74c3c', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>Выйти</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

<<<<<<< HEAD
// ------------ ВСПОМОГАТЕЛЬНЫЕ ------------
=======
// ========== ВСПОМОГАТЕЛЬНЫЕ ==========
>>>>>>> a40c36a9f6116633fe6c94b32a45b14a80d313b1
const buttonStyle: React.CSSProperties = { padding: '12px 24px', fontSize: '16px', background: '#0f3460', color: 'white', border: '2px solid #e94560', borderRadius: '8px', cursor: 'pointer', minWidth: '100px' };
const navBtn = (c: string): React.CSSProperties => ({ padding: '10px 20px', background: c, color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '14px', fontWeight: 'bold' });
const overlay: React.CSSProperties = { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 };

const StatCell = ({ label, value, color = '#fff' }: { label: string; value: any; color?: string }) => (
  <div style={{ background: '#0f3460', padding: '10px', borderRadius: '8px' }}>
    <div style={{ fontSize: '12px', color: '#a0a0a0' }}>{label}</div>
    <div style={{ fontSize: '22px', fontWeight: 'bold', color }}>{value}</div>
  </div>
);

const Section = ({ title, lines }: { title: string; lines: string[] }) => (
  <div style={{ marginBottom: '15px' }}>
    <h3 style={{ color: '#3498db', marginBottom: '8px' }}>{title}</h3>
    <ul style={{ margin: 0, paddingLeft: '20px', color: '#d0d0d0', lineHeight: '1.8',  listStyleType: 'none' }}>
      {lines.map((line, i) => (
        <li key={i} style={{ marginBottom: '4px' }}>{line}</li>
      ))}
    </ul>
  </div>
);

export default App;